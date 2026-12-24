// Storefront JavaScript budget, checked against the built client.
//
// Every page downloads and runs the entry chunk before it responds to taps;
// the catalogue pages add their own static imports. These budgets keep them
// small, and keep libraries that only some readers need (the optional Supabase
// account client, JSZip for EPUB tools, zod for preference forms) out of what
// every visitor loads. They are still allowed in lazily loaded chunks.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const dir = process.argv[2] || ".output/public/assets";
const files = readdirSync(dir).filter((f) => f.endsWith(".js"));
const text = (f) => readFileSync(join(dir, f), "utf8");
const one = (prefix) => {
  const found = files.filter((f) => f.startsWith(prefix + "-"));
  assert.equal(
    found.length,
    1,
    `exactly one ${prefix} chunk (found ${found.join(", ") || "none"})`,
  );
  return found[0];
};

/** A chunk and every chunk it imports statically (dynamic imports excluded). */
function closure(root) {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = text(file);
    // Static imports only: `import ... from"./x.js"` and `import"./x.js"`, not `import("./x.js")`.
    for (const match of source.matchAll(/(?:\bfrom\s*|\bimport\s*)"\.\/([^"]+\.js)"/g))
      if (files.includes(match[1])) visit(match[1]);
  };
  visit(root);
  return [...seen];
}
const gzipKB = (list) =>
  list.reduce((sum, f) => sum + gzipSync(readFileSync(join(dir, f)), { level: 9 }).length, 0) /
  1024;

const BANNED = {
  "the Supabase client": /GoTrueClient/,
  JSZip: /Corrupted zip/,
  zod: /ZodError/,
};
const entry = one("index");
const budgets = [
  ["entry (every page)", [entry], 205],
  ["book page", [entry, one("Book")], 250],
  ["catalogue pages", [entry, one("Store")], 225],
];
const report = [];
for (const [label, roots, limitKB] of budgets) {
  const chunks = [...new Set(roots.flatMap(closure))];
  const size = gzipKB(chunks);
  report.push(`${label}: ${size.toFixed(1)} KB gzip of ${limitKB} KB (${chunks.length} chunks)`);
  assert.ok(
    size <= limitKB,
    `${label} is ${size.toFixed(1)} KB gzip, over its ${limitKB} KB budget`,
  );
  for (const [name, marker] of Object.entries(BANNED)) {
    const holder = chunks.find((f) => marker.test(text(f)));
    assert.equal(
      holder,
      undefined,
      `${label} statically loads ${name} (${holder}); import it lazily`,
    );
  }
}
console.log(report.join("\n"));
console.log("PASS: storefront JavaScript within budget; optional libraries load on demand");
