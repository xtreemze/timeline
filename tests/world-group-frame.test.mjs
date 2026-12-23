import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  frameWorldGroup,
  WORLD_GROUP_VIEW_INSETS_PX,
  WORLD_SUBGROUP_MIN_CAPACITY,
  worldSubgroupCapacity,
} from "../src/layout/world-group-frame.ts";

const PHONE = Object.freeze({ width: 412, height: 533 });
const base = {
  viewport: PHONE,
  insets: WORLD_GROUP_VIEW_INSETS_PX,
  markerRadiusPx: 24,
  packRadiusPx: 100,
};

// A made-up group spread wider and taller than the screen, off to one side.
const SPREAD = [
  { x: -300, y: 40 },
  { x: 500, y: 700 },
  { x: 100, y: 300 },
];

test("a group that already fits keeps the zoom and is centred in the visible area", () => {
  const frame = frameWorldGroup({
    ...base,
    points: [
      { x: 100, y: 200 },
      { x: 160, y: 260 },
    ],
  });
  assert.equal(frame.scale, 1);
  assert.deepEqual(frame.centre, { x: 130, y: 230 });
  assert.equal(frame.target.x, 206);
  assert.equal(frame.target.y, 128 + (533 - 128 - 16) / 2);
  assert.equal(frame.fits, true);
});

test("a group wider and taller than the screen zooms out until every marker is inside the visible area", () => {
  const frame = frameWorldGroup({ ...base, points: SPREAD });
  assert.ok(frame.scale < 1);
  const { top, bottom, left, right } = base.insets;
  for (const point of SPREAD) {
    const x = frame.target.x + (point.x - frame.centre.x) * frame.scale;
    const y = frame.target.y + (point.y - frame.centre.y) * frame.scale;
    assert.ok(x - 24 >= left - 0.5 && x + 24 <= PHONE.width - right + 0.5, `x ${x}`);
    assert.ok(y - 24 >= top - 0.5 && y + 24 <= PHONE.height - bottom + 0.5, `y ${y}`);
  }
  assert.equal(frame.fits, true);
});

test("the visible area excludes the top bar and the back control", () => {
  const frame = frameWorldGroup({ ...base, points: SPREAD });
  assert.ok(
    frame.target.y > PHONE.height / 2,
    "the group sits below the middle of the whole screen",
  );
});

test("a group packed too densely for the visible area reports that it does not fit", () => {
  const frame = frameWorldGroup({
    ...base,
    packRadiusPx: 260,
    points: [{ x: 0, y: 0 }],
  });
  assert.equal(frame.fits, false);
});

test("an empty group changes nothing", () => {
  const frame = frameWorldGroup({ ...base, points: [] });
  assert.equal(frame.scale, 1);
  assert.equal(frame.fits, true);
});

test("a smaller screen gets smaller sub-groups, never below the minimum and never above the maximum", () => {
  const phone = worldSubgroupCapacity(PHONE, WORLD_GROUP_VIEW_INSETS_PX, 24, 8, 40);
  const desktop = worldSubgroupCapacity(
    { width: 1400, height: 900 },
    WORLD_GROUP_VIEW_INSETS_PX,
    24,
    8,
    40,
  );
  assert.ok(phone < 40 && phone >= WORLD_SUBGROUP_MIN_CAPACITY, `phone ${phone}`);
  assert.equal(desktop, 40);
  assert.equal(
    worldSubgroupCapacity({ width: 100, height: 100 }, WORLD_GROUP_VIEW_INSETS_PX, 24, 8, 40),
    WORLD_SUBGROUP_MIN_CAPACITY,
  );
});
