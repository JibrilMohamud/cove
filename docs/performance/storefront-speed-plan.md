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

| Practice                                       | Cove                                                                                                                                                                                               |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Serve catalogue HTML from the edge             | Book and category pages under the rights clock (done earlier). Author pages added here.                                                                                                            |
| Serve the data behind navigation from the edge | Done here: book presentation, author presentation, storefront page and context, taxonomy and catalogue queries, all under the same clock.                                                          |
| Stale-while-revalidate                         | Done here. A clock-valid entry past its soft TTL is served at once and refreshed in the background, at most once per isolate. Rights cannot go stale: the clock is still checked on every request. |
| Stream misses                                  | Done here. The visitor's copy streams while the cache copy is read alongside, instead of the whole page being buffered first.                                                                      |
| Preload on intent                              | Done here. Hovering or touching a book card loads its route code and public data (50 ms delay). Preloads unused after 60 s are dropped.                                                            |
| Skip the server for client navigation          | Done here. Book, author and category loaders fetch cookie-free public JSON from the edge in the browser and run the same transform the server runs.                                                |
| Prerender likely next pages                    | Done here for the bookstore home, which uses plain links: Speculation Rules prefetch on hover and prerender on pointer down.                                                                       |
| Ship little JavaScript                         | Done here. Supabase, JSZip and EPUB tools, the account screens, audio and zod all load on demand. Entry chunk 250 to 190 KB gzip.                                                                  |
| Guard it in CI                                 | Done here. `scripts/check-bundle-budget.mjs` fails the frontend build over budget, or when an optional library is loaded statically again.                                                         |
| Measure every render                           | Done here. Every server-rendered page reports `cove_entry`, `cove_render` and `cove_total` server timings, alongside the edge's `cove_edge_page_*` and `cove_clock_*`.                             |

## Phase 2 (next, in order of value)

1. **Lists rendered on the server.** Bestsellers, New releases, Deals, Coming
   soon and Trending render their first shelf on the server, like categories,
   and are added to the edge cache. This fixes their 2.2 s LCP and 0.34 CLS.
2. **The bookstore home under the rights clock.** The owner renders it in
   0.2 to 0.3 s on every request today. Caching it like the other catalogue
   pages makes the most visited page an edge hit.
3. **Keep the cache across frontend releases.** Cache keys include the build,
   so every release starts the cache cold. Keeping the previous build's assets
   available for a day would let a release revalidate pages in the background
   instead of cold-missing them. After that, warm the top pages for the largest
   territories after each release.
4. **Faster uncached renders.** Shrink the full-app Worker (8.4 MB unminified):
   - Prove minified output under real cold deploys.
   - Keep EPUB and reader libraries out of the server render graph.
   - Split rarely used server routes.
5. **Real-user monitoring.** Send Core Web Vitals (LCP, INP, CLS, TTFB) with
   page type and country to an aggregate endpoint, and report p75 per page
   type. `/api/fore/events` answers 451 for anonymous visitors today, so it
   needs a public, privacy-safe vitals path.
6. **Smaller shared JavaScript.** Load the toast library, menus and dialogs
   when first used (about 40 KB gzip). Audit `tailwind-merge`.
7. **Images.** Serve AVIF where supported. Preload the book page's cover in
   the head with `imagesrcset`. Check `sizes` on every grid.
8. **Back and forward cache.** The home's `no-store` keeps it out of the
   browser's back-forward cache. Consider `private, no-cache`, which
   revalidates each time but still lets the browser restore the page on back.
9. **Push invalidation (a decision for Cove's owner).** Every cached request
   still costs one rights-clock read (about 150 ms, to one global object).
   Purging by territory when rights change would remove that read. A purge is
   not transactional, though, so a withdrawn title could be served briefly
   while the purge propagates. That is a legal trade-off, not an engineering
   one.

## Invariants

- No cached entry is served unless the visitor's territory rights clock is the
  one it was stored under. The clock is read on every request, including
  stale ones.
- Only signed-out, cookie-free requests are cached. Anything personal
  (accounts, libraries, `visitor` parameters, unknown catalogue parameters) is
  served live.
- An entry is stored only if it rendered completely and the clock did not move
  while it rendered.
