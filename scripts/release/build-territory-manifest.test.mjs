import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildTerritoryManifest, parseEbookRdf } from "./build-territory-manifest.mjs";

const agentXml = (name, death, birth = 1700) =>
  `<pgterms:agent rdf:about="2009/agents/1">
        <pgterms:name>${name}</pgterms:name>
        <pgterms:birthdate rdf:datatype="http://www.w3.org/2001/XMLSchema#integer">${birth}</pgterms:birthdate>
        ${death === null ? "" : `<pgterms:deathdate rdf:datatype="http://www.w3.org/2001/XMLSchema#integer">${death}</pgterms:deathdate>`}
        <pgterms:webpage rdf:resource="https://en.wikipedia.org/wiki/X"/>
      </pgterms:agent>`;
const rdf = ({ id = 1342, rights = "Public domain in the USA.", type = "Text", relations }) =>
  `<?xml version="1.0" encoding="utf-8"?>
<rdf:RDF xml:base="http://www.gutenberg.org/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:pgterms="http://www.gutenberg.org/2009/pgterms/" xmlns:marcrel="http://id.loc.gov/vocabulary/relators/" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <pgterms:ebook rdf:about="ebooks/${id}">
    <dcterms:title>Pride and Prejudice</dcterms:title>
    ${relations}
    <dcterms:rights>${rights}</dcterms:rights>
    <dcterms:type>
      <rdf:Description rdf:nodeID="N1">
        <dcam:memberOf rdf:resource="http://purl.org/dc/terms/DCMIType"/>
        <rdf:value>${type}</rdf:value>
      </rdf:Description>
    </dcterms:type>
  </pgterms:ebook>
</rdf:RDF>`;

test("every credited contributor is extracted with role and death year", () => {
  const facts = parseEbookRdf(
    rdf({
      relations: `<dcterms:creator>${agentXml("Austen, Jane", 1817, 1775)}</dcterms:creator>
    <marcrel:ill>${agentXml("Brock, C. E. (Charles Edmund)", 1938)}</marcrel:ill>
    <marcrel:aui>${agentXml("Saintsbury, George &amp; Co.", 1933)}</marcrel:aui>`,
    }),
  );
  assert.deepEqual(facts, {
    sourceId: "1342",
    contributors: [
      { name: "Austen, Jane", role: "aut", death: 1817 },
      { name: "Brock, C. E. (Charles Edmund)", role: "ill", death: 1938 },
      { name: "Saintsbury, George & Co.", role: "aui", death: 1933 },
    ],
  });
});

test("missing dates, BCE dates and bare references are kept as facts, never guessed", () => {
  const facts = parseEbookRdf(
    rdf({
      relations: `<dcterms:creator>${agentXml("Plato", -347, -427)}</dcterms:creator>
    <marcrel:trl>${agentXml("Unknown Translator", null)}</marcrel:trl>
    <marcrel:edt rdf:resource="2009/agents/99"/>`,
    }),
  );
  assert.deepEqual(facts.contributors, [
    { name: "Plato", role: "aut", death: -347 },
    { name: "Unknown Translator", role: "trl", death: null },
    { name: "", role: "edt", death: null },
  ]);
});

test("only US public-domain text ebooks are included", () => {
  const relations = `<dcterms:creator>${agentXml("A", 1800)}</dcterms:creator>`;
  assert.equal(
    parseEbookRdf(
      rdf({
        relations,
        rights: "Copyrighted. Read the copyright notice inside this book for details.",
      }),
    ),
    null,
  );
  assert.equal(parseEbookRdf(rdf({ relations, type: "Sound" })), null);
  assert.equal(parseEbookRdf("<rdf:RDF/>"), null);
  assert.deepEqual(parseEbookRdf(rdf({ relations: "" })).contributors, []);
});

test("the manifest pins every source record and sorts by ebook", () => {
  const root = mkdtempSync(join(tmpdir(), "rdf-"));
  for (const id of [98, 1342, 7]) {
    mkdirSync(join(root, "cache", "epub", String(id)), { recursive: true });
    writeFileSync(
      join(root, "cache", "epub", String(id), "pg" + id + ".rdf"),
      rdf({ id, relations: `<dcterms:creator>${agentXml("A " + id, 1800)}</dcterms:creator>` }),
    );
  }
  const m = buildTerritoryManifest(root, "c".repeat(64));
  assert.deepEqual(
    m.records.map((r) => r.sourceId),
    ["7", "98", "1342"],
  );
  assert.ok(m.records.every((r) => /^[a-f0-9]{64}$/.test(r.recordSha256)));
  assert.equal(m.catalogSha256, "c".repeat(64));
});
