// Single reviewed contract for both the protected live probe and independent
// numeric-only evidence verifier. Never infer a pass from an artifact's
// self-reported status, or relax the hard 1500ms bound for any sample.
export const CANONICAL_STAGE_THRESHOLDS = Object.freeze({
  maxTtfbMs: 1500,
  p99TtfbMs: 800,
  p95TtfbMs: 650,
});

export function canonicalStageP95Limit(concurrency) {
  if (![1, 4, 8, 16, 32].includes(concurrency))
    throw new Error("Unknown protected stage concurrency");
  return concurrency <= 8
    ? CANONICAL_STAGE_THRESHOLDS.p95TtfbMs
    : CANONICAL_STAGE_THRESHOLDS.p99TtfbMs;
}

// Nearest-rank p95 is the maximum for cohorts below 20 observations.
// Do not convert a percentile objective into an accidental hard ceiling.
export function stageWaveLatencyPass(times, concurrency) {
  if (
    !times.length ||
    times.some((ms) => !Number.isFinite(ms) || ms < 0 || ms >= CANONICAL_STAGE_THRESHOLDS.maxTtfbMs)
  )
    return false;
  const ordered = [...times].sort((a, b) => a - b);
  return (
    ordered.length < 20 ||
    ordered[Math.ceil(ordered.length * 0.95) - 1] < canonicalStageP95Limit(concurrency)
  );
}

export function stagePooledLatencyPass(rows) {
  for (const band of [
    rows.filter((r) => r.concurrency <= 8),
    rows.filter((r) => r.concurrency > 8),
  ]) {
    if (!band.length || !stageWaveLatencyPass(band.map((r) => r.ttfbMs), band[0].concurrency))
      return false;
  }
  return true;
}
