// Regression checks for Cove's own literary-vibe model (no paid inference).
// Covers the word list, on-device text measurements and their encoding, the
// shipped model's held-out evaluation gates, chapter/passage planning, the
// audio scene bridge and the playlist route for books without a fresh analysis.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { localBindings } from "./local-api.mjs";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "cove-vibe-"));
const CALM =
  "The morning was quiet and the lake lay still beneath a soft, pale sky. " +
  "She walked slowly along the meadow path, where the grass was wet with dew and the birds sang gently in the hedges. " +
  "Her mother had baked bread, and the warm kitchen smelled of honey and of the garden flowers that stood upon the table. " +
  "Nothing hurried; the cottage, the orchard and the sleepy village rested in a calm and peaceful light. ";
const BATTLE =
  "The guns roared and the soldiers charged across the burning field! " +
  "Blood ran in the mud; the enemy fired again, and men screamed and fell, wounded and dying. " +
  "Terror seized him. He ran, he struck, he fought with the bayonet as the shells burst and the smoke choked the dying. " +
  '"Fall back!" the captain shouted. "They are killing us!" Fear and fury drove the regiment against the cannon. ';
const repeat = (text, n) => Array.from({ length: n }, () => text).join("");

try {
  fs.cpSync("drizzle", path.join(root, "drizzle"), { recursive: true });
  await build({
    entryPoints: {
      vibe: "src/features/fore/vibe/context.server.ts",
      arc: "src/features/fore/vibe/arc.ts",
      lexicon: "src/features/fore/vibe/lexicon.ts",
      features: "src/features/fore/vibe/text-features.ts",
      model: "src/features/fore/vibe/model.ts",
      engine: "src/features/fore/matching-engine.ts",
      literary: "src/features/fore/literary-profiles.server.ts",
      core: "src/features/fore/literary-profile.ts",
      api: "src/features/fore/api.server.ts",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    outdir: root,
    outExtension: { ".js": ".mjs" },
    logLevel: "silent",
  });
  const load = (name) => import(path.join(root, name + ".mjs"));
  const [vibe, arc, lexicon, features, model, engine, literary, core, api] = await Promise.all(
    ["vibe", "arc", "lexicon", "features", "model", "engine", "literary", "core", "api"].map(load),
  );

  // --- Word list -----------------------------------------------------------
  const ids = lexicon.LEXICON.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length, "Lexicon categories are unique");
  for (const category of lexicon.LEXICON) {
    assert.ok(category.words.length >= 8, `${category.id} has enough cue words`);
    for (const word of category.words)
      if (word.endsWith("*"))
        assert.ok(word.length - 1 >= 4, `Stem ${word} is long enough not to over-match`);
  }
  const index = (id) => ids.indexOf(id);
  assert.ok(lexicon.categoriesOf("stormy").includes(index("storm")));
  assert.ok(lexicon.categoriesOf("soldiers").includes(index("war")));
  assert.deepEqual(lexicon.categoriesOf("the"), [], "Function words carry no mood");
  const exported = JSON.parse(fs.readFileSync("scripts/soundtracks/scene-phrases.json", "utf8"));
  assert.equal(exported.version, lexicon.LEXICON_VERSION);
  assert.deepEqual(
    exported.scenes,
    Object.fromEntries(lexicon.LEXICON.filter((c) => c.scene).map((c) => [c.id, c.scene])),
    "Audio scene phrases are generated from the lexicon (npx tsx scripts/vibe/export-scenes.ts)",
  );

  // --- Measurements --------------------------------------------------------
  const tiny = features.measureText("Too short to measure.");
  assert.ok(tiny.features.every((v) => v === 0));
  const calm = features.measureText(repeat(CALM, 4));
  const battle = features.measureText(repeat(BATTLE, 4));
  const f = (m, name) => m.features[features.FEATURE_NAMES.indexOf(name)];
  assert.ok(f(battle, "lex_war") > 20 && f(calm, "lex_war") === 0);
  assert.ok(f(calm, "lex_calm") > f(battle, "lex_calm"));
  assert.ok(f(battle, "exclamations") > 0 && f(calm, "exclamations") === 0);
  assert.ok(f(battle, "dialogue") > 0.05 && f(calm, "dialogue") === 0);
  assert.deepEqual(
    features.measureText(repeat(CALM, 4)),
    calm,
    "Measurements are deterministic (identical on every device)",
  );
  const long = repeat(CALM, 60) + repeat(BATTLE, 60);
  const segments = features.segmentText(long);
  assert.ok(segments.length >= 8 && segments.length <= 16, "Chapters become bounded passages");
  const segmentWords = segments.map((s) => features.measureText(s).words);
  assert.equal(
    segmentWords.reduce((a, b) => a + b, 0),
    features.measureText(long).words,
    "Passages cover the whole chapter",
  );
  assert.ok(features.segmentText(repeat(CALM, 200), 600, 16).length <= 16);

  // --- Encoding (the only thing that leaves the device) ---------------------
  const measures = segments.map((s) => features.measureText(s));
  const encoded = features.encodeMeasures(measures);
  assert.match(encoded, /^[A-Za-z0-9_-]+$/);
  assert.ok(encoded.length <= 2000, "Fits in a URL parameter");
  const decoded = features.decodeMeasures(encoded);
  assert.equal(decoded.length, measures.length);
  decoded.forEach((m, s) => {
    assert.equal(m.words, measures[s].words);
    m.features.forEach((v, i) => {
      const max = features.FEATURE_MAX[i];
      assert.ok(
        Math.abs(Math.sqrt(Math.min(1, measures[s].features[i] / max)) - Math.sqrt(v / max)) <=
          0.5 / 255 + 1e-9,
        "Quantization stays within half a step",
      );
    });
  });
  for (const bad of [
    "",
    "!!!",
    "A".repeat(2001),
    encoded.slice(0, -3),
    "AQ" + encoded.slice(2).replace(/^./, "Z"),
  ])
    assert.equal(features.decodeMeasures(bad), null, `Rejects malformed input ${bad.slice(0, 8)}`);
  const wrongVersion = Buffer.from(encoded.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  wrongVersion[0] = 9;
  assert.equal(features.decodeMeasures(wrongVersion.toString("base64url")), null);

  // --- Shipped model and its held-out evaluation ----------------------------
  const shipped = arc.vibeModel();
  const evaluation = JSON.parse(fs.readFileSync("scripts/vibe/evaluation.json", "utf8"));
  assert.equal(shipped.datasetSha256, evaluation.datasetSha256, "Model and report agree");
  for (const [stage, heads] of [
    ["prior", shipped.prior.heads],
    ["text", shipped.text.heads],
  ])
    for (const head of heads) {
      if (!head.shipped) continue;
      const m = evaluation[stage][head.name];
      assert.ok(m, `${stage}/${head.name} has held-out metrics`);
      if (head.kind === "regression")
        assert.ok(m.r >= 0.25 && m.mae < m.baselineMae, `${stage}/${head.name} beats baseline`);
      else assert.ok(m.auc >= 0.65 && m.positives >= 25, `${stage}/${head.name} passed AUC gate`);
      assert.ok(head.confidence > 0 && head.confidence <= 0.6, "Confidence stays modest");
      assert.ok(head.weights.every(Number.isFinite));
    }
  const textEnergy = shipped.text.heads.find((h) => h.name === "tension");
  assert.ok(textEnergy.shipped, "Chapter tension ships");
  // Directional sanity on fixed inputs (not an accuracy claim).
  const priorRaw = model.predictPriorRaw(shipped, [], "");
  const tCalm = model.predictText(shipped, calm, priorRaw);
  const tBattle = model.predictText(shipped, battle, priorRaw);
  assert.ok(tBattle.tension > tCalm.tension + 0.1, "War passage reads tenser than a calm one");
  assert.ok(tBattle.valence < tCalm.valence, "War passage reads darker");
  assert.equal(model.predictText(shipped, tiny, priorRaw), null, "Abstains on tiny passages");
  const horror = model.predictPrior(shipped, model.headingTerms(["Horror tales"], []), "");
  const devotional = model.predictPrior(
    shipped,
    model.headingTerms(["Religion/Spirituality", "Philosophy"], []),
    "",
  );
  assert.ok(horror["mood:menacing"] > devotional["mood:menacing"]);
  assert.ok(devotional["mood:serene"] > horror["mood:serene"]);
  assert.deepEqual(
    model.headingTerms(
      ["Ghost stories -- Fiction", "Paris (France) -- History -- 1789-1799"],
      ["Category: Horror"],
    ),
    ["fiction", "ghost stories", "history", "horror", "paris"],
  );

  // --- Chapter and passage planning -----------------------------------------
  const edition = {
    metadata: JSON.stringify({ subjects: ["Horror tales", "Ghost stories"], shelves: [] }),
    description: "",
    language: "en",
  };
  const base = core.emptyLiteraryProfile();
  const book = vibe.applyVibe({
    edition,
    base,
    basis: "catalog_prior",
    spine: null,
    vibeParam: null,
    paidChapter: false,
  });
  assert.ok(book && book.profile.moods.value.length, "Catalog prior describes every book");
  assert.ok(book.profile.moods.confidence <= 0.6);
  assert.deepEqual(book.profile.moods.evidence, ["catalog_prior"]);
  assert.equal(book.override, null);
  assert.equal(
    vibe.applyVibe({
      edition: { metadata: "{}", description: "", language: "en" },
      base,
      basis: "catalog_prior",
      spine: null,
      vibeParam: null,
      paidChapter: false,
    }),
    null,
    "No catalog information means no invented vibe",
  );
  const passageInput = features.encodeMeasures(
    [repeat(CALM, 8), repeat(CALM, 8), repeat(BATTLE, 8), repeat(BATTLE, 8)].map((t) =>
      features.measureText(t),
    ),
  );
  const chapter = vibe.applyVibe({
    edition,
    base,
    basis: "catalog_prior",
    spine: "3",
    vibeParam: passageInput,
    paidChapter: false,
  });
  assert.equal(chapter.override.arc.length, 4);
  assert.equal(chapter.disclosure.chapter, "text_model");
  assert.ok(chapter.override.duration.estimatedSeconds > 0);
  assert.equal(chapter.override.duration.method, "section_sum");
  const [p0, , p2] = chapter.override.arc.map((s) => s.profile);
  assert.ok(p2.tension.value > p0.tension.value, "The battle passage raises tension");
  assert.ok(
    ["scene:war", "scene:violence", "scene:fear"].some((t) =>
      p2.sensoryAtmosphere.value.includes(t),
    ) && !p0.sensoryAtmosphere.value.some((t) => ["scene:war", "scene:violence"].includes(t)),
    "Passages carry scene cues for audio matching",
  );
  assert.throws(
    () =>
      vibe.applyVibe({
        edition,
        base,
        basis: "catalog_prior",
        spine: "3",
        vibeParam: "not-valid",
        paidChapter: false,
      }),
    /Invalid passage measurements/,
  );
  assert.equal(
    vibe.applyVibe({
      edition: { ...edition, language: "fr" },
      base,
      basis: "catalog_prior",
      spine: "3",
      vibeParam: passageInput,
      paidChapter: false,
    }).override,
    null,
    "The English word list never plans passages of other languages",
  );
  assert.equal(
    vibe.applyVibe({
      edition,
      base,
      basis: "paid_analysis",
      spine: "3",
      vibeParam: passageInput,
      paidChapter: true,
    }).override,
    null,
    "A paid chapter analysis wins over passage estimates",
  );
  const paid = core.emptyLiteraryProfile();
  paid.energy = { value: 0.8, confidence: 0.7, evidence: ["catalog"] };
  paid.moods = { value: ["heroic"], confidence: 0.7, evidence: ["catalog"] };
  const kept = vibe.applyVibe({
    edition,
    base: paid,
    basis: "paid_analysis",
    spine: null,
    vibeParam: null,
    paidChapter: false,
  });
  assert.deepEqual(kept.profile.moods, paid.moods, "Paid analysis dimensions are kept");
  assert.equal(kept.profile.energy.value, 0.8);
  const stale = vibe.discountProfile(paid, vibe.STALE_ANALYSIS_DISCOUNT);
  assert.ok(Math.abs(stale.energy.confidence - 0.56) < 1e-9);

  // --- Scene bridge in the matching engine -----------------------------------
  const recording = (i, sea) => ({
    id: "cm_" + i,
    audio: {
      semantics: {
        scenes: [
          { label: "sea", similarity: sea },
          { label: "calm", similarity: 0.2 },
        ],
      },
    },
  });
  const few = Array.from({ length: 19 }, (_, i) => recording(i, i / 100));
  assert.equal(engine.standardizeSceneScores(few), 0);
  assert.equal(few[0].sceneZ, undefined, "Too few analyzed recordings: no scene signal");
  const many = Array.from({ length: 30 }, (_, i) => recording(i, i / 100));
  assert.equal(engine.standardizeSceneScores(many), 30);
  assert.ok(engine.sceneFit(["scene:sea"], many[29]) > 0.8);
  assert.ok(engine.sceneFit(["scene:sea"], many[0]) < 0.2);
  assert.equal(engine.sceneFit(["scene:sea"], many[15]) > 0.4, true);
  assert.equal(engine.sceneFit(["moonlight"], many[29]), null, "Non-scene tags are ignored");
  assert.equal(many[0].sceneZ.calm, undefined, "Constant phrases carry no signal");

  // --- Playlist route for books without a fresh analysis ----------------------
  const env = localBindings(root);
  await api.handleCoveApi(new Request("https://cove.test/api/fore/catalog"), env);
  const product = await env.DB.prepare(
    "SELECT p.id,p.source_external_id,p.edition_id FROM products p WHERE p.storefront_status='active' AND p.source_name='gutenberg' ORDER BY p.id LIMIT 1",
  ).first();
  assert.ok(product, "Fixture catalog has a public-domain book");
  await env.DB.prepare(
    "UPDATE gutenberg_source_cache SET copyright=0,commercial_use_status='approved',subjects_json=?,bookshelves_json=? WHERE id=?",
  )
    .bind(JSON.stringify(["Horror tales", "Ghost stories"]), "[]", product.source_external_id)
    .run();
  await env.DB.prepare("UPDATE editions SET language='en' WHERE id=?")
    .bind(product.edition_id)
    .run();
  const playlist = async (query) =>
    (
      await literary.handleLiteraryProfiles(
        new Request("https://cove.test/" + query),
        env,
        `/books/${product.id}/literary-profile/playlist`,
        "US",
      )
    ).json();
  const estimate = await playlist("?mode=atmosphere");
  assert.equal(estimate.status, "pending", "The public profile still says pending");
  assert.notEqual(
    estimate.reason,
    "literary_analysis_pending",
    "Music no longer waits for paid analysis",
  );
  assert.equal(estimate.vibe.basis, "catalog_prior");
  assert.ok(
    estimate.limitations.some((l) => /catalog subjects and description/.test(l)),
    "Estimated basis is disclosed",
  );
  const passages = await playlist("?spine=2&vibe=" + passageInput);
  assert.equal(passages.vibe.chapter, "text_model");
  assert.equal(passages.vibe.passages, 4);
  assert.equal(passages.scope.effective, "chapter_passages");
  assert.equal(passages.scope.duration, "chapter");
  await assert.rejects(playlist("?spine=2&vibe=%21%21"), /Invalid passage measurements/);
  // A paid analysis whose catalog row changed since is reused at lower confidence.
  const analyzed = core.emptyLiteraryProfile();
  analyzed.moods = { value: ["serene"], confidence: 0.7, evidence: ["catalog"] };
  analyzed.energy = { value: 0.2, confidence: 0.7, evidence: ["catalog"] };
  await env.DB.prepare(
    "INSERT INTO literary_profiles(product_id,fingerprint,policy_version,status,profile_json,coverage,revision,updated_at) VALUES(?,?,?,?,?,?,1,?)",
  )
    .bind(
      product.id,
      "stale-fingerprint",
      core.PROFILE_POLICY,
      "analyzed",
      JSON.stringify(analyzed),
      "isolated_samples",
      new Date().toISOString(),
    )
    .run();
  const reused = await playlist("?mode=atmosphere");
  assert.equal(reused.vibe.basis, "stale_paid_analysis");
  assert.deepEqual(reused.target.emotionalCharacter, ["serene"], "Stale analysis moods are reused");
  assert.ok(reused.limitations.some((l) => /predates a catalog change/.test(l)));
  // Opening the soundtrack of a book that only has an estimate records demand
  // (once per day, no reader identity); that is what admits it to paid analysis.
  await env.DB.prepare("DELETE FROM literary_profiles WHERE product_id=?").bind(product.id).run();
  await literary.runLiteraryProfileTick(env, {
    maxSeeds: 100,
    maxPrepares: 0,
    maxDeferredSections: 0,
    maxInferences: 0,
  });
  assert.equal(
    (
      await env.DB.prepare("SELECT status FROM literary_profiles WHERE product_id=?")
        .bind(product.id)
        .first()
    ).status,
    "provisional",
  );
  const fresh = await playlist("?mode=atmosphere");
  assert.equal(fresh.vibe.basis, "catalog_prior");
  await playlist("?mode=focus");
  const demand = await env.DB.prepare("SELECT * FROM literary_demand").all();
  assert.equal(demand.results.length, 1);
  assert.equal(demand.results[0].product_id, product.id);
  assert.equal(demand.results[0].request_days, 1);
  assert.deepEqual(
    Object.keys(demand.results[0]).sort(),
    ["edition_id", "first_requested_at", "last_requested_day", "product_id", "request_days"],
    "Demand stores no reader data",
  );

  console.log(
    "Vibe model: lexicon, deterministic measurements, URL encoding, held-out gates, passage planning, scene bridge, estimate/stale playlist routes and reader-demand recording passed.",
  );
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
