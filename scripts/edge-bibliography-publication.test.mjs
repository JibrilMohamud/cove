import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import {
  buildBibliographyPages,
  validatePublication,
  bibliographyBootstrap,
  loadBibliographyPages,
} from "./edge-bibliography-publication.mjs";

const digest = "b".repeat(64);
const market = (country = "US") => ({
  country,
  locale: country === "US" ? "en-US" : "en-AU",
  approval: "fixture-only",
  evidenceSha256: digest,
  records: Array.from({ length: 24 }, (_, i) => ({
    product: "prd_fixture_" + i,
    title: i === 0 ? "<script>alert(1)</script>" : "Book " + i,
    authors: ["Fixture Author"],
    language: "en",
    sourceEvidence: digest,
    publicationClass: "independent-bibliography-no-runtime-suppression",
  })),
});
const manifest = (...markets) => ({ schema: "cove.independent-bibliography.v1", markets });

test("unreviewed default is empty; offers and suppressible records are refused", async () => {
  assert.deepEqual(await loadBibliographyPages(), {});
  for (const update of [
    (r) => {
      r.offer = { type: "public-domain" };
    },
    (r) => {
      r.publicationClass = "distribution-grant";
    },
    (r) => {
      r.sourceEvidence = "missing";
    },
    (r) => {
      r.product = "../private";
    },
  ]) {
    const m = market();
    update(m.records[0]);
    assert.throws(() => validatePublication(manifest(m)));
  }
  const duplicate = market();
  duplicate.records[1].product = duplicate.records[0].product;
  assert.throws(() => validatePublication(manifest(duplicate)));
  const incomplete = market();
  incomplete.records.pop();
  assert.throws(() => validatePublication(manifest(incomplete)));
  assert.throws(() => validatePublication(manifest(market(), market())));
  const dto = bibliographyBootstrap(market());
  assert.equal(dto.context.checkoutEnabled, false);
  assert.ok(
    dto.catalog.results.every(
      (b) =>
        !b.offer && !b.readingAvailability && !b.downloadable && !Object.keys(b.formats).length,
    ),
  );
});

test("actual renderer emits 24 escaped, non-authorizing cards", async () => {
  const pages = await buildBibliographyPages(manifest(market(), market("AU")));
  const html = pages.US.html;
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(html, /Books available to read|data-thin-save-id="|>Free <small>/);
  assert.match(html, /Check current availability/);
  assert.match(html, /Browse the current bookstore and availability/);
  assert.match(html, /id="thin-filter-toggle"/);
  assert.equal((html.match(/class="book-card"/g) || []).length, 24);
  assert.notEqual(pages.US.publication, pages.AU.publication);
});

test("complete ingress reaches local publication without any service, database or asset invocation", async () => {
  const pages = await buildBibliographyPages(manifest(market(), market("AU")));
  const bundle = await build({
    entryPoints: ["src/lib/native-app-ingress.ts"],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    plugins: [
      {
        name: "fixture-pages",
        setup(b) {
          b.onResolve({ filter: /^\.\/edge-bibliography-data$/ }, () => ({
            path: "fixture",
            namespace: "fixture",
          }));
          b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
            contents: "export const edgeBibliographyPages=" + JSON.stringify(pages),
          }));
        },
      },
    ],
  });
  const { nativeAppIngress } = await import(
    "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
  );
  let calls = 0,
    fallback = 0,
    admitted = 0;
  const never = {
    async fetch() {
      calls++;
      throw Error("remote call");
    },
  };
  const env = {
    COVE_NATIVE_FRONTEND: "1",
    FORE_ENVIRONMENT: "production",
    FORE_PUBLIC_URL: "https://www.covereads.com",
    COVE_EDGE_BIBLIOGRAPHY_ENABLED: "1",
    COVE_FRONTEND_OWNER: never,
    COVE_FIRST_PAINT_OWNER: never,
    ASSETS: never,
    COVE_STOREFRONT_READ_LIMITER: {
      async limit() {
        admitted++;
        return { success: true };
      },
    },
  };
  const request = (country, headers = {}, path = "/") => {
    const r = new Request("https://www.covereads.com" + path, {
      headers: { "cf-connecting-ip": "192.0.2.1", ...headers },
    });
    Object.defineProperty(r, "cf", { value: { country } });
    return r;
  };
  const fallbackResponse = async () => {
    fallback++;
    return new Response("live fallback");
  };
  for (const country of ["US", "AU"]) {
    const response = await nativeAppIngress(
      request(country, { "accept-language": country === "US" ? "en-US" : "en-AU" }),
      env,
      fallbackResponse,
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-cove-edge-publication"), pages[country].publication);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.match(response.headers.get("server-timing"), /cove_edge_bibliography/);
    assert.doesNotMatch(
      response.headers.get("server-timing"),
      /cove_owner_primary|cove_ssr_local_rights/,
    );
    assert.equal(await response.text(), pages[country].html);
  }
  assert.equal(calls, 0);
  assert.equal(fallback, 0);
  assert.equal(admitted, 2);
  for (const r of [
    request("US", { cookie: "session=1" }),
    request("US", { authorization: "Bearer fixture" }),
    request("US", { "accept-language": "fr-FR" }),
    request("GB"),
    request("US", {}, "/?storefront=full"),
  ]) {
    assert.equal(await (await nativeAppIngress(r, env, fallbackResponse)).text(), "live fallback");
  }
  assert.equal(calls, 0);
  assert.equal(admitted, 2);
  const denied = await nativeAppIngress(
    request("US"),
    {
      ...env,
      COVE_STOREFRONT_READ_LIMITER: {
        async limit() {
          return { success: false };
        },
      },
    },
    fallbackResponse,
  );
  assert.equal(denied.status, 429);
  assert.equal(calls, 0);
});
