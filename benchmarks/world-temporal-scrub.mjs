import assert from "node:assert/strict";
import { stdout } from "node:process";
import { WorldProjectionView } from "../site/world/world-projection-view.ts";

// Isolates CPU projection on the real previewWindow path. A stub render sink
// keeps deck.gl, camera updates, requestAnimationFrame and GPU time out of the samples.
const day = 86_400_000;
const epoch = Date.UTC(2000, 0, 1);
const activeCount = 20;
const warmup = 100;
const sampleCount = 500;

for (const count of [1_000, 10_000]) {
  let edges = 0;
  let frames = 0;
  const view = new WorldProjectionView({
    setProjection() {},
    setTemporalWindow() {},
    previewProjection(projection) {
      frames += 1;
      edges += projection.edges.length;
    },
  });
  view.setModel({
    entities: [{ id: "alice" }, { id: "bob" }],
    relationships: Array.from({ length: count }, (_, index) => ({
      id: `edge-${index}`,
      subjectId: "alice",
      objectId: "bob",
      predicate: "consulted",
      time: { type: "instant", start: { value: new Date(epoch + index * day).toISOString() } },
    })),
  });

  const samples = [];
  for (let frame = 0; frame < warmup + sampleCount; frame += 1) {
    const start = epoch + frame * day;
    const end = start + (activeCount - 1) * day;
    const activeOccurrenceIds = Array.from(
      { length: activeCount },
      (_, index) => `edge-${frame + index}`,
    );
    const before = performance.now();
    view.previewWindow({ start, end, activeOccurrenceIds });
    if (frame >= warmup) samples.push(performance.now() - before);
  }
  assert.equal(frames, warmup + sampleCount);
  assert.equal(edges, frames * activeCount);
  samples.sort((left, right) => left - right);
  stdout.write(
    `${JSON.stringify({
      relationships: count,
      activePerWindow: activeCount,
      samples: samples.length,
      p50Ms: samples[Math.ceil(samples.length * 0.5) - 1],
      p95Ms: samples[Math.ceil(samples.length * 0.95) - 1],
    })}\n`,
  );
}
