const { findRoutes } = require("./routing");

// A small, hand-crafted fixture, independent of the real seeded data, so this
// test stays deterministic regardless of what's actually in the database.
const fixtureLegs = [
  { from: "Bunju", to: "Mawasiliano", fare: 1000, line: "Bunju - Mawasiliano", via: null },
  { from: "Bunju", to: "Mwenge", fare: 800, line: "Bunju - Mwenge", via: null },
  { from: "Mwenge", to: "Mawasiliano", fare: 600, line: "Mwenge - Mawasiliano", via: null },
  { from: "Mwenge", to: "Mawasiliano", fare: 700, line: "Mwenge - Mawasiliano", via: "Shekilango Rd" },
  { from: "Tegeta", to: "Mwenge", fare: 700, line: "Tegeta - Mwenge", via: null },
  { from: "Tabata", to: "Buguruni", fare: 400, line: "Tabata - Buguruni", via: null },
];

function printResults(origin, destination) {
  console.log(`\n=== ${origin} -> ${destination} ===`);
  const results = findRoutes(fixtureLegs, origin, destination);

  if (results.length === 0) {
    console.log("No routes found.");
    return;
  }

  results.forEach((option, i) => {
    const path = option.legs.map((l) => l.from).concat(option.legs[option.legs.length - 1].to).join(" -> ");
    const via = option.legs.some((l) => l.via) ? ` (via ${option.legs.find((l) => l.via).via})` : "";
    console.log(`${i + 1}) ${path}${via}  |  ${option.hops} leg(s)  |  total: ${option.totalFare} TZS`);
  });
}

printResults("Bunju", "Mawasiliano");
printResults("Tegeta", "Mawasiliano");
printResults("Bunju", "Tabata"); // should find no route (disconnected side of the graph)
