// Core routing logic: given a list of direct legs, find every plausible chained
// path between an origin and a destination, up to a hop limit, and sum the fare.
// No "best route" decision here on purpose -- we return every option and let the
// caller (eventually the API consumer) decide.

const MAX_HOPS = 3;

function findRoutes(routes, origin, destination, maxHops = MAX_HOPS) {
  const results = [];

  function explore(currentHub, path, visited) {
    if (path.length > maxHops) return;

    if (currentHub === destination && path.length > 0) {
      results.push(path.slice());
      return;
    }

    const legsFromHere = routes.filter((r) => r.from === currentHub);

    for (const leg of legsFromHere) {
      if (visited.has(leg.to)) continue; // avoid loops within a single path
      path.push(leg);
      visited.add(leg.to);

      explore(leg.to, path, visited);

      path.pop();
      visited.delete(leg.to);
    }
  }

  explore(origin, [], new Set([origin]));

  return results.map((legs) => ({
    legs,
    hops: legs.length,
    totalFare: legs.reduce((sum, leg) => sum + leg.fare, 0),
  })).sort((a, b) => a.totalFare - b.totalFare);
}

module.exports = { findRoutes };
