import assert from "node:assert/strict";
import { test } from "node:test";
import {
  prepareOwnerFirstPaintVersion,
  FIRST_PAINT_PRIMARY,
} from "./owner-first-paint-version.mjs";
const original = {
  id: "e2505f01-3127-470c-bb95-3cd8d131199d",
  main_module: "owner.mjs",
  compatibility_date: "2026-10-25",
  compatibility_flags: ["nodejs_compat"],
  placement: { mode: "smart" },
  modules: [
    {
      name: "owner.mjs",
      content_type: "application/javascript+module",
      content_base64: "original-exact-bytes",
    },
  ],
  bindings: [
    { name: "PRIMARY_DB", type: "d1", id: FIRST_PAINT_PRIMARY },
    { name: "FORE_ENVIRONMENT", type: "plain_text", text: "production" },
    { name: "COVE_RIGHTS_OWNER_PRIMARY_ID", type: "plain_text", text: FIRST_PAINT_PRIMARY },
    { name: "COVE_RIGHTS_OWNER_ENABLED", type: "plain_text", text: "0" },
    { name: "LEGAL_AUTHORITY", type: "durable_object_namespace", namespace_id: "existing" },
    { name: "STRIPE_SECRET_KEY", type: "secret_text" },
    { name: "COVE_PRODUCTION_BIOSYNC_BRIDGE_ENABLED", type: "plain_text", text: "1" },
  ],
};
const source =
  "export class CoveStorefrontReadEntrypoint { bootstrap() { return 'bounded source-owned read' } } // ".repeat(
    2,
  );
test("preserve exact active runtime, bindings, compatibility and placement; no DO migration or rights activation", () => {
  const result = prepareOwnerFirstPaintVersion(original, source, "a".repeat(40));
  assert.deepEqual(result.modules[0], original.modules[0]);
  assert.equal(result.bindings.length, original.bindings.length + 2);
  assert.deepEqual(
    result.bindings.slice(0, original.bindings.length),
    original.bindings.map((x) => ({ name: x.name, type: "inherit", version_id: original.id })),
  );
  assert.deepEqual(result.placement, original.placement);
  assert.equal(result.compatibility_date, original.compatibility_date);
  assert.equal(result.migrations, undefined);
  assert.equal(result.exports, undefined);
  const wrapper = Buffer.from(result.modules.at(-1).content_base64, "base64").toString();
  assert.match(wrapper, /export \{default\} from "\.\/owner.mjs"/);
  assert.match(wrapper, /export \* from "\.\/owner.mjs"/);
  assert.equal(JSON.stringify(result).includes("STRIPE_SECRET_KEY"), true);
});
test("reject an unenrolled or changed owner and avoid cumulative installation", () => {
  for (const change of [
    { id: "latest" },
    { main_module: "missing.mjs" },
    { bindings: [] },
    {
      bindings: [
        ...original.bindings,
        { name: "COVE_PRODUCTION_STOREFRONT_READ_ENABLED", text: "1" },
      ],
    },
    {
      bindings: original.bindings.map((x) =>
        x.name === "COVE_RIGHTS_OWNER_ENABLED" ? { ...x, text: "1" } : x,
      ),
    },
  ])
    assert.throws(() =>
      prepareOwnerFirstPaintVersion({ ...original, ...change }, source, "a".repeat(40)),
    );
});
