# Lumen — 24/7 Live Analysis Notepad

A conversion-focused SaaS landing page with a working front end and back end.
Rebuilt for clarity, conversion, visual quality, and performance.

## Run it

```bash
node server.js
# → http://localhost:3000
```

No `npm install` required — the server uses only Node's standard library (Node 18+).

| Script | Does |
| --- | --- |
| `npm start` / `node server.js` | Serve the site + API on `http://localhost:3000` |

## Project layout

```
public/index.html   Front end (single file, hand-written CSS, no runtime framework)
server.js           Zero-dependency Node server + JSON API
package.json        Scripts / engines
leads.json          Created at runtime when someone signs up (git-ignore in real use)
```

## API

| Method | Endpoint | Body | Returns |
| --- | --- | --- | --- |
| `POST` | `/api/analyze` | `{ "text": "..." }` | `{ status, count, findings: [{ k, t }] }` |
| `POST` | `/api/signup` | `{ "name": "...", "email": "..." }` | `{ ok, id }` |
| `GET` | `/api/health` | — | `{ ok, uptime }` |

`k` is one of `risk · opp · insight · pattern · auto`; `t` is the finding (may contain `<b>` emphasis).

The front end calls `/api/analyze` and `/api/signup`, and **gracefully falls back** to an
identical in-browser engine if the API is unreachable — so `public/index.html` also works
opened directly as a static file.

## What changed vs. the original

**Critical fixes**
- **No more blank hero.** Content is visible by default; scroll animations only *enhance* and
  are gated behind a `.js` class plus a load-time safety net. The hero never depends on
  `IntersectionObserver`.
- **Hero height cut ~45%.** Compact two-column layout — headline, subhead, CTAs **and** the
  product dashboard are visible without scrolling.

**Redesign**
- Outcome-first hero copy + `Start Free Analysis` / `Watch Demo` CTAs.
- The **product is the hero**: a realistic dashboard (KPIs with sparklines, a live insight feed
  with risk/opportunity/pattern cards, a trend chart, an automation suggestion) replaces oversized type.
- Premium Linear/Stripe-grade visual system, hand-written CSS (Tailwind runtime CDN removed → faster).
- Social proof strip directly under the hero.
- Playground moved up under "See how the AI thinks" and wired to the backend.
- Features rewritten as business **outcomes** (Detect Revenue Leaks, Spot Churn Before It Happens, …).
- Mobile audited: no giant whitespace, no oversized type, hero + CTA visible immediately.
- `prefers-reduced-motion` fully honored.

## Configuration

`PORT` env var overrides the default port (`3000`).
