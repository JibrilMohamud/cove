import assert from "node:assert/strict";
import { test } from "node:test";
import {
  prepareOwnerFirstPaintVersion,
  FIRST_PAINT_PRIMARY,
  FIRST_PAINT_UI_MODULE,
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
  assert.equal(result.bindings.length, original.bindings.length + 3);
  assert.deepEqual(
    result.bindings.slice(1, original.bindings.length + 1),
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

test("upgrade only the private read module and inherit every active binding", () => {
  const initial = prepareOwnerFirstPaintVersion(original, source, "a".repeat(40));
  const active = {
    ...initial,
    id: "eb477470-1800-42ea-b8b6-b3dbe830b1f0",
    bindings: [...original.bindings, ...initial.bindings.filter((x) => x.type !== "inherit")],
  };
  const next = prepareOwnerFirstPaintVersion(
    active,
    source + "// private fetch upgrade",
    "b".repeat(40),
  );
  assert.equal(next.modules.length, active.modules.length);
  assert.deepEqual(next.modules[0], active.modules[0]);
  assert.deepEqual(next.modules.at(-1), active.modules.at(-1));
  assert.notEqual(next.modules[1].content_base64, active.modules[1].content_base64);
  assert.deepEqual(
    next.bindings,
    active.bindings.map((x) => ({ name: x.name, type: "inherit", version_id: active.id })),
  );
});

test("upgrade fetch-v1 to verified HTML fetch-v2 without changing any other binding or original module", () => {
  const initial = prepareOwnerFirstPaintVersion(original, source, "a".repeat(40));
  const active = {
    ...initial,
    id: "eb477470-1800-42ea-b8b6-b3dbe830b1f0",
    bindings: [...original.bindings, ...initial.bindings.filter((x) => x.type !== "inherit")].map(
      (x) =>
        x.name === "COVE_PRODUCTION_STOREFRONT_READ_TRANSPORT" ? { ...x, text: "fetch-v1" } : x,
    ),
  };
  const next = prepareOwnerFirstPaintVersion(active, source + "// v2", "b".repeat(40));
  assert.equal(next.bindings.length, active.bindings.length);
  assert.deepEqual(next.bindings[0], {
    name: "COVE_PRODUCTION_STOREFRONT_READ_TRANSPORT",
    type: "plain_text",
    text: "fetch-v2",
  });
  assert.deepEqual(
    next.bindings.slice(1),
    active.bindings
      .filter((x) => x.name !== "COVE_PRODUCTION_STOREFRONT_READ_TRANSPORT")
      .map((x) => ({ name: x.name, type: "inherit", version_id: active.id })),
  );
  assert.deepEqual(next.modules[0], active.modules[0]);
  assert.deepEqual(next.modules.at(-1), active.modules.at(-1));
});

test("lazy UI module is required, installed and upgraded without changing legacy modules", () => {
  const read = source + 'import("./' + FIRST_PAINT_UI_MODULE + '");';
  const ui = "export function selectedUiCatalog() { return {}; }".repeat(3);
  const installed = prepareOwnerFirstPaintVersion(original, read, "a".repeat(40), ui);
  assert.equal(installed.modules.length, original.modules.length + 3);
  assert.deepEqual(installed.modules[0], original.modules[0]);
  const active = {
    ...installed,
    id: "74df618d-564d-4aa7-bfe2-78068b2039ad",
    bindings: [...original.bindings, ...installed.bindings.filter((x) => x.type !== "inherit")],
  };
  const next = prepareOwnerFirstPaintVersion(active, read, "b".repeat(40), ui + "// updated");
  const module = (version, name) => version.modules.find((x) => x.name === name);
  assert.deepEqual(module(next, "owner.mjs"), module(active, "owner.mjs"));
  assert.deepEqual(
    module(next, "__cove_first_paint_owner.mjs"),
    module(active, "__cove_first_paint_owner.mjs"),
  );
  assert.equal(next.modules.filter((x) => x.name === FIRST_PAINT_UI_MODULE).length, 1);
  assert.notDeepEqual(module(next, FIRST_PAINT_UI_MODULE), module(active, FIRST_PAINT_UI_MODULE));
  assert.throws(() => prepareOwnerFirstPaintVersion(active, read, "b".repeat(40)));
  assert.throws(() => prepareOwnerFirstPaintVersion(active, source, "b".repeat(40)));
});
