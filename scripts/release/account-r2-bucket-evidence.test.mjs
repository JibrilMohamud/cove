import assert from "node:assert/strict";
import test from "node:test";
import {
  inspectAccountBucketWriteEvidence,
  accountBucketCatalogPath,
} from "./account-r2-bucket-evidence.mjs";
import { evaluatePhysicalWriterInventory } from "./certify-exclusive-primary-d1.mjs";
import { createPhysicalWriterReadTransport } from "./physical-d1-writer-read-transport.mjs";
const account = "d26430caa63ec55f6612e32f36aca5e9";
const group = () => ({
  id: "2efd5506f9c8494dacb1fa10a3e7d5b6",
  name: "Workers R2 Storage Bucket Item Write",
});
const policy = () => ({
  effect: "allow",
  permission_groups: [group()],
  resources: { ["com.cloudflare.edge.r2.bucket." + account + "_default_fixture-bucket"]: "*" },
});
const token = (p) => ({ name: "fixture", status: "active", policies: [p] });
const catalog = () => ({ result: [{ ...group(), scopes: ["com.cloudflare.edge.r2.bucket"] }] });
const credential = "read-only-audit-fixture-credential";
const baseline = (tokens) => ({
  workers: [
    {
      name: "cove-legal-authority-production",
      bindings: [
        { name: "PRIMARY_DB", type: "d1", id: "4bd657ac-8789-403e-a28c-93aba8d0a989" },
        {
          name: "COVE_RIGHTS_OWNER_PRIMARY_ID",
          type: "plain_text",
          text: "4bd657ac-8789-403e-a28c-93aba8d0a989",
        },
        { name: "COVE_RIGHTS_OWNER_ENABLED", type: "plain_text", text: "1" },
      ],
    },
  ],
  tokens,
  userTokensVerified: true,
  userPrincipalCoverageVerified: true,
});
const prove = (tokens) =>
  inspectAccountBucketWriteEvidence(
    async (path, key) => {
      assert.equal(path, accountBucketCatalogPath);
      assert.equal(key, credential);
      return catalog();
    },
    credential,
    tokens,
  );

test("exact live provider proof classifies bucket object mutations without calling them read-only", async () => {
  const tokens = [token(policy())];
  assert.equal(evaluatePhysicalWriterInventory(baseline(tokens)).certified, false);
  const evidence = await prove(tokens);
  assert.equal(evidence.verifiedPolicyCount, 1);
  assert.equal(evidence.mutationClass, "r2-bucket-object-write");
  assert.equal(
    evaluatePhysicalWriterInventory({ ...baseline(tokens), accountBucketEvidence: evidence })
      .certified,
    true,
  );
  assert.equal(
    evaluatePhysicalWriterInventory({ ...baseline(tokens), accountBucketEvidence: { ...evidence } })
      .certified,
    false,
    "Serialized claims cannot replace provider proof",
  );
  tokens[0].policies[0].resources["com.cloudflare.api.account." + account] = "*";
  assert.equal(
    evaluatePhysicalWriterInventory({ ...baseline(tokens), accountBucketEvidence: evidence })
      .certified,
    false,
    "Policy mutation invalidates prior evidence",
  );
});
test("wildcards, mixed grants, deny rules, foreign accounts and cosmetic labels remain blocked", async () => {
  const mutations = [
    (p) => {
      p.effect = "deny";
    },
    (p) => {
      p.permission_groups.push({ id: "unknown", name: "D1 Read" });
    },
    (p) => {
      p.permission_groups[0].id = "a".repeat(32);
    },
    (p) => {
      p.permission_groups[0].name = "Workers R2 Storage Read";
    },
    (p) => {
      p.resources = { ["com.cloudflare.api.account." + account]: "*" };
    },
    (p) => {
      p.resources = { ["com.cloudflare.edge.r2.bucket." + account + "_default_*"]: "*" };
    },
    (p) => {
      p.resources = {
        "com.cloudflare.edge.r2.bucket.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa_default_fixture-bucket":
          "*",
      };
    },
    (p) => {
      p.resources = {};
    },
    (p) => {
      p.resources = {
        ["com.cloudflare.edge.r2.bucket." + account + "_default_fixture-bucket"]: { "*": "*" },
      };
    },
  ];
  for (const mutate of mutations) {
    const p = policy();
    mutate(p);
    const tokens = [token(p)],
      evidence = await prove(tokens);
    assert.equal(evidence.verifiedPolicyCount, 0);
    assert.equal(
      evaluatePhysicalWriterInventory({ ...baseline(tokens), accountBucketEvidence: evidence })
        .certified,
      false,
    );
  }
});
test("missing, duplicate or incorrect provider definitions and 403 never admit bucket writes", async () => {
  const cases = [
    { result: [] },
    { result: [...catalog().result, ...catalog().result] },
    { result: [{ ...group(), scopes: ["com.cloudflare.api.account"] }] },
    {
      result: [
        { ...group(), scopes: ["com.cloudflare.edge.r2.bucket", "com.cloudflare.api.account"] },
      ],
    },
    { result: [{ ...group(), id: "b".repeat(32), scopes: ["com.cloudflare.edge.r2.bucket"] }] },
  ];
  for (const value of cases) {
    const tokens = [token(policy())];
    const evidence = await inspectAccountBucketWriteEvidence(async () => value, credential, tokens);
    assert.equal(
      evaluatePhysicalWriterInventory({ ...baseline(tokens), accountBucketEvidence: evidence })
        .certified,
      false,
    );
  }
  const tokens = [token(policy())];
  let calls = 0;
  const evidence = await inspectAccountBucketWriteEvidence(
    async () => {
      calls++;
      throw Error("writer_audit_http_403 private upstream body");
    },
    credential,
    tokens,
  );
  assert.equal(calls, 1);
  assert.equal(
    evaluatePhysicalWriterInventory({ ...baseline(tokens), accountBucketEvidence: evidence })
      .certified,
    false,
  );
  assert.equal(JSON.stringify(evidence).includes("private"), false);
});
test("proved bucket scope never exempts D1, Worker editors or incomplete principal coverage", async () => {
  const tokens = [token(policy())],
    evidence = await prove(tokens);
  for (const name of [
    "D1 Write",
    "Workers Scripts Write",
    "Individual Workers Editor",
    "Account API Tokens Write",
    "Future Unknown Mutation",
  ]) {
    const extra = token({
      effect: "allow",
      permission_groups: [{ id: "a".repeat(32), name }],
      resources: { ["com.cloudflare.api.account." + account]: "*" },
    });
    assert.equal(
      evaluatePhysicalWriterInventory({
        ...baseline([...tokens, extra]),
        accountBucketEvidence: evidence,
      }).certified,
      false,
      name,
    );
  }
  for (const patch of [{ userTokensVerified: false }, { userPrincipalCoverageVerified: false }])
    assert.equal(
      evaluatePhysicalWriterInventory({
        ...baseline(tokens),
        ...patch,
        accountBucketEvidence: evidence,
      }).certified,
      false,
    );
});
test("transport permits only the exact additional bucket metadata GET", async () => {
  const calls = [];
  const client = createPhysicalWriterReadTransport({
    sleep: async () => {},
    fetchImpl: async (url, init) => {
      calls.push(url);
      assert.equal(init.method, "GET");
      return Response.json({ success: true, errors: [], result: [] });
    },
  });
  await client.get(accountBucketCatalogPath, credential);
  for (const path of [
    accountBucketCatalogPath + "&name=D1%20Write",
    accountBucketCatalogPath + "&page=2",
    "/accounts/" + account + "/tokens/permission_groups",
    "/accounts/" + account + "/tokens/permission_groups?scope=com.cloudflare.api.account",
  ])
    await assert.rejects(client.get(path, credential), /endpoint_denied/);
  assert.equal(calls.length, 1);
});
