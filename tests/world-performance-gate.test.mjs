import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

import {
  evaluateSustainedFrameGate,
  normalizedSustainedFrameP95Ms,
} from "./support/world-performance-gate.ts";

const observed = JSON.parse(
  await readFile(
    new URL("./browser/fixtures/world-gate-observed-runs.json", import.meta.url),
    "utf8",
  ),
).runs;
const baseline = JSON.parse(
  await readFile(
    new URL("./browser/fixtures/world-performance-baseline.json", import.meta.url),
    "utf8",
  ),
);
const gate = baseline.scales["1k"].normalizedSustainedFrame;

const check = (p95Ms, referenceP50Ms) =>
  evaluateSustainedFrameGate({ p95Ms, referenceP50Ms, gate });

test("the baseline declares the machine-speed reference and both ceilings for the 1k gate", () => {
  assert.equal(gate.referenceScale, "10k");
  assert.ok(gate.referenceMedianMs > 0);
  assert.ok(gate.maxNormalizedP95Ms > 0);
  assert.ok(gate.maxAbsoluteP95Ms > gate.maxNormalizedP95Ms);
});

test("the same code passes on slow and fast machines because the 1k p95 is divided by machine speed", () => {
  // 1k p95 and 10k p50 both scale with the machine; the normalized value stays put.
  const fast = check(260, 940);
  const slow = check(570, 1990);
  assert.equal(fast.pass, true);
  assert.equal(slow.pass, true);
  assert.ok(
    Math.abs((fast.normalizedP95Ms ?? 0) - (slow.normalizedP95Ms ?? 0)) < 60,
    "normalizing removes most of the machine difference",
  );
  assert.equal(normalizedSustainedFrameP95Ms(800, gate.referenceMedianMs * 2, gate), 400);
});

test("every recorded CI run of unchanged code passes, including the ones that missed the old 500 ms limit", () => {
  assert.ok(observed.length >= 50);
  assert.ok(
    observed.some((run) => run.p95_1k >= 500),
    "the set contains old-gate failures",
  );
  for (const run of observed) {
    const result = check(run.p95_1k, run.p50_10k);
    assert.equal(result.pass, true, `${run.p95_1k} ms at 10k p50 ${run.p50_10k} ms`);
  }
});

test("a 40% slowdown of the 1k path fails on every recorded machine, 30% on nearly all, 25% on most", () => {
  const caught = (factor) =>
    observed.filter((run) => !check(run.p95_1k * factor, run.p50_10k).pass).length;
  assert.equal(caught(1.4), observed.length);
  assert.ok(caught(1.3) / observed.length >= 0.9, "30% slowdown");
  assert.ok(caught(1.25) / observed.length >= 0.55, "25% slowdown");
  const median = [...observed].sort((a, b) => a.p95_1k / a.p50_10k - b.p95_1k / b.p50_10k)[
    Math.floor(observed.length / 2)
  ];
  const slowed = check(median.p95_1k * 1.25, median.p50_10k);
  assert.equal(slowed.pass, false, "a 25% slowdown on the median machine fails");
  assert.match(slowed.reason, /normalized/);
});

test("a collapse that also slows the reference scale is caught by the loose absolute ceiling", () => {
  const result = check(gate.maxAbsoluteP95Ms + 1, (gate.maxAbsoluteP95Ms + 1) * 3.6);
  assert.equal(result.pass, false);
  assert.match(result.reason, /absolute/);
});

test("without a reference measurement the original absolute ceiling applies", () => {
  const missing = evaluateSustainedFrameGate({
    p95Ms: 510,
    referenceP50Ms: null,
    gate: { ...gate, fallbackMaxP95Ms: 500 },
  });
  assert.equal(missing.pass, false);
  assert.match(missing.reason, /reference/);
});
