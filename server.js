require("dotenv/config");
const express = require("express");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const prisma = require("./prisma/client");
const { findRoutes } = require("./routing");

const app = express();
const PORT = process.env.PORT || 3000;
const MAX_RESULTS = 10;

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

// Real hub names are mixed-case, multi-word, sometimes with slashes or parentheses
// (e.g. "Gongo la Mboto", "Kinyantira (Shule)"), so lookups are case-insensitive
// against the stored name rather than trying to force a canonical casing on input.
async function resolveHub(name) {
  const trimmed = name.trim();
  if (!trimmed) return null;
  return prisma.hub.findFirst({ where: { name: { equals: trimmed, mode: "insensitive" } } });
}

function titleCase(str) {
  return str
    .split(" ")
    .map((w) => (w.length ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w))
    .join(" ");
}

async function findOrCreateHub(name) {
  const trimmed = name.trim();
  const existing = await resolveHub(trimmed);
  if (existing) return existing;
  return prisma.hub.create({ data: { name: titleCase(trimmed) } });
}

// Loads all approved legs from the DB and shapes them the way routing.js expects:
// a flat array of { from, to, fare, line, via } using hub *names*, not ids.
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
    via: leg.via,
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

  const [originHub, destinationHub] = await Promise.all([
    resolveHub(origin),
    resolveHub(destination),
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
  const allOptions = findRoutes(legs, originHub.name, destinationHub.name);
  const options = allOptions.slice(0, MAX_RESULTS);

  res.json({
    data: options.map((option) => ({
      hops: option.hops,
      totalFare: option.totalFare,
      path: option.legs.map((l) => l.from).concat(destinationHub.name),
      legs: option.legs.map((l) => ({ from: l.from, to: l.to, fare: l.fare, line: l.line, via: l.via || null })),
    })),
    meta: {
      origin: originHub.name,
      destination: destinationHub.name,
      count: options.length,
      totalFound: allOptions.length,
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

  const { origin, destination, fare, line, via, contributorName, contributorNote } = body;

  if (typeof origin !== "string" || !origin.trim() || typeof destination !== "string" || !destination.trim()) {
    return res.status(400).json({
      error: { code: "MISSING_PARAMS", message: "Both origin and destination are required." },
    });
  }

  if (origin.trim().toLowerCase() === destination.trim().toLowerCase()) {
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

  if (via !== undefined && (typeof via !== "string" || via.length > 100)) {
    return res.status(400).json({
      error: { code: "INVALID_VIA", message: "Via must be a string under 100 characters." },
    });
  }

  const [fromHub, toHub] = await Promise.all([
    findOrCreateHub(origin),
    findOrCreateHub(destination),
  ]);

  const submission = await prisma.routeLeg.create({
    data: {
      fromId: fromHub.id,
      toId: toHub.id,
      fare: numericFare,
      line: typeof line === "string" && line.trim() ? line.trim() : `${fromHub.name} - ${toHub.name}`,
      via: typeof via === "string" && via.trim() ? via.trim() : null,
      status: "pending",
      source: "user",
      contributorName: contributorName?.trim() || null,
      contributorNote: contributorNote?.trim() || null,
    },
  });

  res.status(201).json({
    data: {
      id: submission.id,
      status: submission.status,
      origin: fromHub.name,
      destination: toHub.name,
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
