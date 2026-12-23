/**
 * Keeps whole recordings aligned with where the reader actually is.
 *
 * Every planned track carries the slice of the scope's text (0-1) it was
 * chosen for. Before the next track starts, the player compares that slice
 * with the reader's live position and live pace:
 *   - reader already past the slice: skip it;
 *   - reader still well before it: play a filler matched to where the reader
 *     is now, sized to the time until they reach it; the anchored piece waits;
 *   - otherwise: play it.
 * Recordings always play whole, so alignment is within about one track.
 */
export type Anchor = { start: number; end: number };
export type AnchoredTrack = {
  id: string;
  anchor?: Anchor;
  recording: { durationSeconds: number };
};
export type PaceSample = { at: number; progress: number };

/** A gap shorter than this is not worth a separate piece: play slightly early. */
export const FILLER_MIN_SECONDS = 60;
/** Fillers are re-decided when they end, so one never runs too long. */
export const FILLER_MAX_SECONDS = 1800;
/** Live pace is measured over this window, once at least a minute has passed. */
export const PACE_WINDOW_MS = 10 * 60_000;
const MIN_PACE_SPAN_MS = 60_000;
// Small tolerance for rounding of positions (0.2% of the scope).
const PASSED_TOLERANCE = 0.002;

/** Progress per second the plan assumed, from a track's own anchor and length. */
export function plannedRate(track: AnchoredTrack) {
  if (!track.anchor) return null;
  const span = track.anchor.end - track.anchor.start;
  return span > 0 && track.recording.durationSeconds > 0
    ? span / track.recording.durationSeconds
    : null;
}

/** Keep only recent samples of one scope; positions that move backwards restart. */
export function addPaceSample(samples: PaceSample[], sample: PaceSample) {
  const recent = samples.filter((s) => sample.at - s.at <= PACE_WINDOW_MS);
  const last = recent.at(-1);
  if (last && sample.progress < last.progress) return [sample];
  if (last && last.progress === sample.progress) return recent;
  return [...recent, sample];
}

/**
 * Observed progress per second, bounded to a quarter and four times the
 * planned pace. Too little evidence (or none) keeps the plan's pace.
 */
export function livePaceRate(samples: PaceSample[], now: number, planned: number) {
  const recent = samples.filter((s) => now - s.at <= PACE_WINDOW_MS);
  if (recent.length < 2) return planned;
  const first = recent[0],
    // A reader who has not moved since the last sample is reading (or paused)
    // now, so the window runs until now, not until that sample.
    span = now - first.at;
  if (span < MIN_PACE_SPAN_MS) return planned;
  const rate = (recent.at(-1)!.progress - first.progress) / (span / 1000);
  return Math.min(planned * 4, Math.max(planned / 4, rate));
}

export type Alignment =
  | { kind: "play"; index: number }
  | { kind: "filler"; index: number; seconds: number }
  | { kind: "exhausted" };

export function alignQueue(
  queue: AnchoredTrack[],
  from: number,
  live: number,
  samples: PaceSample[],
  now: number,
): Alignment {
  let i = Math.max(0, from);
  while (i < queue.length && queue[i].anchor && queue[i].anchor!.end < live - PASSED_TOLERANCE) i++;
  if (i >= queue.length) return { kind: "exhausted" };
  const track = queue[i];
  const planned = plannedRate(track);
  if (!track.anchor || planned === null) return { kind: "play", index: i };
  const rate = livePaceRate(samples, now, planned);
  const seconds = (track.anchor.start - live) / rate;
  if (seconds < FILLER_MIN_SECONDS) return { kind: "play", index: i };
  return { kind: "filler", index: i, seconds: Math.min(FILLER_MAX_SECONDS, Math.round(seconds)) };
}
