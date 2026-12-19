import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Builds the per-title contributor facts the legal owner uses to extend a
// verified US public-domain determination to other countries.
//
// Source: Project Gutenberg's official bulk RDF catalog
// (https://www.gutenberg.org/cache/epub/feeds/rdf-files.tar.bz2), the
// collection-wide metadata feed Gutenberg provides for automated use instead
// of crawling individual pages. Each ebook's RDF lists every credited
// contributor with a MARC relator role (author, translator, editor,
// illustrator, author of introduction, ...) and their recorded dates.
//
// This script only extracts FACTS. It never decides a country: the owner
// recomputes the territories from these facts with its own rules. Anything it
// cannot read with certainty is emitted as an unknown contributor, which the
// owner treats as undecidable (never cleared).
export const CATALOG_URL = "https://www.gutenberg.org/cache/epub/feeds/rdf-files.tar.bz2";

const decode = (s) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

const UNKNOWN = Object.freeze({ name: "", role: "oth", death: null });

function agent(block, role) {
  const name = /<pgterms:name>([\s\S]*?)<\/pgterms:name>/.exec(block)?.[1];
  const death = /<pgterms:deathdate\b[^>]*>\s*(-?\d{1,4})\s*<\/pgterms:deathdate>/.exec(block)?.[1];
  return {
    name: name ? decode(name).slice(0, 300) : "",
    role,
    death: death === undefined ? null : Number(death),
  };
}

/** Facts for one ebook RDF document, or null when it is not a US public-domain text. */
export function parseEbookRdf(xml) {
  const id = /<pgterms:ebook\b[^>]*rdf:about="ebooks\/(\d{1,10})"/.exec(xml)?.[1];
  if (!id || !/^[1-9]/.test(id)) return null;
  const rights = [...xml.matchAll(/<dcterms:rights>([\s\S]*?)<\/dcterms:rights>/g)].map((m) =>
    decode(m[1]),
  );
  if (!rights.includes("Public domain in the USA.")) return null;
  const types = [...xml.matchAll(/<dcterms:type>[\s\S]*?<rdf:value>([^<]*)<\/rdf:value>/g)].map(
    (m) => decode(m[1]),
  );
  if (!types.includes("Text")) return null;
  const contributors = [];
  // Every credited relationship, inline agent or reference.
  const relation = /<(dcterms:creator|marcrel:([a-z]{3}))\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/g;
  for (const m of xml.matchAll(relation)) {
    const role = m[2] || "aut";
    const inner = m[5];
    const agents = inner ? [...inner.matchAll(/<pgterms:agent\b[\s\S]*?<\/pgterms:agent>/g)] : [];
    // A reference without inline facts cannot be checked: unknown.
    if (!agents.length) contributors.push({ ...UNKNOWN, role });
    for (const a of agents) contributors.push(agent(a[0], role));
  }
  return { sourceId: id, contributors };
}

function* rdfFiles(root) {
  for (const entry of readdirSync(root)) {
    const path = join(root, entry);
    if (statSync(path).isDirectory()) yield* rdfFiles(path);
    else if (/^pg\d+\.rdf$/.test(entry)) yield path;
  }
}

/** Build the manifest from an extracted catalog directory. */
export function buildTerritoryManifest(root, catalogSha256) {
  assert.match(catalogSha256, /^[a-f0-9]{64}$/);
  const records = [];
  const seen = new Set();
  for (const path of rdfFiles(root)) {
    const bytes = readFileSync(path);
    const facts = parseEbookRdf(bytes.toString("utf8"));
    if (!facts) continue;
    assert.ok(!seen.has(facts.sourceId), "Duplicate ebook " + facts.sourceId);
    seen.add(facts.sourceId);
    records.push({
      sourceId: facts.sourceId,
      recordSha256: createHash("sha256").update(bytes).digest("hex"),
      // At most 40 credited contributors; more is treated as unknown.
      contributors: facts.contributors.length > 40 ? [{ ...UNKNOWN }] : facts.contributors,
    });
  }
  records.sort((a, b) => Number(a.sourceId) - Number(b.sourceId));
  return { schema: "cove.territory-manifest.v1", catalogUrl: CATALOG_URL, catalogSha256, records };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [root, tarball, out] = process.argv.slice(2);
  assert.ok(
    root && tarball && out,
    "Usage: build-territory-manifest.mjs EXTRACTED_DIR TARBALL OUT",
  );
  const catalogSha256 = createHash("sha256").update(readFileSync(tarball)).digest("hex");
  const manifest = buildTerritoryManifest(root, catalogSha256);
  assert.ok(manifest.records.length > 10000, "Catalog unexpectedly small");
  writeFileSync(out, JSON.stringify(manifest));
  const known = manifest.records.filter(
    (r) =>
      r.contributors.length && r.contributors.every((c) => c.name && Number.isInteger(c.death)),
  ).length;
  console.log(
    JSON.stringify({
      catalogSha256,
      records: manifest.records.length,
      allDeathYearsKnown: known,
    }),
  );
}
