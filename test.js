const routes = require("./data/routes");
const { findRoutes } = require("./routing");

function printResults(origin, destination) {
  console.log(`\n=== ${origin} -> ${destination} ===`);
  const results = findRoutes(routes, origin, destination);

  if (results.length === 0) {
    console.log("No routes found.");
    return;
  }

  results.forEach((option, i) => {
    const path = option.legs.map((l) => l.from).concat(option.legs[option.legs.length - 1].to).join(" -> ");
    console.log(`${i + 1}) ${path}  |  ${option.hops} leg(s)  |  total: ${option.totalFare} TZS`);
  });
}

printResults("Bunju", "Mawasiliano");
printResults("Tegeta", "Posta");
printResults("Bunju", "Tabata"); // should find no route (disconnected side of the graph)
printResults("Manzese", "Mawasiliano");
