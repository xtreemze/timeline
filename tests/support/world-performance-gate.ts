/**
 * Machine-speed-normalized ceiling for the 1k sustained-frame p95.
 *
 * CI runners differ in speed by about 2x, and the 1k p95 follows that speed
 * (correlation 0.97 with the 10k p50 of the same run, 53 recorded runs). A
 * fixed 500 ms limit therefore failed unchanged code on slow runners. The
 * 1k p95 is divided by how slow the same run's reference scale was compared
 * with its recorded median, and the result is held to a ceiling. A loose
 * absolute ceiling stays as well, for a collapse that slows both scales alike.
 */

export interface NormalizedSustainedFrameGate {
  readonly referenceScale: string;
  /** Median reference-scale p50 over the recorded runs, in ms. */
  readonly referenceMedianMs: number;
  readonly maxNormalizedP95Ms: number;
  readonly maxAbsoluteP95Ms: number;
  /** The original fixed ceiling, used when the reference scale was not measured. */
  readonly fallbackMaxP95Ms?: number;
}

export interface SustainedFrameGateInput {
  readonly p95Ms: number;
  readonly referenceP50Ms: number | null;
  readonly gate: NormalizedSustainedFrameGate;
}

export interface SustainedFrameGateResult {
  readonly pass: boolean;
  readonly normalizedP95Ms: number | null;
  readonly reason: string;
}

export function normalizedSustainedFrameP95Ms(
  p95Ms: number,
  referenceP50Ms: number,
  gate: NormalizedSustainedFrameGate,
): number {
  return p95Ms / (referenceP50Ms / gate.referenceMedianMs);
}

export function evaluateSustainedFrameGate({
  p95Ms,
  referenceP50Ms,
  gate,
}: SustainedFrameGateInput): SustainedFrameGateResult {
  if (referenceP50Ms === null || !Number.isFinite(referenceP50Ms) || referenceP50Ms <= 0) {
    const fallback = gate.fallbackMaxP95Ms ?? gate.maxAbsoluteP95Ms;
    return {
      pass: p95Ms < fallback,
      normalizedP95Ms: null,
      reason: `the ${gate.referenceScale} reference scale was not measured, so the fixed ${fallback} ms ceiling applies (p95 ${p95Ms.toFixed(1)} ms)`,
    };
  }
  const normalizedP95Ms = normalizedSustainedFrameP95Ms(p95Ms, referenceP50Ms, gate);
  if (p95Ms >= gate.maxAbsoluteP95Ms) {
    return {
      pass: false,
      normalizedP95Ms,
      reason: `p95 ${p95Ms.toFixed(1)} ms is over the absolute ceiling of ${gate.maxAbsoluteP95Ms} ms`,
    };
  }
  if (normalizedP95Ms >= gate.maxNormalizedP95Ms) {
    return {
      pass: false,
      normalizedP95Ms,
      reason: `p95 ${p95Ms.toFixed(1)} ms is ${normalizedP95Ms.toFixed(1)} ms normalized to machine speed (${gate.referenceScale} p50 ${referenceP50Ms.toFixed(1)} ms), over the normalized ceiling of ${gate.maxNormalizedP95Ms} ms`,
    };
  }
  return {
    pass: true,
    normalizedP95Ms,
    reason: `p95 ${p95Ms.toFixed(1)} ms is ${normalizedP95Ms.toFixed(1)} ms normalized, under ${gate.maxNormalizedP95Ms} ms`,
  };
}
