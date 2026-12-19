/**
 * Per-country public-domain determination for Project Gutenberg editions.
 *
 * Project Gutenberg (pg_us) establishes United States status only. Outside
 * the US a text is public domain when the copyright term of EVERY person who
 * contributed protectable material to the distributed edition has expired:
 * authors, translators, editors, illustrators, compilers and any other
 * credited contributor. Terms run to the end of the calendar year, so a term
 * of N years after death D expires on 1 January of D + N + 1.
 *
 * The rules are deliberately conservative. Where a country has wartime
 * extensions, non-retroactive changes or other special cases, the rule uses
 * the longest term that could plausibly apply. Anything this module cannot
 * decide is NOT cleared:
 *  - an unknown, anonymous or collective contributor;
 *  - any contributor without a recorded death year (or a death year later
 *    than the determination year);
 *  - a country without a rule here.
 *
 * Every determination records the facts and rule it relied on so it can be
 * audited and withdrawn.
 */
export const TERRITORY_RULES_VERSION = "cove-pma-v2" as const;

type Rule = {
  /** Plain-language basis, stored with each determination. */
  basis: string;
  /** True when every contributor death year in `deaths` is expired at `year`. */
  expired: (death: number, year: number) => boolean;
};

const pma =
  (term: number, extra = 0) =>
  (death: number, year: number) =>
    death + term + extra < year;

// Countries whose term was lengthened without reviving works that had
// already entered the public domain.
const nonRetroactive =
  (lastFreeDeath: number, term: number, extra = 0) =>
  (death: number, year: number) =>
    (death <= lastFreeDeath && death + extra < year) || death + term + extra < year;

const WWI = [1914, 1918];
const WWII = [1939, 1945];
const inWar = (d: number) => (d >= WWI[0] && d <= WWI[1]) || (d >= WWII[0] && d <= WWII[1]);

export const TERRITORY_RULES: Readonly<Record<string, Rule>> = Object.freeze({
  // Life + 70; the 2022 extension did not revive works of authors who died
  // in 1971 or earlier (previously life + 50).
  CA: {
    basis: "life+70; pre-2022 life+50 not revived (died <=1971)",
    expired: nonRetroactive(1971, 70),
  },
  // Life + 70; works whose term had expired before 2005 (died before 1955)
  // were not revived.
  AU: { basis: "life+70; died before 1955 not revived", expired: nonRetroactive(1954, 70) },
  GB: { basis: "life+70", expired: pma(70) },
  IE: { basis: "life+70", expired: pma(70) },
  DE: { basis: "life+70", expired: pma(70) },
  AT: { basis: "life+70", expired: pma(70) },
  NL: { basis: "life+70", expired: pma(70) },
  BE: { basis: "life+70", expired: pma(70) },
  CH: { basis: "life+70", expired: pma(70) },
  // Life + 70 plus up to ~6 years of wartime extension for older works.
  IT: { basis: "life+70, +6 wartime extension assumed", expired: pma(70, 6) },
  // Life + 70; wartime extensions of up to ~8.5 years, and +30 years for
  // authors who died for France. Assume both may apply when death fell in a
  // war, and the wartime extension otherwise.
  FR: {
    basis: "life+70, +9 wartime extension assumed, +30 if death in 1914-18 or 1939-45",
    expired: (d, y) => d + 70 + 9 + (inWar(d) ? 30 : 0) < y,
  },
  // Life + 80 for authors who died before 7 December 1987.
  ES: { basis: "life+80", expired: pma(80) },
  // Life + 70 since 2018, not revived (died <=1967); wartime extensions of up
  // to ~10.5 years for Allied works published before 1952.
  JP: {
    basis: "life+70 (died <=1967: life+50), +11 wartime extension assumed",
    expired: (d, y) => (d <= 1967 ? d + 50 + 11 < y : d + 70 + 11 < y),
  },
  // Life + 70 since 2013, not revived (died <=1962).
  KR: { basis: "life+70; died <=1962 not revived", expired: nonRetroactive(1962, 70) },
  BR: { basis: "life+70", expired: pma(70) },
  // Life + 100.
  MX: { basis: "life+100", expired: pma(100) },
  IN: { basis: "life+60", expired: pma(60) },
  SG: { basis: "life+70", expired: pma(70) },
  // Life + 50 historically; treat as life + 70 after recent trade-agreement
  // extensions.
  NZ: { basis: "life+70 assumed", expired: pma(70) },
  ZA: { basis: "life+50", expired: pma(50) },
  AE: { basis: "life+50", expired: pma(50) },
  SA: { basis: "life+50", expired: pma(50) },
});

export const CLEARABLE_TERRITORIES = Object.freeze(Object.keys(TERRITORY_RULES).sort());

/**
 * The worldwide floor (UN M49 "001", World). No country's general term is
 * longer than Mexico's life + 100 years, so a work whose every contributor
 * died at least 100 full years ago is public domain in every country that
 * has no longer special rule. It serves only countries WITHOUT a rule above:
 * a country with its own rule always uses that rule, because special cases
 * such as France's +30 years for authors who died for France can exceed 100.
 */
export const WORLDWIDE = "001" as const;
export const WORLDWIDE_RULE: Rule = Object.freeze({
  basis: "life+100: longest general term in any country (Mexico)",
  expired: pma(100),
});

export type Contributor = {
  name: string;
  /** MARC relator or Gutendex role, e.g. "aut", "trl", "edt", "ill". */
  role: string;
  death: number | null;
};

// Names that identify no one, so no term can be computed.
const UNKNOWN = /^(anonymous|various|unknown|anon\.?|n\/a|[^\p{L}]*)$/iu;

export type TerritoryDetermination = {
  rulesVersion: typeof TERRITORY_RULES_VERSION;
  year: number;
  latestDeath: number | null;
  /** Countries where every contributor's term has expired, plus WORLDWIDE
   * when the worldwide floor has expired. */
  territories: string[];
  /** Why nothing could be decided, when that is the case. */
  undecidable: string | null;
};

/**
 * Countries in which an edition is public domain at `year`, given every
 * credited contributor. Pure and deterministic.
 */
export function determineTerritories(
  contributors: readonly Contributor[],
  year: number,
): TerritoryDetermination {
  const result = (
    latestDeath: number | null,
    territories: string[],
    undecidable: string | null,
  ) => ({
    rulesVersion: TERRITORY_RULES_VERSION,
    year,
    latestDeath,
    territories,
    undecidable,
  });
  if (!Number.isInteger(year) || year < 2000 || year > 2200) throw Error("territory_rules_year");
  if (!Array.isArray(contributors) || contributors.length === 0)
    return result(null, [], "no_contributors");
  let latest = -Infinity;
  for (const c of contributors) {
    const name = typeof c?.name === "string" ? c.name.trim() : "";
    if (!name || UNKNOWN.test(name)) return result(null, [], "unknown_contributor");
    if (!Number.isInteger(c.death)) return result(null, [], "missing_death_year");
    const death = c.death as number;
    // Negative years are BCE deaths (ancient authors), long expired.
    if (death > year || death < -3000) return result(null, [], "implausible_death_year");
    latest = Math.max(latest, death);
  }
  const deaths = contributors.map((c) => c.death as number);
  const territories = CLEARABLE_TERRITORIES.filter((t) =>
    deaths.every((d) => TERRITORY_RULES[t].expired(d, year)),
  );
  if (deaths.every((d) => WORLDWIDE_RULE.expired(d, year))) territories.push(WORLDWIDE);
  return result(latest, territories, null);
}
