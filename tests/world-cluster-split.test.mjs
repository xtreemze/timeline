import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { splitByCapacity } from "../src/layout/world-cluster-split.ts";

// Made-up members of three nearby places that merged into one group of 26.
const members = Array.from({ length: 26 }, (_, index) => ({
  id: `m${String(index).padStart(2, "0")}`,
  place: index < 9 ? "north" : index < 18 ? "centre" : "south",
}));
const place = (member) => member.place;
const id = (member) => member.id;

test("a group within the capacity is left whole", () => {
  assert.equal(splitByCapacity(members, 30, place, id).length, 1);
});

test("an oversize group splits into the fewest equal parts that each fit", () => {
  const parts = splitByCapacity(members, 14, place, id);
  assert.equal(parts.length, 2);
  for (const part of parts) assert.ok(part.length <= 14);
  assert.equal(parts.flat().length, 26, "nobody is lost");
  assert.equal(new Set(parts.flat().map(id)).size, 26, "nobody is repeated");
});

test("members of one place stay together where the split allows", () => {
  const parts = splitByCapacity(members, 14, place, id);
  const placesPerPart = parts.map((part) => new Set(part.map(place)).size);
  assert.ok(
    placesPerPart.every((count) => count <= 2),
    `places per part: ${placesPerPart}`,
  );
});

test("the split is deterministic and independent of input order", () => {
  const a = splitByCapacity(members, 14, place, id).map((part) => part.map(id));
  const b = splitByCapacity([...members].reverse(), 14, place, id).map((part) => part.map(id));
  assert.deepEqual(a, b);
});
