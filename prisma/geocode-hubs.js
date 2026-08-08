require("dotenv/config");
const prisma = require("./client");

// Looks up real coordinates for every hub that doesn't have them yet, using
// OpenStreetMap's free Nominatim geocoder. This is a one-time/occasional
// maintenance script, not something the API calls at request time.
//
// Nominatim's usage policy requires: max 1 request/second, and a descriptive
// User-Agent identifying the application. https://operations.osmfoundation.org/policies/nominatim/

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const USER_AGENT = "dala-route-api/1.0 (https://github.com/davidchands/dala-route-api)";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function geocodeOnce(query) {
  const params = new URLSearchParams({
    q: `${query}, Dar es Salaam, Tanzania`,
    format: "json",
    limit: "1",
    // Rough bounding box around greater Dar es Salaam to bias results away
    // from same-named places elsewhere in the world.
    viewbox: "39.05,-6.55,39.55,-7.05",
    bounded: "1",
  });

  const res = await fetch(`${NOMINATIM_URL}?${params}`, {
    headers: { "User-Agent": USER_AGENT },
  });

  if (!res.ok) return null;
  const results = await res.json();
  if (!results.length) return null;

  return { lat: parseFloat(results[0].lat), lng: parseFloat(results[0].lon) };
}

// Compound/qualified names like "Kivukoni/Mnazi Mmoja", "Mbagala Rangi 3", or
// "Kinyantira (Shule)" often fail to geocode as-is. Builds a list of simpler
// fallback queries to try in order: strip parenthetical notes, take just the
// first segment of a slash-combined name, and drop a trailing numeric qualifier.
function buildQueryVariants(placeName) {
  const variants = [placeName];

  const noParens = placeName.replace(/\s*\([^)]*\)/g, "").trim();
  if (noParens && noParens !== placeName) variants.push(noParens);

  const firstSlashPart = placeName.split("/")[0].trim();
  if (firstSlashPart && firstSlashPart !== placeName) variants.push(firstSlashPart);

  const noTrailingNumber = placeName.replace(/\s+\d+$/, "").trim();
  if (noTrailingNumber && noTrailingNumber !== placeName) variants.push(noTrailingNumber);

  const firstWord = placeName.split(" ")[0].trim();
  if (firstWord && firstWord.length > 2 && !variants.includes(firstWord)) variants.push(firstWord);

  return [...new Set(variants)];
}

async function geocode(placeName) {
  for (const variant of buildQueryVariants(placeName)) {
    const coords = await geocodeOnce(variant);
    if (coords) return { coords, matchedQuery: variant };
    await sleep(1100);
  }
  return null;
}

async function main() {
  const hubs = await prisma.hub.findMany({ where: { lat: null } });
  console.log(`Geocoding ${hubs.length} hubs without coordinates...`);

  let found = 0;
  let missed = 0;

  for (const hub of hubs) {
    const result = await geocode(hub.name);

    if (result) {
      await prisma.hub.update({ where: { id: hub.id }, data: result.coords });
      found++;
      const note = result.matchedQuery !== hub.name ? ` (matched as "${result.matchedQuery}")` : "";
      console.log(`  ${hub.name}: ${result.coords.lat}, ${result.coords.lng}${note}`);
    } else {
      missed++;
      console.log(`  ${hub.name}: not found`);
    }

    // Respect Nominatim's 1 request/second limit.
    await sleep(1100);
  }

  console.log(`\nDone. Found: ${found}, missed: ${missed}.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
