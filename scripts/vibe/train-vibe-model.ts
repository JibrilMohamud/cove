/**
 * Train Cove's literary-vibe model from the analyses Cove already has.
 *
 *   npx tsx scripts/vibe/train-vibe-model.ts train.jsonl [out-model.json] [out-report.json]
 *
 * Honest evaluation: every reported number is out-of-fold. Books are split
 * into five groups by a fixed hash of their id; each group is predicted by a
 * model that never saw that book (or any of its chapters), and the ridge
 * strength is chosen inside the training folds only (nested CV).
 * A head ships only if it beats the no-information baseline on held-out books.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import {
  FEATURE_NAMES,
  STYLE_COUNT,
  TEXT_FEATURES_VERSION,
  measureText,
  meanMeasure,
  type TextMeasure,
} from "../../src/features/fore/vibe/text-features";
import {
  MOOD_LABELS,
  NUANCE_LABELS,
  VIBE_MODEL_VERSION,
  headingTerms,
  type VibeHead,
  type VibeModel,
} from "../../src/features/fore/vibe/model";
import { retrievalMoodLabels, semanticAffinity } from "../../src/features/fore/matching-engine";

const [
  input,
  modelOut = "src/features/fore/vibe/vibe-model.json",
  reportOut = "scripts/vibe/evaluation.json",
] = process.argv.slice(2);

type Profile = Record<string, { value: unknown; confidence: number }>;
type Raw = {
  id: string;
  language: unknown;
  subjects: string[];
  bookshelves: string[];
  summaries: string[];
  lane: string;
  profile: Profile;
  compactTargets?: string;
  excerpts: { text: string }[];
  chapters: { text: string; profile: Profile }[];
};
type Targets = Record<string, number | undefined>;

const HEADS: { name: string; kind: "regression" | "label"; group: string }[] = [
  { name: "energy", kind: "regression", group: "energy" },
  { name: "tension", kind: "regression", group: "tension" },
  { name: "valence", kind: "regression", group: "valence" },
  ...MOOD_LABELS.map((l) => ({ name: "mood:" + l, kind: "label" as const, group: "moods" })),
  ...NUANCE_LABELS.map((l) => ({ name: "nuance:" + l, kind: "label" as const, group: "nuance" })),
  { name: "dense", kind: "label", group: "style" },
];

/**
 * Targets from the compact label export (one line per book):
 * id|isolated|energy|conf|tension|conf|valence|conf|moodBits:conf|nuanceBits:conf|dense
 * Bits follow MOOD_LABELS / NUANCE_LABELS order; "-" means the analysis abstained.
 */
export function compactTargets(line: string): Targets {
  const f = line.split("|");
  if (f.length !== 11) throw new Error("bad compact label line");
  const t: Targets = {};
  (["energy", "tension", "valence"] as const).forEach((key, i) => {
    const value = f[2 + 2 * i],
      confidence = Number(f[3 + 2 * i]);
    if (value !== "" && confidence > 0) t[key] = Number(value);
  });
  const bits = (field: string, names: readonly string[], prefix: string) => {
    if (field === "-") return;
    const [b] = field.split(":");
    if (b.length !== names.length) throw new Error("bad label bits");
    names.forEach((name, i) => (t[prefix + name] = b[i] === "1" ? 1 : 0));
  };
  bits(f[8], MOOD_LABELS, "mood:");
  bits(f[9], NUANCE_LABELS, "nuance:");
  if (f[10] !== "-") t.dense = f[10] === "1" ? 1 : 0;
  return t;
}

function targets(profile: Profile): Targets {
  const t: Targets = {};
  for (const key of ["energy", "tension", "valence"]) {
    const f = profile[key];
    if (f && f.confidence > 0 && typeof f.value === "number") t[key] = f.value;
  }
  const moods = profile.moods;
  if (moods && moods.confidence > 0 && Array.isArray(moods.value) && moods.value.length) {
    const set = new Set(retrievalMoodLabels(moods.value as string[]));
    for (const label of MOOD_LABELS) t["mood:" + label] = set.has(label) ? 1 : 0;
  }
  const atmosphere = profile.sensoryAtmosphere;
  if (
    atmosphere &&
    atmosphere.confidence > 0 &&
    Array.isArray(atmosphere.value) &&
    atmosphere.value.length
  )
    for (const label of NUANCE_LABELS)
      t["nuance:" + label] = semanticAffinity(atmosphere.value as string[], [label]) > 0.65 ? 1 : 0;
  const style = profile.literaryStyle;
  if (style && style.confidence > 0 && Array.isArray(style.value))
    t.dense = /dense|complex|ornate|philosophical|experimental/.test(
      (style.value as string[]).join(" "),
    )
      ? 1
      : 0;
  return t;
}

const fold = (id: string) => {
  let n = 2166136261;
  for (const c of "vibe:" + id) {
    n ^= c.codePointAt(0)!;
    n = Math.imul(n, 16777619);
  }
  return (n >>> 0) % 5;
};

/* ---------------- data ---------------- */
const raws: Raw[] = readFileSync(input, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line));
const english = (r: Raw) =>
  Array.isArray(r.language)
    ? r.language.some((l) => String(l).startsWith("en"))
    : String(r.language).startsWith("en");
type Book = {
  id: string;
  fold: number;
  english: boolean;
  terms: string[];
  description: string;
  measure: TextMeasure;
  targets: Targets;
  chapters: { measure: TextMeasure; targets: Targets }[];
};
const books: Book[] = raws.map((r) => ({
  id: r.id,
  fold: fold(r.id),
  english: english(r),
  terms: headingTerms(r.subjects, r.bookshelves),
  description: r.summaries?.[0] ?? "",
  measure: meanMeasure(r.excerpts.map((e) => measureText(e.text))),
  targets: r.compactTargets ? compactTargets(r.compactTargets) : targets(r.profile),
  chapters: r.chapters.map((c) => ({ measure: measureText(c.text), targets: targets(c.profile) })),
}));

/* ---------------- linear algebra ---------------- */
function cholesky(a: Float64Array, n: number) {
  const l = new Float64Array(n * n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let s = a[i * n + j];
      for (let k = 0; k < j; k++) s -= l[i * n + k] * l[j * n + k];
      if (i === j) l[i * n + i] = Math.sqrt(Math.max(s, 1e-12));
      else l[i * n + j] = s / l[j * n + j];
    }
  return l;
}
function cholSolve(l: Float64Array, n: number, b: number[]) {
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= l[i * n + k] * y[k];
    y[i] = s / l[i * n + i];
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= l[k * n + i] * x[k];
    x[i] = s / l[i * n + i];
  }
  return [...x];
}
type Row = {
  x: number[];
  y: Record<string, number | undefined>;
  w: number;
  book: string;
  fold: number;
  kind: string;
};
/**
 * Weighted ridge for several targets sharing one row set; intercept unpenalized.
 * The centered Gram matrix is built once per row set and reused for every λ.
 */
function ridgeFactory(rows: Row[], heads: string[]) {
  const n = rows[0].x.length;
  const W = rows.reduce((s, r) => s + r.w, 0);
  const mx = new Float64Array(n);
  for (const r of rows) for (let i = 0; i < n; i++) mx[i] += (r.w * r.x[i]) / W;
  const gram = new Float64Array(n * n);
  const centered = rows.map((r) => Float64Array.from(r.x, (v, i) => v - mx[i]));
  rows.forEach((r, k) => {
    const c = centered[k];
    for (let i = 0; i < n; i++) {
      const wi = r.w * c[i];
      if (!wi) continue;
      for (let j = 0; j <= i; j++) gram[i * n + j] += wi * c[j];
    }
  });
  const rhs: Record<string, { my: number; b: number[] }> = {};
  for (const h of heads) {
    const my = rows.reduce((s, r) => s + r.w * r.y[h]!, 0) / W;
    const b = Array(n).fill(0);
    rows.forEach((r, k) => {
      const d = r.w * (r.y[h]! - my);
      const c = centered[k];
      for (let i = 0; i < n; i++) b[i] += d * c[i];
    });
    rhs[h] = { my, b };
  }
  return (lambda: number) => {
    const a = new Float64Array(n * n);
    for (let i = 0; i < n; i++)
      for (let j = 0; j <= i; j++) {
        a[i * n + j] = gram[i * n + j];
        a[j * n + i] = gram[i * n + j];
      }
    for (let i = 0; i < n; i++) a[i * n + i] += lambda;
    const l = cholesky(a, n);
    const out: Record<string, { intercept: number; weights: number[] }> = {};
    for (const h of heads) {
      const weights = cholSolve(l, n, rhs[h].b);
      out[h] = { weights, intercept: rhs[h].my - weights.reduce((s, w, i) => s + w * mx[i], 0) };
    }
    return out;
  };
}
function ridge(rows: Row[], heads: string[], lambda: number) {
  return ridgeFactory(rows, heads)(lambda);
}
const dot = (m: { intercept: number; weights: number[] }, x: number[]) =>
  m.intercept + m.weights.reduce((s, w, i) => s + w * x[i], 0);

/* ---------------- metrics ---------------- */
function pearson(a: number[], b: number[]) {
  const n = a.length;
  if (n < 3) return null;
  const ma = a.reduce((s, v) => s + v, 0) / n,
    mb = b.reduce((s, v) => s + v, 0) / n;
  let sab = 0,
    saa = 0,
    sbb = 0;
  for (let i = 0; i < n; i++) {
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : null;
}
function auc(scores: number[], labels: number[]) {
  if (scores.some((s) => !Number.isFinite(s))) throw new Error("non-finite score");
  const pos = scores.filter((_, i) => labels[i] === 1),
    neg = scores.filter((_, i) => labels[i] === 0);
  if (pos.length < 5 || neg.length < 5) return null;
  const all = scores.map((s, i) => ({ s, y: labels[i] })).sort((a, b) => a.s - b.s);
  let rank = 0,
    sum = 0;
  for (let i = 0; i < all.length;) {
    let j = i;
    while (j < all.length && all[j].s === all[i].s) j++;
    const r = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) if (all[k].y === 1) sum += r;
    rank = j;
    i = j;
  }
  void rank;
  return (sum - (pos.length * (pos.length + 1)) / 2) / (pos.length * neg.length);
}
const mae = (a: number[], b: number[]) =>
  a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / Math.max(1, a.length);
const round = (v: number | null, d = 4) =>
  v === null || !Number.isFinite(v) ? null : Number(v.toFixed(d));

/* ---------------- nested CV per head group ---------------- */
const LAMBDAS = [1, 3, 10, 30, 100, 300, 1000];
function groupRows(rows: Row[], group: string) {
  const names = HEADS.filter((h) => h.group === group).map((h) => h.name);
  return { names, rows: rows.filter((r) => names.every((h) => r.y[h] !== undefined)) };
}
function score(rows: Row[], names: string[], preds: Map<Row, Record<string, number>>) {
  // Higher is better: mean correlation (regression) or mean AUC (labels).
  const values = names.map((h) => {
    const head = HEADS.find((x) => x.name === h)!;
    const ys = rows.map((r) => r.y[h]!),
      ps = rows.map((r) => preds.get(r)![h]);
    return head.kind === "regression" ? (pearson(ps, ys) ?? 0) : (auc(ps, ys) ?? 0.5) * 2 - 1;
  });
  return values.reduce((s, v) => s + v, 0) / values.length;
}
/** Out-of-fold predictions over `folds` for every λ, one Gram per training subset. */
function crossPredictAll(rows: Row[], names: string[], folds: number[]) {
  const byLambda = new Map<number, Map<Row, Record<string, number>>>(
    LAMBDAS.map((l) => [l, new Map()]),
  );
  for (const f of folds) {
    const train = rows.filter((r) => r.fold !== f),
      test = rows.filter((r) => r.fold === f);
    if (!test.length || train.length < 20) continue;
    const solve = ridgeFactory(train, names);
    for (const lambda of LAMBDAS) {
      const model = solve(lambda);
      for (const r of test)
        byLambda.get(lambda)!.set(r, Object.fromEntries(names.map((h) => [h, dot(model[h], r.x)])));
    }
  }
  return byLambda;
}
/** Train on `rows` (all have targets); predict held-out rows of `targetsOf` (default: rows). */
function crossPredict(
  rows: Row[],
  names: string[],
  lambda: number,
  folds: number[],
  predictFor: Row[] = rows,
) {
  const preds = new Map<Row, Record<string, number>>();
  for (const f of folds) {
    const train = rows.filter((r) => r.fold !== f),
      test = predictFor.filter((r) => r.fold === f);
    if (!test.length || train.length < 20) continue;
    const model = ridge(train, names, lambda);
    for (const r of test)
      preds.set(r, Object.fromEntries(names.map((h) => [h, dot(model[h], r.x)])));
  }
  return preds;
}
function bestLambda(rows: Row[], names: string[], folds: number[]) {
  const all = crossPredictAll(rows, names, folds);
  let best = LAMBDAS[0],
    bestScore = -Infinity;
  for (const lambda of LAMBDAS) {
    const preds = all.get(lambda)!;
    const scored = rows.filter((r) => preds.has(r));
    const s = scored.length ? score(scored, names, preds) : -Infinity;
    if (s > bestScore) [best, bestScore] = [lambda, s];
  }
  return best;
}
function nested(rows: Row[], names: string[]) {
  const oof = new Map<Row, Record<string, number>>();
  const chosen: number[] = [];
  for (let outer = 0; outer < 5; outer++) {
    const train = rows.filter((r) => r.fold !== outer),
      test = rows.filter((r) => r.fold === outer);
    if (!test.length) continue;
    const best = bestLambda(
      train,
      names,
      [0, 1, 2, 3, 4].filter((f) => f !== outer),
    );
    chosen.push(best);
    const model = ridge(train, names, best);
    for (const r of test) oof.set(r, Object.fromEntries(names.map((h) => [h, dot(model[h], r.x)])));
  }
  // Final λ: re-selected on all folds; final weights: all rows.
  const lambda = bestLambda(rows, names, [0, 1, 2, 3, 4]);
  return { oof, chosen, lambda, final: ridge(rows, names, lambda) };
}
/** Platt scaling of out-of-fold label scores (1-D logistic, Newton). */
function platt(scores: number[], labels: number[]) {
  let a = 1,
    b = 0;
  for (let it = 0; it < 50; it++) {
    let ga = 0,
      gb = 0,
      haa = 1e-6,
      hab = 0,
      hbb = 1e-6;
    scores.forEach((s, i) => {
      const p = 1 / (1 + Math.exp(-(a * s + b)));
      const d = p - labels[i],
        w = p * (1 - p);
      ga += d * s;
      gb += d;
      haa += w * s * s;
      hab += w * s;
      hbb += w;
    });
    const det = haa * hbb - hab * hab;
    const da = (hbb * ga - hab * gb) / det,
      db = (haa * gb - hab * ga) / det;
    a -= da;
    b -= db;
    if (Math.abs(da) + Math.abs(db) < 1e-9) break;
  }
  return { a, b };
}

/* ---------------- stage 1: catalog prior ---------------- */
const df = new Map<string, number>();
for (const b of books) for (const t of b.terms) df.set(t, (df.get(t) ?? 0) + 1);
const terms = [...df]
  .filter(([, n]) => n >= 8)
  .map(([t]) => t)
  .sort();
const descLex = (d: string) => {
  const m = d.trim() ? measureText(d) : null;
  return {
    has: !!m && m.words >= 20,
    lex: FEATURE_NAMES.slice(STYLE_COUNT).map((_, i) =>
      m && m.words >= 20 ? Math.log1p(m.features[STYLE_COUNT + i]) : 0,
    ),
  };
};
const descs = books.map((b) => descLex(b.description));
const withDesc = descs.filter((d) => d.has);
const dMean = FEATURE_NAMES.slice(STYLE_COUNT).map(
  (_, i) => withDesc.reduce((s, d) => s + d.lex[i], 0) / Math.max(1, withDesc.length),
);
const dStd = dMean.map(
  (m, i) =>
    Math.sqrt(
      withDesc.reduce((s, d) => s + (d.lex[i] - m) ** 2, 0) / Math.max(1, withDesc.length),
    ) || 1,
);
const priorRows: Row[] = books.map((b, k) => {
  const set = new Set(b.terms);
  const d = descs[k];
  return {
    x: [
      ...terms.map((t) => (set.has(t) ? 1 : 0)),
      ...d.lex.map((v, i) => (d.has ? (v - dMean[i]) / dStd[i] : 0)),
      d.has ? 1 : 0,
    ],
    y: b.targets,
    w: 1,
    book: b.id,
    fold: b.fold,
    kind: "book",
  };
});
const priorHeads: VibeHead[] = [];
const priorOof = new Map<string, Record<string, number>>(); // book id -> raw link-scale outputs
const priorEval: Record<string, unknown> = {};
const groups = [...new Set(HEADS.map((h) => h.group))];
function fitStage(
  stageRows: Row[],
  stage: "prior" | "text",
  out: VibeHead[],
  evalOut: Record<string, unknown>,
  onOof: (row: Row, raw: Record<string, number>) => void,
  baselineFor?: (row: Row, head: string) => number | undefined,
) {
  for (const group of groups) {
    const { names, rows } = groupRows(stageRows, group);
    if (rows.length < 40) {
      for (const h of names) {
        const kind = HEADS.find((x) => x.name === h)!.kind;
        out.push({
          name: h,
          kind,
          intercept: 0,
          weights: Array(stageRows[0].x.length).fill(0),
          shipped: false,
          confidence: 0,
          metrics: { rows: rows.length },
        });
      }
      continue;
    }
    const { oof, lambda, final, chosen } = nested(rows, names);
    // Predict every row of the stage (even rows missing this target) for stacking.
    const allPreds = crossPredict(rows, names, lambda, [0, 1, 2, 3, 4], stageRows);
    for (const h of names) {
      const head = HEADS.find((x) => x.name === h)!;
      const kept = rows.filter((r) => oof.has(r));
      const ys = kept.map((r) => r.y[h]!),
        ps = kept.map((r) => oof.get(r)![h]);
      const metrics: Record<string, number | null> = {
        rows: kept.length,
        lambda,
        lambdaOuterMin: Math.min(...chosen),
        lambdaOuterMax: Math.max(...chosen),
      };
      let shipped = false,
        confidence = 0,
        calibrated = final[h];
      const split = (kind: string) => {
        const k = kept.filter((r) => r.kind === kind);
        return {
          ys: k.map((r) => r.y[h]!),
          ps: k.map((r) => oof.get(r)![h]),
          base: k.map((r) => baselineFor?.(r, h)),
        };
      };
      if (head.kind === "regression") {
        // Baseline: the training-fold mean (no information about the book).
        const meanByFold = new Map<number, number>();
        for (let f = 0; f < 5; f++) {
          const tr = rows.filter((r) => r.fold !== f);
          meanByFold.set(f, tr.reduce((s, r) => s + r.y[h]!, 0) / Math.max(1, tr.length));
        }
        const base = kept.map((r) => meanByFold.get(r.fold)!);
        const clipped = ps.map((p) =>
          h === "valence" ? Math.max(-1, Math.min(1, p)) : Math.max(0, Math.min(1, p)),
        );
        metrics.r = round(pearson(clipped, ys));
        metrics.mae = round(mae(clipped, ys));
        metrics.baselineMae = round(mae(base, ys));
        for (const kind of ["book", "chapter"]) {
          const s = split(kind);
          if (s.ys.length >= 10) {
            metrics[kind + "R"] = round(pearson(s.ps, s.ys));
            metrics[kind + "Mae"] = round(
              mae(
                s.ps.map((p) =>
                  h === "valence" ? Math.max(-1, Math.min(1, p)) : Math.max(0, Math.min(1, p)),
                ),
                s.ys,
              ),
            );
            const fb = kept.filter((r) => r.kind === kind).map((r) => meanByFold.get(r.fold)!);
            metrics[kind + "BaselineMae"] = round(mae(fb, s.ys));
            if (s.base.every((v) => v !== undefined)) {
              metrics[kind + "PriorOnlyMae"] = round(mae(s.base as number[], s.ys));
              metrics[kind + "PriorOnlyR"] = round(pearson(s.base as number[], s.ys));
            }
          }
        }
        // Chapter-to-chapter movement inside one book: what page-level matching needs.
        const chapters = kept.filter((r) => r.kind === "chapter");
        const byBook = new Map<string, Row[]>();
        for (const r of chapters) byBook.set(r.book, [...(byBook.get(r.book) ?? []), r]);
        const dy: number[] = [],
          dp: number[] = [];
        for (const list of byBook.values()) {
          if (list.length < 3) continue;
          const my = list.reduce((s, r) => s + r.y[h]!, 0) / list.length,
            mp = list.reduce((s, r) => s + oof.get(r)![h], 0) / list.length;
          for (const r of list) {
            dy.push(r.y[h]! - my);
            dp.push(oof.get(r)![h] - mp);
          }
        }
        metrics.chapterWithinBookR = round(pearson(dp, dy));
        // Calibration slope for passage deviations around their chapter mean.
        const vp = dp.reduce((s, v) => s + v * v, 0);
        metrics.chapterWithinBookSlope = vp
          ? round(Math.max(0, Math.min(1.5, dp.reduce((s, v, i) => s + v * dy[i], 0) / vp)))
          : 0;
        metrics.chapterWithinBookRows = dy.length;
        metrics.chapterWithinBookLabelSpread = round(
          Math.sqrt(dy.reduce((s, v) => s + v * v, 0) / Math.max(1, dy.length)),
        );
        shipped = (metrics.r ?? 0) >= 0.25 && metrics.mae! < metrics.baselineMae!;
        confidence = shipped ? Number(Math.min(0.6, metrics.r!).toFixed(3)) : 0;
      } else {
        const positives = ys.filter((y) => y === 1).length;
        metrics.positives = positives;
        metrics.auc = round(auc(ps, ys));
        for (const kind of ["book", "chapter"]) {
          const s = split(kind);
          if (s.ys.length >= 10) {
            metrics[kind + "Auc"] = round(auc(s.ps, s.ys));
            if (s.base.every((v) => v !== undefined))
              metrics[kind + "PriorOnlyAuc"] = round(auc(s.base as number[], s.ys));
          }
        }
        {
          const chapters = kept.filter((r) => r.kind === "chapter");
          const byBook = new Map<string, Row[]>();
          for (const r of chapters) byBook.set(r.book, [...(byBook.get(r.book) ?? []), r]);
          const dy: number[] = [],
            dp: number[] = [];
          for (const list of byBook.values()) {
            if (list.length < 3) continue;
            const mp = list.reduce((s, r) => s + oof.get(r)![h], 0) / list.length;
            for (const r of list) {
              dy.push(r.y[h]!);
              dp.push(oof.get(r)![h] - mp);
            }
          }
          metrics.chapterWithinBookAuc = round(auc(dp, dy));
        }
        const p = platt(ps, ys);
        // Chapter-level blend of this head's logit with the catalog prior's logit.
        for (const kind of ["book", "chapter"]) {
          const s = split(kind);
          if (s.ys.length >= 10 && s.base.every((v) => v !== undefined))
            metrics[kind + "BlendAuc"] = round(
              auc(
                s.ps.map((v, i) => 0.5 * (p.a * v + p.b) + 0.5 * (s.base[i] as number)),
                s.ys,
              ),
            );
        }
        metrics.plattA = round(p.a);
        metrics.plattB = round(p.b);
        // Store the calibrated logit directly: a*score + b.
        calibrated = {
          intercept: p.a * final[h].intercept + p.b,
          weights: final[h].weights.map((w) => w * p.a),
        };
        shipped = positives >= 25 && (metrics.auc ?? 0) >= 0.65 && p.a > 0;
        confidence = shipped ? Number(Math.min(0.6, 2 * (metrics.auc! - 0.5)).toFixed(3)) : 0;
        for (const r of stageRows) {
          const v = allPreds.get(r)?.[h];
          if (v !== undefined) allPreds.get(r)![h] = p.a * v + p.b;
        }
        for (const r of kept) oof.get(r)![h] = p.a * oof.get(r)![h] + p.b;
      }
      out.push({
        name: h,
        kind: head.kind,
        intercept: calibrated.intercept,
        weights: calibrated.weights,
        shipped,
        confidence,
        metrics,
      });
      evalOut[h] = { shipped, confidence, ...metrics };
    }
    for (const r of stageRows) {
      const raw = allPreds.get(r);
      if (raw) onOof(r, raw);
    }
  }
}
fitStage(priorRows, "prior", priorHeads, priorEval, (row, raw) => {
  priorOof.set(row.book, { ...(priorOof.get(row.book) ?? {}), ...raw });
});

/* ---------------- stage 2: passage text model ---------------- */
const englishBooks = books.filter((b) => b.english);
const transform = (m: TextMeasure) =>
  m.features.map((v, i) => (i >= STYLE_COUNT ? Math.log1p(v) : v));
const measures = englishBooks
  .flatMap((b) => [b.measure, ...b.chapters.map((c) => c.measure)])
  .filter((m) => m.words >= 60);
const tMean = FEATURE_NAMES.map(
  (_, i) => measures.reduce((s, m) => s + transform(m)[i], 0) / measures.length,
);
const tStd = tMean.map(
  (mu, i) =>
    Math.sqrt(measures.reduce((s, m) => s + (transform(m)[i] - mu) ** 2, 0) / measures.length) || 1,
);
const priorInputsList = HEADS.map((h) => h.name).filter(
  (h) => priorHeads.find((x) => x.name === h)?.metrics?.rows,
);
const textRow = (b: Book, m: TextMeasure, y: Targets, kind: string, w: number): Row => {
  const prior = priorOof.get(b.id) ?? {};
  return {
    x: [
      ...transform(m).map((v, i) => (v - tMean[i]) / tStd[i]),
      ...priorInputsList.map((h) => prior[h] ?? 0),
    ],
    y,
    w,
    book: b.id,
    fold: b.fold,
    kind,
  };
};
const textRows: Row[] = englishBooks.flatMap((b) => [
  ...(b.measure.words >= 60 ? [textRow(b, b.measure, b.targets, "book", 1)] : []),
  ...b.chapters
    .filter((c) => c.measure.words >= 60)
    .map((c) => textRow(b, c.measure, c.targets, "chapter", 2)),
]);
const textHeads: VibeHead[] = [];
const textEval: Record<string, unknown> = {};
const priorIndex = new Map(priorInputsList.map((h, i) => [h, FEATURE_NAMES.length + i]));
fitStage(
  textRows,
  "text",
  textHeads,
  textEval,
  () => {},
  (row, head) => {
    const i = priorIndex.get(head);
    return i === undefined ? undefined : row.x[i];
  },
);

/* ---------------- artifact ---------------- */
const datasetSha256 = createHash("sha256")
  .update(
    JSON.stringify(
      books
        .map((b) => [
          b.id,
          b.targets,
          b.terms,
          b.measure.words,
          b.chapters.map((c) => [c.measure.words, c.targets]),
        ])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ),
  )
  .digest("hex");
const r6 = (v: number) => Number(v.toFixed(6));
const compact = (heads: VibeHead[]) =>
  heads.map((h) => ({ ...h, intercept: r6(h.intercept), weights: h.weights.map(r6) }));
const summary = {
  books: books.length,
  englishBooks: englishBooks.length,
  chapterRows: textRows.filter((r) => r.kind === "chapter").length,
  bookTextRows: textRows.filter((r) => r.kind === "book").length,
  priorTerms: terms.length,
  folds: "5 groups by fixed hash of book id; nested ridge-strength selection",
};
const model: VibeModel = {
  version: VIBE_MODEL_VERSION,
  textFeatures: TEXT_FEATURES_VERSION,
  datasetSha256,
  prior: {
    terms,
    descriptionMean: dMean.map(r6),
    descriptionStd: dStd.map(r6),
    heads: compact(priorHeads),
  },
  text: {
    mean: tMean.map(r6),
    std: tStd.map(r6),
    priorInputs: priorInputsList,
    heads: compact(textHeads),
    // Chapter labels average this head's logit with the prior's (see chapterBlendAuc).
    chapterLabelBlend: 0.5,
  },
  evaluation: {
    summary,
    shippedPrior: priorHeads.filter((h) => h.shipped).map((h) => h.name),
    shippedText: textHeads.filter((h) => h.shipped).map((h) => h.name),
  },
};
writeFileSync(modelOut, JSON.stringify(model) + "\n");
writeFileSync(
  reportOut,
  JSON.stringify({ datasetSha256, summary, prior: priorEval, text: textEval }, null, 2) + "\n",
);
console.log(JSON.stringify({ summary, shippedPrior: model.evaluation }, null, 1));
