// A pass attests only the bytes referenced by this version at read time.
// Reconcile with current pointers after the sweep before any release decision.
export async function auditPage(request, cursor = "") {
  const prefix = "/accounts/d26430caa63ec55f6612e32f36aca5e9";
  const result = await request({
    method: "POST",
    path: prefix + "/d1/database/4bd657ac-8789-403e-a28c-93aba8d0a989/query",
    body: {
      sql: `WITH page AS MATERIALIZED (
 SELECT id,kind,current_version_id FROM digital_assets WHERE id>? ORDER BY id LIMIT 512
 ) SELECT p.id,p.kind,p.current_version_id version,v.object_key key,v.sha256 hash,v.size_bytes size
 FROM page p LEFT JOIN asset_versions v ON p.kind='epub' AND v.id=p.current_version_id AND v.asset_id=p.id
 ORDER BY p.id LIMIT 512`,
      params: [cursor],
    },
  });
  const page = result.result[0];
  if (!page.success || !Array.isArray(page.results) || page.meta?.rows_written)
    throw Error("invalid D1 receipt");
  const rows = page.results;
  const receipts = [];
  let next = cursor;
  for (const row of rows) {
    if (row.kind === "epub") {
      const { id, version, key, hash, size } = row;
      const receipt = { id, version, expected: hash, key };
      if (size > 67108864) receipt.state = "oversize_review";
      else if (!key || !/^epubs\/[A-Za-z0-9_.-]+\.epub$/.test(key))
        receipt.state = "reference_review";
      else {
        const bytes = await request({
          method: "GET",
          path: prefix + "/r2/buckets/cove-production-media/objects/" + encodeURIComponent(key),
        });
        if (bytes === null) receipt.state = "missing_object";
        else if (bytes === "oversize") receipt.state = "oversize_review";
        else {
          if (!(bytes instanceof Uint8Array)) throw Error("missing object bytes");
          receipt.bytes = bytes.byteLength;
          receipt.actual = Array.from(
            new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
            (b) => b.toString(16).padStart(2, "0"),
          ).join("");
          receipt.state = !hash
            ? "missing_digest"
            : receipt.actual !== hash
              ? "digest_mismatch"
              : size != null && size !== bytes.length
                ? "size_mismatch"
                : bytes[0] !== 80 || bytes[1] !== 75 || bytes[2] !== 3 || bytes[3] !== 4
                  ? "invalid_header"
                  : "matched";
        }
      }
      receipts.push(receipt);
    }
    next = row.id;
    if (receipts.length === 8) break;
  }
  return { cursor, next, receipts, done: rows.length === 0 };
}
