import type { MusicReport } from "./music-profile";

/**
 * Perceived musical intensity for reading, 0 (still) to 1 (driving).
 *
 * The analyzer's original "energy" was half mastering loudness and half raw
 * onset density, so a gently played harpsichord or a loudly mastered lute
 * piece scored as intense: none of the 206 playable recordings scored below
 * 0.40, and focus mode (ceiling 0.5) could choose from only 6.
 *
 * This measure ignores how loud a file was mastered. It combines the audio
 * model's arousal contrast with the recording's own dynamics and motion.
 * The same formula is applied in SQL by drizzle/0094_music_reading_intensity.sql;
 * scripts/check-music-intensity.mjs keeps the two identical.
 */
export const READING_INTENSITY_VERSION = "reading-intensity-v1";
const clip = (x: number) => Math.max(0, Math.min(1, x));
const ENSEMBLE: Record<string, number> = { orchestra: 1, chamber: 0.4, solo: 0 };

export function readingIntensity(report: Pick<MusicReport, "signal" | "loudness" | "semantics">) {
  const s = report.signal;
  const dims = report.semantics?.dimensions;
  const arousal = dims?.arousal ?? 0.5;
  const onsets = Math.max(s.onsetsPerSecond, 0.5);
  const ensemble = ENSEMBLE[dims?.ensembleSize ?? ""] ?? 0.3;
  const value = clip(
    0.4 * arousal +
      0.2 * clip(report.loudness.loudnessRangeLu / 18) +
      0.12 * clip(s.abruptTransitionRate / 0.3) +
      // Onset density, compressive like a log scale (1.25/s still, 5/s busy)
      // but plain arithmetic so every SQLite build can run the backfill.
      0.12 * clip(((onsets - 1.25) / (onsets + 1.25)) * (5 / 3)) +
      0.08 * clip((s.spectralCentroidHz - 300) / 1100) +
      0.08 * ensemble,
  );
  return Math.round(value * 1e6) / 1e6;
}

/** The report as stored for matching: raw measurements, reading intensity as energy. */
export function withReadingIntensity<
  T extends Pick<MusicReport, "signal" | "loudness" | "semantics">,
>(report: T): T {
  return { ...report, signal: { ...report.signal, energy: readingIntensity(report) } };
}
