// Storefront JavaScript budget, checked against the built client.
//
// Every page downloads and runs the entry chunk before it responds to taps;
// the catalogue pages add their own static imports. These budgets keep them
// small, and keep libraries that only some readers need (the optional Supabase
// account client, JSZip for EPUB tools, zod for preference forms, the toast
// library, which loads on the first toast or when the page is idle) out of what
// every visitor loads. They are still allowed in lazily loaded chunks.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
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
  "the toast library": /data-sonner-toaster/,
};
const entry = one("index");
const budgets = [
  ["entry (every page)", [entry], 155],
  ["book page", [entry, one("Book")], 235],
  ["catalogue pages", [entry, one("Store")], 210],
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

// Server: what one uncached book page render loads in a fresh Worker isolate.
// Measured at about 2 MB, which evaluates in under 100 ms; the full 8-9 MB
// server bundle is mostly the account and publishing API, which page renders
// reach only over the network. Keep it that way.
const server = process.argv[3] || ".output/server";
const ssr = join(server, "_ssr");
const ssrFiles = readdirSync(ssr);
const ssrOne = (pattern) => {
  const found = ssrFiles.filter((f) => pattern.test(f));
  assert.equal(found.length, 1, `exactly one ${pattern} server module (found ${found.join(", ")})`);
  return join(ssr, found[0]);
};
const staticImport =
  /(?:^|[;\n}])\s*(?:import|export)\s*(?:[^'"()]*?\sfrom\s*)?["'](\.[^"']+)["']/g;
const serverSeen = new Map();
const serverVisit = (file) => {
  if (serverSeen.has(file)) return;
  const source = readFileSync(file, "utf8");
  serverSeen.set(file, source.length);
  for (const match of source.matchAll(staticImport)) serverVisit(join(dirname(file), match[1]));
};
for (const pattern of [
  /^ssr\.mjs$/,
  /^server-[A-Za-z0-9_-]+\.mjs$/,
  /^router-[A-Za-z0-9_-]+\.mjs$/,
  /^start-[A-Za-z0-9_-]+\.mjs$/,
  /^seo-loader-[A-Za-z0-9_-]+\.mjs$/,
  /^book\._id-[A-Za-z0-9_-]+\.mjs$/,
  /^Book-[A-Za-z0-9_-]+\.mjs$/,
])
  serverVisit(ssrOne(pattern));
const serverMB = [...serverSeen.values()].reduce((a, b) => a + b, 0) / 1048576;
report.push(
  `book page server render: ${serverMB.toFixed(2)} MB of 2.4 MB (${serverSeen.size} modules)`,
);
assert.ok(serverMB <= 2.4, `a book page render loads ${serverMB.toFixed(2)} MB of server code`);
for (const heavy of [/api\.server-/, /supabase/, /jszip/, /epubjs/, /xmldom/, /\.server-/])
  for (const file of serverSeen.keys())
    assert.ok(
      !heavy.test(file.slice(server.length)) || /\/ssr\.mjs$/.test(file),
      `a book page render statically loads ${file}; import it where it is used`,
    );

console.log(report.join("\n"));
console.log(
  "PASS: storefront JavaScript within budget; optional libraries and server modules load on demand",
);
