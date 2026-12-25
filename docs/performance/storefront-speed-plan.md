# Cove storefront speed plan

Goal: Cove should feel instant everywhere, the way large digital bookstores
do. Pages appear at once, moving between pages does not wait on the network,
and no visitor sees a slow uncached render if it can be avoided. This applies
on a mid-range phone as well as a desktop, without weakening the rule that a
title is shown only where its rights hold.

## Targets (p75, real visitors)

| Measure                                                   | Target       |
| --------------------------------------------------------- | ------------ |
| Server time, cached page or JSON (edge)                   | under 200 ms |
| Largest Contentful Paint, mobile, cached page             | under 1.2 s  |
| In-app navigation (click to content) after hover or touch | under 100 ms |
| Interaction to Next Paint                                 | under 200 ms |
| Cumulative Layout Shift                                   | under 0.05   |
| Edge hit ratio, signed-out catalogue pages and JSON       | over 90 %    |
| JavaScript every page downloads before responding (gzip)  | under 205 KB |

## Where Cove stood (24 December 2026, before this plan)

Lab runs (Chromium, US East, warm CDN):

| Measure                          | Result                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Entry chunk on every page        | 809 KB raw / 250 KB gzip. 210 KB raw of it was the Supabase client, which production never configures. |
| Book page JavaScript             | About 384 KB gzip. JSZip (94 KB raw) and the account screens loaded with every book page.              |
| Click from a book card to a book | 0.7 to 1.0 s, waiting on an uncached server function.                                                  |
| Cached book page                 | Time to first byte 0.31 to 0.39 s, about 0.16 s of it the rights clock.                                |
| Uncached render                  | Book 0.46 to 0.79 s warm, 1.6 s cold. Author page up to 4.3 s cold.                                    |
| Lists such as Bestsellers        | Rendered in the browser only: mobile LCP 2.2 s and CLS 0.34.                                           |
| Rights clock                     | Moved 0 times in 10 minutes. Cached pages were expired by TTL, not by rights changes.                  |
| Anonymous visitors               | No cookies, so every signed-out request can use the edge cache.                                        |

## What storefronts do, and what Cove does

| Practice                                       | Cove                                                                                                                                                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Serve catalogue HTML from the edge             | Book and category pages under the rights clock (done earlier). Author pages added here.                                                                                                                 |
| Serve the data behind navigation from the edge | Done here: book presentation, author presentation, storefront page and context, taxonomy and catalogue queries, all under the same clock.                                                               |
| Stale-while-revalidate                         | Done here. A clock-valid entry past its soft TTL is served at once and refreshed in the background, at most once per isolate. The rights clock is still checked for every request (see "Rights clock"). |
| Stream misses                                  | Done here. The visitor's copy streams while the cache copy is read alongside, instead of the whole page being buffered first.                                                                           |
| Preload on intent                              | Done here. Hovering or touching a book card loads its route code and public data (50 ms delay). Preloads unused after 60 s are dropped.                                                                 |
| Skip the server for client navigation          | Done here. Book, author and category loaders fetch cookie-free public JSON from the edge in the browser and run the same transform the server runs.                                                     |
| Prerender likely next pages                    | Done here for the bookstore home, which uses plain links: Speculation Rules prefetch on hover and prerender on pointer down.                                                                            |
| Ship little JavaScript                         | Done here. Supabase, JSZip and EPUB tools, the account screens, audio and zod all load on demand. Entry chunk 250 to 190 KB gzip.                                                                       |
| Guard it in CI                                 | Done here. `scripts/check-bundle-budget.mjs` fails the frontend build over budget, or when an optional library is loaded statically again.                                                              |
| Measure every render                           | Done here. Every server-rendered page reports `cove_entry`, `cove_render` and `cove_total` server timings, alongside the edge's `cove_edge_page_*` and `cove_clock_*`.                                  |

## Phase 2 (done, 25 December 2026)

1. **Lists and searches rendered on the server.** Bestsellers, Deals, New
   releases, Coming soon, Top rated, Trending, Most read, Most wishlisted, New
   and noteworthy and `/search?q=` render their first shelf on the server and
   are edge cached (soft TTL 300 s). `src/features/fore/catalog-first-page.ts`
   builds the catalogue query for both the server and the page, and the page
   uses the server's shelf only when the two queries match exactly, so a
   mismatch costs speed, never correctness. Searches are cached by the term
   alone; any other filter is served live.
2. **The bookstore home under the rights clock.** Signed-out visitors get the
   owner-rendered home from the edge cache, keyed by the whole
   `Accept-Language` header (the home is rendered for all of it), soft TTL
   120 s. Only a complete home (canonical link, at least one book, the closing
   script) is stored.
3. **The cache survives releases.** The build is no longer part of the cache
   key. A page stored by an earlier release is served once more and refreshed
   by the new release behind the visitor. That is safe because
   `scripts/carry-previous-assets.mjs` keeps each release's hashed scripts and
   styles deployed for 7 days after it is replaced (about 3 MB a release),
   using a manifest the edge serves uncached at `/__cove/asset-manifest`. This
   also stops open tabs from breaking on a release. The first release with
   this change starts the chain, so it carries nothing.
4. **Uncached renders: measured before changing anything.** The 8.4 MB server
   bundle is not what makes them slow. A book page render loads 65 modules
   (2.0 MB), which evaluate in about 80 ms; the rest is the account and
   publishing API, which page renders reach only over the network. With a warm
   Worker, rendering takes 35-95 ms. In production an uncached book took
   0.33-0.74 s to render, mostly its one data read (about 300 ms) and isolate
   warm-up, plus the rights-clock read (about 160 ms, now gone, see 6). So the
   work went into avoiding uncached renders (items 2, 3 and 6). The bundle
   budget now also fails the build if a page render statically loads more
   than 2.4 MB, or any `*.server` module, Supabase, JSZip, epub.js or xmldom.
   Minifying was not changed: it would save tens of milliseconds on a cold
   isolate and still needs cold deploy tests.
5. **Real-user monitoring.** See "Real-user monitoring" below.
6. **The rights-clock read is off the request path** (approved by Cove's
   owner). See "Rights clock" below.

## Rights clock

Each isolate remembers each territory's clock, and so does each colo (in its
cache). A reading under 5 s old is used as it is. From 5 s to 60 s it is used
and refreshed in the background, once per isolate and territory. Past 60 s the
request waits for a new reading. So a rights change reaches cached pages
within about 5 s under steady traffic and within 60 s at worst. A page is
still stored only under a clock read after it rendered, so a page rendered
across a rights change is never stored. Server timing shows the reading's age
as `cove_clock_age`.

## Real-user monitoring

The edge appends a small inline script (under 2 KB) to every HTML page,
cached or not. When the page is hidden it sends one beacon to
`/__cove/vitals` with:

- the page type, named by the edge, not read from the address;
- the navigation type, including `prerender`, whose timings start when the
  visitor opened the page;
- the connection class and a phone or desktop width class;
- LCP, CLS, INP (the slowest interaction), FCP and TTFB.

Nothing identifies a visitor: no cookie, storage, address, user agent or IP.
Browsers sending Global Privacy Control or Do Not Track send nothing. The edge
validates the beacon, rate-limits by IP without keeping it, adds the country
and release, and writes one Analytics Engine point (`cove_web_vitals`).
`scripts/performance/web-vitals-report.mjs` prints p75 per page type and width
class. Whether the privacy policy should mention this is for Cove's owner to
decide.

## Phase 3 (done)

- **Smaller shared JavaScript.** The toast library, the signed-in account menu
  and the phone navigation drawer load when first needed. The toast library
  also loads once the page is idle; toasts shown earlier wait for it. The entry
  chunk dropped from 604 KB to 440 KB (raw), 140 KB gzip, and `tailwind-merge`
  left it too. `check-bundle-budget.mjs` keeps sonner out of the entry chunk
  and has tighter budgets.
- **Book cover first.** The book page's head preloads its cover with
  `imagesrcset`, so the cover starts downloading before the JavaScript runs.
  Its `sizes` now matches the rendered width (170 px on phones, 230 px
  otherwise; `BOOK_COVER_SIZES`), so phones no longer fetch a cover wider than
  they show.

- **Back and forward cache.** The signed-out home now sends
  `private, no-cache` instead of `no-store` (`restorableHome` in
  `native-app-ingress.ts`). No shared cache may store it and the browser
  revalidates it on every load, but Back restores it instantly from the
  back-forward cache. Signed-in requests, responses that set a cookie and
  failures keep `no-store`. The production performance check accepts either.

## Phase 4

- **AVIF covers.** The cover pipeline now publishes every cover in both WebP
  and AVIF (quality 60: the same quality as the WebP files by PSNR, about 12%
  smaller). The 480 px WebP file stays the marker and records the formats.
  Covers published before AVIF are planned again. For those, the worker writes
  only the AVIF files and rewrites the marker with its own bytes, so no WebP
  file changes and only AVIF URLs are purged. Withdrawals, sweeps and revokes
  remove both formats. `coverage` reports how many published covers have all
  six files; the site starts asking for AVIF (`<picture>`) once it reports none
  missing.
- **Uncached pages use the edge's data, under the app's own clock.** For a
  book or author page it is about to render, the edge looks up the page's
  public JSON in its cache (never fetching it) and hands it to the full app in
  one header (`x-cove-edge-data`), stamped with the territory and the clock it
  was stored under. The full app reads that territory's rights clock itself,
  reusing a reading for at most 5 s, and uses the entry only if the clocks
  match. Otherwise it reads from the owner as before, so an entry from an
  earlier clock can never be used. The edge strips the header from every
  incoming request, and the full app is reachable only through the edge.
  `scripts/test-edge-data.mjs` covers both sides.

## Next

1. **Warm after clock moves.** Wait for a few weeks of real-user data to pick
   the pages. The warmer must also render outside the request that triggered
   it.

## Invariants

- No cached entry is served unless the visitor's territory rights clock, as
  read at most 60 s earlier, is the one it was stored under (see "Rights
  clock").
- Only signed-out, cookie-free requests are cached. Anything personal
  (accounts, libraries, `visitor` parameters, unknown catalogue parameters) is
  served live.
- An entry is stored only if it rendered completely and the clock did not move
  while it rendered.
- The full app uses data handed over by the edge only under a rights clock it
  read itself, at most 5 s earlier, equal to the one the data was stored under.
