const test = require("node:test");
const assert = require("node:assert/strict");
const { findRoutes } = require("./routing");

// A small, hand-crafted fixture, independent of the real seeded data, so these
// tests stay deterministic regardless of what's actually in the database.
const fixtureLegs = [
  { from: "Bunju", to: "Mawasiliano", fare: 1000, line: "Bunju - Mawasiliano", via: null },
  { from: "Bunju", to: "Mwenge", fare: 800, line: "Bunju - Mwenge", via: null },
  { from: "Mwenge", to: "Mawasiliano", fare: 600, line: "Mwenge - Mawasiliano", via: null },
  { from: "Mwenge", to: "Mawasiliano", fare: 700, line: "Mwenge - Mawasiliano", via: "Shekilango Rd" },
  { from: "Tegeta", to: "Mwenge", fare: 700, line: "Tegeta - Mwenge", via: null },
  { from: "Tabata", to: "Buguruni", fare: 400, line: "Tabata - Buguruni", via: null },
];

function leg(from, to, extra = {}) {
  return { from, to, fare: 100, line: `${from} - ${to}`, via: null, ...extra };
}

function pathOf(option) {
  return [option.legs[0].from, ...option.legs.map((l) => l.to)].join(" > ");
}

test("returns direct and transfer options, cheapest first", () => {
  const options = findRoutes(fixtureLegs, "Bunju", "Mawasiliano");

  assert.deepEqual(
    options.map((o) => [pathOf(o), o.hops, o.totalFare]),
    [
      ["Bunju > Mawasiliano", 1, 1000],
      ["Bunju > Mwenge > Mawasiliano", 2, 1400],
      ["Bunju > Mwenge > Mawasiliano", 2, 1500],
    ]
  );
});

test("keeps variants of the same leg that run via different roads", () => {
  const options = findRoutes(fixtureLegs, "Tegeta", "Mawasiliano");

  assert.deepEqual(options.map((o) => o.legs[1].via), [null, "Shekilango Rd"]);
});

test("returns nothing when the places aren't connected", () => {
  assert.deepEqual(findRoutes(fixtureLegs, "Bunju", "Tabata"), []);
});

test("treats legs as one-directional", () => {
  assert.deepEqual(findRoutes(fixtureLegs, "Mawasiliano", "Bunju"), []);
});

test("never visits the same place twice in one route", () => {
  const legs = [leg("A", "B"), leg("B", "A"), leg("B", "C")];

  assert.deepEqual(findRoutes(legs, "A", "C").map(pathOf), ["A > B > C"]);
});

test("stops at three legs unless told otherwise", () => {
  const chain = [leg("A", "B"), leg("B", "C"), leg("C", "D"), leg("D", "E")];

  assert.deepEqual(findRoutes(chain, "A", "D").map(pathOf), ["A > B > C > D"]);
  assert.deepEqual(findRoutes(chain, "A", "E"), []);
  assert.deepEqual(findRoutes(chain, "A", "E", 4).map(pathOf), ["A > B > C > D > E"]);
});

test("prefers a dedicated line over a mid-line segment when fares tie", () => {
  const legs = [
    leg("A", "B", { line: "Longer line", isFullSpan: false }),
    leg("A", "B", { line: "A - B", isFullSpan: true }),
  ];

  assert.deepEqual(findRoutes(legs, "A", "B").map((o) => o.legs[0].line), ["A - B", "Longer line"]);
});

test("prefers fewer changes when fares tie, even on a mid-line segment", () => {
  const legs = [
    leg("A", "B", { fare: 700, isFullSpan: true }),
    leg("B", "C", { fare: 700, isFullSpan: true }),
    leg("A", "C", { fare: 1400, line: "Longer line", isFullSpan: false }),
  ];

  assert.deepEqual(findRoutes(legs, "A", "C").map(pathOf), ["A > C", "A > B > C"]);
});
