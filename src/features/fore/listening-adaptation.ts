/**
 * Per-reader listening adaptation from what readers actually do with the
 * music: finishing a track, skipping it early or late, or stopping.
 *
 * One small, bounded state per reader. Signed-in readers' state is stored with
 * their account; a guest's state stays on the device and is sent with requests
 * (the server keeps nothing for guests). The update rule lives here only.
 *
 * Effects are deliberately small: target intensity moves by at most ±0.2 and
 * never past the reader's own intensity ceiling or the book's listening
 * limits; affinities only nudge the low-weight `preference` feature; and
 * early skips are not replayed for a while.
 */
import { z } from "zod/v3";

export const ADAPTATION_POLICY = "cove-listening-adaptation-v1";
const recordingId = z.string().regex(/^(?:cm_[0-9]{1,15}|ex_[0-9a-f-]{36})$/);
const label = z.string().regex(/^[\p{Ll}\p{N}][\p{Ll}\p{N} -]{0,39}$/u);
const MAX_OFFSET = 0.2;
const MAX_LABELS = 32;
const MAX_AVOID = 20;
/** Evidence (events) at which learned effects reach half strength. */
const SHRINK = 6;

export const adaptationStateSchema = z
  .object({
    v: z.literal(1),
    n: z.number().int().min(0).max(1_000_000),
    o: z.number().finite().min(-MAX_OFFSET).max(MAX_OFFSET),
    a: z
      .record(label, z.number().finite().min(-1).max(1))
      .refine((r) => Object.keys(r).length <= MAX_LABELS),
    s: z.array(recordingId).max(MAX_AVOID),
  })
  .strict();
export type AdaptationState = z.infer<typeof adaptationStateSchema>;
export const emptyAdaptation = (): AdaptationState => ({ v: 1, n: 0, o: 0, a: {}, s: [] });

export const listeningEventSchema = z
  .object({
    recordingId,
    outcome: z.enum(["completed", "skipped", "stopped"]),
    listenedSeconds: z.number().finite().min(0).max(7200),
    durationSeconds: z.number().finite().min(1).max(7200),
    /** The playlist's target intensity when the track played (0..1). */
    targetEnergy: z.number().finite().min(0).max(1),
  })
  .strict();
export type ListeningEvent = z.infer<typeof listeningEventSchema>;
export type TrackTraits = { energy: number; labels: string[] };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const round = (v: number) => Number(v.toFixed(4));

/** How much an event says the reader liked the track, -1..1. */
export function listeningSignal(e: ListeningEvent) {
  const listened = Math.min(e.listenedSeconds, e.durationSeconds);
  const fraction = listened / e.durationSeconds;
  if (e.outcome === "completed") return fraction >= 0.8 ? 1 : 0.5;
  if (e.outcome === "skipped") return listened < 30 || fraction < 0.25 ? -1 : -0.4;
  // Stopping usually means the reader stopped reading, not a verdict on the
  // music; only an early stop counts (weakly) against the track.
  return listened >= 120 || fraction >= 0.5 ? 0.2 : -0.3;
}

export function updateAdaptation(
  state: AdaptationState,
  event: ListeningEvent,
  traits: TrackTraits,
): AdaptationState {
  const signal = listeningSignal(event);
  const next: AdaptationState = { ...state, a: { ...state.a }, s: [...state.s] };
  // Skipping a track louder than intended lowers intensity; finishing one
  // raises it (and the reverse for quieter tracks).
  const gap = clamp(traits.energy - event.targetEnergy, -0.5, 0.5);
  if (Math.abs(gap) >= 0.05)
    next.o = round(clamp(state.o + 0.12 * signal * gap, -MAX_OFFSET, MAX_OFFSET));
  for (const raw of [...new Set(traits.labels)].slice(0, 8)) {
    const key = raw.toLowerCase().trim();
    if (!label.safeParse(key).success) continue;
    const current = next.a[key] ?? 0;
    next.a[key] = round(clamp(current + 0.25 * (signal - current), -1, 1));
  }
  const keys = Object.keys(next.a);
  if (keys.length > MAX_LABELS)
    for (const key of keys
      .sort((x, y) => Math.abs(next.a[x]) - Math.abs(next.a[y]) || x.localeCompare(y))
      .slice(0, keys.length - MAX_LABELS))
      delete next.a[key];
  next.s = next.s.filter((id) => id !== event.recordingId);
  if (signal <= -1) next.s.unshift(event.recordingId);
  next.s = next.s.slice(0, MAX_AVOID);
  next.n = Math.min(1_000_000, state.n + 1);
  return next;
}

export type Adaptation = {
  energyOffset: number;
  affinity: Record<string, number>;
  avoid: string[];
  events: number;
};
/** Learned effects, shrunk toward zero while evidence is thin. */
export function effectiveAdaptation(state: AdaptationState | null): Adaptation | undefined {
  if (!state || state.n === 0) return undefined;
  const weight = state.n / (state.n + SHRINK);
  return {
    energyOffset: round(state.o * weight),
    affinity: Object.fromEntries(Object.entries(state.a).map(([k, v]) => [k, round(v * weight)])),
    avoid: state.s.slice(0, 10),
    events: state.n,
  };
}

/** Preference nudge for a recording's traits: 0.5 neutral, within 0.3..0.7. */
export function adaptedPreference(adaptation: Adaptation, labels: string[]) {
  const known = [...new Set(labels.map((l) => l.toLowerCase().trim()))].filter(
    (l) => adaptation.affinity[l] !== undefined,
  );
  if (!known.length) return 0.5;
  const mean = known.reduce((n, l) => n + adaptation.affinity[l], 0) / known.length;
  return clamp(0.5 + 0.2 * mean, 0.3, 0.7);
}

const toBase64Url = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
/** Compact form for a guest's device storage and the `adapt` request parameter. */
export function encodeAdaptation(state: AdaptationState) {
  return toBase64Url(JSON.stringify(state));
}
export const MAX_ENCODED_ADAPTATION = 2400;
export function decodeAdaptation(value: string | null | undefined): AdaptationState | null {
  if (!value || value.length > MAX_ENCODED_ADAPTATION || !/^[A-Za-z0-9_-]+$/.test(value))
    return null;
  try {
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
    const text = new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
    const parsed = adaptationStateSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
