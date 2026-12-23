/**
 * Apply Cove's own vibe model to a playlist request.
 *
 * - Every book gets a book-level vibe: the paid analysis when current, a
 *   discounted stale paid analysis when the catalog row changed since, and
 *   otherwise the catalog prior (subjects, shelves and description).
 * - When the reader sends `vibe` (numbers measured on the device from the
 *   chapter on screen; no text), the current chapter is planned passage by
 *   passage. A chapter the paid analysis already covers keeps that analysis.
 */
import { ApiError } from "../service";
import type { LiteraryProfile } from "../literary-profile";
import {
  readingDuration,
  sumReadingDurations,
  type ArcSection,
  type ReadingDuration,
} from "../matching-engine";
import { estimateReadingTime } from "../reading-time";
import { bookCatalog, bookVibe, chapterVibe, isEnglish, vibeModel, type VibeBasis } from "./arc";
import { headingTerms, VIBE_MODEL_VERSION } from "./model";
import { decodeMeasures, measureText } from "./text-features";

export type VibeOverride = { arc: ArcSection[]; duration: ReadingDuration };
export type VibeDisclosure = {
  model: typeof VIBE_MODEL_VERSION;
  basis: VibeBasis;
  passages: number;
  chapter: "paid_analysis" | "text_model" | "none";
};

/** Stale analyses still describe the same work; they just count for less. */
export const STALE_ANALYSIS_DISCOUNT = 0.8;
export function discountProfile(profile: LiteraryProfile, factor: number): LiteraryProfile {
  const out = structuredClone(profile);
  for (const key of [
    "moods",
    "themes",
    "sensoryAtmosphere",
    "literaryStyle",
    "energy",
    "tension",
    "valence",
    "musicalAffinity",
    "settingPeriod",
    "writtenPeriod",
    "publicationPeriod",
    "geography",
  ] as const)
    out[key].confidence *= factor;
  return out;
}

/** Catalog headings or a description must exist for the prior to say anything. */
function catalogInformative(subjects: unknown, shelves: unknown, description: string) {
  const known = new Set(vibeModel().prior.terms);
  return (
    headingTerms(subjects, shelves).some((t) => known.has(t)) ||
    measureText(description).words >= 20
  );
}

export function applyVibe(input: {
  edition: { metadata: string; description: string; language: string } | null;
  base: LiteraryProfile;
  basis: VibeBasis;
  spine: string | null;
  vibeParam: string | null;
  /** True when a paid chapter analysis already covers this spine. */
  paidChapter: boolean;
}): { profile: LiteraryProfile; override: VibeOverride | null; disclosure: VibeDisclosure } | null {
  const { edition, base, basis, spine, vibeParam, paidChapter } = input;
  if (!edition) return null;
  const catalog = bookCatalog(edition.metadata, edition.description, edition.language);
  const informative = catalogInformative(catalog.subjects, catalog.shelves, catalog.description);
  if (basis === "catalog_prior" && !informative && vibeParam === null) return null;
  const book = bookVibe(
    catalog,
    base,
    informative || basis !== "catalog_prior" ? basis : "catalog_prior",
  );
  const bookProfile = basis === "catalog_prior" && !informative ? base : book.profile;
  const disclosure: VibeDisclosure = {
    model: VIBE_MODEL_VERSION,
    basis,
    passages: 0,
    chapter: paidChapter ? "paid_analysis" : "none",
  };
  if (vibeParam === null || spine === null || paidChapter)
    return { profile: bookProfile, override: null, disclosure };
  if (vibeParam.length > 2000) throw new ApiError(400, "Invalid passage measurements");
  const measures = decodeMeasures(vibeParam);
  if (!measures) throw new ApiError(400, "Invalid passage measurements");
  // The word list is English; other languages keep the book-level plan.
  if (!isEnglish(edition.language)) return { profile: bookProfile, override: null, disclosure };
  const chapter = chapterVibe(measures, book.priorRaw, bookProfile, basis);
  if (!chapter) return { profile: bookProfile, override: null, disclosure };
  const durations = chapter.passages.map((p) =>
    readingDuration(estimateReadingTime({ language: "en", textUnits: Math.max(1, p.words) })),
  );
  if (durations.some((d) => d === null))
    return { profile: chapter.chapter, override: null, disclosure };
  const arc = chapter.passages.map((p, i) => ({
    sectionId: `passage_${i}`,
    seconds: durations[i]!.estimatedSeconds,
    profile: p.profile,
  }));
  const duration = sumReadingDurations(durations as ReadingDuration[]);
  return {
    profile: chapter.chapter,
    override: duration ? { arc, duration } : null,
    disclosure: { ...disclosure, passages: arc.length, chapter: "text_model" },
  };
}
