require("dotenv/config");
const prisma = require("./client");
const osmRoutes = require("../data/osm-routes.json");

// Real daladala routes sourced from OpenStreetMap (Ramani Huria mapping project),
// (c) OpenStreetMap contributors, ODbL license: https://www.openstreetmap.org/copyright
// Distance is the length of the mapped road path; fare is derived from LATRA's
// official distance-based tariff bands (April 2026 notice).

// A handful of OSM tag values have stray leading/trailing dashes/whitespace, or a
// stray " - " where a plain space was meant (e.g. "- Buguruni/Gongo la Mboto",
// "Mbezi - Luis").
function cleanPlaceName(name) {
  return name
    .trim()
    .replace(/^[\s-]+|[\s-]+$/g, "")
    .replace(/\s+-\s+/g, " ")
    .replace(/\s+/g, " ");
}

function titleCase(str) {
  return str
    .split(" ")
    .map((w) => (w.length ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w))
    .join(" ");
}

// Different OSM mappers used inconsistent casing for the same place
// (e.g. "posta" vs "Posta"), so hubs are canonicalized case-insensitively:
// the first title-cased-looking variant seen for a given place wins.
function buildCanonicalNameMap(rawNames) {
  const byLowerKey = new Map();
  for (const raw of rawNames) {
    const key = raw.toLowerCase();
    const existing = byLowerKey.get(key);
    const looksTitleCased = raw === titleCase(raw);
    if (!existing || (looksTitleCased && !existing.looksTitleCased)) {
      byLowerKey.set(key, { canonical: looksTitleCased ? raw : titleCase(raw), looksTitleCased });
    }
  }
  const canonicalByRaw = new Map();
  for (const raw of rawNames) {
    canonicalByRaw.set(raw, byLowerKey.get(raw.toLowerCase()).canonical);
  }
  return canonicalByRaw;
}

async function main() {
  const rawNames = new Set();
  osmRoutes.forEach((r) => {
    rawNames.add(cleanPlaceName(r.from));
    rawNames.add(cleanPlaceName(r.to));
  });

  const canonicalByRaw = buildCanonicalNameMap(rawNames);
  const canonicalNames = new Set(canonicalByRaw.values());

  const hubIdByName = new Map();
  for (const name of canonicalNames) {
    const hub = await prisma.hub.upsert({
      where: { name },
      update: {},
      create: { name },
    });
    hubIdByName.set(name, hub.id);
  }

  const legsToInsert = osmRoutes
    .filter((r) => r.fare != null)
    .map((r) => {
      const fromCanonical = canonicalByRaw.get(cleanPlaceName(r.from));
      const toCanonical = canonicalByRaw.get(cleanPlaceName(r.to));
      return {
        from: fromCanonical,
        to: toCanonical,
        fare: r.fare,
        line: r.name || `${fromCanonical} - ${toCanonical}`,
        via: r.via || null,
      };
    });

  // A daladala drives both directions of its route for the same fare, but OSM
  // mappers often only recorded one direction. Add the missing return leg for
  // any route whose reverse direction wasn't separately mapped, so a search
  // doesn't silently fail just because only the outbound trip was surveyed.
  const existingPairs = new Set(legsToInsert.map((l) => `${l.from}|${l.to}`));
  const mirroredLegs = [];
  for (const leg of legsToInsert) {
    const reverseKey = `${leg.to}|${leg.from}`;
    if (!existingPairs.has(reverseKey)) {
      mirroredLegs.push({
        from: leg.to,
        to: leg.from,
        fare: leg.fare,
        line: `${leg.to} - ${leg.from}`,
        via: leg.via,
      });
      existingPairs.add(reverseKey);
    }
  }

  const allLegs = legsToInsert.concat(mirroredLegs);

  // Only clear previously seeded/approved data, never touch real pending contributions.
  const { count: removed } = await prisma.routeLeg.deleteMany({ where: { status: "approved" } });

  const { count: inserted } = await prisma.routeLeg.createMany({
    data: allLegs.map((l) => ({
      fromId: hubIdByName.get(l.from),
      toId: hubIdByName.get(l.to),
      fare: l.fare,
      line: l.line,
      via: l.via,
      status: "approved",
      source: "osm",
    })),
  });

  console.log(`Removed ${removed} old approved legs.`);
  console.log(`Added ${mirroredLegs.length} missing return-direction legs.`);
  console.log(`Seeded ${canonicalNames.size} hubs (from ${rawNames.size} raw names) and ${inserted} real route legs from OpenStreetMap.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
