/**
 * Runtime for Cove's distilled literary-vibe model. Small linear heads only:
 * a few thousand numbers, evaluated in microseconds, identical on every device.
 *
 * Two stages, both trained offline on the literary analyses Cove already has:
 *  - prior: catalog subject/shelf headings + the catalog description (every book)
 *  - text:  measured passage features + the prior (any passage of any book)
 *
 * Heads that failed their held-out test ship with `shipped: false` and are
 * ignored here; confidence comes from held-out skill, never from the model.
 */
import { emptyLiteraryProfile, type LiteraryProfile } from "../literary-profile";
import {
  FEATURE_NAMES,
  STYLE_COUNT,
  TEXT_FEATURES_VERSION,
  measureText,
  type TextMeasure,
} from "./text-features";

export const VIBE_MODEL_VERSION = "cove-vibe-model-v1";
/** CLAP vocabulary used by the audio analyzer (scripts/soundtracks/profile-audio.py). */
export const MOOD_LABELS = [
  "serene",
  "wistful",
  "warm",
  "playful",
  "tense",
  "menacing",
  "majestic",
  "melancholic",
  "solemn",
  "romantic",
  "brooding",
  "heroic",
] as const;
export const NUANCE_LABELS = [
  "delicate and fragile",
  "slightly uncanny",
  "restrained and introspective",
  "dark and claustrophobic",
  "luminous and spacious",
  "ceremonial and dignified",
  "tender and intimate",
  "restless and agitated",
] as const;

export type VibeHead = {
  name: string;
  kind: "regression" | "label";
  intercept: number;
  weights: number[];
  shipped: boolean;
  confidence: number;
  metrics?: Record<string, number | null>;
};
export type VibeModel = {
  version: typeof VIBE_MODEL_VERSION;
  textFeatures: string;
  datasetSha256: string;
  prior: {
    terms: string[];
    descriptionMean: number[];
    descriptionStd: number[];
    heads: VibeHead[];
  };
  text: {
    mean: number[];
    std: number[];
    priorInputs: string[];
    heads: VibeHead[];
    /**
     * Weight of the catalog prior's logit when labelling a whole chapter
     * (held-out chapters: the blend beat text alone for most moods).
     */
    chapterLabelBlend?: number;
  };
  evaluation?: unknown;
};
export type VibePrediction = Record<string, number>;

/** Normalized catalog heading terms ("Ghost stories -- Fiction" etc.). */
export function headingTerms(subjects: unknown, shelves: unknown): string[] {
  const out = new Set<string>();
  const add = (raw: string) => {
    const term = raw
      .toLowerCase()
      .replace(/^category:\s*/, "")
      .replace(/\([^)]*\)/g, "")
      .replace(/,?\s*\d{1,4}(?:\s*-\s*\d{0,4})?\s*(?:b\.c\.|a\.d\.)?\s*$/g, "")
      .replace(/[.\s]+$/g, "")
      .trim();
    if (term.length >= 3 && term.length <= 80) out.add(term);
    const head = term.split(",")[0].trim();
    if (head.length >= 3 && head !== term) out.add(head);
  };
  for (const list of [subjects, shelves])
    if (Array.isArray(list))
      for (const value of list.slice(0, 80))
        if (typeof value === "string") for (const part of value.split(/\s+--\s+/)) add(part);
  return [...out].sort();
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const lexiconTransform = (v: number) => Math.log1p(v);

/** Model inputs for the prior: heading indicators, description lexicon, presence. */
export function priorInputs(model: VibeModel, terms: string[], description: string) {
  const set = new Set(terms);
  const desc = description.trim() ? measureText(description) : null;
  const lex = FEATURE_NAMES.slice(STYLE_COUNT).map((_, i) =>
    desc && desc.words >= 20 ? lexiconTransform(desc.features[STYLE_COUNT + i]) : 0,
  );
  const scaled = lex.map(
    (v, i) => (v - model.prior.descriptionMean[i]) / (model.prior.descriptionStd[i] || 1),
  );
  return [
    ...model.prior.terms.map((t) => (set.has(t) ? 1 : 0)),
    ...scaled.map((v) => (desc && desc.words >= 20 ? v : 0)),
    desc && desc.words >= 20 ? 1 : 0,
  ];
}

function evaluate(heads: VibeHead[], x: number[], all = false): VibePrediction {
  const out: VibePrediction = {};
  for (const head of heads) {
    if (!all && !head.shipped) continue;
    let z = head.intercept;
    for (let i = 0; i < head.weights.length; i++) z += head.weights[i] * (x[i] ?? 0);
    out[head.name] = head.kind === "label" ? z : z;
  }
  return out;
}

/** Raw (link-scale) prior outputs for every head; labels are logits. */
export function predictPriorRaw(model: VibeModel, terms: string[], description: string) {
  return evaluate(model.prior.heads, priorInputs(model, terms, description), true);
}

export function textInputs(model: VibeModel, measure: TextMeasure, priorRaw: VibePrediction) {
  const transformed = measure.features.map((v, i) => (i >= STYLE_COUNT ? lexiconTransform(v) : v));
  return [
    ...transformed.map((v, i) => (v - model.text.mean[i]) / (model.text.std[i] || 1)),
    ...model.text.priorInputs.map((name) => priorRaw[name] ?? 0),
  ];
}

function finish(heads: VibeHead[], raw: VibePrediction): VibePrediction {
  const out: VibePrediction = {};
  for (const head of heads) {
    if (!head.shipped || raw[head.name] === undefined) continue;
    const v = raw[head.name];
    out[head.name] =
      head.kind === "label"
        ? sigmoid(v)
        : head.name === "valence"
          ? Math.max(-1, Math.min(1, v))
          : Math.max(0, Math.min(1, v));
  }
  return out;
}

export function predictPrior(model: VibeModel, terms: string[], description: string) {
  return finish(model.prior.heads, predictPriorRaw(model, terms, description));
}

/**
 * Passage-level prediction; English text only (the lexicon is English).
 * With `chapter`, label heads blend in the catalog prior's logit.
 */
export function predictText(
  model: VibeModel,
  measure: TextMeasure,
  priorRaw: VibePrediction,
  chapter = false,
) {
  if (measure.words < 60) return null;
  const raw = evaluate(model.text.heads, textInputs(model, measure, priorRaw), true);
  const blend = chapter ? (model.text.chapterLabelBlend ?? 0) : 0;
  if (blend > 0)
    for (const head of model.text.heads)
      if (head.kind === "label" && priorRaw[head.name] !== undefined)
        raw[head.name] = (1 - blend) * raw[head.name] + blend * priorRaw[head.name];
  return finish(model.text.heads, raw);
}

/** Strongest cue families of a passage, as z-scores against the training corpus. */
export function sceneCues(model: VibeModel, measure: TextMeasure) {
  const cues: { category: string; z: number }[] = [];
  for (let i = STYLE_COUNT; i < FEATURE_NAMES.length; i++) {
    const z =
      (lexiconTransform(measure.features[i]) - model.text.mean[i]) / (model.text.std[i] || 1);
    if (z > 0.75) cues.push({ category: FEATURE_NAMES[i].slice(4), z });
  }
  // Rank on the raw score (ties at a cap would fall back to word-list order).
  return cues
    .sort((a, b) => b.z - a.z)
    .slice(0, 3)
    .map((c) => ({ ...c, z: Math.min(4, c.z) }));
}

/**
 * Express a prediction as a LiteraryProfile the matching engine already
 * understands. Only shipped heads appear; each carries its held-out confidence.
 * Instruments, eras and listening limits come from `base` (catalog or paid
 * analysis), never from this model.
 */
export function vibeProfile(
  model: VibeModel,
  prediction: VibePrediction,
  base: LiteraryProfile = emptyLiteraryProfile(),
  source: "catalog_prior" | "text_model",
  scenes: { category: string; z: number }[] = [],
): LiteraryProfile {
  const heads = new Map(
    (source === "catalog_prior" ? model.prior.heads : model.text.heads).map((h) => [h.name, h]),
  );
  const profile = structuredClone(base);
  const evidence = [source];
  for (const key of ["energy", "tension", "valence"] as const) {
    const head = heads.get(key);
    if (head?.shipped && prediction[key] !== undefined)
      profile[key] = { value: prediction[key], confidence: head.confidence, evidence };
  }
  const labels = (prefix: string, names: readonly string[]) => {
    const scored = names
      .map((name) => ({ name, head: heads.get(prefix + name), p: prediction[prefix + name] }))
      .filter((x) => x.head?.shipped && x.p !== undefined)
      .sort((a, b) => b.p! - a.p!);
    const chosen = scored.filter((x, i) => i < 3 && x.p! >= 0.35);
    if (!chosen.length) return null;
    return {
      value: chosen.map((x) => x.name),
      confidence:
        chosen.reduce((n, x) => n + x.head!.confidence * x.p!, 0) /
        chosen.reduce((n, x) => n + x.p!, 0),
      evidence,
    };
  };
  const moods = labels("mood:", MOOD_LABELS);
  if (moods) profile.moods = moods;
  const nuance = labels("nuance:", NUANCE_LABELS);
  const sceneTags = scenes.map((s) => "scene:" + s.category);
  if (nuance || sceneTags.length)
    profile.sensoryAtmosphere = {
      value: [...(nuance?.value ?? []), ...sceneTags].slice(0, 8),
      confidence: nuance?.confidence ?? 0.2,
      evidence,
    };
  const dense = heads.get("dense");
  if (dense?.shipped && (prediction.dense ?? 0) >= 0.5)
    profile.literaryStyle = {
      value: [...new Set([...(base.literaryStyle.value ?? []), "dense"])].slice(0, 16),
      confidence: Math.max(base.literaryStyle.confidence, dense.confidence),
      evidence,
    };
  return profile;
}

export function assertModelCompatible(model: VibeModel) {
  if (model.version !== VIBE_MODEL_VERSION || model.textFeatures !== TEXT_FEATURES_VERSION)
    throw new Error("vibe_model_incompatible");
  if (model.text.mean.length !== FEATURE_NAMES.length) throw new Error("vibe_model_shape");
  return model;
}
