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

test("local graph spacing responds gently to map zoom with bounded growth and contraction", () => {
  const typical = 500;
  for (const count of [2, 100]) {
    const radiusAt = (zoom) =>
      worldLocalRadiusPx(typical * worldPresentationOffsetScale(zoom, count, typical), zoom);
    const baseline = radiusAt(6);
    assert.ok(radiusAt(0) >= baseline * 0.9 - 1e-9 && radiusAt(0) < baseline);
    assert.ok(Math.abs(radiusAt(9) / baseline - 2 ** 0.15) < 1e-9);
    assert.ok(radiusAt(20) <= baseline * 1.15 + 1e-9 && radiusAt(20) >= radiusAt(9));
  }
  const scale = worldPresentationOffsetScale(6, 100, typical);
  const physicalRadius = WORLD_ENTITY_MIN_HIT_RADIUS_PX * WORLD_FORCE_COLLISION_METERS_PER_PX;
  assert.ok(
    Math.abs(
      worldLocalRadiusPx(physicalRadius * scale, 6) -
        WORLD_ENTITY_MIN_HIT_RADIUS_PX * WORLD_NODE_SPACING_SCALE,
    ) < 1e-9,
  );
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

test("a sparse neighborhood draws compactly while a busy neighborhood retains room", () => {
  const zoom = 9;
  const typical = 1_080;
  const radius = (count) =>
    worldLocalRadiusPx(typical * worldPresentationOffsetScale(zoom, count, typical, 0), zoom);
  assert.ok(
    radius(2) >= 66 && radius(2) <= 94,
    "the linked pair leaves room inside a phone viewport",
  );
  assert.ok(
    radius(6) > radius(2) && radius(6) < radius(24),
    "clearance grows with local congestion",
  );
  assert.ok(radius(24) >= 165, "a busy neighborhood retains room for its relationships and labels");
});

test("offset scale changes continuously across nearby zoom values", () => {
  const typical = 500;
  const low = worldPresentationOffsetScale(7, 100, typical, 0);
  const near = worldPresentationOffsetScale(7.01, 100, typical, 0);
  const farther = worldPresentationOffsetScale(7.02, 100, typical, 0);

  assert.notEqual(near, low);
  assert.notEqual(farther, near);
  const expectedRatio = 2 ** (-0.01 * 0.95);
  assert.ok(Math.abs(near / low - expectedRatio) < 1e-9);
  assert.ok(Math.abs(farther / near - expectedRatio) < 1e-9);
});

test("graph-limited offset scale follows the bounded zoom-dependent graph radius", () => {
  const typical = 10_000;
  const low = worldPresentationOffsetScale(7, 24, typical, 0);
  const near = worldPresentationOffsetScale(7.01, 24, typical, 0);
  const expectedRatio =
    (worldFloatingGraphRadiusPx(7.01) / worldFloatingGraphRadiusPx(7)) * 2 ** -0.01;
  assert.ok(Math.abs(near / low - expectedRatio) < 1e-9);
  assert.ok(Math.abs(worldLocalRadiusPx(typical * low, 7, 0) - 320 * 2 ** 0.05) < 1e-9);
});

test("busy graphs retain extra layout room on wide viewports without a steeper zoom response", () => {
  const offset = 10_000;
  const radius = (zoom, count) =>
    worldLocalRadiusPx(offset * worldPresentationOffsetScale(zoom, count, offset, 0, 620), zoom);
  assert.ok(radius(6, 100) >= 600);
  assert.ok(radius(6, 24) <= 320);
  assert.ok(radius(9, 100) / radius(6, 100) <= 1.15);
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
  assert.equal(worldFloatingGraphRadiusPx(6), WORLD_LOCAL_GRAPH_RADIUS_PX);
  assert.ok(worldFloatingGraphRadiusPx(8) > worldFloatingGraphRadiusPx(4));
  assert.ok(worldFloatingGraphRadiusPx(30) <= WORLD_LOCAL_GRAPH_RADIUS_PX * 1.15);
});
