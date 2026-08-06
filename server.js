require("dotenv/config");
const express = require("express");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const prisma = require("./prisma/client");
const { findRoutes } = require("./routing");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

const contributeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many submissions. Please try again later." } },
});

app.get("/", (req, res) => {
  res.json({
    name: "Dala Route API",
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

async function findOrCreateHub(name) {
  return prisma.hub.upsert({
    where: { name },
    update: {},
    create: { name },
  });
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

function isValidFare(fare) {
  return Number.isInteger(fare) && fare > 0 && fare <= 200000;
}

app.post("/api/v1/contribute", contributeLimiter, async (req, res) => {
  const body = req.body || {};

  // Honeypot: a hidden field real users never fill in. Bots that blindly fill every
  // field trip it; we pretend to succeed so they don't learn to skip it.
  if (body.website) {
    return res.status(201).json({ data: { status: "pending" } });
  }

  const { origin, destination, fare, line, contributorName, contributorNote } = body;

  if (typeof origin !== "string" || !origin.trim() || typeof destination !== "string" || !destination.trim()) {
    return res.status(400).json({
      error: { code: "MISSING_PARAMS", message: "Both origin and destination are required." },
    });
  }

  const normalizedOrigin = normalizeHubName(origin);
  const normalizedDestination = normalizeHubName(destination);

  if (normalizedOrigin === normalizedDestination) {
    return res.status(400).json({
      error: { code: "SAME_HUB", message: "Origin and destination must be different places." },
    });
  }

  const numericFare = Number(fare);
  if (!isValidFare(numericFare)) {
    return res.status(400).json({
      error: { code: "INVALID_FARE", message: "Fare must be a whole number between 1 and 200,000 TZS." },
    });
  }

  if (contributorName !== undefined && (typeof contributorName !== "string" || contributorName.length > 100)) {
    return res.status(400).json({
      error: { code: "INVALID_CONTRIBUTOR_NAME", message: "Contributor name must be a string under 100 characters." },
    });
  }

  if (contributorNote !== undefined && (typeof contributorNote !== "string" || contributorNote.length > 500)) {
    return res.status(400).json({
      error: { code: "INVALID_NOTE", message: "Note must be a string under 500 characters." },
    });
  }

  const [fromHub, toHub] = await Promise.all([
    findOrCreateHub(normalizedOrigin),
    findOrCreateHub(normalizedDestination),
  ]);

  const submission = await prisma.routeLeg.create({
    data: {
      fromId: fromHub.id,
      toId: toHub.id,
      fare: numericFare,
      line: typeof line === "string" && line.trim() ? line.trim() : `${normalizedOrigin} - ${normalizedDestination}`,
      status: "pending",
      contributorName: contributorName?.trim() || null,
      contributorNote: contributorNote?.trim() || null,
    },
  });

  res.status(201).json({
    data: {
      id: submission.id,
      status: submission.status,
      origin: normalizedOrigin,
      destination: normalizedDestination,
      fare: submission.fare,
    },
    meta: {
      message: "Thanks! Your route has been submitted and will appear once it's reviewed.",
    },
  });
});

app.listen(PORT, () => {
  console.log(`Dala Route API running at http://localhost:${PORT}`);
});
