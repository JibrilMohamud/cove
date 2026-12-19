import { CLEARABLE_TERRITORIES, WORLDWIDE } from "./territory-term-rules";

/**
 * Which public-domain determination serves a storefront country.
 *
 * US and AU have their own source determinations (Project Gutenberg and
 * Project Gutenberg Australia). Every other country with a term rule is
 * served as an EXTENSION of the verified US determination: a title is
 * available there only while its US public-domain row is current AND the
 * owner's per-title term determination includes that country AND the
 * country itself is not fenced or withdrawn.
 *
 * Every other assigned ISO 3166-1 country is served by the WORLDWIDE floor
 * (life + 100, see territory-term-rules.ts), also as an extension of the US
 * determination. Unknown, anonymised or non-country codes (XX, T1, ZZ, EU,
 * ...) have no shelf.
 *
 * Pure and dependency-light: the edge Worker imports this.
 */
export type RightsTerritory = "US" | "AU";
export const NATIVE_TERRITORIES: readonly RightsTerritory[] = Object.freeze(["US", "AU"]);
export const EXTENDED_TERRITORIES: readonly string[] = Object.freeze(
  CLEARABLE_TERRITORIES.filter((t) => !(NATIVE_TERRITORIES as readonly string[]).includes(t)),
);
// Assigned ISO 3166-1 alpha-2 codes, plus XK (Kosovo) as Cloudflare reports it. Cloudflare's XX (unknown) and T1 (Tor)
// and reserved/user-assigned codes are deliberately absent.
const ISO_COUNTRIES =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW".split(
    " ",
  );
/** Countries served by the worldwide floor: no native source, no own rule. */
export const WORLDWIDE_TERRITORIES: readonly string[] = Object.freeze(
  ISO_COUNTRIES.filter(
    (t) =>
      !(NATIVE_TERRITORIES as readonly string[]).includes(t) && !EXTENDED_TERRITORIES.includes(t),
  ),
);
const WORLDWIDE_SET = new Set(WORLDWIDE_TERRITORIES);
const SHELF = new Set<string>([
  ...NATIVE_TERRITORIES,
  ...EXTENDED_TERRITORIES,
  ...WORLDWIDE_TERRITORIES,
]);

export function isShelfTerritory(country: unknown): country is string {
  return typeof country === "string" && SHELF.has(country);
}
/** Served through the US determination plus an owner-held term determination. */
export function isExtendedTerritory(country: unknown): country is string {
  return (
    typeof country === "string" &&
    (EXTENDED_TERRITORIES.includes(country) || WORLDWIDE_SET.has(country))
  );
}
/** The owner-held determination key that clears titles for `country`: its own
 * rule when it has one, otherwise the worldwide floor; null if not extended. */
export function extensionKey(country: unknown): string | null {
  if (typeof country !== "string") return null;
  if (EXTENDED_TERRITORIES.includes(country)) return country;
  return WORLDWIDE_SET.has(country) ? WORLDWIDE : null;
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
// Countries whose currency is the euro (including Bulgaria from 2026 and the
// microstates and territories that use it).
const EURO = new Set(
  "AD AT AX BE BG BL CY DE EE ES FI FR GF GP GR HR IE IT LT LU LV MC ME MF MQ MT NL PM PT RE SI SK SM TF VA XK YT".split(
    " ",
  ),
);
export function marketCurrency(country: string): string {
  return MARKET_CURRENCY[country] || (EURO.has(country) ? "EUR" : "USD");
}
