// Proves that the source files the production performance gate is allowed to
// ignore are preview-only: nothing outside the set imports them, so no
// production Worker (owner, gateway, biosync ingress, edge ingress, full app,
// backend) can contain them. Pure fs so it also runs before `npm ci`.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export const PERFORMANCE_WORKFLOW = ".github/workflows/cove-production-performance-acceptance.yml";

export function excludedPaths(workflowText) {
  return [...workflowText.matchAll(/':\(exclude,top\)([^']+)'/g)].map((m) => m[1]);
}

export function excludedSourcePaths(workflowText) {
  return excludedPaths(workflowText).filter((p) => p.startsWith("src/"));
}

const sourceExtensions = [".ts", ".tsx", ".mts", ".js", ".mjs", ".jsx"];

function listSources(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listSources(full));
    else if (sourceExtensions.some((ext) => name.endsWith(ext))) out.push(full);
  }
  return out;
}

function resolveSpecifier(from, specifier) {
  const bare = specifier.replace(/[?#].*$/, "");
  let base;
  if (bare.startsWith("@/")) base = path.join("src", bare.slice(2));
  else if (bare.startsWith(".")) base = path.join(path.dirname(from), bare);
  else return null;
  const candidates = [base, ...sourceExtensions.map((e) => base + e)];
  for (const ext of sourceExtensions) candidates.push(path.join(base, "index" + ext));
  // TypeScript lets "./x.js" name "./x.ts".
  if (/\.m?js$/.test(base)) candidates.push(base.replace(/\.m?js$/, ".ts"));
  return candidates.find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
}

const importPattern =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*|\bexport\s*\*\s*from\s*)["'`]([^"'`]+)["'`]/g;

export function importGraph(root = "src") {
  const importers = new Map();
  for (const file of listSources(root)) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(importPattern)) {
      const target = resolveSpecifier(file, match[1]);
      if (!target) continue;
      const key = path.normalize(target);
      if (!importers.has(key)) importers.set(key, new Set());
      importers.get(key).add(path.normalize(file));
    }
  }
  return importers;
}

/** Every src file that imports (directly or transitively) one of `files`. */
export function importerClosure(files, importers = importGraph()) {
  const seen = new Set(files.map((f) => path.normalize(f)));
  const queue = [...seen];
  while (queue.length) {
    const file = queue.pop();
    for (const importer of importers.get(file) ?? []) {
      if (!seen.has(importer)) {
        seen.add(importer);
        queue.push(importer);
      }
    }
  }
  return seen;
}

/** Files outside the excluded set that can reach it. Must be empty. */
export function previewOnlyLeaks(workflowText, importers = importGraph()) {
  const excluded = excludedSourcePaths(workflowText).map((f) => path.normalize(f));
  const closure = importerClosure(excluded, importers);
  return [...closure].filter((f) => !excluded.includes(f)).sort();
}
