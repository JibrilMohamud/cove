// Behavioural checks for recommendation quality, honesty and privacy.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { localBindings } from "./local-api.mjs";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "cove-rec-quality-"));
try {
  fs.cpSync("drizzle", path.join(root, "drizzle"), { recursive: true });
  await build({
    entryPoints: [
      "src/storefront-strangler/recommendation-rights.ts",
      "src/features/fore/recommendations.server.ts",
      "src/features/fore/api.server.ts",
      "src/features/fore/d1-batched-reads.ts",
    ],
    bundle: true,
    platform: "node",
    format: "esm",
    outdir: root,
    outExtension: { ".js": ".mjs" },
    logLevel: "silent",
  });
  const rights = await import(path.join(root, "storefront-strangler", "recommendation-rights.mjs"));

  // --- Production admission: exact routes only.
  const req = (method, url, headers = {}) =>
    new Request("https://cove.test" + url, { method, headers });
  assert.equal(
    rights.recommendationRoute(req("GET", "/api/fore/recommendations/home?visitor=x")),
    "read",
  );
  assert.equal(
    rights.recommendationRoute(req("GET", "/api/fore/recommendations/book?bookId=1")),
    "read",
  );
  assert.equal(
    rights.recommendationRoute(req("POST", "/api/fore/recommendations/discover")),
    "read",
  );
  assert.equal(rights.recommendationRoute(req("POST", "/api/fore/recommendations/event")), "event");
  assert.equal(
    rights.recommendationRoute(req("POST", "/api/fore/recommendations/event?x=1")),
    null,
  );
  assert.equal(rights.recommendationRoute(req("GET", "/api/fore/recommendations/event")), null);
  assert.equal(rights.recommendationRoute(req("POST", "/api/fore/recommendations/reset")), null);
  assert.equal(
    rights.recommendationRoute(req("GET", "/api/fore/admin/recommendations/discovery-dataset")),
    null,
  );

  // --- Crawlers are served but never counted as readers.
  const browser =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
  assert.equal(rights.crawlerRequest(req("GET", "/", { "user-agent": browser })), false);
  for (const agent of [
    "",
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0)",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/131.0 Safari/537.36",
    "facebookexternalhit/1.1",
    "Mozilla/5.0 (Linux; Android 11; moto g power) Chrome-Lighthouse",
    "curl/8.5.0",
  ])
    assert.equal(rights.crawlerRequest(req("GET", "/", { "user-agent": agent })), true, agent);

  // --- Every returned book passes the per-territory rights lookup.
  const book = (n, editionId = "ed_" + n) => ({
    id: String(n),
    productId: "prd_gutenberg_" + n,
    editionId,
    title: "Book " + n,
    authors: [],
  });
  const calls = [];
  const allowed = new Map([
    ["prd_gutenberg_1", "ed_1"],
    ["prd_gutenberg_2", "ed_other"],
    ["prd_gutenberg_4", "ed_4"],
  ]);
  for (let n = 100; n < 170; n++) allowed.set("prd_gutenberg_" + n, "ed_" + n);
  const lookup = async (ids) => {
    calls.push(ids.length);
    return ids
      .filter((id) => allowed.has(id))
      .map((id) => ({ productId: id, editionId: allowed.get(id) }));
  };
  const present = (b, row) => ({ ...b, offer: { type: "public-domain" }, checked: row.productId });
  const data = {
    personalization: { enabled: false },
    rails: [
      {
        key: "similar",
        books: [book(1), book(2), book(3), book(4), { ...book(5), productId: "prd_upload_secret" }],
        items: [1, 2, 3, 4]
          .map((n) => ({ productId: "prd_gutenberg_" + n }))
          .concat([{ productId: "prd_upload_secret" }]),
      },
      { key: "gone", books: [book(9)], items: [{ productId: "prd_gutenberg_9" }] },
      {
        key: "big",
        books: Array.from({ length: 70 }, (_, i) => book(100 + i)),
        items: Array.from({ length: 70 }, (_, i) => ({ productId: "prd_gutenberg_" + (100 + i) })),
      },
    ],
  };
  const checked = await rights.rightsCheckedRecommendations(data, lookup, present);
  assert.equal(checked.personalization.enabled, false, "Other fields are preserved");
  assert.deepEqual(
    checked.rails.map((r) => r.key),
    ["similar", "big"],
    "A rail with no available books is dropped",
  );
  assert.deepEqual(
    checked.rails[0].books.map((b) => b.productId),
    ["prd_gutenberg_1", "prd_gutenberg_4"],
    "Unavailable, edition-mismatched and unverifiable books are dropped",
  );
  assert.deepEqual(
    checked.rails[0].items.map((i) => i.productId),
    ["prd_gutenberg_1", "prd_gutenberg_4"],
    "Reasons for dropped books are dropped too",
  );
  assert.ok(checked.rails[0].books.every((b) => b.offer.type === "public-domain" && b.checked));
  assert.equal(checked.rails[1].books.length, 70);
  assert.ok(
    calls.every((n) => n <= rights.RIGHTS_BATCH),
    "Owner lookups stay within 60 ids",
  );
  assert.equal(
    calls.reduce((a, b) => a + b, 0),
    75,
    "Each distinct book is checked once",
  );
  const empty = await rights.rightsCheckedRecommendations({ rails: "x" }, lookup, present);
  assert.deepEqual(empty.rails, []);
  await assert.rejects(
    rights.rightsCheckedRecommendations(
      data,
      async () => {
        throw Error("owner down");
      },
      present,
    ),
    /owner down/,
    "A failed rights lookup fails closed",
  );

  // --- Engine: honest, private, measurable.
  const server = await import(path.join(root, "features", "fore", "recommendations.server.mjs"));
  const api = await import(path.join(root, "features", "fore", "api.server.mjs"));
  const env = localBindings(root),
    db = env.DB;
  assert.equal(
    (await api.handleCoveApi(new Request("https://cove.test/api/fore/catalog"), env)).status,
    200,
  );
  const ids = (
    await db
      .prepare(
        "SELECT p.id,p.source_external_id ext FROM products p WHERE p.storefront_status='active' AND p.id LIKE 'prd_gutenberg_%' ORDER BY p.id LIMIT 12",
      )
      .all()
  ).results;
  assert.ok(ids.length >= 4, "fixture catalog");
  const [anchor, coRead] = ids;
  const count = async (sql, ...v) =>
    Number(
      (
        await db
          .prepare(sql)
          .bind(...v)
          .first()
      ).n,
    );

  // Reason labels say only what the evidence is.
  const q = (over) => ({
    productId: "prd_gutenberg_1",
    rating: 0,
    reviewCount: 0,
    popularity: 0,
    releaseDate: "",
    ...over,
  });
  assert.deepEqual(
    server.qualityReason(q({ popularity: 9 }))[1],
    "Widely read on Project Gutenberg",
  );
  assert.deepEqual(
    server.qualityReason(q({ rating: 4.6, reviewCount: 2, popularity: 9 }))[1],
    "Widely read on Project Gutenberg",
    "Two reviews are not 'highly rated'",
  );
  assert.deepEqual(
    server.qualityReason(q({ rating: 4.6, reviewCount: 8 }))[1],
    "Highly rated by Cove readers",
  );
  assert.deepEqual(
    server.qualityReason(q({ productId: "prd_x", popularity: 9 }))[1],
    "From the Cove catalog",
  );
  const source = fs.readFileSync("src/features/fore/recommendations.server.ts", "utf8");
  assert.doesNotMatch(source, /Popular with Cove readers/, "No unbacked popularity claims");

  // Crawler renders: rails are served, nothing is recorded.
  const before = await count("SELECT COUNT(*) n FROM recommendation_requests");
  const crawled = await server.bookRecommendations(
    { ...env, COVE_RECOMMENDATIONS_UNLOGGED: "1" },
    {
      userId: null,
      visitorId: crypto.randomUUID(),
      territory: "US",
      anchorProductId: anchor.id,
      limit: 10,
    },
  );
  assert.ok(crawled.rails.length > 0, "crawlers still receive related-book links");
  assert.ok(
    crawled.rails.every((r) => r.requestId === ""),
    "unlogged rails carry no request id",
  );
  assert.equal(await count("SELECT COUNT(*) n FROM recommendation_requests"), before);
  assert.equal(
    await count("SELECT COUNT(*) n FROM recommendation_impressions WHERE request_id=''"),
    0,
  );

  // Readers: served, seen only when reported visible, clicked only after seen.
  const visitor = crypto.randomUUID();
  const served = await server.bookRecommendations(env, {
    userId: null,
    visitorId: visitor,
    territory: "US",
    anchorProductId: anchor.id,
    limit: 10,
  });
  const rail = served.rails[0];
  assert.match(rail.requestId, /^[0-9a-f-]{36}$/);
  const [first, second] = rail.items;
  assert.equal(
    await count(
      "SELECT COUNT(*) n FROM recommendation_impressions WHERE request_id=? AND impressed_at IS NOT NULL",
      rail.requestId,
    ),
    0,
    "served is not seen",
  );
  await server.recordRecommendationEvent(db, null, {
    type: "recommendation_impression",
    productId: first.productId,
    requestId: rail.requestId,
    visitorId: visitor,
    position: 1,
  });
  await server.recordRecommendationEvent(db, null, {
    type: "recommendation_click",
    productId: first.productId,
    requestId: rail.requestId,
    visitorId: visitor,
    position: 1,
  });
  const imp = await db
    .prepare(
      "SELECT impressed_at,clicked_at FROM recommendation_impressions WHERE request_id=? AND product_id=?",
    )
    .bind(rail.requestId, first.productId)
    .first();
  assert.ok(imp.impressed_at && imp.clicked_at, "seen and click recorded");
  if (second)
    await assert.rejects(
      server.recordRecommendationEvent(db, null, {
        type: "recommendation_click",
        productId: second.productId,
        requestId: rail.requestId,
        visitorId: visitor,
      }),
      /visible impression/,
    );
  const context = JSON.parse(
    (
      await db
        .prepare("SELECT context_json c FROM recommendation_requests WHERE id=?")
        .bind(rail.requestId)
        .first()
    ).c,
  );
  assert.equal(typeof context.explorationRate, "number", "exploration chance is logged");

  // "Readers also read" needs at least MIN_CO_READERS distinct readers.
  const at = new Date().toISOString();
  const readBoth = async (user) => {
    for (const row of [anchor, coRead])
      await db
        .prepare(
          "INSERT INTO reading_states(user_id,product_id,external_book_id,status,progress,in_library,updated_at) VALUES(?,?,?,'finished',1,1,?)",
        )
        .bind(user, row.id, String(row.ext), at)
        .run();
  };
  const collaborative = async () => {
    const reply = await server.bookRecommendations(env, {
      userId: null,
      visitorId: crypto.randomUUID(),
      territory: "US",
      anchorProductId: anchor.id,
      limit: 10,
    });
    const rows = [];
    for (const r of reply.rails)
      rows.push(
        ...(
          await db
            .prepare(
              "SELECT product_id,candidate_sources_json s FROM recommendation_impressions WHERE request_id=?",
            )
            .bind(r.requestId)
            .all()
        ).results,
      );
    return rows.some(
      (r) => r.product_id === coRead.id && JSON.parse(r.s).includes("collaborative"),
    );
  };
  for (let n = 1; n < server.MIN_CO_READERS; n++) await readBoth("co-reader-" + n);
  assert.equal(await collaborative(), false, "two readers never become 'readers also read'");
  await readBoth("co-reader-" + server.MIN_CO_READERS);
  assert.equal(await collaborative(), true, "three readers do");

  // --- Book profiles: explained similarity, and "because you read".
  const R = server.profileReason;
  assert.equal(
    R(
      "Dracula",
      { s: ["Vampires", "Gothic fiction"], m: ["menacing"] },
      { s: ["gothic fiction", "Vampires"], m: ["menacing", "tense"] },
    ),
    "In common: Vampires and Gothic fiction · same sense of menace",
  );
  assert.equal(
    R("Sherlock", { s: ["Holmes, Sherlock"] }, { s: ["Holmes, Sherlock"] }),
    "In common: Sherlock Holmes",
  );
  assert.equal(
    R("X", { y: 1851, ys: "summary" }, { y: 1857, ys: "summary" }),
    "Also from the 1850s",
  );
  assert.equal(
    R("X", { y: 1851, ys: "author" }, { y: 1852, ys: "author" }),
    "Similar story and themes to X",
    "Estimated eras are not claimed",
  );
  assert.equal(
    R("X", { m: ["wistful"] }, { m: ["wistful"] }),
    "Similar story and themes to X",
    "Vague moods are not claimed",
  );
  const byExt = async (ext) =>
    (
      await db
        .prepare(
          "SELECT id FROM products WHERE source_external_id=? AND storefront_status='active'",
        )
        .bind(ext)
        .first()
    )?.id;
  const dracula = await byExt("345"),
    frankenstein = await byExt("84"),
    dorian = await byExt("174");
  assert.ok(dracula && frankenstein && dorian, "fixture classics present");
  const profile = (id, neighbors, facets) =>
    db
      .prepare(
        "INSERT OR REPLACE INTO recommendation_book_profiles(product_id,model_version,neighbors_json,facets_json,vector,updated_at) VALUES(?,?,?,?,?,?)",
      )
      .bind(id, "test", JSON.stringify(neighbors), JSON.stringify(facets), null, at)
      .run();
  await profile(
    dracula,
    [
      [frankenstein, 0.71],
      [dorian, 0.52],
    ],
    {
      y: 1897,
      ys: "summary",
      f: "novel",
      m: ["menacing", "tense"],
      s: ["Vampires", "Gothic fiction", "Horror tales"],
    },
  );
  await profile(frankenstein, [[dracula, 0.71]], {
    y: 1818,
    ys: "summary",
    f: "novel",
    m: ["menacing", "brooding"],
    s: ["Monsters", "Gothic fiction", "Horror tales"],
  });
  await profile(dorian, [[dracula, 0.52]], {
    y: 1890,
    ys: "summary",
    f: "novel",
    m: ["brooding"],
    s: ["Portraits"],
  });
  const similar = await server.bookRecommendations(env, {
    userId: null,
    visitorId: crypto.randomUUID(),
    territory: "US",
    anchorProductId: dracula,
    limit: 10,
  });
  const more = similar.rails.find((r) => r.key === "more-like-this");
  assert.ok(more, "more-like-this rail");
  const fItem = more.items.find((i) => i.productId === frankenstein);
  assert.ok(fItem, "profile neighbour is recommended");
  assert.equal(fItem.reason, "In common: Gothic fiction and Horror tales · same sense of menace");
  assert.ok(
    more.items.findIndex((i) => i.productId === frankenstein) <
      more.items.findIndex((i) => i.productId === dorian) ||
      !more.items.some((i) => i.productId === dorian),
    "closer profile ranks first",
  );
  // --- Translations and other editions of the anchor stay out of its rails.
  let copy;
  {
    const edition = async (id) =>
      (await db.prepare("SELECT edition_id FROM products WHERE id=?").bind(id).first()).edition_id;
    const setLanguage = async (id, code) => {
      const ed = await edition(id);
      await db
        .prepare("DELETE FROM edition_languages WHERE edition_id=? AND kind='content'")
        .bind(ed)
        .run();
      await db
        .prepare(
          "INSERT INTO edition_languages(edition_id,language_code,kind) VALUES(?,?,'content')",
        )
        .bind(ed, code)
        .run();
    };
    await setLanguage(dracula, "en");
    await setLanguage(frankenstein, "de");
    const rails = async () =>
      (
        await server.bookRecommendations(env, {
          userId: null,
          visitorId: crypto.randomUUID(),
          territory: "US",
          anchorProductId: dracula,
          limit: 10,
        })
      ).rails.flatMap((r) => r.items.map((i) => i.productId));
    assert.ok(
      !(await rails()).includes(frankenstein),
      "a German edition is not offered on an English book",
    );
    await setLanguage(frankenstein, "en");
    assert.ok(
      (await rails()).includes(frankenstein),
      "the same book in the anchor's language is offered",
    );
    // A second ebook of Dracula itself, as the closest neighbour, is never shown.
    const catalog = JSON.parse(
      fs.readFileSync("src/features/fore/catalog-seed.json", "utf8"),
    ).results;
    const original = catalog.find((b) => String(b.id) === "345");
    assert.ok(original, "Dracula in the seed catalog");
    env.seedAdditionalLocalCatalogBooks([{ ...original, id: 990345, copyright: false }]);
    copy = await byExt("990345");
    assert.ok(copy, "second Dracula edition seeded");
    const draculaProfile = await db
      .prepare(
        "SELECT neighbors_json,facets_json FROM recommendation_book_profiles WHERE product_id=?",
      )
      .bind(dracula)
      .first();
    await profile(
      dracula,
      [[copy, 0.99], ...JSON.parse(draculaProfile.neighbors_json)],
      JSON.parse(draculaProfile.facets_json),
    );
    const ids = await rails();
    assert.ok(!ids.includes(copy), "another edition of the book being viewed is not recommended");
    assert.ok(ids.includes(frankenstein), "real neighbours still are");
    assert.equal(server.readableInScope(["de"], ["en"]), false);
    assert.equal(server.readableInScope(["en", "de"], ["en"]), true);
    assert.equal(server.readableInScope([], ["en"]), true, "unknown language is never excluded");
    assert.equal(server.readableInScope(["de"], []), true, "no scope, no filter");
  }

  // A reader of Dracula: similar books arrive with the book they came from,
  // and the book they are reading is never recommended back to them.
  const reader = "profile-reader";
  await db
    .prepare(
      "INSERT INTO reading_states(user_id,product_id,external_book_id,status,progress,in_library,updated_at) VALUES(?,?,?,'reading',0.4,0,?)",
    )
    .bind(reader, dracula, "345", at)
    .run();
  const home = await server.homeRecommendations(env, {
    userId: reader,
    visitorId: crypto.randomUUID(),
    territory: "US",
    limit: 12,
  });
  const homeItems = home.rails.flatMap((r) => r.items);
  const seeded = homeItems.find((i) => i.productId === frankenstein);
  assert.ok(seeded, "reader's books feed their recommendations");
  assert.match(seeded.reason, /^Because you read Dracula/);
  assert.ok(
    !homeItems.some((i) => i.productId === dracula),
    "the book being read is not recommended",
  );
  assert.ok(
    !homeItems.some((i) => i.productId === copy),
    "another edition of the book being read is not recommended",
  );
  const anonymous = await server.homeRecommendations(env, {
    userId: null,
    visitorId: crypto.randomUUID(),
    territory: "US",
    limit: 12,
  });
  assert.ok(
    anonymous.rails.every((r) => r.title !== "Popular on Cove"),
    "anonymous rail does not claim reader activity",
  );

  // --- Separate ebooks of the same book never appear twice in a rail.
  const K = server.sameBookKey;
  assert.equal(
    K({ title: "Sense and Sensibility", authorNames: ["Austen, Jane"] }),
    K({ title: "Sense and sensibility: a novel", authorNames: ["Austen, Jane"] }),
  );
  assert.notEqual(
    K({ title: "Emma", authorNames: ["Austen, Jane"] }),
    K({ title: "Persuasion", authorNames: ["Austen, Jane"] }),
  );
  assert.notEqual(
    K({ title: "Poems", authorNames: ["Dickinson, Emily"] }),
    K({ title: "Poems", authorNames: ["Keats, John"] }),
  );

  // --- Per-request id cache and batched reads.
  {
    const reads = await import(path.join(root, "features", "fore", "d1-batched-reads.mjs"));
    let loads = 0;
    const load = async (ids) => {
      loads += ids.length;
      return new Map(ids.filter((id) => id !== "missing").map((id) => [id, `v-${id}`]));
    };
    const scoped = { prepare() {}, batch() {} };
    reads.markRequestScoped(scoped);
    assert.deepEqual(
      [...(await reads.cachedByIds(scoped, "t", ["a", "b", "missing"], load))],
      [
        ["a", "v-a"],
        ["b", "v-b"],
      ],
    );
    await reads.cachedByIds(scoped, "t", ["a", "b", "c", "missing"], load);
    assert.equal(loads, 4, "only ids not yet read in this request are loaded (absent ids too)");
    reads.clearRequestIdCaches(scoped);
    await reads.cachedByIds(scoped, "t", ["a"], load);
    assert.equal(loads, 5, "a catalog write clears the request's cache");
    const longLived = { prepare() {}, batch() {} };
    await reads.cachedByIds(longLived, "t", ["a"], load);
    await reads.cachedByIds(longLived, "t", ["a"], load);
    assert.equal(loads, 7, "an unscoped (long-lived) database is never cached");
    // Several chunks go out as one batch round trip, results in order.
    const calls = [];
    const fake = {
      prepare: (sql) => ({ sql, all: async () => (calls.push("all"), { results: [sql] }) }),
      batch: async (sts) => (
        calls.push(`batch:${sts.length}`),
        sts.map((st) => ({ results: [st.sql] }))
      ),
    };
    const out = await reads.batchedAll(
      fake,
      ["q1", "q2", "q3"].map((q) => fake.prepare(q)),
    );
    assert.deepEqual(out, [["q1"], ["q2"], ["q3"]]);
    assert.deepEqual(calls, ["batch:3"]);
    await reads.batchedAll(
      fake,
      Array.from({ length: 90 }, (_, i) => fake.prepare(`q${i}`)),
    );
    assert.deepEqual(
      calls.slice(1),
      ["batch:40", "batch:40", "batch:10"],
      "batches stay well under D1's 100",
    );
  }

  // --- Request read cache: repeated reads are served once; writes are never stale.
  {
    const counted = { n: 0 };
    const spy = {
      ...env,
      DB: {
        prepare: (sql) => {
          const st = env.DB.prepare(sql);
          const wrap = (inner) => ({
            bind: (...v) => wrap(inner.bind(...v)),
            first: (...a) => (counted.n++, inner.first(...a)),
            all: () => (counted.n++, inner.all()),
            run: () => (counted.n++, inner.run()),
          });
          return wrap(st);
        },
        batch: (sts) => (counted.n++, env.DB.batch(sts)),
      },
    };
    const cached = server.withRequestReads(spy);
    const read = () =>
      cached.DB.prepare(
        "SELECT preferences_json FROM recommendation_taste_controls WHERE user_id=?",
      )
        .bind("cache-user")
        .first();
    assert.equal(await read(), null);
    assert.equal(await read(), null);
    assert.equal(counted.n, 1, "identical read served from the request cache");
    await cached.DB.prepare(
      "INSERT OR REPLACE INTO recommendation_taste_controls(user_id,preferences_json,updated_at) VALUES(?,?,?)",
    )
      .bind("cache-user", "{}", at)
      .run();
    assert.equal((await read())?.preferences_json, "{}", "a write drops cached reads of its table");
    await cached.DB.batch([
      cached.DB.prepare("DELETE FROM recommendation_taste_controls WHERE user_id=?").bind(
        "cache-user",
      ),
    ]);
    assert.equal(await read(), null, "batched writes invalidate too");
    const other = server.withRequestReads(spy);
    const before = counted.n;
    await other.DB.prepare(
      "SELECT preferences_json FROM recommendation_taste_controls WHERE user_id=?",
    )
      .bind("cache-user")
      .first();
    assert.equal(counted.n, before + 1, "a new request never sees another request's cache");
  }

  // --- Merged reads: reads issued together share one round trip, each gets its
  // own result, a failing read fails alone, and no read moves past a write.
  {
    const calls = [];
    let depth = 0; // batches may run concurrently
    const note = (kind) => {
      if (!depth) calls.push(kind);
    };
    const spy = {
      ...env,
      DB: {
        prepare: (sql) => {
          const wrap = (inner) => ({
            bind: (...v) => wrap(inner.bind(...v)),
            first: (...a) => (note("first"), inner.first(...a)),
            all: () => (note("all"), inner.all()),
            run: () => (note("run"), inner.run()),
          });
          return wrap(env.DB.prepare(sql));
        },
        // The local D1 shim runs a batch's statements one by one: one round trip.
        batch: async (sts) => {
          calls.push("batch:" + sts.length);
          depth++;
          try {
            return await env.DB.batch(sts);
          } finally {
            depth--;
          }
        },
      },
    };
    const db = server.withRequestReads(spy).DB;
    const prefs = (user) =>
      db
        .prepare("SELECT preferences_json FROM recommendation_taste_controls WHERE user_id=?")
        .bind(user);
    await env.DB.prepare(
      "INSERT OR REPLACE INTO recommendation_taste_controls(user_id,preferences_json,updated_at) VALUES(?,?,?)",
    )
      .bind("merge-a", '{"a":1}', at)
      .run();
    const [a, missing, all, alone] = await Promise.all([
      prefs("merge-a").first(),
      prefs("merge-missing").first(),
      prefs("merge-a").all(),
      db.batch([prefs("merge-a"), prefs("merge-missing")]),
    ]);
    assert.deepEqual(calls, ["batch:5"], "four reads issued together cost one round trip");
    assert.equal(a?.preferences_json, '{"a":1}');
    assert.equal(missing, null, "first() of no rows is null, as in D1");
    assert.equal(all.results.length, 1);
    assert.deepEqual(
      alone.map((r) => r.results.length),
      [1, 0],
      "a merged batch keeps its own results in order",
    );

    calls.length = 0;
    const [good, bad] = await Promise.allSettled([
      prefs("merge-b").first(),
      // Fails when executed (invalid JSON), not when prepared.
      db.prepare("SELECT json_extract(?, '$.a') v").bind("not json").all(),
    ]);
    assert.equal(good.status, "fulfilled", "a failing read never fails another");
    assert.equal(good.value, null);
    assert.equal(bad.status, "rejected");
    assert.equal(calls[0], "batch:2", "tried together first");

    calls.length = 0;
    const before = prefs("merge-c").first();
    const write = db
      .prepare(
        "INSERT OR REPLACE INTO recommendation_taste_controls(user_id,preferences_json,updated_at) VALUES(?,?,?)",
      )
      .bind("merge-c", "{}", at)
      .run();
    await write;
    assert.equal(await before, null, "a read issued before a write does not see it");
    assert.equal(calls.indexOf("first") < calls.indexOf("run"), true, "queued reads go first");
    assert.equal((await prefs("merge-c").first())?.preferences_json, "{}");

    calls.length = 0;
    await Promise.all(Array.from({ length: 95 }, (_, i) => prefs("merge-many-" + i).first()));
    assert.deepEqual(calls.sort(), ["batch:5", "batch:90"], "merged batches stay under D1's 100");
    calls.length = 0;
    await prefs("merge-lone").first();
    assert.deepEqual(calls, ["first"], "a lone read runs exactly as before");
  }

  // --- Open Library signals: honest quality reasons and co-listing.
  const Q = server.qualityReason;
  const plain = {
    productId: "prd_gutenberg_1",
    rating: 0,
    reviewCount: 0,
    popularity: 10,
    releaseDate: "",
  };
  const signal = (o) => ({
    shelved: 0,
    finished: 0,
    ratingCount: 0,
    ratingBayes: null,
    neighbors: [],
    ...o,
  });
  assert.deepEqual(Q(plain, signal({ ratingCount: 120, ratingBayes: 4.14, shelved: 2400 })), [
    "highly-rated",
    "Rated 4.1/5 by 120 Open Library readers",
  ]);
  assert.deepEqual(
    Q(plain, signal({ ratingCount: 19, ratingBayes: 4.6, shelved: 1234 })),
    ["widely-read", "On 1,234 Open Library readers' shelves"],
    "too few ratings to claim a rating",
  );
  assert.deepEqual(
    Q(plain, signal({ ratingCount: 300, ratingBayes: 3.7, shelved: 49 })),
    ["widely-read", "Widely read on Project Gutenberg"],
    "weak evidence falls back to what is true",
  );
  assert.equal(server.openLibraryQuality(undefined), 0);
  assert.ok(
    server.openLibraryQuality(signal({ shelved: 5000, ratingCount: 200, ratingBayes: 4.3 })) >
      server.openLibraryQuality(signal({ shelved: 50, ratingCount: 200, ratingBayes: 3.2 })),
  );
  const pride = await byExt("1342");
  assert.ok(pride, "fixture Pride and Prejudice present");
  const olSignal = (id, o) =>
    db
      .prepare(
        "INSERT OR REPLACE INTO recommendation_book_signals(product_id,source_version,ol_works,shelved,finished,rating_count,rating_mean,rating_bayes,list_owners,neighbors_json,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        id,
        "test",
        1,
        o.shelved || 0,
        0,
        o.ratings || 0,
        o.bayes ?? null,
        o.bayes ?? null,
        10,
        JSON.stringify(o.neighbors || []),
        at,
      )
      .run();
  await olSignal(dracula, { shelved: 900, neighbors: [[pride, 0.6, 7]] });
  await olSignal(dorian, { shelved: 2400, ratings: 120, bayes: 4.14 });
  const listed = await server.bookRecommendations(env, {
    userId: null,
    visitorId: crypto.randomUUID(),
    territory: "US",
    anchorProductId: dracula,
    limit: 10,
  });
  const prideItem = listed.rails.flatMap((r) => r.items).find((i) => i.productId === pride);
  assert.ok(prideItem, "co-listed book is recommended");
  assert.equal(
    prideItem.reason,
    "Often on the same reading lists as Dracula (Open Library readers)",
  );
  const front = await server.homeRecommendations(env, {
    userId: null,
    visitorId: crypto.randomUUID(),
    territory: "US",
    limit: 20,
  });
  const dorianFront = front.rails.flatMap((r) => r.items).find((i) => i.productId === dorian);
  assert.ok(dorianFront, "widely shelved book reaches the front page");
  assert.equal(dorianFront.reason, "Rated 4.1/5 by 120 Open Library readers");
  const readerHome = await server.homeRecommendations(env, {
    userId: reader,
    visitorId: crypto.randomUUID(),
    territory: "US",
    limit: 20,
  });
  const prideForReader = readerHome.rails
    .flatMap((r) => r.items)
    .find((i) => i.productId === pride);
  assert.ok(prideForReader, "a reader's book brings in what its readers also listed");
  assert.match(prideForReader.reason, /^Because you read Dracula/);

  console.log(
    "Recommendation quality: production rights checks, crawler handling, honest reasons, visibility tracking, co-reader privacy floor, explained book-profile similarity and Open Library signals passed.",
  );
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
