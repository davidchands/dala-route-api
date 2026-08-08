require("dotenv/config");
const turf = require("@turf/turf");
const prisma = require("./client");

// For lines that don't have a real surveyed OpenStreetMap path (source="user",
// e.g. lines you've told us about directly), we don't have a genuine route
// shape to snap stops onto. This computes a *plausible* one using OSRM
// (Open Source Routing Machine), a free, open routing engine built on OSM
// road data, via its public demo server.
//
// This is explicitly a best-effort approximation, not a surveyed route, so
// every stop derived this way is marked confirmed=false, same as the OSM
// path-snapping script, and can be upgraded later by real rider confirmation.
//
// OSRM's public demo server is rate-limited and meant for light/occasional
// use, not production traffic: https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server
// This script is a one-time/occasional maintenance job, never called at
// request time, which fits that policy.

const OSRM_URL = "https://router.project-osrm.org/route/v1/driving";
const SNAP_DISTANCE_KM = 0.4;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchDrivingRoute(fromHub, toHub) {
  const url = `${OSRM_URL}/${fromHub.lng},${fromHub.lat};${toHub.lng},${toHub.lat}?overview=full&geometries=geojson`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const body = await res.json();
  if (!body.routes || !body.routes.length) return null;
  return turf.lineString(body.routes[0].geometry.coordinates);
}

async function main() {
  const legs = await prisma.routeLeg.findMany({
    where: { source: "user", status: "approved" },
    include: { from: true, to: true, stops: true },
  });

  const legsNeedingRoute = legs.filter(
    (leg) => leg.stops.length === 0 && leg.from.lat != null && leg.to.lat != null
  );

  console.log(`${legsNeedingRoute.length} user-added lines have coordinates and no derived stops yet.`);

  const hubs = await prisma.hub.findMany({ where: { lat: { not: null }, lng: { not: null } } });
  const hubPoints = hubs.map((h) => ({ hub: h, point: turf.point([h.lng, h.lat]) }));

  const rowsToInsert = [];
  let processed = 0;

  for (const leg of legsNeedingRoute) {
    const lineString = await fetchDrivingRoute(leg.from, leg.to);
    await sleep(1100); // be polite to the shared public OSRM demo server

    if (!lineString) {
      console.log(`  ${leg.line}: no route found`);
      continue;
    }

    const stopsAlongLine = [];
    for (const { hub, point } of hubPoints) {
      const distanceFromPath = turf.pointToLineDistance(point, lineString, { units: "kilometers" });
      if (distanceFromPath <= SNAP_DISTANCE_KM) {
        const nearest = turf.nearestPointOnLine(lineString, point, { units: "kilometers" });
        stopsAlongLine.push({ hub, distanceFromStartKm: nearest.properties.location });
      }
    }

    if (stopsAlongLine.length < 3) {
      console.log(`  ${leg.line}: only endpoints found along the route, skipping`);
      continue;
    }

    stopsAlongLine.sort((a, b) => a.distanceFromStartKm - b.distanceFromStartKm);
    console.log(`  ${leg.line}: ${stopsAlongLine.map((s) => s.hub.name).join(" -> ")}`);

    stopsAlongLine.forEach((stop, sequence) => {
      rowsToInsert.push({
        legId: leg.id,
        hubId: stop.hub.id,
        sequence,
        distanceFromStartKm: Math.max(0, Math.round(stop.distanceFromStartKm * 100) / 100),
        confirmed: false,
      });
    });
    processed++;
  }

  console.log(`Computed stops for ${processed} lines. Writing ${rowsToInsert.length} rows...`);
  const { count } = await prisma.lineStop.createMany({ data: rowsToInsert, skipDuplicates: true });
  console.log(`Done. Inserted ${count} new LineStop rows.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
