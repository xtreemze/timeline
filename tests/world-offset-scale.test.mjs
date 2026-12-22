import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { WORLD_FORCE_COLLISION_METERS_PER_PX } from "../src/layout/world-force-simulation.ts";
import {
  resolveWorldLocalLayoutPosition,
  resolveWorldRenderPosition,
} from "../src/layout/world-geographic-position.ts";
import { WORLD_ENTITY_MIN_HIT_RADIUS_PX } from "../src/layout/world-graph-style.ts";
import {
  representativeWorldNodeRadiusPx,
  typicalLocalOffsetMeters,
  WORLD_ENTITY_FLOAT_DETAIL_ZOOM,
  WORLD_ENTITY_FLOAT_MIN_PX,
  WORLD_ENTITY_FLOAT_PX,
  WORLD_LOCAL_GRAPH_RADIUS_PX,
  WORLD_NODE_SPACING_SCALE,
  WORLD_PLACE_CLUSTER_RADIUS_PX,
  worldEntityFloatPx,
  worldFloatingGraphRadiusPx,
  worldLocalRadiusPx,
  worldPlaceClusterRadiusPx,
  worldPresentationOffsetScale,
} from "../src/layout/world-semantic-presentation.ts";

const instance = Object.freeze({
  id: "a::1",
  canonicalId: "a",
  geographicAnchors: [{ placeId: "p", latitude: 50, longitude: 8 }],
  temporalWeight: 1,
  visualWeight: 1,
  retained: false,
  localOffset: { eastMeters: 300, northMeters: -400 },
});

test("magnified render positions invert back to the stored offset (drag stays honest)", () => {
  for (const scale of [1, 8, 90.5]) {
    const position = resolveWorldRenderPosition(instance, scale);
    const local = resolveWorldLocalLayoutPosition(instance, position, scale);
    assert.ok(Math.abs(local.eastMeters - 300) < 1e-6, `east at ${scale}`);
    assert.ok(Math.abs(local.northMeters + 400) < 1e-6, `north at ${scale}`);
  }
});

test("offset scale draws the force layout at a fixed, looser spacing than the marker radius at every zoom", () => {
  const typical = 500;
  const collisionRadiusMeters =
    WORLD_ENTITY_MIN_HIT_RADIUS_PX * WORLD_FORCE_COLLISION_METERS_PER_PX;
  const radii = [];
  for (const zoom of [6, 10, 14, 18]) {
    const scale = worldPresentationOffsetScale(zoom, 100, typical, 0);
    const metersPerPixel = 40_075_016.686 / 512 / 2 ** zoom;
    const collisionRadiusPx = (collisionRadiusMeters * scale) / metersPerPixel;
    radii.push(collisionRadiusPx);
    assert.ok(
      Math.abs(collisionRadiusPx - WORLD_ENTITY_MIN_HIT_RADIUS_PX * WORLD_NODE_SPACING_SCALE) <=
        1e-9,
      "physical collision radius must project to the marker radius times the drawn spacing",
    );
  }

  for (let index = 1; index < radii.length; index += 1) {
    assert.ok(Math.abs(radii[index] - radii[0]) <= 1e-9);
  }
  // Contract change: zoom may widen the local graph slightly, never shrink it, and is bounded.
  assert.equal(worldFloatingGraphRadiusPx(3), WORLD_LOCAL_GRAPH_RADIUS_PX);
  assert.equal(worldFloatingGraphRadiusPx(20), WORLD_LOCAL_GRAPH_RADIUS_PX * 2);
});

test("entity altitude separation tapers continuously as detail zoom increases", () => {
  assert.equal(
    WORLD_ENTITY_FLOAT_DETAIL_ZOOM,
    7,
    "entity altitude taper owns its detail threshold independently of graph-radius zoom behavior",
  );
  assert.equal(worldEntityFloatPx(WORLD_ENTITY_FLOAT_DETAIL_ZOOM - 1), WORLD_ENTITY_FLOAT_PX);
  assert.equal(worldEntityFloatPx(WORLD_ENTITY_FLOAT_DETAIL_ZOOM), WORLD_ENTITY_FLOAT_PX);
  assert.ok(
    Math.abs(worldEntityFloatPx(WORLD_ENTITY_FLOAT_DETAIL_ZOOM + 2) - WORLD_ENTITY_FLOAT_PX / 2) <
      1e-9,
  );
  assert.ok(
    Math.abs(worldEntityFloatPx(WORLD_ENTITY_FLOAT_DETAIL_ZOOM + 4) - WORLD_ENTITY_FLOAT_PX / 4) <
      1e-9,
  );
  assert.equal(worldEntityFloatPx(WORLD_ENTITY_FLOAT_DETAIL_ZOOM + 6), WORLD_ENTITY_FLOAT_MIN_PX);
  assert.equal(worldEntityFloatPx(30), WORLD_ENTITY_FLOAT_MIN_PX);

  let previous = worldEntityFloatPx(WORLD_ENTITY_FLOAT_DETAIL_ZOOM);
  for (let zoom = WORLD_ENTITY_FLOAT_DETAIL_ZOOM + 0.25; zoom <= 18; zoom += 0.25) {
    const current = worldEntityFloatPx(zoom);
    assert.ok(current <= previous, `float height must not grow at zoom ${zoom}`);
    assert.ok(current >= WORLD_ENTITY_FLOAT_MIN_PX);
    previous = current;
  }
});

test("latitude-local scaling produces the same apparent radius at distant anchors", () => {
  const zoom = 7;
  const typical = 500;
  const equatorScale = worldPresentationOffsetScale(zoom, 100, typical, 0);
  const highLatitudeScale = worldPresentationOffsetScale(zoom, 100, typical, 60);

  const equatorRadius = worldLocalRadiusPx(typical * equatorScale, zoom, 0);
  const highLatitudeRadius = worldLocalRadiusPx(typical * highLatitudeScale, zoom, 60);

  assert.ok(Math.abs(equatorRadius - highLatitudeRadius) < 1e-9);
});

test("offset scale respects the available viewport radius", () => {
  const zoom = 6;
  const typical = 10_000;
  const uncapped = worldPresentationOffsetScale(zoom, 100, typical, 0);
  const capped = worldPresentationOffsetScale(zoom, 100, typical, 0, 140);
  const metersPerPixel = 40_075_016.686 / 512 / 2 ** zoom;
  const cappedRadiusPx = (typical * capped) / metersPerPixel;

  assert.ok(capped < uncapped);
  assert.ok(
    Math.abs(cappedRadiusPx - 140) <= 1e-9,
    "continuous scaling lands exactly on the viewport-constrained target",
  );
});

test("offset scale changes continuously across nearby zoom values", () => {
  const typical = 500;
  const low = worldPresentationOffsetScale(7, 100, typical, 0);
  const near = worldPresentationOffsetScale(7.01, 100, typical, 0);
  const farther = worldPresentationOffsetScale(7.02, 100, typical, 0);

  assert.notEqual(near, low);
  assert.notEqual(farther, near);
  // Collision-matched spacing is constant in pixels, so only metres/pixel changes.
  const expectedRatio = 2 ** -0.01;
  assert.ok(Math.abs(near / low - expectedRatio) < 1e-9);
  assert.ok(Math.abs(farther / near - expectedRatio) < 1e-9);
});

test("graph-limited offset scale follows the bounded zoom-dependent graph radius", () => {
  const typical = 10_000;
  const low = worldPresentationOffsetScale(7, 100, typical, 0);
  const near = worldPresentationOffsetScale(7.01, 100, typical, 0);
  const expectedRatio =
    (worldFloatingGraphRadiusPx(7.01) / worldFloatingGraphRadiusPx(7)) * 2 ** -0.01;
  assert.ok(Math.abs(near / low - expectedRatio) < 1e-9);
  assert.ok(Math.abs(worldLocalRadiusPx(typical * low, 7, 0) - 448) < 1e-9);
});

test("decluster readability grows with node footprint but is capped by the viewport", () => {
  assert.equal(worldPlaceClusterRadiusPx(28), WORLD_PLACE_CLUSTER_RADIUS_PX);
  assert.equal(worldPlaceClusterRadiusPx(60), 240);
  assert.equal(worldPlaceClusterRadiusPx(60, 150), 150);
});

test("global LOD ignores one oversized node once the scene is large enough", () => {
  assert.equal(representativeWorldNodeRadiusPx([22, 26, 64]), 64);
  assert.equal(representativeWorldNodeRadiusPx([22, 22, 22, 22, 22, 22, 22, 22, 22, 64]), 22);
});

test("dense scenes preserve collision normalization while offset-free scenes stay neutral", () => {
  assert.ok(worldPresentationOffsetScale(18, 100, 500, 0) < 1);
  const sparse = worldPresentationOffsetScale(14, 100, 500, 0);
  const dense = worldPresentationOffsetScale(14, 50_000, 500, 0);
  assert.equal(dense, sparse);
  assert.ok(dense < 1, "density must not re-enable zoom-dependent collision growth");
  assert.equal(worldPresentationOffsetScale(6, 100, 0, 0), 1);
});

test("typical offset is the 90th percentile distance from the anchor", () => {
  const offsets = Array.from({ length: 10 }, (_, index) => ({
    eastMeters: (index + 1) * 100,
    northMeters: 0,
  }));
  assert.equal(typicalLocalOffsetMeters(offsets), 1000);
  assert.equal(typicalLocalOffsetMeters([]), 0);
});

test("floating render positions invert back to the stored altitude and offset", () => {
  const floating = { ...instance, visualAltitude: 400 };
  for (const [scale, float] of [
    [1, 0],
    [8, 5_000],
  ]) {
    const position = resolveWorldRenderPosition(floating, scale, float);
    assert.ok(position[2] >= float, "entities float above the terrain");
    const local = resolveWorldLocalLayoutPosition(floating, position, scale, float);
    assert.ok(Math.abs(local.visualAltitudeMeters - 400) < 1e-6, `altitude at ${scale}/${float}`);
    assert.ok(Math.abs(local.eastMeters - 300) < 1e-6);
  }
});

test("zoom gives the local graph bounded extra room", () => {
  assert.equal(worldFloatingGraphRadiusPx(3), WORLD_LOCAL_GRAPH_RADIUS_PX);
  assert.ok(worldFloatingGraphRadiusPx(8) > worldFloatingGraphRadiusPx(4));
  assert.ok(worldFloatingGraphRadiusPx(30) <= WORLD_LOCAL_GRAPH_RADIUS_PX * 2);
});

test("required incident edge labels open up with zoom (overview shows few, detail shows more)", async () => {
  const { worldRequiredEdgeLabelCap } = await import(
    "../src/layout/world-semantic-presentation.ts"
  );
  assert.equal(worldRequiredEdgeLabelCap(0), 4);
  assert.equal(worldRequiredEdgeLabelCap(1), 4);
  assert.ok(worldRequiredEdgeLabelCap(5) > worldRequiredEdgeLabelCap(3));
  assert.ok(worldRequiredEdgeLabelCap(9) > worldRequiredEdgeLabelCap(5));
  assert.ok(worldRequiredEdgeLabelCap(24) <= 4_000, "bounded by the optional label budget");
  assert.equal(worldRequiredEdgeLabelCap(Number.NaN), 4);
});

test("a large cluster needs room before it is revealed; small ones reveal at any zoom", async () => {
  const { worldDenseRevealMinZoom } = await import("../src/layout/world-semantic-presentation.ts");
  assert.equal(worldDenseRevealMinZoom(1), 0);
  assert.equal(worldDenseRevealMinZoom(32), 0);
  assert.equal(worldDenseRevealMinZoom(Number.NaN), 0);
  assert.equal(worldDenseRevealMinZoom(33), 3);
  assert.equal(worldDenseRevealMinZoom(105), 3);
});
