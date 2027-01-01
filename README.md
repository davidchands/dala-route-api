# Dala Route API

**Live API:** https://njia-mbadala.onrender.com
**Frontend:** https://github.com/davidchands/dala-route-web

A routing API for Dar es Salaam's daladala (informal minibus) network. Give it an origin and a destination, and it returns **every plausible way to get there**, direct or via a transfer, each with a full fare breakdown, so commuters can compare options instead of guessing.

There is no official, structured routing service for daladala anywhere. This project closes that gap with an open, queryable dataset: **294 real routes sourced from OpenStreetMap** (mapped by the [Ramani Huria](https://ramanihuria.org/) project, real people riding real daladalas), with fares derived from LATRA's official distance-based tariff, plus a crowdsourcing loop so anyone can add or correct routes over time.

Route data (c) [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database License](https://opendatacommons.org/licenses/odbl/).

---

## What it does

Ask for a route:

```
GET /api/v1/optimize?origin=Bunju&destination=Mawasiliano
```

Get back every option, cheapest first:

```json
{
  "data": [
    {
      "hops": 1,
      "totalFare": 1000,
      "path": ["Bunju", "Mawasiliano"],
      "legs": [
        { "from": "Bunju", "to": "Mawasiliano", "fare": 1000, "line": "Bunju - Mawasiliano", "via": null }
      ]
    },
    {
      "hops": 2,
      "totalFare": 1400,
      "path": ["Bunju", "Mwenge", "Mawasiliano"],
      "legs": [
        { "from": "Bunju", "to": "Mwenge", "fare": 800, "line": "Bunju - Mwenge", "via": null },
        { "from": "Mwenge", "to": "Mawasiliano", "fare": 600, "line": "Mwenge - Mawasiliano", "via": "Shekilango Rd" }
      ]
    }
  ],
  "meta": { "origin": "Bunju", "destination": "Mawasiliano", "count": 2, "totalFound": 2 }
}
```

The API deliberately does **not** pick a single "best" route for you. It hands back up to 5 of the cheapest options (direct or with transfers, up to 3 legs) and lets the person choose based on fare vs. convenience.

## Why this exists

Dar es Salaam's daladala network isn't mapped by Google Maps or any other mainstream service. Commuters, especially newcomers, students, and anyone moving to a new part of the city, routinely take expensive, multi-stage routes simply because they don't know a cheaper or more direct option exists. This project aims to close that information gap with an open, queryable dataset of real routes and fares.

## How the routing works

- The network is modeled as a directed graph: hubs (bus stops/terminals) are nodes, and each known daladala leg is a directed edge carrying a fare.
- Given an origin and destination, the engine performs a depth-limited traversal (capped at 3 hops) to enumerate **every** path between the two points, guarding against revisiting a hub within the same path.
- Fares are summed per path, and all paths are returned sorted cheapest-first. When fares tie, the option with fewer changes comes first.
- This is intentionally *not* a single-shortest-path (Dijkstra/A\*) search. The goal is to surface real alternatives, not to compute one "optimal" answer.

See [`routing.js`](routing.js) for the full implementation. It's a single, dependency-free function that only cares about a flat list of `{ from, to, fare, line, via }` edges, regardless of where that data comes from.

## Tech stack

| Layer | Choice |
|---|---|
| Runtime | Node.js |
| API framework | [Express](https://expressjs.com/) |
| Database | [PostgreSQL](https://www.postgresql.org/) (hosted free on [Neon](https://neon.tech)) |
| ORM | [Prisma](https://www.prisma.io/) |
| Cross-origin access | [cors](https://www.npmjs.com/package/cors) |
| Hosting | [Render](https://render.com) |

## Project structure

```
data/osm-routes.json    294 real daladala routes pulled from OpenStreetMap, with distance
                          and LATRA-derived fare precomputed (see "Where the data comes from")
prisma/schema.prisma     Hub and RouteLeg models
prisma/seed.js           imports data/osm-routes.json as approved routes (see warning below)
prisma/client.js         shared Prisma client instance (driver-adapter based)
routing.js                the core path-finding and fare-summing logic
server.js                  Express app exposing the HTTP API
test.js                    tests for routing.js (run with `npm test`, no database needed)
```

### Where the data comes from

`data/osm-routes.json` was built by querying OpenStreetMap's Overpass API for every relation tagged `network: "Daladala"` (mapped by the Ramani Huria project), then computing each route's real road distance from its mapped geometry, then mapping that distance to LATRA's official fare bands. It is not hand-typed or dummy data.

**`npm run seed` is destructive against whatever database it's pointed at**: it deletes every `RouteLeg` with `status: "approved"` and reinserts from this file, while leaving `pending`/`rejected` rows (real user submissions) untouched. Don't run it against the production database unless you specifically mean to reset approved routes back to this snapshot, real crowdsourced approvals made after the last seed would need to be re-approved.

## Getting started

### Prerequisites

- Node.js 18+
- A free PostgreSQL database, [Neon](https://neon.tech) or [Supabase](https://supabase.com) both work

### Setup

```bash
git clone https://github.com/davidchands/dala-route-api.git
cd dala-route-api
npm install
```

Create a `.env` file in the project root with your database connection string:

```
DATABASE_URL="postgresql://user:password@host/dbname?sslmode=require"
```

Run the migration to create the tables, generate the Prisma client the code imports (Prisma 7 no longer does this as part of `migrate dev`), then seed real route data:

```bash
npx prisma migrate dev
npx prisma generate
npm run seed
```

Start the API:

```bash
npm start
```

The server runs at `http://localhost:3000`.

## API reference

### `GET /api/v1/hubs`

Returns every known hub name, useful for populating a search UI.

```json
{ "data": ["Bunju", "Kariakoo", "Mawasiliano", "Mwenge", "..."] }
```

### `GET /api/v1/optimize?origin=<hub>&destination=<hub>`

Returns up to 5 route options between two hubs, sorted by total fare (cheapest first). `meta.count` is the number returned and `meta.totalFound` is how many were found before that limit.

| Response | Meaning |
|---|---|
| `200` with `data: [...]` | One or more routes found |
| `200` with `data: []` | Both hubs are valid, but no route connects them |
| `400` | Missing, blank or repeated `origin` or `destination` |
| `404` | `origin` or `destination` isn't a recognized hub |

### `POST /api/v1/contribute`

Submits a new route leg for review. New hubs are created automatically if they don't exist yet; the submission itself is stored with `status: "pending"` and does not appear in search results until approved.

Request body:

```json
{
  "origin": "Bunju",
  "destination": "Mwenge",
  "fare": 800,
  "line": "Bunju - Mwenge",
  "via": "Optional, e.g. Shekilango Rd, only needed if this daladala has more than one variant",
  "contributorName": "Optional",
  "contributorNote": "Optional"
}
```

Only `origin`, `destination`, and `line` are required. `line` is the bus's full route as shown on its signboard, which can differ from where you got on and off. Each of the three can be up to 100 characters.

`fare` is optional, and must be a whole number between 1 and 200,000 TZS if given. If you leave it out, the API estimates it from the straight-line distance between the two hubs and returns `fareConfirmed: false`. That only works when both hubs already have coordinates; otherwise the request is rejected with `FARE_REQUIRED`.

Hub name lookups are case-insensitive and ignore extra spaces, "bunju" and "Bunju" resolve to the same hub.

| Response | Meaning |
|---|---|
| `201` | Submission accepted, pending review |
| `400` | Missing, invalid or too long fields, origin equals destination, or no fare given and none can be estimated |
| `429` | Rate limited (10 submissions per hour per IP) |

Approving or rejecting a submission is currently manual: open [Prisma Studio](https://www.prisma.io/docs/orm/tools/prisma-studio) (`npx prisma studio`), find the `RouteLeg` row, and change its `status` to `"approved"` or `"rejected"`.

## Contributing data

**If you're looking to add or fix a route, don't edit `data/osm-routes.json`.** That file is a one-time snapshot from OpenStreetMap, editing it and opening a PR wouldn't reach the live database unless someone deliberately re-ran `npm run seed` against production, which would also blow away any real crowdsourced approvals made since the last seed. It's meant as a historical import record, not an ongoing editing surface.

The one real path for route data, for developers and non-developers alike, is the same: **`POST /api/v1/contribute`** on the live API (https://njia-mbadala.onrender.com/api/v1/contribute), or the "Add a route" form on the [live site](https://njia-mbadala-web.vercel.app). See the [API reference](#post-apiv1contribute) above for the request format.

Every submission lands as `pending` and is reviewed by hand before it affects real search results, so don't expect an instant appearance, and please submit real, verified fares rather than guesses.

If you want to script bulk submissions (e.g. you've collected a spreadsheet of known routes), just loop `POST /api/v1/contribute` calls, respecting the rate limit (10 requests/hour/IP). There's no bulk-import endpoint yet.

## Data model

```
Hub
 - id
 - name        (unique, case-insensitive lookups)
 - aliases[]   (for resolving name variants, e.g. "Mwenge Kimara" -> "Mwenge", not wired up yet)

RouteLeg
 - fromId -> Hub
 - toId   -> Hub
 - fare
 - line
 - via              (optional, which road this daladala variant takes, e.g. "Shekilango Rd")
 - status           (approved | pending | rejected)
 - source           (osm | user)
 - contributorName  (optional)
 - contributorNote  (optional)
 - createdAt
```

Only `RouteLeg` rows with `status = "approved"` are used when computing routes.

## Roadmap

- [x] Core path-finding engine over a graph of known legs
- [x] Read-only HTTP API backed by PostgreSQL
- [x] Deployed on Render
- [x] `POST /contribute` for crowdsourced route submission
- [x] Rate limiting and basic spam protection on write endpoints
- [x] Moderation workflow: submissions land as `pending` and are reviewed manually (via Prisma Studio or the Neon table editor) before going live
- [x] Real route data: 294 routes imported from OpenStreetMap with LATRA-derived fares, replacing all dummy/sample data
- [x] `via` field for representing multiple daladala variants between the same two points (e.g. "via Shekilango" vs "via Ali Hassan Mwinyi")
- [x] Case-insensitive hub name matching
- [ ] Hub alias resolution for genuine spelling/naming variants (the `aliases` column exists but isn't used in lookups yet)
- [ ] Dedicated admin UI for reviewing submissions (Prisma Studio/Neon works for now)
- [ ] Contributor authentication
- [ ] Notifications when a new submission comes in (currently requires manually checking)

## Related project

[dala-route-web](https://github.com/davidchands/dala-route-web) (live at https://njia-mbadala-web.vercel.app) is the companion frontend that consumes this API and displays route options to end users.

## License

ISC
