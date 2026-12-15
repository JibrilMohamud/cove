import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { pathToFileURL } from "node:url";

const origin = "https://www.covereads.com";
const root = origin + "/api/fore";
// Inspect only the algorithm and presence of a key ID, never persist a
// bearer token, cookie, JWT claims, session identifier or user identifier.
async function proveIssuedSigningKey(context) {
  const cookies = (await context.cookies(origin)).filter((cookie) =>
    /^fore-auth(?:\.\d+)?$/.test(cookie.name),
  );
  const raw = cookies
    .sort((a, b) => Number(a.name.split(".")[1] || 0) - Number(b.name.split(".")[1] || 0))
    .map((cookie) => decodeURIComponent(cookie.value))
    .join("");
  let header;
  try {
    const payload = raw.startsWith("base64-")
      ? Buffer.from(raw.slice(7), "base64url").toString("utf8")
      : raw;
    const token = JSON.parse(payload).access_token;
    header = JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString("utf8"));
  } catch {
    throw Error("Unable to inspect issued JWT signing algorithm");
  }
  assert.ok(
    ["ES256", "RS256"].includes(header?.alg) && typeof header?.kid === "string" && header.kid,
    "Provider must issue an asymmetric JWT with a key identifier",
  );
  return header.alg;
}

async function proveEstablishedIdentity(context) {
  const samples = [];
  for (let i = 0; i < 3; i++) {
    const started = performance.now();
    const response = await context.request.get(root + "/account", { headers: { origin } });
    assert.equal(response.status(), 200);
    assert.ok((await response.json()).user?.id, "Established identity lost");
    const timing = response.headers()["server-timing"] || "";
    const count = (key) => {
      const match = timing.match(new RegExp("cove_identity_" + key + ';desc="([0-9]+)"'));
      assert.ok(match, "Missing identity receipt: " + key);
      return Number(match[1]);
    };
    assert.ok(timing.includes("cove_identity_local_jwt;dur=0"), "Local JWT path not used");
    const sample = {
      providerRequests: count("provider_requests"),
      primaryGateReads: count("gate_reads"),
      receiptWrites: count("receipt_writes"),
      totalMs: Math.round(performance.now() - started),
    };
    assert.equal(sample.primaryGateReads, 1);
    assert.equal(sample.receiptWrites, 0);
    // A cold isolate may obtain public signing keys once; an already-warm
    // request must not call the provider at all.
    assert.ok(sample.providerRequests <= 1);
    samples.push(sample);
  }
  assert.ok(
    samples.some((sample) => sample.providerRequests === 0),
    "No warm JWT verification",
  );
  return samples;
}

export async function customerCheck(browser, credentials, record, identityEvidence) {
  const contexts = [];
  async function device(role) {
    const context = await browser.newContext({ serviceWorkers: "block", locale: "en-US" });
    contexts.push(context);
    const page = await context.newPage();
    async function call(path, data, method = data ? "POST" : "GET", expected = [200, 201]) {
      const response = await context.request.fetch(root + path, {
        method,
        data,
        maxRedirects: 0,
        headers: { origin },
      });
      if (!expected.includes(response.status()))
        throw Error(method + " " + path.split("/")[1] + " HTTP " + response.status());
      if (response.status() >= 400) return;
      return response.json();
    }
    await call("/account/collection?kind=library", undefined, "GET", [401]);
    const auth = await call("/auth/login", credentials[role]);
    assert(auth.signedIn && !auth.mfaRequired);
    const account = await call("/account");
    assert(account.user?.id);
    if (identityEvidence) {
      identityEvidence.push({
        role,
        signingAlgorithm: await proveIssuedSigningKey(context),
        samples: await proveEstablishedIdentity(context),
      });
    }
    return { page, call, account, context };
  }
  async function openReadablePage(page, bookId, reload = false) {
    if (reload) await page.reload({ waitUntil: "domcontentloaded" });
    else
      await page.goto(origin + "/read/" + encodeURIComponent(bookId), {
        waitUntil: "domcontentloaded",
      });
    await page.waitForFunction(
      () => {
        if (!performance.getEntriesByName("cove-reader-ready").length) return false;
        return Array.from(document.querySelectorAll(".epub-container iframe")).some((frame) => {
          const body = frame.contentDocument?.body;
          const box = frame.getBoundingClientRect();
          return (
            box.width > 0 &&
            box.height > 0 &&
            !!body &&
            (!!(body.innerText || body.textContent || "").trim() ||
              !!body.querySelector("img, svg, image"))
          );
        });
      },
      undefined,
      { timeout: 45000 },
    );
  }
  async function savedBrowserPosition(client, collection, productId) {
    const deadline = Date.now() + 30000;
    do {
      const item = (await client.call(collection)).items.find((x) => x.productId === productId);
      if (
        item &&
        /^epubcfi\(.+!.+\)$/.test(item.cfi || "") &&
        Number.isInteger(item.version) &&
        item.version > 0
      )
        return item;
      await new Promise((resolve) => setTimeout(resolve, 500));
    } while (Date.now() < deadline);
    throw Error("Reader did not persist a real EPUB location");
  }
  try {
    const a = await device("buyer"),
      b = await device("outsider");
    assert(a.account.user.id !== b.account.user.id);
    record("independent logins");
    const catalog = await a.call("/catalog?search=Austen&limit=24");
    const used = new Set([...a.account.library, ...b.account.library].map((x) => x.productId));
    let book;
    for (const row of catalog.results.slice(0, 10)) {
      if (used.has(row.productId)) continue;
      const detail = await a.call("/books/" + encodeURIComponent(row.id) + "/detail");
      if (
        detail.book?.readingAvailability?.state === "stored" &&
        detail.commerce?.canReadFull &&
        detail.book.downloadable &&
        detail.book.offer?.type === "public-domain" &&
        !used.has(detail.book.productId)
      ) {
        book = detail.book;
        break;
      }
    }
    assert(book, "No unused downloadable public-domain QA edition");
    const bookId = book.id,
      productId = book.productId,
      label = randomUUID();
    const collection = "/account/collection?kind=library&bookId=" + encodeURIComponent(bookId);
    assert(!(await a.call(collection)).items.length && !(await b.call(collection)).items.length);
    // Obtain a real navigable CFI from the deployed reader, not a synthetic package-only CFI.
    await openReadablePage(a.page, bookId);
    await savedBrowserPosition(a, collection, productId);
    await a.page.close();
    const saved = await savedBrowserPosition(a, collection, productId);
    const cfi = saved.cfi;
    record("browser opened EPUB and persisted genuine initial location");
    const position = {
      bookId,
      cfi,
      status: "reading",
      expectedVersion: saved.version,
      progress: 0.35,
    };
    await a.call("/library", position);
    await a.call("/library", position, "POST", [409]);
    const note = await a.call("/annotations", { bookId, cfi, quote: book.title, note: label });
    const mark = await a.call("/bookmarks", {
      externalBookId: book.sourceExternalId,
      productId,
      cfi,
      label,
      progress: 0.35,
    });
    assert(note.id && mark.id);
    await b.call(
      "/annotations/" + note.id,
      { expectedVersion: 1, note: "denied" },
      "PATCH",
      [403, 404],
    );
    const stats = "/stats?days=7",
      previous = (await a.call(stats)).goal;
    const year = previous.year,
      books = previous.target === 7 ? 8 : 7;
    const id = randomUUID(),
      session = {
        id,
        bookId,
        startedAt: new Date(Date.now() - 120000).toISOString(),
        endedAt: new Date(Date.now() - 60000).toISOString(),
        activeSeconds: 45,
        wordsRead: 100,
        mode: "read",
      };
    await a.call("/goals", { year, books }, "PUT");
    await a.call("/sessions", session, "PUT");
    await a.call("/sessions", session, "PUT");
    record("position, conflict, annotation, bookmark, goal and idempotent activity writes");
    const second = await device("buyer");
    assert(second.account.user.id === a.account.user.id);
    const item = (await second.call(collection)).items[0];
    assert(item.productId === productId && item.progress === 0.35 && item.cfi === cfi);
    const state = await second.call(stats);
    assert(
      state.goal.target === books &&
        state.sessions.filter((x) => x.id === id && x.seconds === 45).length === 1,
    );
    if (previous.target) await a.call("/goals", { year, books: previous.target }, "PUT");
    assert(second.account.annotations.some((x) => x.id === note.id && x.note === label));
    assert(second.account.bookmarks.some((x) => x.id === mark.id && x.label === label));
    const other = await b.call("/account");
    assert(
      !other.annotations.some((x) => x.id === note.id) &&
        !other.bookmarks.some((x) => x.id === mark.id) &&
        !(await b.call(collection)).items.length,
    );
    assert(!(await b.call(stats)).sessions.some((x) => x.id === id));
    const { clientId } = await second.call("/sync/register", {
      clientKey: "qa-" + randomUUID(),
      platform: "web",
      name: "Production QA",
    });
    assert(clientId);
    let cursor = 0,
      found = false;
    for (let i = 0; i < 20 && !found; i++) {
      const pulled = await second.call("/sync/pull", { clientId, cursor, limit: 500 });
      found = pulled.changes.some(
        (x) => x.entityType === "annotation" && x.entityId === note.id && x.payload.note === label,
      );
      if (!pulled.hasMore) break;
      assert(pulled.nextCursor > cursor);
      cursor = pulled.nextCursor;
    }
    assert(found);
    record("second device readback, synchronization and outsider denial");
    const download = await second.page.request.get(
      root + "/books/" + encodeURIComponent(bookId) + "/download/epub",
      { maxRedirects: 0 },
    );
    assert(download.ok() && (await download.body()).subarray(0, 4).toString("hex") === "504b0304");
    const page = second.page;
    record("authorized EPUB download");
    await openReadablePage(page, bookId);
    record("authenticated second-device reader restored");
    await openReadablePage(page, bookId, true);
    record("authenticated reader reload");
    const editions = (await a.call("/audiobooks")).results;
    const selected = editions.find((e) => e.coverage.preparedTracks > 0) ?? editions[0];
    const audio = "/audio/" + selected.id,
      playback = audio + "/playback";
    const edition = await a.call(audio);
    assert(edition.id === selected.id);
    const track = edition.tracks.find((t) => t.sha256 && t.duration > 2) ?? edition.tracks[0];
    const previousAudio = await a.call(playback),
      outside = await b.call(playback);
    const media = root + audio + "/tracks/" + encodeURIComponent(track.id);
    await page.goto(origin + "/audiobooks", { waitUntil: "domcontentloaded" });
    assert(new URL(page.url()).origin === origin);
    const seconds = await page.evaluate(async (url) => {
      const audio = new Audio(url);
      audio.muted = true;
      const progress = new Promise((resolve) => {
        const timer = setTimeout(() => resolve(0), 20000);
        audio.ontimeupdate = () => {
          if (audio.currentTime >= 1) {
            clearTimeout(timer);
            resolve(audio.currentTime);
          }
        };
      });
      await audio.play();
      const time = await progress;
      audio.pause();
      return time;
    }, media);
    assert(seconds >= 1);
    await a.call(
      playback,
      { trackId: track.id, seconds, speed: 1, version: previousAudio?.version ?? 0 },
      "PUT",
    );
    const current = await second.call(playback);
    assert(
      current.trackId === track.id &&
        Math.abs(current.seconds - seconds) < 0.01 &&
        current.version === (previousAudio?.version ?? 0) + 1,
    );
    assert(JSON.stringify(await b.call(playback)) === JSON.stringify(outside));
    if (previousAudio)
      await a.call(playback, { ...previousAudio, version: current.version }, "PUT");
    record("media decoded, position persisted and isolated");
    for (const client of [a, b, second]) {
      // Retain the previous QA session only in memory. A browser that
      // cleared its cookie is not evidence that the old token is denied.
      const previousCookies = identityEvidence ? await client.context.cookies(origin) : [];
      assert((await client.call("/auth/logout", {})).signedOut);
      assert(!(await client.call("/account")).user);
      if (identityEvidence) {
        const replay = await browser.newContext({
          serviceWorkers: "block",
          storageState: { cookies: previousCookies, origins: [] },
        });
        try {
          const response = await replay.request.get(root + "/account", { headers: { origin } });
          assert.equal(response.status(), 200);
          assert.ok(!(await response.json()).user, "Revoked pre-logout token replay admitted");
        } finally {
          await replay.close();
        }
      }
    }
    record("sign-out");
    if (identityEvidence) record("pre-logout token replay denied");
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  assert(
    env.GITHUB_EVENT_NAME === "workflow_dispatch" &&
      env.GITHUB_REF === "refs/heads/main" &&
      env.GITHUB_REPOSITORY === "JibrilMohamud/cove" &&
      /^[0-9a-f]{40}$/.test(env.GITHUB_SHA || "") &&
      /^[0-9a-f]{40}$/.test(env.REVIEWED_SHA || ""),
  );
  const credentials = {};
  for (const role of ["buyer", "outsider"]) {
    const key = "COVE_QA_" + role.toUpperCase();
    const login = env[key + "_EMAIL"],
      password = env[key + "_PASSWORD"];
    assert(login && password, "Dedicated QA credentials missing");
    credentials[role] = { login, password };
  }
  assert(credentials.buyer.login.toLowerCase() !== credentials.outsider.login.toLowerCase());
  const browser = await chromium.launch();
  const report = {
    sha: env.GITHUB_SHA,
    deployedSha: env.REVIEWED_SHA,
    completed: [],
    identity: [],
    passed: false,
  };
  try {
    await customerCheck(
      browser,
      credentials,
      (step) => report.completed.push(step),
      report.identity,
    );
    report.passed = true;
  } catch (error) {
    console.error(
      "Production reader check failed after",
      report.completed.length,
      "steps",
      /^(POST|GET|PATCH|PUT) [a-z]+ HTTP \d{3}$/.test(error.message) ? error.message : error.name,
    );
    process.exitCode = 1;
  } finally {
    await browser.close();
    mkdirSync("artifacts/reader", { recursive: true });
    writeFileSync("artifacts/reader/results.json", JSON.stringify(report));
  }
}
