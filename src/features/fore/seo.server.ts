type Statement = {
  bind(...v: unknown[]): Statement;
  first<T = any>(): Promise<T | null>;
  all<T = any>(): Promise<{ results: T[] }>;
};
export type SeoDB = { prepare(sql: string): Statement };
const PAGE_SIZE = 20000;
/**
 * Works and authors check every row for a book on sale (three to four row
 * reads each), so their pages are half as long: each request does half the
 * database work. Books and editions are cheap per row.
 */
const PAGE_SIZES = {
  books: PAGE_SIZE,
  editions: PAGE_SIZE,
  works: 10000,
  authors: 10000,
  categories: PAGE_SIZE,
} as const;
const esc = (v: unknown) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
const xml = (body: string) =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?>\n${body}`, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      // Crawler documents are the same for everyone: cache them at the edge.
      "cache-control": "public, max-age=3600, s-maxage=21600, stale-while-revalidate=3600",
    },
  });
const text = (body: string) =>
  new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=900",
    },
  });
function originOf(request: Request, publicUrl?: string) {
  try {
    return new URL(publicUrl || request.url).origin;
  } catch {
    return new URL(request.url).origin;
  }
}
function sitemapIndex(origin: string, urls: string[]) {
  return xml(
    `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((loc) => `<sitemap><loc>${esc(origin + loc)}</loc></sitemap>`).join("")}</sitemapindex>`,
  );
}
/** Which table and row range each sitemap kind walks. */
const PAGED_TABLE = {
  books: "products",
  works: "works",
  editions: "editions",
  authors: "contributors",
} as const;
type Kind = "books" | "authors" | "categories" | "works" | "editions";
/**
 * Sitemap pages are fixed row-number ranges ((n-1)*size, n*size]
 * of one table, so a page reads only its own rows and a book keeps its page.
 * The page count comes from the table's largest row number (an index
 * lookup), never from a count over the catalog. Gaps leave a page short,
 * which sitemaps allow. Categories are few and counted directly.
 */
async function pageCount(db: SeoDB, kind: Kind) {
  if (kind === "categories") {
    const n = Number(
      (
        await db
          .prepare(
            `SELECT COUNT(*) n FROM storefront_taxonomy_nodes n JOIN storefront_taxonomies t ON t.id=n.taxonomy_id WHERE t.is_default=1 AND t.status='active' AND n.visible=1 AND EXISTS(SELECT 1 FROM edition_taxonomy_nodes et WHERE et.taxonomy_node_id=n.id)`,
          )
          .first<any>()
      )?.n || 0,
    );
    return Math.max(1, Math.ceil(n / PAGE_SIZES.categories));
  }
  const last = Number(
    (await db.prepare(`SELECT MAX(rowid) n FROM ${PAGED_TABLE[kind]}`).first<any>())?.n || 0,
  );
  return Math.max(1, Math.ceil(last / PAGE_SIZES[kind]));
}
async function typeIndex(request: Request, db: SeoDB, kind: Kind, publicUrl?: string) {
  const origin = originOf(request, publicUrl),
    pages = await pageCount(db, kind);
  return sitemapIndex(
    origin,
    Array.from({ length: pages }, (_, i) => `/sitemaps/${kind}/${i + 1}.xml`),
  );
}
async function page(request: Request, db: SeoDB, kind: Kind, pageNo: number, publicUrl?: string) {
  const origin = originOf(request, publicUrl);
  // Bot probes like /sitemaps/books/99999.xml stop at the cheap page count.
  const totalPages = await pageCount(db, kind);
  if (!Number.isSafeInteger(pageNo) || pageNo < 1 || pageNo > totalPages)
    return new Response("Sitemap page not found", {
      status: 404,
      headers: { "cache-control": "public, max-age=900" },
    });
  const size = PAGE_SIZES[kind],
    from = (pageNo - 1) * size,
    to = pageNo * size;
  let rows: any[] = [];
  if (kind === "books")
    rows = (
      await db
        .prepare(
          `SELECT p.public_id ref,MAX(p.updated_at,e.updated_at) updated_at FROM products p JOIN editions e ON e.id=p.edition_id WHERE p.rowid>? AND p.rowid<=? AND p.storefront_status='active' AND p.source_name<>'upload' AND e.release_status IN ('available','preorder') AND p.public_id IS NOT NULL ORDER BY p.rowid`,
        )
        .bind(from, to)
        .all<any>()
    ).results.map((r) => ({
      loc: `/books/${encodeURIComponent(String(r.ref))}`,
      lastmod: r.updated_at,
    }));
  else if (kind === "works")
    rows = (
      await db
        .prepare(
          `SELECT w.public_id ref,w.updated_at FROM works w WHERE w.rowid>? AND w.rowid<=? AND w.canonical_status<>'redirected' AND w.public_id IS NOT NULL AND EXISTS(SELECT 1 FROM editions e JOIN products p ON p.edition_id=e.id WHERE e.work_id=w.id AND p.storefront_status='active' AND p.source_name<>'upload') ORDER BY w.rowid`,
        )
        .bind(from, to)
        .all<any>()
    ).results.map((r) => ({
      loc: `/work/${encodeURIComponent(String(r.ref))}`,
      lastmod: r.updated_at,
    }));
  else if (kind === "editions")
    rows = (
      await db
        .prepare(
          `SELECT e.public_id ref,MAX(e.updated_at,COALESCE((SELECT MAX(p.updated_at) FROM products p WHERE p.edition_id=e.id AND p.storefront_status='active' AND p.source_name<>'upload'),'')) updated_at FROM editions e WHERE e.rowid>? AND e.rowid<=? AND e.release_status IN ('available','preorder') AND e.public_id IS NOT NULL AND EXISTS(SELECT 1 FROM products p WHERE p.edition_id=e.id AND p.storefront_status='active' AND p.source_name<>'upload') ORDER BY e.rowid`,
        )
        .bind(from, to)
        .all<any>()
    ).results.map((r) => ({
      loc: `/edition/${encodeURIComponent(String(r.ref))}`,
      lastmod: r.updated_at,
    }));
  else if (kind === "authors")
    rows = (
      await db
        .prepare(
          `SELECT c.id,c.slug,COALESCE(ap.updated_at,c.updated_at) updated_at FROM contributors c LEFT JOIN author_profiles ap ON ap.contributor_id=c.id WHERE c.rowid>? AND c.rowid<=? AND EXISTS(SELECT 1 FROM edition_contributors ec JOIN editions e ON e.id=ec.edition_id JOIN products p ON p.edition_id=e.id WHERE ec.contributor_id=c.id AND ec.role='author' AND p.storefront_status='active' AND p.source_name<>'upload' AND e.release_status IN ('available','preorder')) ORDER BY c.rowid`,
        )
        .bind(from, to)
        .all<any>()
    ).results.map((r) => ({
      loc: `/author/${encodeURIComponent(String(r.slug || r.id))}`,
      lastmod: r.updated_at,
    }));
  else
    rows = (
      await db
        .prepare(
          `SELECT n.path,n.updated_at FROM storefront_taxonomy_nodes n JOIN storefront_taxonomies t ON t.id=n.taxonomy_id WHERE t.is_default=1 AND t.status='active' AND n.visible=1 AND EXISTS(SELECT 1 FROM edition_taxonomy_nodes et WHERE et.taxonomy_node_id=n.id) ORDER BY n.path LIMIT ? OFFSET ?`,
        )
        .bind(size, from)
        .all<any>()
    ).results.map((r) => ({
      loc: `/ebooks/${String(r.path).split("/").map(encodeURIComponent).join("/")}`,
      lastmod: r.updated_at,
    }));
  return xml(
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${rows.map((r) => `<url><loc>${esc(origin + r.loc)}</loc>${r.lastmod ? `<lastmod>${esc(String(r.lastmod).slice(0, 10))}</lastmod>` : ""}</url>`).join("")}</urlset>`,
  );
}
/**
 * Sitemaps built from the catalog are kept in the edge cache (where the
 * runtime has one) for their s-maxage, so crawlers re-reading them do not
 * re-read the catalog. A failed or missing build is never cached.
 */
async function edgeCached(request: Request, build: () => Promise<Response>) {
  const store = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  if (!store || request.method !== "GET") return build();
  const key = new Request(new URL(request.url).toString(), { method: "GET" });
  try {
    const hit = await store.match(key);
    if (hit) return hit;
  } catch {
    // The cache is an optimisation only.
  }
  const response = await build();
  if (response.status === 200)
    try {
      await store.put(key, response.clone());
    } catch {
      // Serve the fresh document even if it could not be cached.
    }
  return response;
}

export async function handleSeoDocumentRequest(
  request: Request,
  db: SeoDB,
  publicUrl?: string,
): Promise<Response | null> {
  const url = new URL(request.url),
    path = url.pathname,
    origin = originOf(request, publicUrl);
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  if (path === "/robots.txt")
    return text(
      [
        "User-agent: *",
        "Allow: /",
        "Disallow: /api/",
        "Disallow: /checkout",
        "Disallow: /cart",
        "Disallow: /orders",
        "Disallow: /publishing",
        "Disallow: /staff",
        "Disallow: /account",
        "Disallow: /profile",
        "Disallow: /library",
        "Disallow: /downloads",
        "Disallow: /highlights",
        "Disallow: /definitions",
        "Disallow: /stats",
        "Disallow: /read/",
        "Disallow: /listen/",
        "Disallow: /wishlist",
        "Disallow: /shelf",
        "Disallow: /shelves",
        `Sitemap: ${origin}/sitemap.xml`,
        "",
      ].join("\n"),
    );
  if (path === "/sitemap.xml") {
    const kinds = ["books", "works", "editions", "authors", "categories"] as const,
      urls = ["/sitemaps/pages.xml"];
    return edgeCached(request, async () => {
      const counts = await Promise.all(kinds.map((kind) => pageCount(db, kind)));
      kinds.forEach((kind, k) => {
        for (let i = 1; i <= counts[k]; i++) urls.push(`/sitemaps/${kind}/${i}.xml`);
      });
      return sitemapIndex(origin, urls);
    });
  }
  if (path === "/sitemaps/pages.xml") {
    const publicPages = [
      "/",
      "/audiobooks",
      "/new-releases",
      "/preorders",
      "/deals",
      "/bestsellers",
      "/trending",
      "/most-read",
      "/most-wishlisted",
      "/new-and-noteworthy",
      "/top-rated",
      "/publishing-policy",
      "/copyright",
    ];
    return xml(
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${publicPages.map((loc) => `<url><loc>${esc(origin + loc)}</loc></url>`).join("")}</urlset>`,
    );
  }
  const index = path.match(/^\/sitemaps\/(books|works|editions|authors|categories)\.xml$/);
  if (index) return edgeCached(request, () => typeIndex(request, db, index[1] as Kind, publicUrl));
  const match = path.match(/^\/sitemaps\/(books|works|editions|authors|categories)\/(\d+)\.xml$/);
  if (match)
    return edgeCached(request, () =>
      page(request, db, match[1] as Kind, Number(match[2]), publicUrl),
    );
  return null;
}
