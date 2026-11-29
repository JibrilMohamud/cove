import assert from "node:assert/strict";

export function verifyProductionRollbackVersions(versions, ownerScript) {
  assert.equal(versions.length, 2);
  const shape = (version) =>
    (version.resources?.bindings || []).map((binding) => binding.type + ":" + binding.name).sort();
  for (const version of versions) {
    assert.match(version.id || "", /^[a-f0-9-]{36}$/);
    const bindings = version.resources?.bindings || [];
    assert.equal(bindings.length, 4, "Gateway must retain only its four reviewed bindings");
    assert.ok(
      bindings.every((binding) => ["service", "plain_text", "secret_text"].includes(binding.type)),
      "Gateway rollback must never restore storage or direct D1 authority",
    );
    assert.ok(
      bindings.some(
        (binding) =>
          binding.type === "service" &&
          binding.name === "BUSINESS_OWNER" &&
          binding.service === ownerScript &&
          binding.environment === "production" &&
          binding.entrypoint === "CoveBusinessEntrypoint",
      ),
      "Gateway must use the named consolidated owner",
    );
    assert.ok(
      bindings.some(
        (binding) => binding.type === "secret_text" && binding.name === "FORE_BACKEND_TOKEN_SHA256",
      ),
    );
    for (const [name, text] of [
      ["FORE_ENVIRONMENT", "production"],
      ["COVE_PRODUCTION_PERSISTENCE_GATEWAY_ENABLED", "1"],
    ])
      assert.ok(
        bindings.some(
          (binding) =>
            binding.type === "plain_text" && binding.name === name && binding.text === text,
        ),
        "Gateway configuration mismatch: " + name,
      );
  }
  assert.deepEqual(shape(versions[0]), shape(versions[1]));
  assert.deepEqual(versions[0].resources?.script_runtime, versions[1].resources?.script_runtime);
}
