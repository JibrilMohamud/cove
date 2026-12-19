import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { LIVE_ORIGIN, requireLiveAvailability } from "./real-catalog-live-reference.mjs";

test("live reference is the production storefront, never the retired Vercel deployment", () => {
  assert.equal(LIVE_ORIGIN, "https://www.covereads.com");
  const script = readFileSync("scripts/performance/strangler-real-catalog-acceptance.mjs", "utf8");
  const workflow = readFileSync(
    ".github/workflows/fast-storefront-real-catalog-acceptance.yml",
    "utf8",
  );
  for (const source of [script, workflow]) {
    assert.doesNotMatch(source, /cove-puce-theta\.vercel\.app/);
    assert.doesNotMatch(source, /approved-real-catalog-visual\/39922882111/);
  }
  // Shelf identity uses the current /books/<publicProductId> card links.
  const module = readFileSync("scripts/performance/real-catalog-live-reference.mjs", "utf8");
  assert.match(module, /a\[href\^='\/books\/'\]/);
  assert.match(script, /requireLiveAvailability\(stageLinks\)/);
  assert.match(script, /alignLiveShelf\(live, candidate\)/);
  assert.match(script, /alignLiveShelf\(desktopLive, desktopCandidate\)/);
});

test("staged editions count as available only when production serves that exact book", async () => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push(url);
    assert.equal(init.redirect, "error");
    const id = decodeURIComponent(new URL(url).pathname.split("/").pop());
    if (id === "prd_withdrawn")
      return new Response(JSON.stringify({ error: "Edition unavailable." }), { status: 451 });
    if (id === "prd_wrong") return Response.json({ id: "prd_other" });
    if (id === "prd_html") return new Response("<html>", { status: 200 });
    return Response.json({ id, publicProductId: id, editionId: "ed_x" });
  };
  const ok = await requireLiveAvailability(["/books/prd_a", "/edition/ed_x"], fetcher);
  assert.equal(ok.checked, 2);
  // /edition/ed_x resolves because the served book carries that edition id.
  assert.equal(ok.available, 2);
  assert.deepEqual(calls, [
    "https://www.covereads.com/api/fore/books/prd_a",
    "https://www.covereads.com/api/fore/books/ed_x",
  ]);
  const mixed = await requireLiveAvailability(
    ["/books/prd_a", "/books/prd_withdrawn", "/books/prd_wrong", "/books/prd_html"],
    fetcher,
  );
  assert.equal(mixed.available, 1);
  assert.deepEqual(
    mixed.unavailable.map((x) => [x.path, x.status]),
    [
      ["/books/prd_withdrawn", 451],
      ["/books/prd_wrong", 200],
      ["/books/prd_html", 200],
    ],
  );
  await assert.rejects(() => requireLiveAvailability(["/store"], fetcher), /Unexpected/);
});
