import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";
import { storyPlaybackMap, storyPlaybackPosition } from "../src/projection/story-playback-map.ts";
import { storyRoutes } from "../src/projection/story-routes.ts";
import { timelinePlayback } from "../src/projection/timeline-playback.ts";

const fixture = JSON.parse(
  await readFile(new URL("./browser/fixtures/valley-journey.lum.json", import.meta.url), "utf8"),
);
const { project } = fixture;

test("the valley journey fixture is fully fictional and ready for phone checks", () => {
  assert.equal(fixture.format, "lum-project");
  assert.equal(fixture.projectKey, "valley-journey-fixture");
  // Authored relationship labels differ from their predicates so a check sees the label text.
  const labelled = project.relationships.filter(({ attributes }) => attributes?.label);
  assert.equal(labelled.length, project.relationships.length);
  for (const relationship of labelled) {
    assert.notEqual(relationship.attributes.label, relationship.predicate);
  }
  // The two registry glyphs added for rail and water travel are authored explicitly.
  const icons = project.entities.map(({ attributes }) => attributes?.icon).filter(Boolean);
  assert.deepEqual(icons.sort(), ["ship", "train"]);
});

test("the valley journey fixture crosses a tracking gap during playback", () => {
  const story = project.stories[0];
  const steps = timelinePlayback(
    project.occurrences.map(({ id, title, time }) => ({ id, title, point: time.start })),
  );
  const routes = storyRoutes(project.places, story.placeIds);
  const map = storyPlaybackMap(steps, routes, project.places, story.attributes.playbackLegs, []);
  assert.equal(map.legs.length, 1);
  assert.deepEqual(
    map.legs[0].segments.map(({ gap }) => gap),
    [true, true, false, true, true, false, true, true],
  );
  const span = steps[1].instant - steps[0].instant;
  const modeAt = (fraction) =>
    storyPlaybackPosition(map, steps[0].instant + fraction * span)?.mode;
  assert.equal(modeAt(0.25), "route");
  assert.equal(modeAt(0.5), "gap");
  assert.equal(modeAt(0.75), "route");
});
