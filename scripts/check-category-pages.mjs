// Category pages: short addresses lead to the right category, empty
// categories are not offered once counts are known, and the sitemap lists
// only categories that have books.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { localBindings } from "./local-api.mjs";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "cove-category-pages-"));
try {
  fs.cpSync("drizzle", path.join(root, "drizzle"), { recursive: true });
  await build({
    entryPoints: [
      "src/features/fore/api.server.ts",
      "src/features/fore/seo.server.ts",
      "src/features/fore/category-address.ts",
    ],
    bundle: true,
    platform: "node",
    format: "esm",
    outdir: root,
    outExtension: { ".js": ".mjs" },
    logLevel: "silent",
  });
  const api = await import(path.join(root, "api.server.mjs"));
  const seo = await import(path.join(root, "seo.server.mjs"));
  const address = await import(path.join(root, "category-address.mjs"));
  const env = localBindings(root);
  const db = env.DB;
  // Seeds the local catalog and the default category tree.
  assert.equal(
    (await api.handleCoveApi(new Request("https://cove.test/api/fore/catalog"), env)).status,
    200,
  );

  // --- Short names resolve against the real category tree the site serves.
  const treeResponse = await api.handleCoveApi(
    new Request("https://cove.test/api/fore/taxonomy"),
    env,
  );
  assert.equal(treeResponse.status, 200);
  const tree = await treeResponse.json();
  assert.ok(Array.isArray(tree.nodes) && tree.nodes.length, "the category tree is served");
  const forName = (name) => address.categoryPathForName(tree.nodes, name);
  assert.equal(forName("classics"), "fiction/classics", "Classics is the featured fiction one");
  assert.equal(forName("mystery-thriller"), "fiction/mystery-thriller");
  assert.equal(forName("science-fiction"), "fiction/science-fiction");
  assert.equal(forName("history"), "nonfiction/history");
  assert.equal(forName("fiction"), "fiction", "a top-level name stays top-level");
  assert.equal(forName("fantasy"), "fiction/fantasy", "shallowest first, not YA Fantasy");
  assert.equal(forName("no-such-category"), null);
  assert.equal(forName("fiction/classics"), null, "only single names are short addresses");
  assert.equal(forName("../admin"), null);
  // Every name the site's own links use resolves.
  for (const name of ["classics", "adventure", "romance", "young-adult", "children"])
    assert.ok(forName(name), name + " resolves");
  // Every short name that resolves has a real page at its full address.
  for (const node of address.flattenCategories(tree.nodes)) {
    const full = forName(node.slug);
    const page = await api.handleCoveApi(
      new Request(
        "https://cove.test/api/fore/storefront/page?path=" + encodeURIComponent("/ebooks/" + full),
      ),
      env,
    );
    assert.equal(page.status, 200, "/ebooks/" + full + " is a page");
  }

  // --- Empty categories: hidden only once counts are known.
  const sample = [
    { path: "fiction", count: 10, children: [{ path: "fiction/literary-fiction", count: 0 }] },
    { path: "children", count: 0 },
  ];
  assert.deepEqual([...address.emptyCategoryPaths(sample, false)].sort(), [
    "children",
    "fiction/literary-fiction",
  ]);
  assert.equal(address.emptyCategoryPaths(sample, true).size, 0, "nothing hidden while pending");
  assert.equal(address.emptyCategoryPaths(undefined, false).size, 0);

  // --- The sitemap lists categories with books only.
  const at = new Date().toISOString();
  const nodeId = async (p) =>
    (await db.prepare("SELECT id FROM storefront_taxonomy_nodes WHERE path=?").bind(p).first()).id;
  const edition = await db.prepare("SELECT id FROM editions LIMIT 1").first();
  assert.ok(edition, "the local catalog has an edition");
  await db
    .prepare(
      "INSERT OR IGNORE INTO edition_taxonomy_nodes(edition_id,taxonomy_node_id,source,confidence,is_primary,created_at) VALUES(?,?,?,?,?,?)",
    )
    .bind(edition.id, await nodeId("fiction/classics"), "test", 1, 0, at)
    .run();
  const literary = await nodeId("fiction/literary-fiction");
  await db
    .prepare("DELETE FROM edition_taxonomy_nodes WHERE taxonomy_node_id=?")
    .bind(literary)
    .run();
  const sitemap = async () => {
    const res = await seo.handleSeoDocumentRequest(
      new Request("https://cove.test/sitemaps/categories/1.xml"),
      db,
    );
    assert.ok(res, "categories sitemap is served");
    return res.text();
  };
  const xml = await sitemap();
  assert.ok(xml.includes("/ebooks/fiction/classics"), "stocked categories are listed");
  assert.ok(!xml.includes("/ebooks/fiction/literary-fiction"), "empty categories are not");
  await db
    .prepare(
      "INSERT OR IGNORE INTO edition_taxonomy_nodes(edition_id,taxonomy_node_id,source,confidence,is_primary,created_at) VALUES(?,?,?,?,?,?)",
    )
    .bind(edition.id, literary, "test", 1, 0, at)
    .run();
  assert.ok((await sitemap()).includes("/ebooks/fiction/literary-fiction"), "listed once stocked");

  // --- Book sitemap pages are row-number ranges: together they list every
  // eligible book exactly once, and the index never counts the catalog.
  {
    const books = await db
      .prepare(
        "SELECT p.public_id ref FROM products p JOIN editions e ON e.id=p.edition_id WHERE p.storefront_status='active' AND p.source_name<>'upload' AND e.release_status IN ('available','preorder') AND p.public_id IS NOT NULL",
      )
      .all();
    assert.ok(books.results.length > 0, "the local catalog has books");
    const index = await seo.handleSeoDocumentRequest(
      new Request("https://cove.test/sitemaps/books.xml"),
      db,
    );
    const pages = [
      ...(await index.text()).matchAll(/<loc>[^<]*\/sitemaps\/books\/(\d+)\.xml<\/loc>/g),
    ];
    assert.ok(pages.length >= 1);
    const listed = [];
    for (const [, n] of pages) {
      const res = await seo.handleSeoDocumentRequest(
        new Request(`https://cove.test/sitemaps/books/${n}.xml`),
        db,
      );
      assert.equal(res.status, 200);
      for (const [, ref] of (await res.text()).matchAll(/\/books\/([^<]+)<\/loc>/g))
        listed.push(decodeURIComponent(ref));
    }
    assert.deepEqual(
      [...listed].sort(),
      books.results.map((r) => String(r.ref)).sort(),
      "every eligible book, exactly once",
    );
    const beyond = await seo.handleSeoDocumentRequest(
      new Request(`https://cove.test/sitemaps/books/${pages.length + 1}.xml`),
      db,
    );
    assert.equal(beyond.status, 404, "no pages past the end");
    const full = await seo.handleSeoDocumentRequest(
      new Request("https://cove.test/sitemap.xml"),
      db,
    );
    assert.equal(full.status, 200);
    for (const kind of ["books", "works", "editions", "authors", "categories"])
      assert.match(await full.clone().text(), new RegExp(`/sitemaps/${kind}/1\\.xml`));
    const source = fs.readFileSync("src/features/fore/seo.server.ts", "utf8");
    assert.doesNotMatch(source, /COUNT\(DISTINCT/, "no catalog-wide distinct counts");
  }

  // --- The site's own category links use full addresses.
  const thin = fs.readFileSync("src/storefront-strangler/experience.ts", "utf8");
  assert.ok(!thin.includes("?taxonomy="), "no short-name filter links");
  for (const href of thin.match(/href="\/ebooks\/[^"]*"/g) || []) {
    const full = href.slice('href="/ebooks/'.length, -1);
    assert.ok(
      address.flattenCategories(tree.nodes).some((node) => node.path === full),
      href + " is a real category",
    );
  }

  console.log(
    "Category pages: short addresses, empty categories, stocked-only sitemap and full-address links passed.",
  );
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
