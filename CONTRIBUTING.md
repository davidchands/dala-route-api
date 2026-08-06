# Contributing to Dala Route API

Thanks for wanting to help. There are two very different kinds of contributions to this project, route **data** and **code**, and they work completely differently. Read the data section even if you're a developer; it's the part most people get wrong.

## Contributing route data

This is the main way most people will want to help, and it does **not** require touching any code or opening a pull request.

**The one real path is a single API endpoint: `POST /api/v1/contribute`.**

You can hit it two ways:

1. **The easy way**: use the "Add a route" tab on the live site (https://njia-mbadala-web.vercel.app). It's just a form, fill in the origin, destination, and fare.
2. **The direct way**: send the request yourself, e.g. with curl:

```bash
curl -X POST https://njia-mbadala.onrender.com/api/v1/contribute \
  -H "Content-Type: application/json" \
  -d '{
    "origin": "Bunju",
    "destination": "Mwenge",
    "fare": 800,
    "line": "Bunju - Mwenge"
  }'
```

Either way, here's what happens next:

1. Your submission is saved with `status: "pending"`. It is **not** visible in search results yet.
2. The maintainer manually reviews it (checking the fare and hub names are accurate) and either approves it, at which point it becomes live immediately, or rejects it, if it's spam or wrong.

There's no bulk-import endpoint yet. If you have a large batch of verified routes to submit, script a loop of calls to `/contribute`, respecting the rate limit (10 requests per hour per IP address).

### What will NOT work: editing `data/routes.js`

You'll notice a `data/routes.js` file in this repo full of route data. **Editing this file and opening a pull request does nothing to the live site.** That file is only read once, by `prisma/seed.js`, to fill a brand-new empty database with placeholder data (useful if you're running this project locally for development). It has zero connection to the real production database once that initial seed has run. A PR against this file would sit there having no effect on what anyone actually sees when they use the app, so please don't submit real route data this way, it'll be missed and won't do what you expect.

## Contributing code

Code contributions (bug fixes, new features, refactors) follow the normal GitHub flow:

1. Fork the repo and clone your fork.
2. Follow the [Getting started](README.md#getting-started) steps in the README to get a local copy running against your own database.
3. Make your change on a branch.
4. Open a pull request against `main` with a clear description of what changed and why.

Keep in mind the project's current direction (see the [Roadmap](README.md#roadmap) in the README) before starting anything large, and consider opening an issue first to discuss significant changes so you don't spend time on something that doesn't fit.

## Questions

Open an issue on this repo if anything here is unclear.
