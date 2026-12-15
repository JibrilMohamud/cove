import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";

const keys = (x, names) =>
  x &&
  typeof x === "object" &&
  !Array.isArray(x) &&
  Object.keys(x).sort().join(",") === [...names].sort().join(",");
const text = (x, max) =>
  typeof x === "string" &&
  x.trim() === x &&
  x.length > 0 &&
  x.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(x);
const hash = (x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
const ref = (x) => typeof x === "string" && /^prd_[a-zA-Z0-9_]{1,150}$/.test(x);

export function validatePublication(manifest) {
  assert.ok(keys(manifest, ["schema", "markets"]), "invalid publication envelope");
  assert.equal(manifest.schema, "cove.independent-bibliography.v1");
  assert.ok(Array.isArray(manifest.markets) && manifest.markets.length <= 2);
  const seen = new Set();
  for (const market of manifest.markets) {
    assert.ok(keys(market, ["country", "locale", "approval", "evidenceSha256", "records"]));
    assert.ok(["US", "AU"].includes(market.country) && !seen.has(market.country));
    seen.add(market.country);
    assert.equal(market.locale, market.country === "US" ? "en-US" : "en-AU");
    assert.ok(text(market.approval, 150) && hash(market.evidenceSha256));
    assert.ok(
      Array.isArray(market.records) && market.records.length === 24,
      "Do not replace the customer shelf with an empty or reduced fixture",
    );
    const ids = new Set();
    for (const row of market.records) {
      assert.ok(
        keys(row, [
          "product",
          "title",
          "authors",
          "language",
          "sourceEvidence",
          "publicationClass",
        ]),
      );
      assert.ok(ref(row.product) && !ids.has(row.product));
      ids.add(row.product);
      assert.ok(text(row.title, 350));
      assert.ok(
        Array.isArray(row.authors) &&
          row.authors.length <= 8 &&
          row.authors.every((a) => text(a, 180)),
      );
      assert.ok(typeof row.language === "string" && /^[a-z]{2,3}$/.test(row.language));
      assert.ok(hash(row.sourceEvidence));
      // A distribution grant alone is NOT approval to keep bibliographic
      // metadata visible after a suppression. Only separately reviewed
      // independent publication records can appear without a fresh owner read.
      assert.equal(row.publicationClass, "independent-bibliography-no-runtime-suppression");
    }
  }
  return manifest;
}

export function bibliographyBootstrap(market) {
  const country = market.country,
    currency = country === "US" ? "USD" : "AUD";
  return {
    context: {
      storefrontCountry: country,
      rightsCountry: country,
      networkCountry: country,
      locale: market.locale,
      language: "en",
      currency,
      direction: "ltr",
      taxInclusive: false,
      recommendationRegion: country,
      merchandisingRegion: country,
      checkoutEnabled: false,
      source: { country: "network", locale: "publication", currency: "publication" },
      paymentMethods: [],
      messages: {},
      uiMessages: {},
      availableMarkets: [
        {
          countryCode: country,
          displayName: country === "US" ? "United States" : "Australia",
          defaultCurrency: currency,
          locales: [market.locale],
        },
      ],
    },
    page: {
      path: "/",
      pageType: "home",
      title: "Bookstore",
      heading: "Bookstore",
      description:
        "Explore this independent bibliography. Check each book for current reading and purchase availability.",
      canonical: "/",
      query: {},
    },
    catalog: {
      results: market.records.map((r) => ({
        id: r.product,
        productId: r.product,
        publicProductId: r.product,
        title: r.title,
        authors: r.authors.map((name) => ({ name })),
        languages: [r.language],
        subjects: [],
        bookshelves: [],
        formats: {},
        download_count: 0,
        downloadable: false,
      })),
      count: market.records.length,
      countPending: true,
      next: null,
      preview: true,
    },
    catalogQuery: new URLSearchParams({
      search: "",
      sort: "popular",
      page: "1",
      currency,
    }).toString(),
    at: 0,
  };
}

export async function buildBibliographyPages(manifest) {
  validatePublication(manifest);
  if (!manifest.markets.length) return {};
  const result = await build({
    entryPoints: ["src/storefront-strangler/render.ts"],
    bundle: true,
    write: false,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  const renderer = await import(
    "data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64")
  );
  return Object.fromEntries(
    manifest.markets.map((market) => {
      const publication = createHash("sha256").update(JSON.stringify(market)).digest("hex");
      const html = renderer.renderStranglerStorefront(
        bibliographyBootstrap(market),
        "https://www.covereads.com",
        true,
        true,
      );
      assert.ok(Buffer.byteLength(html) <= 1_048_576);
      assert.equal((html.match(/class="book-card"/g) || []).length, 24);
      assert.ok(!html.includes('data-thin-save-id="'));
      return [
        market.country,
        { country: market.country, locale: market.locale, publication, html },
      ];
    }),
  );
}

export async function loadBibliographyPages(
  path = "docs/architecture/edge-bibliography-publication.json",
) {
  const manifest = validatePublication(JSON.parse(await readFile(path, "utf8")));
  for (const market of manifest.markets) {
    // A reviewed source manifest must be backed by the exact owner publication
    // evidence, not a syntactically plausible hash copied from a grant.
    const bytes = await readFile(
      "docs/architecture/edge-bibliography-approvals/" + market.evidenceSha256 + ".json",
    );
    assert.equal(createHash("sha256").update(bytes).digest("hex"), market.evidenceSha256);
    const approval = JSON.parse(bytes);
    assert.deepEqual(
      approval,
      {
        schema: "cove.independent-bibliography-approval.v1",
        approval: market.approval,
        country: market.country,
        locale: market.locale,
        decision: "approved-independent-bibliography-no-runtime-suppression",
        records: market.records.map((r) => ({
          product: r.product,
          sourceEvidence: r.sourceEvidence,
          recordSha256: createHash("sha256").update(JSON.stringify(r)).digest("hex"),
        })),
      },
      "publication approval does not match the exact reviewed records",
    );
  }
  return buildBibliographyPages(manifest);
}
