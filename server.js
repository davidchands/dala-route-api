require("dotenv/config");
const express = require("express");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const prisma = require("./prisma/client");
const { findRoutes } = require("./routing");

const app = express();
const PORT = process.env.PORT || 3000;
const MAX_RESULTS = 5;
const MAX_NAME_LENGTH = 100;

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
// Extra spaces are ignored for the same reason: "Gongo  la Mboto", with an
// accidental double space, is still Gongo la Mboto and not a new hub.
function normalizeName(name) {
  return name.trim().replace(/\s+/g, " ");
}

async function resolveHub(name) {
  const normalized = normalizeName(name);
  if (!normalized) return null;
  return prisma.hub.findFirst({ where: { name: { equals: normalized, mode: "insensitive" } } });
}

function titleCase(str) {
  return str
    .split(" ")
    .map((w) => (w.length ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w))
    .join(" ");
}

async function findOrCreateHub(name) {
  const existing = await resolveHub(name);
  if (existing) return existing;
  return prisma.hub.create({ data: { name: titleCase(normalizeName(name)) } });
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// A multi-hop path enumerated purely from "do these legs chain together" can be
// geographically nonsensical, e.g. Bunju -> Makumbusho -> Mbagala -> Kawe, which
// detours far south when both endpoints are on the north coast, before finally
// heading back north to the real destination.
//
// A simple "total path length vs. straight-line distance" ratio doesn't cleanly
// catch this: Dar's daladala network is hub-and-spoke, not point-to-point, so
// even a legitimate two-hop transfer through a real central hub routinely
// measures 1.8-2.7x the straight-line distance, uncomfortably close to genuinely
// nonsensical detours.
//
// What actually distinguishes a real detour is direction, not distance: a
// legitimate transfer stop is meaningfully closer to the destination than the
// origin was. A bad one takes you right back out to nearly as far from the
// destination as when you started, before finally turning around. So instead,
// this rejects a path if any intermediate stop is not at least modestly closer
// to the destination than the origin itself was. Direct (1-hop) routes are never
// filtered, and any path involving a hub without known coordinates is left
// alone, since there's nothing to judge it against.
const MIN_PROGRESS_FACTOR = 0.9;

// A second, sharper check: an intermediate stop can be closer to the
// destination than the origin was (passing the progress check above) while
// still being a genuine overshoot, e.g. Boko -> Mwenge -> Kawe, where Mwenge
// (18.3km from Boko) is farther from Boko than Kawe itself is (15.1km direct),
// meaning you travel past Kawe's vicinity just to reach the transfer point,
// then backtrack. This rejects a path if reaching any intermediate stop alone
// already costs as much ground distance as the entire direct trip would.
// A small allowance (15%) accounts for real roads not being straight lines.
const MAX_OVERSHOOT_FACTOR = 1.15;

function filterSaneOptions(options, coordsByName) {
  return options.filter((option) => {
    if (option.hops <= 1) return true;

    const path = option.legs.map((l) => l.from).concat(option.legs[option.legs.length - 1].to);
    const coordsList = path.map((name) => coordsByName.get(name));
    if (coordsList.some((c) => !c)) return true;

    const origin = coordsList[0];
    const destination = coordsList[coordsList.length - 1];
    const originDistanceToDest = haversineKm(origin.lat, origin.lng, destination.lat, destination.lng);
    if (originDistanceToDest < 0.1) return true;

    const intermediateStops = coordsList.slice(1, -1);
    return intermediateStops.every((stop) => {
      const distanceToDest = haversineKm(stop.lat, stop.lng, destination.lat, destination.lng);
      const distanceFromOrigin = haversineKm(origin.lat, origin.lng, stop.lat, stop.lng);
      const madeProgress = distanceToDest < originDistanceToDest * MIN_PROGRESS_FACTOR;
      const noOvershoot = distanceFromOrigin <= originDistanceToDest * MAX_OVERSHOOT_FACTOR;
      return madeProgress && noOvershoot;
    });
  });
}

// LATRA's official distance-based daladala tariff (April 2026 notice).
const LATRA_BANDS = [
  { maxKm: 10, fare: 700 },
  { maxKm: 15, fare: 800 },
  { maxKm: 20, fare: 900 },
  { maxKm: 25, fare: 1000 },
  { maxKm: 30, fare: 1200 },
  { maxKm: 35, fare: 1400 },
  { maxKm: 40, fare: 1500 },
];

function fareForDistanceKm(km) {
  const band = LATRA_BANDS.find((b) => km <= b.maxKm);
  return band ? band.fare : LATRA_BANDS[LATRA_BANDS.length - 1].fare;
}

// Now that lines get expanded into per-segment edges, two genuinely different
// lines can independently produce a segment that happens to cover the same
// stops at the same fare (e.g. two lines that both pass through Ununio at a
// similar point). To a rider these are indistinguishable options, so once a
// path's stop sequence and total fare have already been seen, later
// duplicates are dropped rather than shown as separate "options."
function dedupeOptions(options) {
  const seen = new Set();
  return options.filter((option) => {
    const path = option.legs.map((l) => l.from).concat(option.legs[option.legs.length - 1].to);
    const key = `${path.join("|")}::${option.totalFare}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Loading every approved line, its from/to hubs, and its ordered stops (each
// with its own hub) is a deep, expensive join, profiling showed it taking
// 5+ seconds on the free-tier database, versus ~2ms for the actual route
// computation over the resulting edges. Route data doesn't change second to
// second, moderation is a manual, occasional action, so there's no reason to
// pay that cost on every search. Both this and the hub-coordinates lookup
// used by the detour filter are cached in memory for a few minutes, real
// searches are often spaced further apart than a very short TTL would cover,
// and a newly-approved route showing up a couple of minutes late is a much
// better tradeoff than most searches paying a 5+ second penalty.
const EDGE_CACHE_TTL_MS = 3 * 60 * 1000;
let edgeCache = { edges: null, expiresAt: 0 };
let hubCoordsCache = { coordsByName: null, expiresAt: 0 };

async function loadHubCoords() {
  if (hubCoordsCache.coordsByName && Date.now() < hubCoordsCache.expiresAt) {
    return hubCoordsCache.coordsByName;
  }

  const hubs = await prisma.hub.findMany({ select: { name: true, lat: true, lng: true } });
  const coordsByName = new Map(
    hubs.map((h) => [h.name, h.lat != null && h.lng != null ? { lat: h.lat, lng: h.lng } : null])
  );

  hubCoordsCache = { coordsByName, expiresAt: Date.now() + EDGE_CACHE_TTL_MS };
  return coordsByName;
}

// Loads all approved legs and shapes them into the flat edge list routing.js
// expects: { from, to, fare, line, via }.
//
// A "line" is a whole daladala route (e.g. Boko -> Mawasiliano), but a
// passenger's actual journey is usually just a segment of it (e.g. boarding
// at Boko, alighting at Bondeni partway along). For any line that's been
// enriched with real intermediate stops (see prisma/derive-line-stops-*.js),
// this expands it into an edge for every boarding/alighting pair along that
// line, not just its two endpoints, so a search for a mid-route segment
// resolves directly on that one line instead of only finding it (or missing
// it) at the line's full extent.
//
// The fare for the line's original full span uses the actual stored fare
// (verified, not derived). Any partial segment's fare is computed from the
// real distance between those two stops via the LATRA bands, since there's
// no independently-reported fare for an arbitrary partial trip.
async function loadApprovedLegs() {
  if (edgeCache.edges && Date.now() < edgeCache.expiresAt) {
    return edgeCache.edges;
  }

  const legs = await prisma.routeLeg.findMany({
    where: { status: "approved" },
    include: {
      from: true,
      to: true,
      stops: { include: { hub: true }, orderBy: { sequence: "asc" } },
    },
  });

  const edges = [];

  for (const leg of legs) {
    if (leg.stops.length < 2) {
      edges.push({ from: leg.from.name, to: leg.to.name, fare: leg.fare, line: leg.line, via: leg.via, isFullSpan: true });
      continue;
    }

    const stops = leg.stops;
    for (let i = 0; i < stops.length; i++) {
      for (let j = i + 1; j < stops.length; j++) {
        const isFullSpan = i === 0 && j === stops.length - 1;
        const fare = isFullSpan
          ? leg.fare
          : fareForDistanceKm(stops[j].distanceFromStartKm - stops[i].distanceFromStartKm);

        edges.push({
          from: stops[i].hub.name,
          to: stops[j].hub.name,
          fare,
          line: leg.line,
          via: leg.via,
          isFullSpan,
        });
      }
    }
  }

  edgeCache = { edges, expiresAt: Date.now() + EDGE_CACHE_TTL_MS };
  return edges;
}

app.get("/api/v1/hubs", async (req, res) => {
  const hubs = await prisma.hub.findMany({ orderBy: { name: "asc" } });
  res.json({ data: hubs.map((h) => h.name) });
});

app.get("/api/v1/optimize", async (req, res) => {
  const { origin, destination } = req.query;

  // A repeated query parameter (?origin=a&origin=b) arrives as an array, not a string.
  if (typeof origin !== "string" || !origin.trim() || typeof destination !== "string" || !destination.trim()) {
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

  const [legs, coordsByName] = await Promise.all([
    loadApprovedLegs(),
    loadHubCoords(),
  ]);

  const rawOptions = findRoutes(legs, originHub.name, destinationHub.name);
  const saneOptions = filterSaneOptions(rawOptions, coordsByName);
  // Never regress to zero results just because filtering removed everything;
  // fall back to the unfiltered list if the sane subset is empty.
  const nonEmptyOptions = saneOptions.length > 0 ? saneOptions : rawOptions;
  const allOptions = dedupeOptions(nonEmptyOptions);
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

  if (normalizeName(origin).toLowerCase() === normalizeName(destination).toLowerCase()) {
    return res.status(400).json({
      error: { code: "SAME_HUB", message: "Origin and destination must be different places." },
    });
  }

  // The line is the bus's real identity (what's on its signboard), which can
  // genuinely differ from the contributor's own boarding/alighting points,
  // e.g. someone rode Boko -> Bondeni on what's actually the Bunju -> Mwenge
  // bus. That distinction is the whole point of this data model, so unlike
  // fare, it's not something we can reasonably guess on the contributor's
  // behalf.
  if (typeof line !== "string" || !line.trim()) {
    return res.status(400).json({
      error: { code: "MISSING_LINE", message: "Line name is required, e.g. the bus's full route as shown on its signboard." },
    });
  }

  // Real names are far shorter than this (the longest line in the OpenStreetMap
  // data is 56 characters). New places go straight into the public hub list, so
  // an oversized one would reach every user's search suggestions.
  if ([origin, destination, line].some((name) => name.trim().length > MAX_NAME_LENGTH)) {
    return res.status(400).json({
      error: { code: "NAME_TOO_LONG", message: `Origin, destination and line must each be ${MAX_NAME_LENGTH} characters or fewer.` },
    });
  }

  // Fare is optional: if given, it's a real reported number and trusted as
  // such. If omitted, we estimate one from straight-line distance between
  // the two hubs (only possible if both are already geocoded), clearly
  // marked unconfirmed so it can be told apart from a real rider's number.
  let numericFare = null;
  let fareConfirmed = true;

  if (fare !== undefined && fare !== null && fare !== "") {
    numericFare = Number(fare);
    if (!isValidFare(numericFare)) {
      return res.status(400).json({
        error: { code: "INVALID_FARE", message: "Fare must be a whole number between 1 and 200,000 TZS." },
      });
    }
  }

  // null counts as "not given", the same as leaving an optional field out: this
  // API itself returns `via: null` for routes without one.
  if (contributorName != null && (typeof contributorName !== "string" || contributorName.length > 100)) {
    return res.status(400).json({
      error: { code: "INVALID_CONTRIBUTOR_NAME", message: "Contributor name must be a string under 100 characters." },
    });
  }

  if (contributorNote != null && (typeof contributorNote !== "string" || contributorNote.length > 500)) {
    return res.status(400).json({
      error: { code: "INVALID_NOTE", message: "Note must be a string under 500 characters." },
    });
  }

  if (via != null && (typeof via !== "string" || via.length > 100)) {
    return res.status(400).json({
      error: { code: "INVALID_VIA", message: "Via must be a string under 100 characters." },
    });
  }

  // Look the hubs up without creating them yet: a submission rejected below
  // must not leave brand-new, unreviewed hubs behind in the public hub list.
  if (numericFare === null) {
    const [knownFrom, knownTo] = await Promise.all([resolveHub(origin), resolveHub(destination)]);
    if (knownFrom?.lat == null || knownTo?.lat == null) {
      return res.status(400).json({
        error: {
          code: "FARE_REQUIRED",
          message: "Fare is required for a place we don't have coordinates for yet, so it can't be estimated.",
        },
      });
    }
    const straightLineKm = haversineKm(knownFrom.lat, knownFrom.lng, knownTo.lat, knownTo.lng);
    numericFare = fareForDistanceKm(straightLineKm);
    fareConfirmed = false;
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
      fareConfirmed,
      line: line.trim(),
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
      fareConfirmed: submission.fareConfirmed,
    },
    meta: {
      message: fareConfirmed
        ? "Thanks! Your route has been submitted and will appear once it's reviewed."
        : "Thanks! We estimated a fare from distance since none was given, it'll appear once reviewed.",
    },
  });
});

app.use((req, res) => {
  res.status(404).json({
    error: { code: "NOT_FOUND", message: `No such endpoint: ${req.method} ${req.path}` },
  });
});

// Express's default error page is HTML, which API clients can't parse, and it
// can include a stack trace. Express recognizes this as an error handler by
// its four arguments, so `next` has to stay in the signature.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  if (err.type === "entity.parse.failed") {
    return res.status(400).json({
      error: { code: "INVALID_JSON", message: "The request body is not valid JSON." },
    });
  }

  // Other client errors raised by middleware, e.g. a request body that's too large.
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: { code: "BAD_REQUEST", message: err.message } });
  }

  console.error(err);
  res.status(500).json({
    error: { code: "INTERNAL_ERROR", message: "Something went wrong. Please try again later." },
  });
});

app.listen(PORT, () => {
  console.log(`Dala Route API running at http://localhost:${PORT}`);
});
