require("dotenv/config");
const fs = require("fs");
const path = require("path");
const turf = require("@turf/turf");
const prisma = require("./client");

// For lines sourced from OpenStreetMap, we have the *actual surveyed road
// path* the Ramani Huria mappers recorded, not a guess. This snaps every
// known, geocoded hub onto each line's real path: if a hub sits close enough
// to the route (within SNAP_DISTANCE_KM), we treat it as a stop on that line,
// and record how far along the path it falls.
//
// This does not call any API. It reads the raw Overpass geometry response
// already saved locally from the original OSM import.
//
// All matching/geometry work happens in memory first; the database is only
// touched once, with a single batched insert, instead of one round-trip per
// stop (the first version of this script did that, and was extremely slow).

const GEOM_FILE = process.argv[2];
if (!GEOM_FILE) {
  console.error("Usage: node derive-line-stops-osm.js <path-to-overpass-geom-json>");
  process.exit(1);
}

const SNAP_DISTANCE_KM = 0.4;

function relationToLineString(relation) {
  const coords = [];
  for (const member of relation.members || []) {
    if (member.type === "way" && Array.isArray(member.geometry)) {
      for (const pt of member.geometry) {
        if (pt && pt.lat != null && pt.lon != null) {
          coords.push([pt.lon, pt.lat]);
        }
      }
    }
  }
  if (coords.length < 2) return null;
  return turf.lineString(coords);
}

async function main() {
  console.log("Loading geometry and hubs...");
  const raw = JSON.parse(fs.readFileSync(path.resolve(GEOM_FILE), "utf8"));
  const relations = raw.elements.filter((e) => e.type === "relation" && e.tags && e.tags.from && e.tags.to);

  const hubs = await prisma.hub.findMany({ where: { lat: { not: null }, lng: { not: null } } });
  const hubPoints = hubs.map((h) => ({ hub: h, point: turf.point([h.lng, h.lat]) }));

  const osmLegs = await prisma.routeLeg.findMany({
    where: { source: "osm", status: "approved" },
    include: { from: true, to: true },
  });

  console.log(`${relations.length} relations, ${hubs.length} geocoded hubs, ${osmLegs.length} OSM legs. Matching...`);

  const rowsToInsert = [];
  let linesProcessed = 0;
  let relationsDone = 0;

  for (const relation of relations) {
    relationsDone++;
    if (relationsDone % 50 === 0) console.log(`  ...${relationsDone}/${relations.length} relations checked`);

    const lineString = relationToLineString(relation);
    if (!lineString) continue;

    const fromName = relation.tags.from.trim();
    const toName = relation.tags.to.trim();

    const legsForThisRelation = osmLegs.filter((leg) => leg.line === relation.tags.name);
    const matchingLegs = osmLegs.filter(
      (leg) =>
        leg.from.name.toLowerCase().includes(fromName.toLowerCase().split(" ")[0]) ||
        leg.to.name.toLowerCase().includes(toName.toLowerCase().split(" ")[0])
    );
    const targetLegs = legsForThisRelation.length > 0 ? legsForThisRelation : matchingLegs;
    if (targetLegs.length === 0) continue;

    const totalLineLength = turf.length(lineString, { units: "kilometers" });

    const stopsAlongLine = [];
    for (const { hub, point } of hubPoints) {
      const distanceFromPath = turf.pointToLineDistance(point, lineString, { units: "kilometers" });
      if (distanceFromPath <= SNAP_DISTANCE_KM) {
        const nearest = turf.nearestPointOnLine(lineString, point, { units: "kilometers" });
        stopsAlongLine.push({ hub, distanceFromStartKm: nearest.properties.location });
      }
    }

    if (stopsAlongLine.length < 3) continue; // not worth it if we only found the two endpoints

    stopsAlongLine.sort((a, b) => a.distanceFromStartKm - b.distanceFromStartKm);

    for (const leg of targetLegs) {
      const legRunsForward = leg.from.name.toLowerCase().startsWith(fromName.toLowerCase().split(" ")[0].toLowerCase());
      const orderedStops = legRunsForward
        ? stopsAlongLine
        : stopsAlongLine
            .slice()
            .reverse()
            .map((s) => ({ ...s, distanceFromStartKm: totalLineLength - s.distanceFromStartKm }));

      orderedStops.forEach((stop, sequence) => {
        rowsToInsert.push({
          legId: leg.id,
          hubId: stop.hub.id,
          sequence,
          distanceFromStartKm: Math.max(0, Math.round(stop.distanceFromStartKm * 100) / 100),
          confirmed: false,
        });
      });
      linesProcessed++;
    }
  }

  console.log(`Computed ${rowsToInsert.length} stop rows across ${linesProcessed} lines. Writing to database...`);

  const { count } = await prisma.lineStop.createMany({
    data: rowsToInsert,
    skipDuplicates: true,
  });

  console.log(`Done. Inserted ${count} new LineStop rows (duplicates from a previous run were skipped).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
