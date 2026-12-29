# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev       # dev server on http://localhost:3000
npm run build     # production build
npm run generate  # static generation
npm run preview   # preview production build locally
```

There is no test suite or linter configured.

## What this is

Philip Benn's personal portfolio site: Nuxt 3 + Vue 3 + Tailwind, deployed on Vercel. Dark-theme-only design (`bg-dark-bg` = `#09090b`, Poppins font). Content spans portfolio galleries (CGI/GenAI/Motion), a markdown blog, and interactive finance apps.

## Architecture

### Two layout modes (app.vue)

`app.vue` branches on the route: paths under `/apps/` get a fullscreen `h-screen overflow-hidden` shell (no footer, no page-transition motion) because the finance apps manage their own internal scrolling. Pages that set `bleed` get the full width; all others get the standard `max-w-7xl` container with a `@vueuse/motion` fade-in and `SiteFooter`.

### Interactive apps: pure math in composables, reactivity in components

The finance apps follow a deliberate split:

- `composables/*.js` contain **pure functions only — no Vue reactivity**. `usePortfolioSim.js` (Monte Carlo sim, seeded mulberry32 PRNG, named market scenarios), `useStockValuation.js` (P/E–P/DE valuation stats, staged DCF with an Rx fade and optional perpetuity; config-object driven so adding a stock means a new config, not new math — per-ticker inputs, sources and CAPM betas live in `config/tickerConfig.mjs`, each dated by a `*Meta.asOf` (`capmMeta`, `forwardMeta`, `ttmEpsMeta`, …); notes in the app read their figures from there, so don't type a number into the template. Refresh a ticker after every earnings release: trailing figure, consensus, beta, revenue model, price fallback and a new history point. NVDA's scenario P/E bands are judgment, dated by `multipleBandMeta` (re-set them when the multiple leaves the range), and its `caveat` is the dated, factual note shown under the verdict for what the model does not price: keep it to filed or announced facts, and update or remove it as they change; while it is set, the verdict word is printed with the caveat's `qualifier` in amber. The analyzer carries a one-line "not investment advice" notice on every tab: keep it. `gainLinkStats` computes the EPS-versus-price figures from the yearly tables the cards chart. Note that NVIDIA's non-GAAP EPS includes stock-based compensation since Q1 FY2027, so TTM sums use the restated comparatives. The same file's staleness guard shows an amber note when reported results are more than 125 days old, whatever the consensus date), `useProjectionChart.js` (Chart.js projection builder that updates charts in place to avoid flicker on live price ticks), `useAiComplex.js` (lead-time lane layout, readings chart scales, status/staleness logic for the AI Complex board, and `assignSeries`, which the server route uses to work out each reading's series from its Notion title), `useWatchlist.js` (Stock Analyzer watchlist grouping and formatting; the default Stocks/ETFs list is `config/watchlist.mjs`).
- `components/apps/*.vue` own the reactive state and call the composable functions from `computed()`. `StockAnalyzer.vue` (~3500 lines), `CompoundCalculator.vue` and `AiComplex.vue` are the main apps; each has a thin wrapper page in `pages/apps/`. AI Complex charts are hand-rolled SVG laid out in real pixels (ResizeObserver), not Chart.js.

Keep new simulation/valuation math in the composables, not in components, and keep it pure.

### Server API routes (server/api/)

Nitro routes exist to keep API secrets server-side:

- `finnhub/quote.get.ts` (price, previous close, day open/high/low; 30 s TTL), `finnhub/stats.get.ts` (market cap, 3-month avg volume, 52-week range; 24 h TTL) and `finnhub/metrics.get.ts` proxy Finnhub with in-memory per-symbol caches, CDN `Cache-Control` headers and symbol-format validation (`server/utils/finnhub.ts`). The free tier allows 60 calls/min and every symbol is one call, so fan-out is capped, a 429 stops the batch (stats returns the skipped symbols as `pending` for the client to retry), and the ~40-ticker watchlist only polls while its tab is open, every other tick. Stats are nulled for listings Finnhub reports in a non-USD currency. The Finnhub key lives in `runtimeConfig.finnhubApiKey` (server-only, never `public`).
- `ai-complex/signals.get.ts` reads the "AI Complex" Signals + Readings databases from Notion (read-only integration, `runtimeConfig.notionApiKey`, 10 min cache, serves stale on failure). **Publishing is opt-in:** only signals with the `Public` checkbox ticked and a `Public Label` set are returned (a `Tier` select — Key / Standard / Context — sets editorial weight: dot size on the board, card size in the grid), and the response is an explicit field allowlist — Notes, value prose, source notes, working titles and Notion IDs must never be added to it. Reading titles are not published either: the route ships only a series name derived from them (`assignSeries`: a "Series — period" title names its series; a headline title such as "NVDA 5Y CDS 144.5bp (Nov 12)" is matched to its series by the words before the value; a reading that fits none ships as "Other readings", `scattered`, drawn as a lone dot), and `Display Value` is cut to its first clause (`shortDisplay`). The optional `Series` text property on a reading overrides the title (set it when a headline title would otherwise leave the reading on its own). A count reading with no series is drawn as a lone dot and ships its `Display Value`'s first clause, so write that clause to stand alone and stay neutral, and check the route's output before ticking `Public` on a signal whose readings carry names or allegations. The underlying tracker is personal research; treat anything outside the allowlist as private.
- `cloudinary/folder/[folder].ts` lists a Cloudinary folder via the Admin API (basic auth from env vars) and returns normalized `{ resources }` objects with scaled + original URLs, consumed by `CloudinaryMasonryGallery.vue`.

### Positioning and header

The site leads with creative technology (AI products, agents, real-time personas, generative pipelines); 3D and motion are supporting craft. Keep that order in new cards and copy: the LP runs hero, clients, Now Building (Fluxion, Northline, then Hopeflo at about half height), What I Do, then the galleries. `SiteHeader.vue` carries the lockup: `SiteMark.vue` (the "Wire" mark, also `public/favicon.svg`) plus the wordmark set the way the Synthemo family sets its names (Poppins, first part semibold, second part regular grey). The galleries live under "Visual Work" in the nav.

### Content

Blog posts are markdown in `content/blog/`, rendered through `@nuxt/content` at `pages/blog/index.vue` and `pages/blog/[...slug].vue` with syntax highlighting (nord theme). Custom MDC components live in `components/content/` (e.g. `Callout.vue`).

### Images

Portfolio imagery is served from Cloudinary (`@nuxtjs/cloudinary`), not committed to the repo; galleries fetch image lists at runtime via the server route above. `NorthlineCard.vue` (featured on the LP, Apps and Projects pages) uses Northline persona portraits mirrored to Cloudinary under `Northline/personas/`, and carries Northline's own brand (Newsreader serif via `font-serif`, orange accent) rather than the site's indigo. `FluxionCard.vue` sits beside it on the same three pages with Fluxion's brand (same serif, aqua `fluxion` colour): it steps through what the Fluxion agent does (story, series, episodes, edits, posts) next to a real episode from Fluxion's public series pages. Its episode details and credit figures are copied from `src/lib/series-showcase.ts` in Synthemo-app; only show a real run, and update both together. `HopefloCard.vue` is the third featured card (full on Projects, `compact` on the LP and Apps pages) with Hopeflo's brand (Instrument Serif via `font-hopeflo`, amber `hopeflo` colour): its panel is the Hopeflo Slider working on a real week of story counts read from hopeflo.org, dated in the card. Replace the whole week together and never round or invent counts.

### Dimensional Neri

`pages/dimensional-neri.vue` is the feature page for the film series and browser game at dimensionalneri.synthemo.com, and `NeriCard.vue` (Projects, Apps, and the LP's "Series & Game" section under Now Building) links to it. Both read `config/dimensionalNeri.mjs`: when a new episode goes out, upload its poster to Cloudinary as `Dimensional-Neri/ep<n>` and add a row there, with the title, line, logline and running time copied from the site; every count on the page follows from that list. Footage is mirrored to `Dimensional-Neri/` on Cloudinary, while the films themselves play from the series' own site. The page keeps the series' colour rules: orange appears only on Neri, in the pictures, and the `neri` aqua only marks the way into the game. The game needs a keyboard and mouse, so touch screens get no "Dive in" button. The "How it works" facts (20,000 fish, 30 steps a second, 18 MB) were read from the game's own code: check them there before changing one. `NeriLens.vue` lines up the last frame of Episode 5's ring shot with the game's ink version, so its two clips must be replaced together.

A page that sets `definePageMeta({ bleed: true })` runs to the screen's edges (`app.vue` drops the `max-w-7xl` container) and sets its own margins. `AmbientVideo.vue` is the silent looping clip for such pages and cards: still first, fetched near the screen, paused off it, never started under reduced motion.

## Environment variables

Required in `.env` (see `nuxt.config.ts` runtimeConfig): `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `FINNHUB_API_KEY`, `NOTION_API_KEY` (read-only Notion integration shared with only the two AI Complex databases), `NUXT_PUBLIC_FORMSPREE_ENDPOINT` (contact form). Only the Formspree endpoint is public; everything else must stay server-only.
