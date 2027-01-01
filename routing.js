// Core routing logic: given a list of direct legs, find every plausible chained
// path between an origin and a destination, up to a hop limit, and sum the fare.
// No "best route" decision here on purpose -- we return every option and let the
// caller (eventually the API consumer) decide.

const MAX_HOPS = 3;

// A safety valve against combinatorial blowup. On a dense graph (many edges
// per node, e.g. after expanding lines into every boarding/alighting pair),
// the number of simple paths up to MAX_HOPS can explode well past anything
// worth computing. Once this many edges have been examined, remaining
// branches at the current and deeper hop counts are abandoned.
//
// Search proceeds hop-by-hop (all 1-hop paths, then all 2-hop, then 3-hop)
// rather than depth-first, specifically so this budget can only ever cut off
// *longer, more exotic* routes, never a direct connection: hop 1 is always
// small (bounded by the origin's own outgoing edges) and always finishes
// before the budget is a factor.
const MAX_EXPLORE_STEPS = 20000;

function findRoutes(routes, origin, destination, maxHops = MAX_HOPS) {
  const edgesByFrom = new Map();
  for (const leg of routes) {
    if (!edgesByFrom.has(leg.from)) edgesByFrom.set(leg.from, []);
    edgesByFrom.get(leg.from).push(leg);
  }

  const results = [];
  let steps = 0;
  let frontier = [{ path: [], visited: new Set([origin]), current: origin }];

  for (let hop = 1; hop <= maxHops && frontier.length > 0 && steps < MAX_EXPLORE_STEPS; hop++) {
    const nextFrontier = [];

    outer: for (const state of frontier) {
      const legsFromHere = edgesByFrom.get(state.current) || [];

      for (const leg of legsFromHere) {
        if (steps >= MAX_EXPLORE_STEPS) break outer;
        steps++;

        if (state.visited.has(leg.to)) continue; // avoid loops within a single path

        const newPath = state.path.concat(leg);

        if (leg.to === destination) {
          results.push(newPath);
        } else {
          const newVisited = new Set(state.visited);
          newVisited.add(leg.to);
          nextFrontier.push({ path: newPath, visited: newVisited, current: leg.to });
        }
      }
    }

    frontier = nextFrontier;
  }

  return results.map((legs) => ({
    legs,
    hops: legs.length,
    totalFare: legs.reduce((sum, leg) => sum + leg.fare, 0),
    // Legs that board/alight partway through a longer line have a fare
    // estimated from distance bands rather than a directly reported one;
    // prefer options built from dedicated point-to-point lines when the
    // total fare and the number of legs tie.
    midLineHops: legs.filter((leg) => leg.isFullSpan === false).length,
  })).sort((a, b) =>
    // At the same price, nobody gains from changing buses, so fewer legs come first.
    a.totalFare - b.totalFare || a.hops - b.hops || a.midLineHops - b.midLineHops
  );
}

module.exports = { findRoutes };
