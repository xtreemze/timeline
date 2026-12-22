import assert from "node:assert/strict";
import { _GlobeView as GlobeView } from "@deck.gl/core";
import { test } from "vite-plus/test";
import { worldBillboardScale } from "../src/layout/world-billboard-scale.ts";

const viewport = new GlobeView({ id: "test" }).makeViewport({
  width: 410,
  height: 533,
  viewState: { longitude: 10, latitude: 20, zoom: 3.9, pitch: 20, bearing: 0 },
});

test("a billboard on the ground at the view centre is drawn at its nominal size", () => {
  assert.ok(Math.abs(worldBillboardScale(viewport, [10, 20, 0]) - 1) < 0.01);
});

test("a marker raised above the globe is drawn larger, the more so the higher it is", () => {
  const low = worldBillboardScale(viewport, [10, 20, 200_000]);
  const high = worldBillboardScale(viewport, [10, 20, 600_000]);
  assert.ok(low > 1.01 && high > low, `${low} then ${high}`);
});

test("in a tilted view the near side is drawn larger than the far side", () => {
  assert.ok(
    worldBillboardScale(viewport, [10, 12, 0]) > worldBillboardScale(viewport, [10, 28, 0]),
  );
});

test("a viewport without matrices leaves sizes unchanged", () => {
  assert.equal(worldBillboardScale({}, [0, 0, 0]), 1);
});
