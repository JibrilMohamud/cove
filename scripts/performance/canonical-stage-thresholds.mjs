// Single reviewed contract for both the protected live probe and independent
// numeric-only evidence verifier. Never infer a pass from an artifact's
// self-reported status, or relax the hard 1500ms bound for any sample.
export const CANONICAL_STAGE_THRESHOLDS = Object.freeze({
  maxTtfbMs: 1500,
  p99TtfbMs: 800,
  p95TtfbMs: 650,
});
export const RELEASE_PERFORMANCE_POLICY = Object.freeze({
  schema: "cove.release-performance-policy.v1",
  maxTtfbMs: 1500,
  smallCohortP75Ms: 650,
  largeCohortP95Ms: 800,
  sustainedP95Ms: 600,
  sustainedP99Ms: 800,
  browserLcpP75Ms: 2500,
});
export function sustainedLatencyPass(maxMs, p95Ms, p99Ms) {
  return (
    [maxMs, p95Ms, p99Ms].every((x) => Number.isFinite(x) && x >= 0) &&
    p95Ms <= p99Ms &&
    p99Ms <= maxMs &&
    maxMs < RELEASE_PERFORMANCE_POLICY.maxTtfbMs &&
    p95Ms < RELEASE_PERFORMANCE_POLICY.sustainedP95Ms &&
    p99Ms < RELEASE_PERFORMANCE_POLICY.sustainedP99Ms
  );
}

export function canonicalStageP95Limit(concurrency) {
  if (![1, 4, 8, 16, 32].includes(concurrency))
    throw new Error("Unknown protected stage concurrency");
  return concurrency <= 8
    ? CANONICAL_STAGE_THRESHOLDS.p95TtfbMs
    : CANONICAL_STAGE_THRESHOLDS.p99TtfbMs;
}

// Use p75 for 4–23 samples, p95 for 24 or more samples.
// One to three observations are too few for a useful percentile gate.
export function cohortLatencyPass(count, maxMs, p75Ms, p95Ms) {
  if (!Number.isSafeInteger(count) || count < 1) return false;
  if (!Number.isFinite(maxMs) || maxMs < 0 || maxMs >= RELEASE_PERFORMANCE_POLICY.maxTtfbMs)
    return false;
  if (count < 4) return true;
  const value = count < 24 ? p75Ms : p95Ms;
  const limit =
    count < 24
      ? RELEASE_PERFORMANCE_POLICY.smallCohortP75Ms
      : RELEASE_PERFORMANCE_POLICY.largeCohortP95Ms;
  return Number.isFinite(value) && value >= 0 && value <= maxMs && value < limit;
}

export function cohortTimesPass(times) {
  if (!times.length || times.some((ms) => !Number.isFinite(ms) || ms < 0)) return false;
  const ordered = [...times].sort((a, b) => a - b);
  const rank = (q) => ordered[Math.ceil(ordered.length * q) - 1];
  return cohortLatencyPass(ordered.length, ordered.at(-1), rank(0.75), rank(0.95));
}

export function stageWaveLatencyPass(times, concurrency) {
  canonicalStageP95Limit(concurrency);
  return cohortTimesPass(times);
}

// The pooled low/high load-band p95 still catches recurring slow tails.
export function stagePooledLatencyPass(rows) {
  for (const band of [
    rows.filter((r) => r.concurrency <= 8),
    rows.filter((r) => r.concurrency > 8),
  ]) {
    const times = band.map((r) => r.ttfbMs).sort((a, b) => a - b);
    if (
      !cohortTimesPass(times) ||
      times.length < 20 ||
      times[Math.ceil(times.length * 0.95) - 1] >= canonicalStageP95Limit(band[0].concurrency)
    )
      return false;
  }
  return true;
}
