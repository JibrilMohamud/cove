import assert from "node:assert/strict";

// The legacy Vercel deployment (cove-puce-theta.vercel.app) was retired and now
// answers DEPLOYMENT_NOT_FOUND. Production is the Cloudflare storefront: it is
// the only live catalog a staged edition can remain available in, and the only
// live rendering of the currently approved storefront design.
export const LIVE_ORIGIN = "https://www.covereads.com";

// Storefront cards link a public product (/books/<id>) or, for older catalog
// rows without one, an edition (/edition/<id>). Collect both, deduplicated, as
// same-origin paths so live and staged shelves compare by identity.
export async function catalogLinks(page) {
  return page
    .locator("article.book-card a[href^='/books/'], article.book-card a[href^='/edition/']")
    .evaluateAll((els) => [
      ...new Set(els.map((el) => new URL(el.getAttribute("href"), location.origin).pathname)),
    ]);
}

/** Copies the staged shelf markup into the live page so the screenshot compares
 * the application shell, CSS and card rendering with identical book content.
 * The live shelf is a moving production ranking; the snapshot is frozen. Book
 * identity, rights, covers and availability are asserted separately. */
export async function alignLiveShelf(live, candidate) {
  const markup = await candidate.locator(".book-grid").evaluate((grid) => grid.innerHTML);
  return live.locator(".book-grid").evaluate((grid, html) => {
    const products = (root) =>
      [...root.querySelectorAll("article.book-card")].map((card) => card.dataset.product || "");
    const before = products(grid).join("\n");
    grid.innerHTML = html;
    for (const img of grid.querySelectorAll("img")) img.loading = "eager";
    return { identicalShelf: before === products(grid).join("\n"), cards: products(grid).length };
  }, markup);
}

/** Each staged card must be an edition the live catalog still serves to this
 * runner's territory. 451 means withdrawn or not cleared here. */
export async function requireLiveAvailability(paths, fetcher = fetch) {
  const results = [];
  for (const path of paths) {
    const match = /^\/(books|edition)\/([^/?#]+)$/.exec(path);
    assert.ok(match, "Unexpected staged catalog link " + path);
    const id = decodeURIComponent(match[2]);
    const response = await fetcher(LIVE_ORIGIN + "/api/fore/books/" + encodeURIComponent(id), {
      headers: { accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    let body = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    const available =
      response.status === 200 &&
      !!body &&
      [
        body.id,
        body.publicProductId,
        body.productId,
        body.publicEditionId,
        body.editionId,
      ].includes(id);
    results.push({ path, status: response.status, available });
  }
  return {
    checked: results.length,
    available: results.filter((x) => x.available).length,
    unavailable: results.filter((x) => !x.available),
  };
}
