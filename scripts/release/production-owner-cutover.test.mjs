import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ownerBindings,
  gatewayBindings,
  assertSafePair,
  PRIMARY,
  OWNER,
  controlModule,
} from "./production-owner-cutover.mjs";
const owner = () => ({
  id: "owner-version",
  bindings: [
    { name: "PRIMARY_DB", type: "d1", database_id: PRIMARY },
    {
      name: "LEGAL_AUTHORITY",
      type: "durable_object_namespace",
      namespace_id: "83d7eadf3957436389a7b072120a9829",
    },
    ...[
      "FORE_BACKEND_TOKEN_SHA256",
      "COVE_RIGHTS_OWNER_SECRET",
      "SUPABASE_URL",
      "SUPABASE_PUBLISHABLE_KEY",
      "STRIPE_WEBHOOK_SECRET",
      "STRIPE_SECRET_KEY",
    ].map((name) => ({ name, type: "secret_text" })),
  ],
});
const backend = () => ({
  id: "backend-version",
  bindings: [
    { name: "DB", type: "d1", database_id: PRIMARY },
    { name: "FORE_BACKEND_TOKEN_SHA256", type: "secret_text" },
    { name: "BUCKET", type: "r2_bucket", bucket_name: "customer-data" },
  ],
});
test("gateway has only an inherited authentication digest and a named private owner, without customer storage or secrets", () => {
  const b = gatewayBindings(backend());
  assert.deepEqual(b.map((x) => x.name).sort(), [
    "BUSINESS_OWNER",
    "COVE_PRODUCTION_PERSISTENCE_GATEWAY_ENABLED",
    "FORE_BACKEND_TOKEN_SHA256",
    "FORE_ENVIRONMENT",
  ]);
  assert.equal(b.find((x) => x.name === "FORE_BACKEND_TOKEN_SHA256").version_id, "backend-version");
  assert.equal(b.find((x) => x.name === "BUSINESS_OWNER").service, OWNER);
});
test("cutover keeps the legal namespace and opaque secrets; an incomplete transfer refuses activation", () => {
  const b = ownerBindings(owner(), backend(), { quarantine: true, cron: true });
  assert.equal(b.find((x) => x.name === "STRIPE_SECRET_KEY").type, "inherit");
  assert.equal(b.find((x) => x.name === "BUCKET").bucket_name, "customer-data");
  assert.equal(b.find((x) => x.name === "COVE_RIGHTS_OWNER_ENABLED").text, "1");
  const missing = owner();
  missing.bindings = missing.bindings.filter((x) => x.name !== "STRIPE_WEBHOOK_SECRET");
  assert.throws(() => ownerBindings(missing, backend()), /configuration missing/);
  const wrong = owner();
  wrong.bindings[0].database_id = "other-primary";
  assert.throws(() => ownerBindings(wrong, backend()), /primary identity/);
});
test("rollback rejects the historical direct writer and disabled-owner deployments", () => {
  const o = {
    bindings: [
      ...owner().bindings,
      ...[
        { name: "COVE_PRODUCTION_PERSISTENCE_OWNER_ENABLED", text: "1" },
        { name: "COVE_RIGHTS_OWNER_ENABLED", text: "1" },
        { name: "COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED", text: "1" },
      ],
    ],
  };
  const g = { bindings: gatewayBindings(backend()) };
  assert.doesNotThrow(() => assertSafePair(o, g));
  assert.throws(() => assertSafePair(o, backend()), /direct D1 writer/);
  assert.throws(() =>
    assertSafePair(
      { ...o, bindings: o.bindings.filter((x) => x.name !== "COVE_RIGHTS_OWNER_ENABLED") },
      g,
    ),
  );
});
test("temporary private controller only classifies denials and executes the fixed schedules", () => {
  const code = controlModule();
  assert.ok(code.includes("quarantine-capture-next"));
  assert.ok(code.includes("cutover_control_expired_or_unauthorized"));
  assert.ok(!code.includes("rawSql") && !code.includes("STRIPE_SECRET_KEY"));
});
