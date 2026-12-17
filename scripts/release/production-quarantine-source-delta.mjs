import assert from "node:assert/strict";

const hooks = `  protected productionMaintenanceAdmission():boolean{
    return productionPersistenceEnrolled(this.env as LegalAuthorityEnv&ProductionPersistenceEnv);
  }

  /** Additional admission is disabled by default; the original QA lease remains. */
  protected async ownerRuntimeAdmission(_request:Request):Promise<boolean>{
    return false;
  }

`;
export function reverseProductionQuarantineDelta(source) {
  assert.equal(source.split(hooks).length, 2, "Exact production admission hooks drifted");
  const admission = `    if (!qaOwnerLeaseLive(env)) {
      if (!await this.ownerRuntimeAdmission(request))
        return new Response(null,{status:503,headers:noStore});
    }
`;
  assert.equal(source.split(admission).length, 2, "Exact runtime admission dispatch drifted");
  const maintenance = "if(!this.productionMaintenanceAdmission()||";
  assert.equal(
    source.split(maintenance).length,
    3,
    "Both metadata and scheduled admission must remain exact",
  );
  return source
    .replace(hooks, "")
    .replace(
      admission,
      "    if (!qaOwnerLeaseLive(env))\n      return new Response(null,{status:503,headers:noStore});\n",
    )
    .replaceAll(maintenance, "if(!productionPersistenceEnrolled(env)||");
}

// Reverse only the reviewed billing-country, Stripe Tax and order projection edits.
// The existing scanner must still reconstruct the entire historical source.
const billingEdits = [
  [
    'import { paidMarketMessage, supportsPaidMarket, validateStoredCheckout } from "./paid-market";\nimport { hasProductionQuarantineBusinessDb } from "../../storefront-strangler/production-quarantine-owner";\n',
    'import { hasProductionQuarantineBusinessDb } from "../../storefront-strangler/production-quarantine-owner";\n',
  ],
  [
    '}\nfunction stripeTaxEnabled(env: CoveEnv) {\n  return (\n    expectedLivemode(env) || String(env.STRIPE_TAX_ENABLED || "true").toLowerCase() !== "false"\n  );\n}\nfunction requirePaymentMarket(env: CoveEnv, row: AnyRow) {\n  const reason = validateStoredCheckout(row, expectedLivemode(env));\n  if (reason) throw new ApiError(reason === paidMarketMessage ? 403 : 409, reason);\n}\nfunction secretMatchesMode(key: string, live: boolean) {\n',
    "}\nfunction secretMatchesMode(key: string, live: boolean) {\n",
  ],
  [
    '    stripeReady: stripeReady(env),\n    taxEnabled: stripeTaxEnabled(env),\n    captureMethod: ["manual", "automatic", "automatic_async"].includes(\n',
    '    stripeReady: stripeReady(env),\n    taxEnabled: String(env.STRIPE_TAX_ENABLED || "true").toLowerCase() !== "false",\n    captureMethod: ["manual", "automatic", "automatic_async"].includes(\n',
  ],
  [
    "    cart = await cartPricing(db, user.id, territory, env);\n  if (cart.subtotalMinor > 0 && !supportsPaidMarket(territory))\n    throw new ApiError(403, paidMarketMessage);\n  const promo = await promoFor(db, user.id, input.promoCode, cart.subtotalMinor, cart.currency);\n",
    "    cart = await cartPricing(db, user.id, territory, env);\n  const promo = await promoFor(db, user.id, input.promoCode, cart.subtotalMinor, cart.currency);\n",
  ],
  [
    '    taxLineSnapshot: any[] = [];\n  if (stripeTaxEnabled(env)) {\n    const tax = await stripeRequest(env, "tax/calculations", {\n',
    '    taxLineSnapshot: any[] = [];\n  if (String(env.STRIPE_TAX_ENABLED || "true").toLowerCase() !== "false") {\n    const tax = await stripeRequest(env, "tax/calculations", {\n',
  ],
  [
    '    });\n    if (\n      !/^taxcalc_[a-zA-Z0-9]+$/.test(String(tax.id || "")) ||\n      !Number.isSafeInteger(tax.tax_amount_exclusive) ||\n      !Number.isSafeInteger(tax.tax_amount_inclusive)\n    )\n      throw new ApiError(503, "Tax calculation is unavailable. Please try again.");\n    taxId = String(tax.id);\n',
    "    });\n    taxId = String(tax.id);\n",
  ],
  [
    "  if (existing.stripe_payment_intent_id) {\n    requirePaymentMarket(env, existing);\n    const pi = await stripeRequest(\n",
    "  if (existing.stripe_payment_intent_id) {\n    const pi = await stripeRequest(\n",
  ],
  [
    "  const db = env.DB;\n  requirePaymentMarket(env, quote);\n  if (reprice) {\n",
    "  const db = env.DB;\n  if (reprice) {\n",
  ],
  [
    '    .prepare(\n      "SELECT id,invoice_number,status,currency,stripe_due_minor,quote_id,stripe_payment_intent_id,billing_address_json,territory_code,subtotal_minor,total_minor,stripe_tax_calculation_id FROM commerce_orders WHERE id=? AND user_id=?",\n    )\n',
    '    .prepare(\n      "SELECT id,invoice_number,status,currency,stripe_due_minor,quote_id,stripe_payment_intent_id FROM commerce_orders WHERE id=? AND user_id=?",\n    )\n',
  ],
  [
    '    throw new ApiError(503, "Checkout owner receipt differs from canonical order.");\n  requirePaymentMarket(env, order);\n  // Original analytics remain idempotent; a failed best-effort event must not\n',
    '    throw new ApiError(503, "Checkout owner receipt differs from canonical order.");\n  // Original analytics remain idempotent; a failed best-effort event must not\n',
  ],
  [
    "async function recordTaxTransaction(env: CoveEnv, order: AnyRow) {\n  if (!order.stripe_tax_calculation_id || order.stripe_tax_transaction_id || !stripeTaxEnabled(env))\n    return null;\n",
    'async function recordTaxTransaction(env: CoveEnv, order: AnyRow) {\n  if (\n    !order.stripe_tax_calculation_id ||\n    order.stripe_tax_transaction_id ||\n    String(env.STRIPE_TAX_ENABLED || "true").toLowerCase() === "false"\n  )\n    return null;\n',
  ],
  [
    "  if (!order.stripe_payment_intent_id) return { orderId, status: order.status, clientSecret: null };\n  requirePaymentMarket(env, order);\n  const pi = await stripeRequest(\n",
    "  if (!order.stripe_payment_intent_id) return { orderId, status: order.status, clientSecret: null };\n  const pi = await stripeRequest(\n",
  ],
];
export function reverseProductionQuarantineCommerceDelta(source) {
  for (const [current, previous] of billingEdits) {
    assert.equal(source.split(current).length, 2, "Unexpected paid checkout delta");
    source = source.replace(current, () => previous);
  }
  const addition =
    'import { hasProductionQuarantineBusinessDb } from "../../storefront-strangler/production-quarantine-owner";\n';
  assert.equal(source.split(addition).length, 2);
  source = source.replace(addition, "");
  const denied =
    'env.COVE_LEGAL_CONSUMER_STAGE_ENABLED !== "1" && !hasProductionQuarantineBusinessDb(env.DB)';
  assert.equal(
    source.split(denied).length,
    4,
    "Only the three original refund admission guards change",
  );
  source = source.replaceAll(denied, 'env.COVE_LEGAL_CONSUMER_STAGE_ENABLED !== "1"');
  const dispatch =
    'if (env.COVE_LEGAL_CONSUMER_STAGE_ENABLED === "1" || hasProductionQuarantineBusinessDb(env.DB)) {';
  assert.equal(source.split(dispatch).length, 2, "Only refund dispatch changes");
  source = source.replace(dispatch, 'if (env.COVE_LEGAL_CONSUMER_STAGE_ENABLED === "1") {');
  const denial = `  if (
    full ||
    env.COVE_LEGAL_CONSUMER_STAGE_ENABLED === "1" ||
    hasProductionQuarantineBusinessDb(env.DB)
  )`;
  assert.equal(source.split(denial).length, 2, "Only refund denial check changes");
  return source.replace(denial, '  if (full || env.COVE_LEGAL_CONSUMER_STAGE_ENABLED === "1")');
}
