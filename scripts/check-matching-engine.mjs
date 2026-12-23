import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { localBindings } from "./local-api.mjs";
import { trainRanker } from "./matching/train-ranker.mjs";
import { auditRankerEvidence } from "./matching/audit-human-ranker.mjs";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "cove-matching-"));
try {
  fs.cpSync("drizzle", path.join(root, "drizzle"), { recursive: true });
  await build({
    entryPoints: [
      "matching-engine",
      "matching.server",
      "matching-catalog.server",
      "literary-profile",
      "literary-profiles.server",
      "music-profiles.server",
      "music-profile",
      "account-management.server",
      "listening-adaptation",
      "soundtrack-alignment",
      "api.server",
    ].map((n) => `src/features/fore/${n}.ts`),
    bundle: true,
    platform: "node",
    format: "esm",
    outdir: root,
    outExtension: { ".js": ".mjs" },
    logLevel: "silent",
  });
  const core = await import(path.join(root, "matching-engine.mjs"));
  const server = await import(path.join(root, "matching.server.mjs"));
  const catalog = await import(path.join(root, "matching-catalog.server.mjs"));
  const literary = await import(path.join(root, "literary-profile.mjs"));
  const literaryServer = await import(path.join(root, "literary-profiles.server.mjs"));
  const music = await import(path.join(root, "music-profiles.server.mjs"));
  const musicCore = await import(path.join(root, "music-profile.mjs"));
  const account = await import(path.join(root, "account-management.server.mjs"));
  const api = await import(path.join(root, "api.server.mjs"));
  const adapt = await import(path.join(root, "listening-adaptation.mjs"));
  const align = await import(path.join(root, "soundtrack-alignment.mjs"));
  const env = localBindings(root),
    now = new Date().toISOString();
  await api.handleCoveApi(new Request("https://cove.test/api/fore/catalog"), env);
  const product = await env.DB.prepare(
    "SELECT id FROM products WHERE storefront_status='active' ORDER BY id LIMIT 1",
  ).first();
  const profile = literary.emptyLiteraryProfile();
  profile.moods = { value: ["reflective", "melancholic"], confidence: 0.9, evidence: ["text"] };
  profile.sensoryAtmosphere = {
    value: ["delicate", "fragile", "uncanny"],
    confidence: 0.9,
    evidence: ["text"],
  };
  profile.energy = { value: 0.25, confidence: 0.9, evidence: ["text"] };
  profile.tension = { value: 0.2, confidence: 0.9, evidence: ["text"] };
  profile.valence = { value: -0.4, confidence: 0.9, evidence: ["text"] };
  profile.musicalAffinity.confidence = 0.9;
  profile.musicalAffinity.value.instruments = ["piano"];
  profile.listening.maxEnergy = 0.8;
  const duration = {
    policy: "cove-reading-time-v2",
    estimatedMinutes: 3,
    estimatedSeconds: 180,
    rangeMinutes: [2, 5],
    rangeSeconds: [120, 300],
    confidence: 0.9,
    lowerBoundOnly: false,
    method: "epub_text",
  };
  const context = {
    productId: product.id,
    fingerprint: "book-pin",
    status: "analyzed",
    profile,
    readingTime: duration,
    chapterFallback: false,
    trainingEligible: true,
    sections: [
      {
        section_id: "s1",
        profile_json: JSON.stringify(profile),
        reading_time_json: JSON.stringify({
          ...duration,
          estimatedMinutes: 1,
          estimatedSeconds: 60,
          rangeMinutes: [1, 2],
          rangeSeconds: [40, 100],
        }),
      },
      {
        section_id: "s2",
        profile_json: JSON.stringify(profile),
        reading_time_json: JSON.stringify({
          ...duration,
          estimatedMinutes: 2,
          estimatedSeconds: 120,
          rangeMinutes: [1, 3],
          rangeSeconds: [80, 200],
        }),
      },
    ],
  };
  const reports = new Map();
  const makeReport = (id, energy = 0.2, mood = "wistful") => ({
    policy: musicCore.MUSIC_POLICY,
    sourceSha1: createHash("sha1").update(id).digest("hex"),
    sha256: createHash("sha256").update(id).digest("hex"),
    bytes: 2000,
    durationSeconds: 60,
    decodedFully: true,
    analyzer: "synthetic matching fixture",
    measuredAt: now,
    loudness: { integratedLufs: -25, truePeakDbfs: -2, loudnessRangeLu: 4, rmsDynamicRangeDb: 6 },
    signal: {
      spectralCentroidHz: 500,
      spectralRolloffHz: 1200,
      spectralFlatness: 0.1,
      zeroCrossingRate: 0.1,
      onsetsPerSecond: 0.4,
      tempoBpm: null,
      tempoConfidence: 0,
      tonalEntropy: 0.5,
      abruptTransitionRate: 0.02,
      rhythmicActivity: 0.1,
      energy,
    },
    structure: {
      binSeconds: 30,
      timeline: [
        { start: 0, end: 30, rmsDbfs: -25, centroidHz: 500, onsets: 3 },
        { start: 30, end: 60, rmsDbfs: -25, centroidHz: 500, onsets: 3 },
      ],
      quietSections: [],
      climaxes: [],
      transitionPoints: [],
    },
    semantics: {
      model: musicCore.CLAP_MODEL,
      revision: musicCore.CLAP_REVISION,
      method: "zero_shot_audio_text_similarity",
      scoreMeaning: "uncalibrated_cosine_similarity",
      sampledSeconds: 20,
      windows: [
        { start: 0, end: 10 },
        { start: 50, end: 60 },
      ],
      moods: [{ label: mood, similarity: 0.4 }],
      nuance: ["delicate and fragile", "slightly uncanny"],
      dimensions: {
        valence: 0.3,
        arousal: 0.2,
        acousticness: 0.9,
        vocalPresence: 0.1,
        ensembleSize: "solo",
        scale: "intimate",
        texture: ["sparse open texture"],
        instruments: ["piano"],
      },
      confidence: 0.6,
    },
    limitations: ["Synthetic regression fixture, not a human accuracy benchmark."],
  });
  // 360 ready recordings prove matching does not inherit the public list's 300 cap.
  async function addFixture(
    i,
    energy = i === 360 ? 0.2 : 0.28,
    mood = i === 360 ? "melancholic" : "playful",
  ) {
    const id = `cm_${i}`,
      report = makeReport(id, energy, mood);
    reports.set(id, report);
    await env.DB.prepare(
      "INSERT INTO soundtrack_recordings(id,source_title,source_page_url,source_file_url,source_sha1,source_size,mime,title,performer,composer,license_code,license_url,license_statement,attribution_text,evidence_json,discovered_at,updated_at,status,storage_key,storage_sha1,storage_bytes,quality_status,source_snapshot_key,reviewed_at,quality_report_json,allowed_territories_json,has_vocals,energy) VALUES(?,?,'https://commons.wikimedia.org/wiki/File:Fixture','https://upload.wikimedia.org/fixture',?,2000,'audio/ogg',?,'Fixture performer','Fixture composer','CC0','https://creativecommons.org/publicdomain/zero/1.0/','CC0','Fixture attribution','{}',?,?,'ready',?,?,2000,'passed','fixture-evidence',?,?,'[\"US\"]',0,0.2)",
    )
      .bind(
        id,
        id,
        report.sourceSha1,
        `Fixture ${i}`,
        now,
        now,
        id + ".ogg",
        report.sourceSha1,
        now,
        JSON.stringify({ sha256: report.sha256, durationSeconds: 60 }),
      )
      .run();
  }
  for (let i = 1; i <= 360; i++) await addFixture(i);
  for (let i = 0; i < 4; i++) await music.seedMusicProfiles(env, 100);
  for (const [id, report] of reports) {
    musicCore.validateMusicReport(report);
    await env.DB.prepare(
      "UPDATE music_profiles SET status='analyzed',profile_json=? WHERE recording_id=?",
    )
      .bind(
        JSON.stringify({
          audioAnalysis: report,
          analysisCoverage: { fullSignal: true, semantic: "sampled", semanticFraction: 1 / 3 },
        }),
        id,
      )
      .run();
  }
  // A globally low-ranked motif must still reach the planner when it is an
  // excellent fit at a later narrative checkpoint. All choices remain drawn
  // from the globally eligible catalog and no candidate repeats.
  const toyRanked = Array.from({ length: 120 }, (_, i) => ({ id: `r_${i}` }));
  const later = structuredClone(profile);
  later.moods.value = ["tense"];
  const selected = core.selectNarrativeCandidates(
    toyRanked,
    [profile, later],
    (passage, candidate) =>
      passage === later && candidate.id === "r_119" ? 1 : -Number(candidate.id.slice(2)),
  );
  assert.equal(selected.length, 80);
  assert.equal(new Set(selected.map((r) => r.id)).size, 80);
  assert.ok(
    selected.some((r) => r.id === "r_119"),
    "Later-scene local matches cannot disappear behind the global top-80 cutoff",
  );
  assert.deepEqual(selected.slice(0, 40), toyRanked.slice(0, 40));
  assert.deepEqual(
    core.selectNarrativeCandidates(toyRanked, [], () => 1),
    toyRanked.slice(0, 80),
    "Missing chapter evidence falls back to the existing exhaustive global shortlist",
  );
  assert.deepEqual(
    core.selectNarrativeCandidates(toyRanked, [profile, later], (p, r) =>
      p === later && r.id === "r_119" ? 1 : -Number(r.id.slice(2)),
    ),
    selected,
    "Arc-aware retrieval is deterministic for fixed book and recording inputs",
  );
  const eligible = await catalog.loadMatchingRecordings(env, "US", profile, "atmosphere");
  assert.equal(eligible.recordings.length, 360);
  assert.equal(eligible.retrieval.exhaustive, true);
  const request = (query = "", method = "GET", body) =>
    new Request("https://cove.test/api/fore/books/fixture/literary-profile/playlist" + query, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const result = await server.buildMatchingPlaylist(request(), env, "US", context);
  assert.equal(
    result.matches[0].id,
    "cm_360",
    "Actual audio compatibility beats identical catalog mood/energy tags beyond item 300",
  );
  assert.equal(result.playlist.durationSeconds, 180);
  assert.equal(result.playlist.tracks.length, 3);
  assert.equal(new Set(result.playlist.tracks.map((t) => t.id)).size, 3);
  // Each planned piece carries the slice of text it was chosen for.
  {
    const anchors = result.playlist.tracks.map((t) => t.anchor);
    assert.equal(anchors[0].start, 0);
    for (let i = 0; i < anchors.length; i++) {
      assert.ok(anchors[i].end > anchors[i].start, "Anchors have positive length");
      if (i) assert.equal(anchors[i].start, anchors[i - 1].end, "Anchors are contiguous");
    }
    const later = await server.buildMatchingPlaylist(request("?progress=0.5"), env, "US", context);
    assert.equal(later.playlist.tracks[0].anchor.start, 0.5, "Plans start where the reader is");
  }
  // Position-anchored playback: slow, normal and fast readers.
  {
    // Three 120 s pieces planned for 0-0.1, 0.1-0.2, 0.2-0.3 of a 1,200 s chapter.
    const queue = [0, 1, 2].map((n) => ({
      id: "t" + n,
      anchor: { start: n / 10, end: (n + 1) / 10 },
      recording: { durationSeconds: 120 },
    }));
    const t0 = 1_000_000;
    const samples = (rate, minutes) => {
      let list = [];
      for (let m = 0; m <= minutes; m++)
        list = align.addPaceSample(list, { at: t0 + m * 60_000, progress: rate * m * 60 });
      return list;
    };
    const planned = 1 / 1200;
    // On pace: after the first piece (2 min) the reader is at 0.1, so piece 2 plays.
    assert.deepEqual(align.alignQueue(queue, 1, 0.1, samples(planned, 2), t0 + 120_000), {
      kind: "play",
      index: 1,
    });
    // Slow (a third of the pace): after 2 min the reader is at 0.033. The next
    // piece's passage is ~4 min away at their pace, so a filler plays first,
    // sized to that wait; the climax-like later piece is not played early.
    const slow = align.alignQueue(queue, 1, 0.0333, samples(planned / 3, 2), t0 + 120_000);
    assert.equal(slow.kind, "filler");
    assert.equal(slow.index, 1);
    assert.ok(
      slow.seconds > 200 && slow.seconds < 260,
      "Filler lasts until the passage: " + slow.seconds,
    );
    // Fast (three times the pace): the reader is at 0.25 after 2 min. Piece 2
    // (0.1-0.2) is already behind them and is skipped; piece 3 plays.
    assert.deepEqual(align.alignQueue(queue, 1, 0.25, samples(planned * 3, 2), t0 + 120_000), {
      kind: "play",
      index: 2,
    });
    // Past everything queued: ask for a continuation from where they are.
    assert.deepEqual(align.alignQueue(queue, 1, 0.6, [], t0), { kind: "exhausted" });
    // A small gap is not worth a separate piece.
    assert.equal(align.alignQueue(queue, 1, 0.08, [], t0).kind, "play");
    // A paused reader: pace is bounded at a quarter of the plan, fillers at 30 min.
    const paused = align.alignQueue(
      queue,
      1,
      0.02,
      [
        { at: t0, progress: 0.02 },
        { at: t0 + 1, progress: 0.0201 },
      ],
      t0 + 9 * 60_000,
    );
    assert.equal(paused.kind, "filler");
    assert.ok(paused.seconds <= align.FILLER_MAX_SECONDS);
    // Without anchors (older replies), the queue plays in order as before.
    assert.deepEqual(
      align.alignQueue([{ id: "x", recording: { durationSeconds: 100 } }], 0, 0.9, [], t0),
      { kind: "play", index: 0 },
    );
    // Going back in the book restarts pace measurement.
    assert.equal(
      align.addPaceSample(samples(planned, 3), { at: t0 + 240_000, progress: 0.01 }).length,
      1,
    );
  }
  // Continuation: heard recordings are left out while unheard matches remain,
  // and repeats are allowed only once every match has been heard.
  {
    const first = result.playlist.tracks.map((t) => t.id);
    const next = await server.buildMatchingPlaylist(
      request("?played=" + first.join(",")),
      env,
      "US",
      context,
    );
    assert.ok(next.playlist.tracks.length > 0, "The continuation has music");
    assert.ok(
      next.playlist.tracks.every((t) => !first.includes(t.id)),
      "No recording just heard is replayed while new matches remain",
    );
    assert.equal(next.continuation.repeats, false);
    assert.equal(next.excluded.already_played, first.length);
    assert.notEqual(next.inputFingerprint, result.inputFingerprint);
    const pool = [{ id: "a" }, { id: "b" }];
    assert.deepEqual(core.continueWithoutRepeats(pool, new Set(["a"])), {
      scored: [{ id: "b" }],
      repeats: false,
      skipped: 1,
    });
    assert.deepEqual(
      core.continueWithoutRepeats(pool, new Set(["a", "b"])),
      { scored: pool, repeats: true, skipped: 0 },
      "Once everything has been heard, repeats instead of silence",
    );
    assert.deepEqual(core.continueWithoutRepeats([], new Set(["a"])).scored, []);
    await assert.rejects(
      () => server.buildMatchingPlaylist(request("?played=bad%20id"), env, "US", context),
      /Invalid playlist options/,
    );
  }
  assert.ok(
    result.playlist.tracks.every(
      (t) => t.recording.attribution && t.recording.licenseUrl && !("audio" in t.recording),
    ),
  );
  assert.equal(
    (await server.buildMatchingPlaylist(request(), env, "US", context)).inputFingerprint,
    result.inputFingerprint,
    "Identical evidence produces a stable matching fingerprint",
  );
  const evolving = structuredClone(context);
  evolving.sections[0].profile_json = JSON.stringify({
    ...profile,
    moods: { ...profile.moods, value: ["warm"] },
  });
  assert.notEqual(
    (await server.buildMatchingPlaylist(request(), env, "US", evolving)).inputFingerprint,
    result.inputFingerprint,
    "An evolving chapter analysis changes the matching fingerprint without a source change",
  );
  const recount = { ...context, readingTime: { ...duration, estimatedSeconds: 210 } };
  assert.notEqual(
    (await server.buildMatchingPlaylist(request(), env, "US", recount)).inputFingerprint,
    result.inputFingerprint,
    "Duration recounts invalidate the matching snapshot",
  );
  const stored = await env.DB.prepare(
    "SELECT profile_json FROM music_profiles WHERE recording_id='cm_360'",
  ).first();
  const remeasured = JSON.parse(stored.profile_json);
  remeasured.audioAnalysis.signal.energy = 0.21;
  await env.DB.prepare("UPDATE music_profiles SET profile_json=? WHERE recording_id='cm_360'")
    .bind(JSON.stringify(remeasured))
    .run();
  assert.notEqual(
    (await server.buildMatchingPlaylist(request(), env, "US", context)).inputFingerprint,
    result.inputFingerprint,
    "Audio analysis changes cannot share a stale matching fingerprint",
  );
  await env.DB.prepare("UPDATE music_profiles SET profile_json=? WHERE recording_id='cm_360'")
    .bind(stored.profile_json)
    .run();
  const chapter = await server.buildMatchingPlaylist(request("?spine=1&mode=focus"), env, "US", {
    ...context,
    sections: [context.sections[1]],
  });
  assert.equal(
    chapter.readingTime.estimatedSeconds,
    120,
    "Chapter uses its own seconds, not whole-book duration",
  );
  assert.equal(chapter.playlist.targetSeconds, 120);
  await assert.rejects(
    () => server.buildMatchingPlaylist(request("?mode=bogus"), env, "US", context),
    /Invalid playlist options/,
  );
  const quiet = eligible.recordings.find((r) => r.id === "cm_360"),
    options = { mode: "focus", vocals: "none", progress: 0, maxTracks: 10 };
  assert.equal(
    core.scoreRecording(
      profile,
      { ...quiet, hasVocals: null },
      options,
      core.readingDuration(duration),
    ).excluded,
    "instrumental_requirement",
  );
  assert.equal(
    core.scoreRecording(
      profile,
      { ...quiet, audio: { ...quiet.audio, signal: { ...quiet.audio.signal, energy: 0.9 } } },
      options,
      core.readingDuration(duration),
    ).excluded,
    "energy_ceiling",
  );
  const otherPerformance = structuredClone(quiet);
  otherPerformance.audio.signal.energy = 0.7;
  assert.equal(
    core.scoreRecording(profile, otherPerformance, options, core.readingDuration(duration))
      .excluded,
    "energy_ceiling",
    "Same composition can have an unsuitable performance",
  );
  const unknown = literary.emptyLiteraryProfile();
  assert.equal(
    core.scoreRecording(unknown, quiet, options, core.readingDuration(duration)).excluded,
    "insufficient_literary_evidence",
  );
  const ranked = result.matches.map((m) =>
    core.scoreRecording(
      profile,
      eligible.recordings.find((r) => r.id === m.id),
      { ...options, mode: "atmosphere" },
      core.readingDuration(duration),
    ),
  );
  const duplicate = structuredClone(ranked[0]);
  duplicate.id = "duplicate";
  duplicate.recording = { ...duplicate.recording, id: "duplicate" };
  const sequence = core.sequencePlaylist(
    [ranked[0], duplicate],
    profile,
    options,
    core.readingDuration(duration),
    [],
  );
  assert.equal(
    sequence.tracks.length,
    1,
    "The same exact master cannot repeat under a different ID",
  );
  assert.equal(sequence.coversEstimatedSession, false);
  const lowerBound = core.sequencePlaylist(
    ranked,
    profile,
    options,
    { ...core.readingDuration(duration), lowerBoundOnly: true },
    [],
  );
  assert.equal(lowerBound.fullRemainingBookPlanned, false);
  const warmProfile = structuredClone(profile),
    darkProfile = structuredClone(profile);
  warmProfile.moods.value = ["warm", "tender"];
  warmProfile.tension.value = 0.05;
  darkProfile.moods.value = ["tense", "menacing"];
  darkProfile.tension.value = 0.9;
  const warmRecording = structuredClone(quiet),
    darkRecording = structuredClone(quiet);
  warmRecording.id = "warm";
  warmRecording.title = "Warm";
  warmRecording.composer = "Composer A";
  darkRecording.id = "dark";
  darkRecording.title = "Dark";
  darkRecording.composer = "Composer B";
  warmRecording.audio.sourceSha1 = "a".repeat(40);
  darkRecording.audio.sourceSha1 = "b".repeat(40);
  warmRecording.audio.semantics.moods = [
    { label: "warm", similarity: 0.4 },
    { label: "romantic", similarity: 0.4 },
  ];
  darkRecording.audio.semantics.moods = [
    { label: "tense", similarity: 0.4 },
    { label: "menacing", similarity: 0.4 },
  ];
  const neutralProfile = structuredClone(profile);
  neutralProfile.moods.value = ["warm", "tense"];
  neutralProfile.tension.value = 0.5;
  const arc = [
    { sectionId: "warm", seconds: 60, profile: warmProfile },
    { sectionId: "dark", seconds: 60, profile: darkProfile },
  ];
  const arcDuration = { ...core.readingDuration(duration), estimatedSeconds: 120 };
  const arcOptions = { ...options, mode: "immersion" };
  const arcCandidates = [warmRecording, darkRecording].map((r) =>
    core.scoreRecording(neutralProfile, r, arcOptions, arcDuration),
  );
  const arcSequence = core.sequencePlaylist(
    arcCandidates,
    neutralProfile,
    arcOptions,
    arcDuration,
    arc,
  );
  assert.deepEqual(
    arcSequence.tracks.map((t) => t.id),
    ["warm", "dark"],
    "Order follows chapter emotional targets, not just one book-wide score",
  );
  const advanced = core.sequencePlaylist(
    arcCandidates,
    neutralProfile,
    { ...arcOptions, progress: 0.5 },
    arcDuration,
    arc,
  );
  assert.equal(
    advanced.tracks[0].id,
    "dark",
    "Reading progress changes the next passage's musical context",
  );
  const loudTransition = structuredClone(darkRecording);
  loudTransition.audio.entry.rmsDbfs = 0;
  const smoother = structuredClone(darkRecording);
  smoother.id = "smooth";
  smoother.audio.sourceSha1 = "c".repeat(40);
  const transitions = core.sequencePlaylist(
    [
      core.scoreRecording(warmProfile, warmRecording, arcOptions, arcDuration),
      core.scoreRecording(warmProfile, loudTransition, arcOptions, arcDuration),
      core.scoreRecording(warmProfile, smoother, arcOptions, arcDuration),
    ],
    warmProfile,
    arcOptions,
    arcDuration,
    [],
  );
  assert.ok(
    !transitions.tracks.some((t) => t.id === loudTransition.id),
    "Abrupt measured entries lose to equally compatible smoother recordings",
  );
  const pinned = quiet.fingerprint;
  await env.DB.prepare(
    "UPDATE soundtrack_recordings SET composer='Changed provenance' WHERE id='cm_360'",
  ).run();
  assert.equal(
    (await catalog.loadMatchingRecordings(env, "US", profile, "atmosphere", [quiet.id])).recordings
      .length,
    0,
    "Catalog change withdraws stale matching input immediately",
  );
  await env.DB.prepare(
    "UPDATE soundtrack_recordings SET composer='Fixture composer' WHERE id='cm_360'",
  ).run();
  assert.equal(
    (await catalog.loadMatchingRecordings(env, "US", profile, "atmosphere", [quiet.id]))
      .recordings[0].fingerprint,
    pinned,
  );
  await env.DB.prepare(
    "UPDATE soundtrack_recordings SET allowed_territories_json='[\"GB\"]' WHERE id='cm_360'",
  ).run();
  assert.equal(
    (await catalog.loadMatchingRecordings(env, "US", profile, "atmosphere", [quiet.id])).recordings
      .length,
    0,
  );
  await env.DB.prepare(
    "UPDATE soundtrack_recordings SET allowed_territories_json='[\"US\"]' WHERE id='cm_360'",
  ).run();
  await env.DB.prepare("UPDATE soundtrack_recordings SET status='revoked' WHERE id='cm_360'").run();
  assert.equal(
    (await catalog.loadMatchingRecordings(env, "US", profile, "atmosphere", [quiet.id])).recordings
      .length,
    0,
  );
  await env.DB.prepare("UPDATE soundtrack_recordings SET status='ready' WHERE id='cm_360'").run();
  await env.DB.prepare(
    "UPDATE music_profiles SET status='provisional' WHERE recording_id='cm_1'",
  ).run();
  assert.equal(
    await env.DB.prepare(
      "SELECT recording_id FROM matching_audio_index WHERE recording_id='cm_1'",
    ).first(),
    null,
    "Policy invalidation clears materialized features",
  );
  // Identity and explicit feedback stay private and cannot become editorial labels.
  for (const id of ["matching-alice", "matching-bob"])
    await env.DB.prepare("INSERT INTO profiles(user_id,name,created_at) VALUES(?,?,?)")
      .bind(id, id, now)
      .run();
  const alice = {
    id: "matching-alice",
    name: "Alice",
    email: "alice@test.invalid",
    registered: true,
  };
  const bob = { ...alice, id: "matching-bob" };
  const call = (route, method, body, identity = alice) =>
    server.handleMatchingAdministration(
      request("", method, body),
      env,
      route,
      "US",
      identity,
      async () => context,
    );
  await assert.rejects(
    () =>
      call(
        "/matching/feedback",
        "POST",
        { productId: product.id, recordingId: quiet.id, reason: "poor_fit" },
        null,
      ),
    /Sign in/,
  );
  await call("/matching/feedback", "POST", {
    productId: product.id,
    recordingId: quiet.id,
    reason: "poor_fit",
  });
  // Reader pace: a signed-in reader's measured sessions retime the playlist;
  // guests and readers without enough history keep the population estimate.
  const guestPlan = await server.buildMatchingPlaylist(request(), env, "US", context);
  assert.equal(guestPlan.readerPace.source, "population");
  await env.DB.prepare("INSERT INTO profiles(user_id,name,created_at) VALUES(?,?,?)")
    .bind("matching-carol", "carol", now)
    .run();
  const carol = { ...alice, id: "matching-carol" };
  const sessionAt = new Date(Date.now() - 86400000).toISOString();
  await env.DB.prepare(
    "INSERT INTO reading_sessions(id,user_id,book_id,mode,started_at,ended_at,active_seconds,words_read) VALUES(?,?,?,?,?,?,?,?)",
  )
    .bind(
      crypto.randomUUID(),
      "matching-carol",
      "another-book",
      "read",
      sessionAt,
      sessionAt,
      7200,
      15000,
    )
    .run();
  const slowPlan = await server.buildMatchingPlaylist(request(), env, "US", context, carol);
  assert.equal(slowPlan.readerPace.source, "recent_reading");
  assert.ok(slowPlan.readerPace.wordsPerMinute < 140, "a 125 wpm reader is measured as slow");
  assert.ok(
    slowPlan.readingTime.estimatedSeconds > guestPlan.readingTime.estimatedSeconds * 1.7,
    "a slow reader's chapter lasts longer, so the music covers it",
  );
  assert.notEqual(slowPlan.inputFingerprint, guestPlan.inputFingerprint);
  const noHistory = await server.buildMatchingPlaylist(request(), env, "US", context, bob);
  assert.equal(noHistory.readerPace.source, "population");
  const aliceResult = await server.buildMatchingPlaylist(request(), env, "US", context, alice);
  assert.ok(!aliceResult.matches.some((m) => m.id === quiet.id));
  assert.equal(
    (await server.buildMatchingPlaylist(request(), env, "US", context, bob)).matches[0].id,
    quiet.id,
  );
  assert.equal(
    (await env.DB.prepare("SELECT COUNT(*) count FROM matching_evaluations").first()).count,
    0,
  );
  // Listening adaptation: bounded, shrunk while evidence is thin, server-owned traits.
  {
    const loud = { energy: 0.7, labels: ["tense", "brass"] };
    const ev = (outcome, listenedSeconds, recordingId = "cm_9") => ({
      recordingId,
      outcome,
      listenedSeconds,
      durationSeconds: 200,
      targetEnergy: 0.3,
    });
    assert.equal(adapt.listeningSignal(ev("skipped", 5)), -1, "An early skip is a clear dislike");
    assert.equal(adapt.listeningSignal(ev("skipped", 120)), -0.4, "A late skip counts less");
    assert.equal(
      adapt.listeningSignal(ev("stopped", 150)),
      0.2,
      "Stopping reading is not a verdict",
    );
    let st = adapt.emptyAdaptation();
    for (let i = 0; i < 200; i++) st = adapt.updateAdaptation(st, ev("skipped", 5), loud);
    assert.equal(st.o, -0.2, "Intensity offset is bounded");
    assert.ok(st.a.tense < -0.9 && st.a.brass < -0.9);
    assert.deepEqual(st.s, ["cm_9"], "Early skips are remembered once");
    const one = adapt.effectiveAdaptation(
      adapt.updateAdaptation(adapt.emptyAdaptation(), ev("skipped", 5), loud),
    );
    assert.ok(Math.abs(one.energyOffset) < 0.01, "One event barely moves anything");
    assert.equal(adapt.effectiveAdaptation(adapt.emptyAdaptation()), undefined);
    const finished = adapt.updateAdaptation(adapt.emptyAdaptation(), ev("completed", 200), loud);
    assert.ok(
      finished.o > 0 && finished.s.length === 0,
      "Finishing a louder track raises intensity",
    );
    assert.deepEqual(adapt.decodeAdaptation(adapt.encodeAdaptation(st)), st);
    assert.equal(adapt.decodeAdaptation("e30"), null, "Malformed guest state is ignored");
    assert.equal(adapt.decodeAdaptation("A".repeat(3000)), null);
    const many = { ...adapt.emptyAdaptation(), n: 50 };
    for (let i = 0; i < 40; i++) many.a["label " + i] = 0;
    assert.equal(
      adapt.adaptationStateSchema.safeParse(many).success,
      false,
      "Label count is capped",
    );
    assert.ok(adapt.adaptedPreference(adapt.effectiveAdaptation(st), ["tense"]) >= 0.3);
    assert.equal(adapt.adaptedPreference(adapt.effectiveAdaptation(st), ["unknown"]), 0.5);
    // Guest: state round-trips through the device; nothing is stored server-side.
    const guestReply = await (
      await call("/matching/listening", "POST", { events: [ev("skipped", 4, quiet.id)] }, null)
    ).json();
    assert.equal(guestReply.applied, 1);
    assert.equal(guestReply.saved, false);
    assert.ok(guestReply.state);
    const guestAdapted = await server.buildMatchingPlaylist(
      request("?adapt=" + guestReply.state),
      env,
      "US",
      context,
    );
    assert.ok(
      !guestAdapted.matches.some((m) => m.id === quiet.id),
      "A guest's early skip is not replayed",
    );
    assert.equal(guestAdapted.excluded.recently_skipped, 1);
    const ignored = await server.buildMatchingPlaylist(request("?adapt=junk"), env, "US", context);
    assert.equal(ignored.options.adaptation, undefined, "Invalid guest state is ignored");
    await assert.rejects(
      () =>
        call(
          "/matching/listening",
          "POST",
          { events: [{ ...ev("skipped", 4), recordingId: "x" }] },
          null,
        ),
      /Invalid listening events/,
    );
    assert.equal(
      (
        await (
          await call(
            "/matching/listening",
            "POST",
            { events: [ev("skipped", 4, "cm_999999")] },
            null,
          )
        ).json()
      ).applied,
      0,
      "Unknown recordings cannot teach traits",
    );
    // Signed-in: stored with the account, exported, removable.
    const before = await server.buildMatchingPlaylist(request(), env, "US", context, bob);
    const stored = await (
      await call("/matching/listening", "POST", { events: [ev("completed", 200, quiet.id)] }, bob)
    ).json();
    assert.equal(stored.saved, true);
    assert.equal(stored.state, null, "Signed-in state is not handed to the client");
    const after = await server.buildMatchingPlaylist(request(), env, "US", context, bob);
    assert.equal(after.options.adaptation.events, 1);
    assert.notEqual(after.inputFingerprint, before.inputFingerprint);
    assert.ok(
      after.target.energy <= before.target.energy + 0.2 + 1e-9,
      "Adaptation never exceeds its bound",
    );
    const seen = await (await call("/matching/listening", "GET", undefined, bob)).json();
    assert.equal(seen.stored.n, 1, "A reader can read back exactly what is stored");
    await assert.rejects(() => call("/matching/listening", "GET", undefined, null), /Sign in/);
    await call("/matching/listening", "DELETE", undefined, bob);
    assert.equal(
      (await server.buildMatchingPlaylist(request(), env, "US", context, bob)).options.adaptation,
      undefined,
    );
    await call("/matching/listening", "POST", { events: [ev("completed", 200, quiet.id)] }, bob);
    await env.DB.prepare("DELETE FROM profiles WHERE user_id=?").bind(bob.id).run();
    assert.equal(
      (await env.DB.prepare("SELECT COUNT(*) n FROM matching_adaptation").first()).n,
      0,
      "Account deletion cascades",
    );
  }
  await call("/matching/preferences", "PUT", { mode: "focus", avoidRecordingIds: ["cm_2"] });
  const exported = await account.accountDataExport(env.DB, alice.id);
  assert.equal(exported.matching.feedback.length, 1);
  assert.ok(exported.matching.preferences.preferences_json.includes("focus"));
  await call("/matching/feedback", "DELETE");
  await env.DB.prepare("DELETE FROM profiles WHERE user_id=?").bind(alice.id).run();
  assert.equal(
    (
      await env.DB.prepare("SELECT COUNT(*) count FROM matching_preferences WHERE user_id=?")
        .bind(alice.id)
        .first()
    ).count,
    0,
  );
  // The trained path is exercised with SYNTHETIC fixtures, not reported as accuracy evidence.
  const examples = [];
  for (let i = 1; i <= 2500; i++) {
    const a = Object.fromEntries(core.featureNames.map((k) => [k, 0])),
      b = { ...a };
    a.mood = 1;
    b.energy = 1;
    examples.push({
      id: i,
      policy: core.MATCHING_POLICY,
      actor: "synthetic-fixture",
      product_id: product.id,
      book_fingerprint: "fixture",
      spine: "",
      mode: "atmosphere",
      book_family: `fixture_book_${i % 97}`,
      a: { workFamily: `fixture_work_${i % 101}`, features: a },
      b: { workFamily: `fixture_work_${(i * 7 + 3) % 103}`, features: b },
      preferred: "b",
      created_at: now,
    });
  }
  const artifact = await trainRanker(examples, core, "synthetic_regression_only");
  assert.ok(artifact.weights.energy > artifact.weights.mood);
  const diagnostic = auditRankerEvidence(examples, core, artifact.weights);
  assert.equal(
    diagnostic.conservativeReviewReady,
    false,
    "Synthetic tests are never a substitute for independently staffed listening judgments",
  );
  assert.equal(diagnostic.independentPrincipals, 1);
  const releaseGate = core.rankerReleaseEvidence(examples, artifact.weights);
  assert.equal(releaseGate.deployable, false);
  assert.equal(releaseGate.conditions.staffAuthoredOnly, false);

  assert.ok(diagnostic.holdouts.book.gainInterval);
  assert.ok(diagnostic.holdouts.composition.gainInterval);

  await assert.rejects(
    () => trainRanker(examples.slice(0, 20), core, "insufficient"),
    /Insufficient/,
  );
  const groups = core.evaluateRanker(examples, artifact.weights).subsets;
  const trainBooks = new Set(groups.train.map((r) => r.book_family)),
    trainWorks = new Set(groups.train.flatMap((r) => [r.a.workFamily, r.b.workFamily]));
  assert.ok(groups.bookHoldout.every((r) => !trainBooks.has(r.book_family)));
  assert.ok(
    groups.musicHoldout.every(
      (r) => !trainWorks.has(r.a.workFamily) && !trainWorks.has(r.b.workFamily),
    ),
  );
  const token = "fore_svc_musicfixture.longtestsecret";
  await env.DB.prepare(
    "INSERT INTO service_principals(id,name,owner_team,created_at,updated_at) VALUES('matching-editor','Fixture editor','Test',?,?)",
  )
    .bind(now, now)
    .run();
  await env.DB.prepare(
    "INSERT INTO service_principal_scopes(principal_id,scope,granted_at) VALUES('matching-editor','literary.profiles.manage',?)",
  )
    .bind(now)
    .run();
  await env.DB.prepare(
    "INSERT INTO service_principal_credentials(id,principal_id,token_prefix,token_sha256,created_at) VALUES('matching-editor-token','matching-editor','fore_svc_musicfixture',?,?)",
  )
    .bind(createHash("sha256").update(token).digest("hex"), now)
    .run();
  const admin = (route, method, body, resolved = context) =>
    server.handleMatchingAdministration(
      new Request("https://cove.test/api/fore" + route, {
        method,
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      env,
      route.split("?")[0],
      "US",
      null,
      async () => resolved,
    );
  await assert.rejects(
    () => admin("/admin/matching/models", "POST", { artifact, activate: true }),
    /authoritative/,
  );
  for (const row of examples)
    await env.DB.prepare(
      "INSERT INTO matching_evaluations(id,policy,actor,product_id,book_fingerprint,spine,mode,book_family,a_json,b_json,preferred,created_at) VALUES(?,?,'synthetic-fixture',?,?,?,?,?,?,?,?,?)",
    )
      .bind(
        row.id,
        row.policy,
        row.product_id,
        row.book_fingerprint,
        row.spine,
        row.mode,
        row.book_family,
        JSON.stringify(row.a),
        JSON.stringify(row.b),
        row.preferred,
        row.created_at,
      )
      .run();
  await assert.rejects(
    () => admin("/admin/matching/models", "POST", { artifact, activate: true }),
    /Independent human review/,
  );
  assert.equal(await server.activeMatchingRanker(env), undefined);
  await admin("/admin/matching/models", "DELETE");
  assert.equal(await server.activeMatchingRanker(env), undefined);
  await assert.rejects(
    () =>
      admin("/admin/matching/models", "POST", {
        artifact: {
          ...artifact,
          id: "tampered",
          weights: { ...artifact.weights, mood: 20, energy: 0 },
        },
        activate: true,
      }),
    /reproduce/,
  );
  const dispatched = await api.handleCoveApi(
    new Request("https://cove.test/api/fore/admin/matching/models", {
      headers: { authorization: "Bearer " + token },
    }),
    env,
  );
  assert.equal(
    dispatched.status,
    200,
    "Service-scoped matching administration is reachable through the full API",
  );
  const privateContext = { ...context, trainingEligible: false };
  await assert.rejects(
    () =>
      admin(
        "/admin/matching/evaluations",
        "POST",
        {
          productId: product.id,
          a: "cm_2",
          b: "cm_3",
          preferred: "a",
          bookFamily: "book",
          workFamilyA: "work2",
          workFamilyB: "work3",
          assessorKind: "human",
          judgmentId: "00000000-0000-4000-8000-000000000001",
        },
        privateContext,
      ),
    /Private imports/,
  );
  assert.equal(
    (
      await literaryServer.handleLiteraryProfiles(
        new Request("https://cove.test"),
        env,
        "/matching/preferences",
        "US",
        bob,
      )
    ).status,
    200,
    "New matching routes are reachable through the main backend dispatcher",
  );
  const judgment = {
    productId: product.id,
    a: "cm_2",
    b: "cm_3",
    preferred: "a",
    bookFamily: "editorial-book",
    workFamilyA: "editorial-work2",
    workFamilyB: "editorial-work3",
    assessorKind: "human",
    judgmentId: "00000000-0000-4000-8000-000000000002",
  };
  assert.equal(
    (await (await admin("/admin/matching/evaluations", "POST", judgment)).json()).saved,
    true,
  );
  assert.equal(
    (await (await admin("/admin/matching/evaluations", "POST", judgment)).json()).deduplicated,
    true,
    "Retrying the same judgment cannot inflate the training dataset",
  );
  const page = await (await admin("/admin/matching/evaluations?after=2499", "GET")).json();
  assert.equal(page.evaluations.length, 2);
  assert.ok(page.evaluations.at(-1).a.features && page.evaluations.at(-1).b.fingerprint);
  for (let i = 361; i <= 1010; i++) await addFixture(i, 0.2125, "melancholic");
  for (let i = 0; i < 14; i++) await music.seedMusicProfiles(env, 100);
  for (let i = 361; i <= 1010; i++)
    await env.DB.prepare(
      "UPDATE music_profiles SET status='analyzed',profile_json=? WHERE recording_id=?",
    )
      .bind(
        JSON.stringify({
          audioAnalysis: reports.get(`cm_${i}`),
          analysisCoverage: { fullSignal: true, semantic: "sampled", semanticFraction: 1 / 3 },
        }),
        `cm_${i}`,
      )
      .run();
  await env.DB.prepare(
    "UPDATE soundtrack_recordings SET status='revoked' WHERE CAST(SUBSTR(id,4) AS INTEGER)>360",
  ).run();
  const shortlisted = await catalog.loadMatchingRecordings(env, "US", profile, "atmosphere");
  assert.equal(shortlisted.retrieval.exhaustive, false);
  assert.equal(shortlisted.retrieval.method, "indexed_energy_and_mood_shortlist");
  assert.ok(
    shortlisted.recordings.some((r) => r.id === "cm_360"),
    "650 revoked nearest neighbors cannot crowd playable music out of a bounded shortlist",
  );
  assert.ok(shortlisted.recordings.every((r) => Number(r.id.slice(3)) <= 360));
  assert.ok(shortlisted.retrieval.retrieved <= 600);
  console.log(
    "Matching: actual-audio features, 360-record exhaustive and 1,010-index shortlist retrieval, chapter duration, abstention, live rights/fingerprint gates, sequencing, personal privacy and reproducible human-ranker activation passed. Training fixtures are synthetic, not perceptual accuracy measurements.",
  );
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
