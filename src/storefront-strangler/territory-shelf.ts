import { CLEARABLE_TERRITORIES } from "./territory-term-rules";

/**
 * Which public-domain determination serves a storefront country.
 *
 * US and AU have their own source determinations (Project Gutenberg and
 * Project Gutenberg Australia). Every other country with a term rule is
 * served as an EXTENSION of the verified US determination: a title is
 * available there only while its US public-domain row is current AND the
 * owner's per-title term determination includes that country AND the
 * country itself is not fenced or withdrawn. Anything else has no shelf.
 *
 * Pure and dependency-light: the edge Worker imports this.
 */
export type RightsTerritory = "US" | "AU";
export const NATIVE_TERRITORIES: readonly RightsTerritory[] = Object.freeze(["US", "AU"]);
export const EXTENDED_TERRITORIES: readonly string[] = Object.freeze(
  CLEARABLE_TERRITORIES.filter((t) => !(NATIVE_TERRITORIES as readonly string[]).includes(t)),
);
const SHELF = new Set<string>([...NATIVE_TERRITORIES, ...EXTENDED_TERRITORIES]);

export function isShelfTerritory(country: unknown): country is string {
  return typeof country === "string" && SHELF.has(country);
}
export function isExtendedTerritory(country: unknown): country is string {
  return typeof country === "string" && EXTENDED_TERRITORIES.includes(country);
}
/** The source determination whose rights rows serve `country`, or null. */
export function rightsTerritory(country: unknown): RightsTerritory | null {
  if (country === "US" || country === "AU") return country;
  return isExtendedTerritory(country) ? "US" : null;
}

// Default storefront currency per market (drizzle/0035 seed). A public-domain
// offer is free; it is presented in the visitor's market currency.
const MARKET_CURRENCY: Readonly<Record<string, string>> = Object.freeze({
  US: "USD",
  CA: "CAD",
  GB: "GBP",
  AU: "AUD",
  NZ: "NZD",
  JP: "JPY",
  KR: "KRW",
  BR: "BRL",
  MX: "MXN",
  IN: "INR",
  SG: "SGD",
  AE: "AED",
  SA: "SAR",
  ZA: "ZAR",
  CH: "CHF",
});
export function marketCurrency(country: string): string {
  return MARKET_CURRENCY[country] || "EUR";
}
