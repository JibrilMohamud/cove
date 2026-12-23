/**
 * Turn catalog data and (optionally) on-device passage measurements into the
 * LiteraryProfile inputs the matching engine already consumes. Pure functions:
 * no I/O, no model calls, no reader text (only the measured numbers).
 */
import type { LiteraryProfile } from "../literary-profile";
import modelJson from "./vibe-model.json";
import { meanMeasure, type TextMeasure } from "./text-features";
import {
  assertModelCompatible,
  headingTerms,
  predictPrior,
  predictPriorRaw,
  predictText,
  sceneCues,
  vibeProfile,
  type VibeModel,
  type VibePrediction,
} from "./model";

let cached: VibeModel | null = null;
export function vibeModel(): VibeModel {
  if (!cached) cached = assertModelCompatible(modelJson as unknown as VibeModel);
  return cached;
}

export type BookCatalog = {
  subjects: unknown;
  shelves: unknown;
  description: string;
  language: string;
};
export type VibeBasis = "paid_analysis" | "stale_paid_analysis" | "catalog_prior" | "text_model";

/** Catalog JSON shaped like the literary input row's `metadata` column. */
export function bookCatalog(
  metadataJson: string | null | undefined,
  description: string,
  language: string,
): BookCatalog {
  let meta: { subjects?: unknown; shelves?: unknown } = {};
  try {
    meta = JSON.parse(metadataJson || "{}");
  } catch {
    meta = {};
  }
  return {
    subjects: meta.subjects,
    shelves: meta.shelves,
    description: description || "",
    language: language || "",
  };
}

export const isEnglish = (language: string) => /^en\b|^eng?$/i.test(language.trim());

/**
 * A book-level profile for every book: the catalog prior fills dimensions the
 * paid analysis (if any) lacks or abstained on. Paid dimensions are kept.
 */
export function bookVibe(catalog: BookCatalog, base: LiteraryProfile, basis: VibeBasis) {
  const model = vibeModel();
  const terms = headingTerms(catalog.subjects, catalog.shelves);
  const priorRaw = predictPriorRaw(model, terms, catalog.description);
  const prior = vibeProfile(
    model,
    predictPrior(model, terms, catalog.description),
    base,
    "catalog_prior",
  );
  if (basis === "catalog_prior") return { profile: prior, priorRaw, basis };
  const profile = structuredClone(base);
  for (const key of ["energy", "tension", "valence", "moods", "literaryStyle"] as const) {
    const paid = base[key];
    const empty =
      paid.confidence <= 0 ||
      (Array.isArray(paid.value) ? !paid.value.length : paid.value === null);
    if (empty && prior[key].confidence > 0) (profile as Record<string, unknown>)[key] = prior[key];
  }
  return { profile, priorRaw, basis };
}

type HeadInfo = { confidence: number; slope: number };
function heads(model: VibeModel) {
  const out = new Map<string, HeadInfo>();
  for (const h of model.text.heads)
    out.set(h.name, {
      confidence: h.shipped ? h.confidence : 0,
      slope: Number(h.metrics?.chapterWithinBookSlope ?? 0),
    });
  return out;
}

/**
 * Chapter + passage profiles from measured passages of the CURRENT chapter.
 *
 * Held-out evaluation showed passage-level energy/tension/valence carry real
 * (if modest) within-book signal, while passage-level moods do not. So:
 *  - the chapter's moods come from the whole-chapter text (or the paid book
 *    analysis when one exists, which is stronger at moods);
 *  - each passage moves energy, tension and valence around the chapter anchor
 *    by the evaluated calibration slope, and contributes its scene cues.
 */
export function chapterVibe(
  measures: TextMeasure[],
  priorRaw: VibePrediction,
  book: LiteraryProfile,
  basis: VibeBasis,
) {
  const model = vibeModel();
  const usable = measures.filter((m) => m.words >= 60);
  if (!usable.length) return null;
  const whole = meanMeasure(usable);
  const chapterPrediction = predictText(model, whole, priorRaw, true);
  if (!chapterPrediction) return null;
  const paid = basis === "paid_analysis" || basis === "stale_paid_analysis";
  const info = heads(model);
  const textProfile = vibeProfile(
    model,
    chapterPrediction,
    book,
    "text_model",
    sceneCues(model, whole),
  );
  const chapter = structuredClone(book);
  // Moods/atmosphere: keep the paid analysis when it has them; otherwise the text model.
  for (const key of ["moods", "sensoryAtmosphere", "literaryStyle"] as const)
    if (!paid || book[key].confidence <= 0 || !book[key].value.length)
      chapter[key] = textProfile[key];
  if (paid && textProfile.sensoryAtmosphere.value.some((t) => t.startsWith("scene:")))
    chapter.sensoryAtmosphere = {
      ...chapter.sensoryAtmosphere,
      value: [
        ...chapter.sensoryAtmosphere.value.filter((t) => !t.startsWith("scene:")),
        ...textProfile.sensoryAtmosphere.value.filter((t) => t.startsWith("scene:")),
      ].slice(0, 12),
      confidence: Math.max(chapter.sensoryAtmosphere.confidence, 0.2),
    };
  // Numeric anchor: precision-weighted blend of the book value and this chapter's text.
  const anchors: Record<string, number> = {};
  for (const key of ["energy", "tension", "valence"] as const) {
    const text = chapterPrediction[key];
    const head = info.get(key);
    if (text === undefined || !head?.confidence) continue;
    const b = book[key];
    const bookValue = b.confidence > 0 && typeof b.value === "number" ? b.value : null;
    const anchor =
      bookValue === null
        ? text
        : (bookValue * b.confidence + text * head.confidence) / (b.confidence + head.confidence);
    anchors[key] = anchor;
    chapter[key] = {
      value: anchor,
      confidence: Math.max(b.confidence, head.confidence),
      evidence: [...new Set([...(b.evidence ?? []), "text_model"])].slice(0, 12),
    };
  }
  const predictions = measures.map((m) => (m.words >= 60 ? predictText(model, m, priorRaw) : null));
  const mean = (key: string) => {
    const values = predictions.map((p) => p?.[key]).filter((v): v is number => v !== undefined);
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  };
  const means = { energy: mean("energy"), tension: mean("tension"), valence: mean("valence") };
  const passages = measures.map((m, i) => {
    const profile = structuredClone(chapter);
    const p = predictions[i];
    if (p) {
      for (const key of ["energy", "tension", "valence"] as const) {
        if (anchors[key] === undefined || p[key] === undefined) continue;
        const moved = anchors[key] + (info.get(key)?.slope ?? 0) * (p[key] - means[key]);
        profile[key] = {
          ...profile[key],
          value:
            key === "valence" ? Math.max(-1, Math.min(1, moved)) : Math.max(0, Math.min(1, moved)),
        };
      }
      const scenes = sceneCues(model, m).map((s) => "scene:" + s.category);
      if (scenes.length)
        profile.sensoryAtmosphere = {
          ...profile.sensoryAtmosphere,
          value: [
            ...profile.sensoryAtmosphere.value.filter((t) => !t.startsWith("scene:")),
            ...scenes,
          ].slice(0, 12),
          confidence: Math.max(profile.sensoryAtmosphere.confidence, 0.2),
        };
    }
    return { profile, words: m.words };
  });
  return { chapter, passages };
}
