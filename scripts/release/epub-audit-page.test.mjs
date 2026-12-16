import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { auditPage } from "./epub-audit-page.mjs";
test("bounded pages resume after the last processed asset and distinguish missing and corrupt bytes", async () => {
  const bytes = Buffer.from([80, 75, 3, 4]);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const rows = Array.from({ length: 11 }, (_, i) => ({
    id: String(i),
    kind: i === 0 ? "cover" : "epub",
    key: "epubs/" + i + ".epub",
    hash: i === 3 ? "wrong" : hash,
  }));
  const request = async ({ body, path }) =>
    body
      ? {
          result: [
            { success: true, results: rows.slice(body.params[0] ? Number(body.params[0]) + 1 : 0) },
          ],
        }
      : path.endsWith("F2.epub")
        ? null
        : bytes;
  const page = await auditPage(request);
  assert.equal(page.next, "8");
  assert.equal(page.receipts.length, 8);
  assert.deepEqual(
    page.receipts.slice(0, 3).map((x) => x.state),
    ["matched", "missing_object", "digest_mismatch"],
  );
  const second = await auditPage(request, page.next);
  assert.equal(second.receipts.length, 2);
  assert.equal((await auditPage(request, second.next)).done, true);
  await assert.rejects(
    auditPage(async () => {
      throw Error("outage");
    }),
    /outage/,
  );
});
