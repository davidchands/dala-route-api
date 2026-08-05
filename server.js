require("dotenv/config");
const express = require("express");
const cors = require("cors");
const prisma = require("./prisma/client");
const { findRoutes } = require("./routing");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());

app.get("/", (req, res) => {
  res.json({
    name: "Njia Mbadala API",
    docs: "See /api/v1/hubs and /api/v1/optimize?origin=...&destination=...",
  });
});

// Turn "  bunju " or "BUNJU" into "Bunju" so casual input still matches our hub names.
// This is a stand-in for real alias resolution (e.g. "Mwenge Kimara" -> "Mwenge"),
// which needs the hub aliases column put to use -- fine for now with one name per hub.
function normalizeHubName(name) {
  const trimmed = name.trim();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

// Loads all approved legs from the DB and shapes them the way routing.js expects:
// a flat array of { from, to, fare, line } using hub *names*, not ids.
async function loadApprovedLegs() {
  const legs = await prisma.routeLeg.findMany({
    where: { status: "approved" },
    include: { from: true, to: true },
  });

  return legs.map((leg) => ({
    from: leg.from.name,
    to: leg.to.name,
    fare: leg.fare,
    line: leg.line,
  }));
}

app.get("/api/v1/hubs", async (req, res) => {
  const hubs = await prisma.hub.findMany({ orderBy: { name: "asc" } });
  res.json({ data: hubs.map((h) => h.name) });
});

app.get("/api/v1/optimize", async (req, res) => {
  const { origin, destination } = req.query;

  if (!origin || !destination) {
    return res.status(400).json({
      error: { code: "MISSING_PARAMS", message: "Both origin and destination are required." },
    });
  }

  const normalizedOrigin = normalizeHubName(origin);
  const normalizedDestination = normalizeHubName(destination);

  const [originHub, destinationHub] = await Promise.all([
    prisma.hub.findUnique({ where: { name: normalizedOrigin } }),
    prisma.hub.findUnique({ where: { name: normalizedDestination } }),
  ]);

  if (!originHub) {
    return res.status(404).json({
      error: { code: "UNKNOWN_ORIGIN", message: `Unknown origin hub: "${origin}"` },
    });
  }

  if (!destinationHub) {
    return res.status(404).json({
      error: { code: "UNKNOWN_DESTINATION", message: `Unknown destination hub: "${destination}"` },
    });
  }

  const legs = await loadApprovedLegs();
  const options = findRoutes(legs, normalizedOrigin, normalizedDestination);

  res.json({
    data: options.map((option) => ({
      hops: option.hops,
      totalFare: option.totalFare,
      path: option.legs.map((l) => l.from).concat(normalizedDestination),
      legs: option.legs.map((l) => ({ from: l.from, to: l.to, fare: l.fare, line: l.line })),
    })),
    meta: {
      origin: normalizedOrigin,
      destination: normalizedDestination,
      count: options.length,
    },
  });
});

app.listen(PORT, () => {
  console.log(`Njia Mbadala API running at http://localhost:${PORT}`);
});
