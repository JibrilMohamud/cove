import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
const compiled = await build({
  entryPoints: ["src/features/fore/paid-market.ts"],
  write: false,
  bundle: true,
  format: "esm",
});
const { matchesPaidBillingCountry, supportsPaidMarket, validateStoredCheckout, paidMarketMessage } =
  await import(
    "data:text/javascript;base64," +
      Buffer.from(compiled.outputFiles[0].contents).toString("base64")
  );
function row(country) {
  return {
    territory_code: country,
    billing_address_json: JSON.stringify({ country }),
    subtotal_minor: 99,
    total_minor: 99,
    stripe_due_minor: 99,
    stripe_tax_calculation_id: "taxcalc_1A2b",
  };
}
test("exactly seven paid billing countries", () => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    allowed = [];
  for (const a of alphabet)
    for (const b of alphabet) {
      const code = a + b;
      if (supportsPaidMarket(code)) allowed.push(code);
      assert.equal(
        validateStoredCheckout(row(code), true),
        supportsPaidMarket(code) ? null : paidMarketMessage,
      );
    }
  assert.deepEqual(allowed, ["AU", "CA", "JP", "NZ", "SG", "US", "ZA"]);
});
test("free orders unaffected, gift card or credit cannot evade country check", () => {
  const order = {
    ...row("GB"),
    stripe_due_minor: 0,
    total_minor: 0,
    stripe_tax_calculation_id: null,
  };
  assert.equal(validateStoredCheckout(order, true), paidMarketMessage);
  assert.equal(validateStoredCheckout({ ...order, subtotal_minor: 0 }, true), null);
});
test("missing address and mismatched territories fail closed", () => {
  for (const billing_address_json of [null, "{", "{}", '{"country":"CA"}', '{"country":"GB"}'])
    assert.equal(
      validateStoredCheckout({ ...row("US"), billing_address_json }, true),
      paidMarketMessage,
    );
});
test("production requires the tax calculation on recovery even for zero tax", () => {
  for (const id of ["", null, "pi_123", "taxcalc_"]) {
    const order = { ...row("US"), stripe_tax_calculation_id: id };
    assert.match(validateStoredCheckout(order, true), /recalculate/);
    assert.equal(validateStoredCheckout(order, false), null);
  }
});
test("owner compares the verified charge with the canonical order", () => {
  assert.equal(matchesPaidBillingCountry("US", "US"), true);
  for (const country of ["DE", "GB", "CA", null, undefined, ""])
    assert.equal(matchesPaidBillingCountry("US", country), false);
  assert.equal(matchesPaidBillingCountry("DE", "DE"), false);
});
