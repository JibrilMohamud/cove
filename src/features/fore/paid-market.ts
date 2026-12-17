// Paid checkout availability only. Book rights still apply independently.
const countries = new Set(["US", "CA", "AU", "NZ", "SG", "JP", "ZA"]);
export const paidMarketMessage =
  "Paid checkout isn’t available in this billing country. Free books are still available.";
export function supportsPaidMarket(country: unknown) {
  return typeof country === "string" && countries.has(country.trim().toUpperCase());
}
export function validateStoredCheckout(row: Record<string, unknown>, live: boolean) {
  // A zero cash balance after gift cards or credit is still a purchase.
  if (row.subtotal_minor === 0 && row.total_minor === 0 && row.stripe_due_minor === 0) return null;
  let billing;
  try {
    billing = JSON.parse(String(row.billing_address_json));
  } catch {
    return paidMarketMessage;
  }
  if (!supportsPaidMarket(billing?.country) || billing.country !== row.territory_code)
    return paidMarketMessage;
  if (live && !/^taxcalc_[a-zA-Z0-9]+$/.test(String(row.stripe_tax_calculation_id || "")))
    return "Please recalculate your total before paying.";
  return null;
}

// The charge is retrieved by the owner from Stripe, independently of the browser.
export function matchesPaidBillingCountry(territory: unknown, country: unknown) {
  return supportsPaidMarket(country) && country === territory;
}
