import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
const bundle = await build({
  entryPoints: ["src/storefront-strangler/territory-term-rules.ts"],
  bundle: true,
  format: "esm",
  write: false,
});
const { determineTerritories, CLEARABLE_TERRITORIES, TERRITORY_RULES } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
// Every country rule plus the worldwide life+100 floor ("001").
const all = [...CLEARABLE_TERRITORIES, "001"];
const author = (death, name = "Jane Austen") => ({ name, role: "aut", death });

test("every storefront market except the US has a rule; the US stays Gutenberg-determined", () => {
  assert.deepEqual(
    [...CLEARABLE_TERRITORIES],
    [
      "AE",
      "AT",
      "AU",
      "BE",
      "BR",
      "CA",
      "CH",
      "DE",
      "ES",
      "FR",
      "GB",
      "IE",
      "IN",
      "IT",
      "JP",
      "KR",
      "MX",
      "NL",
      "NZ",
      "SA",
      "SG",
      "ZA",
    ],
  );
  assert.equal(TERRITORY_RULES.US, undefined);
});

test("authors dead for more than a century are public domain in every market", () => {
  for (const death of [1817, 1870, 1891, 1910, 1924]) {
    assert.deepEqual(determineTerritories([author(death)], 2026).territories, all);
  }
});

test("terms expire on 1 January after the last protected year", () => {
  // Died 1955: life+70 runs to end of 2025.
  const at2025 = determineTerritories([author(1955)], 2025).territories;
  const at2026 = determineTerritories([author(1955)], 2026).territories;
  assert.ok(!at2025.includes("GB") && at2026.includes("GB"));
  assert.ok(at2026.includes("ZA") && !at2026.includes("ES") && !at2026.includes("MX"));
});

test("non-retroactive extensions keep earlier public-domain works free", () => {
  // Canada: died 1971 entered the public domain in 2022 under life+50.
  assert.ok(determineTerritories([author(1971)], 2026).territories.includes("CA"));
  assert.ok(!determineTerritories([author(1972)], 2026).territories.includes("CA"));
  // Australia: died 1954 stayed free after the 2005 extension.
  assert.ok(determineTerritories([author(1954)], 2026).territories.includes("AU"));
  assert.ok(!determineTerritories([author(1956)], 2026).territories.includes("AU"));
});

test("wartime extensions are assumed where they may apply", () => {
  // France: +9 wartime, +30 for a death during a war.
  assert.ok(!determineTerritories([author(1950)], 2026).territories.includes("FR"));
  assert.ok(determineTerritories([author(1950)], 2030).territories.includes("FR"));
  const war = determineTerritories([author(1940)], 2026).territories;
  // 1940 + 70 + 9 + 30 = 2049.
  assert.ok(!war.includes("FR") && war.includes("ZA"));
  assert.ok(determineTerritories([author(1940)], 2050).territories.includes("FR"));
  // Japan: life+50 for deaths <=1967, plus 11 years.
  assert.ok(!determineTerritories([author(1966)], 2026).territories.includes("JP"));
  assert.ok(determineTerritories([author(1964)], 2026).territories.includes("JP"));
});

test("every contributor counts: a living translator or later illustrator blocks the country", () => {
  const novel = [author(1870, "Charles Dickens")];
  assert.deepEqual(determineTerritories(novel, 2026).territories, all);
  const illustrated = [...novel, { name: "Later Illustrator", role: "ill", death: 1970 }];
  const r = determineTerritories(illustrated, 2026);
  assert.equal(r.latestDeath, 1970);
  // Only life+50 markets, and Canada (died <=1971), have expired.
  assert.deepEqual(r.territories, ["AE", "CA", "SA", "ZA"]);
});

test("ancient authors (BCE death years) are expired, but their translators still count", () => {
  assert.deepEqual(determineTerritories([author(-347, "Plato")], 2026).territories, all);
  const jowett = { name: "Benjamin Jowett", role: "trl", death: 1893 };
  assert.deepEqual(determineTerritories([author(-347, "Plato"), jowett], 2026).territories, all);
  assert.equal(
    determineTerritories([author(-347, "Plato"), { ...jowett, death: 1990 }], 2026).territories
      .length,
    0,
  );
  assert.equal(determineTerritories([author(-5000)], 2026).undecidable, "implausible_death_year");
});

test("anything undecidable is never cleared", () => {
  for (const [contributors, reason] of [
    [[], "no_contributors"],
    [[{ name: "Anonymous", role: "aut", death: 1500 }], "unknown_contributor"],
    [[{ name: "Various", role: "aut", death: null }], "unknown_contributor"],
    [[author(null)], "missing_death_year"],
    [[author(1870), { name: "Translator", role: "trl", death: null }], "missing_death_year"],
    [[author(2030)], "implausible_death_year"],
    [[author(1870.5)], "missing_death_year"],
  ]) {
    const r = determineTerritories(contributors, 2026);
    assert.deepEqual(r.territories, []);
    assert.equal(r.undecidable, reason);
  }
  assert.throws(() => determineTerritories([author(1870)], 1999), /territory_rules_year/);
});
