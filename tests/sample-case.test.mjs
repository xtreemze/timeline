import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";
import { canonicalSemanticHueColor, semanticHue } from "../src/presentation/semantic-color.ts";
import { suggestSemanticIconForPlace } from "../src/presentation/semantic-icon-inference.ts";

await import("../site/temporal-standards-shim.ts");
await import("../site/event-presentation-shim.ts");
await import("../site/spatial-shim.ts");
await import("../site/timeline-graph-shim.ts");
await import("../site/sample-case-shim.ts");

const sample = globalThis.TimelineSampleCase;
const temporal = globalThis.TimelineTemporal;
const presentation = globalThis.TimelinePresentation;
const graph = globalThis.TimelineGraph;
const spatial = globalThis.TimelineSpatial;

function storyItems(story) {
  return story.itemIds.map((id) => sample.items.find((item) => item.id === id)).filter(Boolean);
}

test("sample is a nine-story fictional anthology with strict logical consistency", () => {
  assert.deepEqual(
    sample.stories.map((story) => story.title),
    [
      "The Three Little Pigs",
      "Snow White",
      "Cinderella",
      "Little Red Riding Hood",
      "Hansel and Gretel",
      "Jack and the Beanstalk",
      "Rapunzel",
      "The Frog Prince",
      "Rumpelstiltskin",
    ],
  );
  assert.equal(sample.extensions?.narrative?.mode, "fictional");
  assert.equal(sample.extensions?.narrative?.validationProfile, "narrative");
  assert.equal(sample.extensions?.narrative?.forensicEvidenceRequired, false);
  assert.equal(sample.extensions?.narrative?.logicalConsistencyRequired, true);
  assert.equal(sample.extensions?.narrative?.anthology?.simultaneousStories, false);
  assert.equal(sample.extensions?.narrative?.anthology?.distributedStoryCycles, true);
  assert.deepEqual(
    sample.extensions?.narrative?.anthology?.storyIds,
    sample.stories.map((story) => story.id),
  );
});

test("example stories author semantic hue without owning display contrast", async () => {
  const expectedCategoryHues = new Map([
    ["context", 221],
    ["movement", 195],
    ["creation", 22],
    ["conflict", 4],
    ["decision", 252],
    ["discovery", 221],
    ["relationship", 155],
    ["state-change", 327],
    ["deception", 271],
    ["exchange", 35],
    ["obligation", 175],
  ]);

  for (const category of sample.categories) {
    const expectedHue = expectedCategoryHues.get(category.id);
    assert.notEqual(expectedHue, undefined, `${category.id}: documented example hue`);
    const actualHue = semanticHue(category.color, expectedHue);
    const delta = Math.abs(actualHue - expectedHue) % 360;
    assert.ok(Math.min(delta, 360 - delta) < 1.5, `${category.id}: preserve legacy hue`);
    assert.equal(
      category.color,
      canonicalSemanticHueColor(actualHue),
      `${category.id}: category stores only the canonical hue carrier`,
    );
    assert.notEqual(category.color.toLowerCase(), "#000000");
    assert.notEqual(category.color.toLowerCase(), "#ffffff");
  }

  for (const item of sample.items) {
    for (const tag of item.tags ?? []) {
      if (typeof tag === "string") continue;
      assert.ok(Number.isFinite(tag.hue), `${item.id}: tag hue`);
      assert.ok(tag.hue >= 0 && tag.hue < 360, `${item.id}: normalized tag hue`);
      assert.equal("color" in tag, false, `${item.id}: tags must not author display color`);
      assert.equal("saturation" in tag, false, `${item.id}: tags must not author saturation`);
      assert.equal("lightness" in tag, false, `${item.id}: tags must not author lightness`);
    }
  }

  const exactColorKeys = new Set([
    "color",
    "fillColor",
    "backgroundColor",
    "borderColor",
    "stroke",
    "strokeColor",
    "lineColor",
    "categoryColor",
  ]);
  const assertNoExactStyleColor = (style, label) => {
    if (!style || typeof style !== "object") return;
    for (const key of Object.keys(style)) {
      assert.equal(exactColorKeys.has(key), false, `${label}: ${key} must not author contrast`);
    }
  };

  for (const entity of sample.entities) {
    assertNoExactStyleColor(entity.attributes?.style, entity.id);
  }
  for (const relationship of sample.relationships) {
    assertNoExactStyleColor(relationship.attributes?.style, relationship.id);
  }
  for (const place of sample.places) {
    assertNoExactStyleColor(place.style, place.id);
    assertNoExactStyleColor(place.mapStyle?.marker, `${place.id}: marker`);
    assertNoExactStyleColor(place.mapStyle?.path, `${place.id}: path`);
    assertNoExactStyleColor(place.mapStyle?.area, `${place.id}: area`);
  }

  const [baseSource, additionsSource] = await Promise.all([
    readFile(new URL("../site/sample-case.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/sample-case-additions.ts", import.meta.url), "utf8"),
  ]);
  for (const source of [baseSource, additionsSource]) {
    assert.doesNotMatch(
      source,
      /#[0-9a-f]{6}/i,
      "example story source must not encode arbitrary saturation/lightness as raw hex",
    );
  }
});

test("every chronology item belongs to exactly one independently inspectable story", () => {
  const memberships = new Map(sample.items.map((item) => [item.id, 0]));
  for (const story of sample.stories) {
    assert.ok(story.itemIds.length >= 10);
    for (const id of story.itemIds) memberships.set(id, (memberships.get(id) || 0) + 1);
  }
  assert.equal(memberships.size, sample.items.length);
  for (const [id, count] of memberships) assert.equal(count, 1, id);
});

test("all anthology stories occupy deliberately separated chronological presentation bands", () => {
  assert.deepEqual(
    sample.stories.map((story) => story.extensions?.narrative?.temporalReferenceFrame),
    [
      "Storybook Cycle 976",
      "Storybook Cycle 988",
      "Storybook Cycle 1000",
      "Storybook Cycle 1012",
      "Storybook Cycle 1027",
      "Storybook Cycle 1043",
      "Storybook Cycle 1061",
      "Storybook Cycle 1078",
      "Storybook Cycle 1096",
    ],
  );

  const mainActionStarts = sample.stories.map((story) => {
    const precise = storyItems(story)
      .filter((item) => item.start.includes("T"))
      .map((item) => temporal.sortKey(item.start));
    return Math.min(...precise);
  });
  for (let index = 1; index < mainActionStarts.length; index += 1) {
    assert.ok(
      mainActionStarts[index] - mainActionStarts[index - 1] > 10 * 365 * 86_400_000,
      `${sample.stories[index - 1].title} and ${sample.stories[index].title}: presentation bands should remain separated`,
    );
  }

  for (const story of sample.stories) {
    const labels = storyItems(story).map((item) => item.extensions?.narrative?.displayTime || "");
    assert.ok(labels.some((label) => /Day 1/i.test(label)));
    assert.ok(labels.some((label) => /Day 2/i.test(label)));
  }
});

test("sample exercises years, days, ranges, and minute-level action", () => {
  const times = sample.items.flatMap((item) => [item.start, item.end].filter(Boolean));
  const keys = times.map((value) => temporal.sortKey(value));
  const span = Math.max(...keys) - Math.min(...keys);
  assert.ok(span > 6 * 365 * 86_400_000);
  assert.ok(sample.items.some((item) => item.start.includes("T")));
  assert.ok(
    sample.items.some(
      (item) =>
        item.kind === "range" &&
        temporal.sortKey(item.end) - temporal.sortKey(item.start) > 365 * 86_400_000,
    ),
  );
  assert.ok(sample.items.filter((item) => item.kind === "range").length >= 6);
});

test("added stories use ranges for sustained narrative actions and states", () => {
  const addedStories = sample.stories.slice(3);
  for (const story of addedStories) {
    const ranges = storyItems(story).filter((item) => item.kind === "range");
    assert.ok(ranges.length >= 2, `${story.title}: sustained scenes should include ranges`);

    for (const item of ranges) {
      assert.ok(item.end, `${item.id}: range end`);
      assert.equal(item.time?.type, "interval", `${item.id}: interval item time`);
      assert.equal(item.time?.start?.value, item.start, `${item.id}: interval start`);
      assert.equal(item.time?.end?.value, item.end, `${item.id}: interval end`);

      const relationship = sample.relationships.find(
        (candidate) => candidate.id === `rel-${item.id}`,
      );
      assert.equal(relationship?.time?.type, "interval", `${item.id}: interval edge time`);
      assert.equal(relationship?.time?.start?.value, item.start, `${item.id}: edge interval start`);
      assert.equal(relationship?.time?.end?.value, item.end, `${item.id}: edge interval end`);
    }
  }
});

test("fictional chronology is explicitly marked instead of weakening ISO validation", () => {
  const storyById = new Map(sample.stories.map((story) => [story.id, story]));
  for (const item of sample.items) {
    const narrative = item.extensions?.narrative;
    const story = storyById.get(narrative?.storyId);
    assert.ok(story, `${item.id}: known story`);
    assert.equal(narrative?.fictional, true);
    assert.equal(narrative?.validationProfile, "narrative");
    assert.equal(
      narrative?.temporalReferenceFrame,
      story.extensions?.narrative?.temporalReferenceFrame,
      `${item.id}: story temporal frame`,
    );
    assert.equal(
      narrative?.spatialReferenceFrame,
      story.extensions?.narrative?.spatialReferenceFrame,
      `${item.id}: story spatial frame`,
    );
    assert.ok(narrative?.displayTime);
    assert.equal(item.time?.start?.certainty, "inferred");
    assert.match(item.time?.start?.sourceText || "", /Fictional narrative ordering coordinate/);
    assert.ok(temporal.parse(item.start), item.id);
    if (item.end) {
      assert.ok(temporal.parse(item.end), item.id);
      assert.ok(temporal.sortKey(item.end) >= temporal.sortKey(item.start), item.id);
    }
  }
});

test("each story has distinct reusable fictional places referenced by edges", () => {
  const placeById = new Map(sample.places.map((place) => [place.id, place]));
  const placeSets = [];
  for (const story of sample.stories) {
    const set = new Set();
    for (const item of storyItems(story)) {
      assert.equal("location" in item, false, `${item.id}: chronology item must not copy location`);
      const edges = sample.relationships.filter((relationship) =>
        (relationship.itemIds || []).includes(item.id),
      );
      const places = edges.map((edge) => placeById.get(edge.placeId)).filter(Boolean);
      assert.ok(places.length >= 1, `${item.id}: contextual edge place`);
      for (const place of places) {
        assert.match(place.geographicIdentifier || "", /fictional staging anchor/);
        assert.ok(place.geometry, `${place.id}: geometry`);
        assert.ok(presentation.ICON_NAMES.includes(place.icon), `${place.id}: semantic icon`);
        assert.ok(
          spatial.PLACE_MARKER_SHAPES.includes(place.markerShape),
          `${place.id}: marker shape`,
        );
        set.add(place.name);
      }
    }
    assert.ok(set.size >= 4);
    placeSets.push(set);
  }
  for (let i = 0; i < placeSets.length; i += 1) {
    for (let j = i + 1; j < placeSets.length; j += 1) {
      assert.deepEqual(
        [...placeSets[i]].filter((name) => placeSets[j].has(name)),
        [],
      );
    }
  }
});

test("story realms use compact terrestrial staging regions appropriate to their settings", () => {
  const placeById = new Map(sample.places.map((place) => [place.id, place]));
  const terrainBounds = new Map([
    [
      "story-three-little-pigs",
      {
        west: 7.5,
        east: 8.9,
        south: 49.4,
        north: 50.5,
        setting: /Field|Track|Meadow|Hill|Road|Yard|Cottage/,
      },
    ],
    [
      "story-snow-white",
      {
        west: 9.8,
        east: 11.2,
        south: 47.8,
        north: 49.2,
        setting: /Forest|Cottage|Clearing|Ridge/,
      },
    ],
    [
      "story-cinderella",
      {
        west: 12.2,
        east: 13.5,
        south: 46.8,
        north: 47.8,
        setting: /Palace|House|Garden|Village|Road/,
      },
    ],
    [
      "story-little-red-riding-hood",
      {
        west: 4.9,
        east: 6.4,
        south: 49.4,
        north: 50.6,
        setting: /Forest|Meadow|Clearing/,
      },
    ],
    [
      "story-hansel-and-gretel",
      {
        west: 9.8,
        east: 11.2,
        south: 51.1,
        north: 52.3,
        setting: /Trail|Forest|Crossing|Clearing/,
      },
    ],
    [
      "story-jack-and-the-beanstalk",
      {
        west: -2.8,
        east: -1.5,
        south: 53.6,
        north: 54.8,
        setting: /Farm|Field|Village/,
      },
    ],
    [
      "story-rapunzel",
      {
        west: 24.0,
        east: 25.8,
        south: 45.0,
        north: 46.4,
        setting: /Garden|Cottage|Tower|Thornwood|Valley/,
      },
    ],
    [
      "story-frog-prince",
      {
        west: 10.6,
        east: 12.0,
        south: 47.2,
        north: 48.5,
        setting: /Garden|Well|Path|Palace|Gate/,
      },
    ],
    [
      "story-rumpelstiltskin",
      {
        west: 10.0,
        east: 11.5,
        south: 50.2,
        north: 51.5,
        setting: /Mill|Palace|Clearing/,
      },
    ],
  ]);

  function coordinatePairs(value, pairs = []) {
    if (!Array.isArray(value)) return pairs;
    if (
      value.length >= 2 &&
      Number.isFinite(Number(value[0])) &&
      Number.isFinite(Number(value[1]))
    ) {
      pairs.push([Number(value[0]), Number(value[1])]);
      return pairs;
    }
    for (const entry of value) coordinatePairs(entry, pairs);
    return pairs;
  }

  for (const story of sample.stories) {
    const bounds = terrainBounds.get(story.id);
    assert.ok(bounds, `${story.title}: staging bounds must be declared`);

    const places = (story.placeIds || []).map((placeId) => placeById.get(placeId)).filter(Boolean);
    const points = places.flatMap((place) => coordinatePairs(place.geometry?.coordinates));
    assert.ok(points.length >= 5, `${story.title}: enough spatial anchors`);
    assert.ok(
      places.some((place) => bounds.setting.test(place.name || "")),
      `${story.title}: place names should express the intended terrain or built setting`,
    );

    const longitudeSpan =
      Math.max(...points.map((point) => point[0])) - Math.min(...points.map((point) => point[0]));
    const latitudeSpan =
      Math.max(...points.map((point) => point[1])) - Math.min(...points.map((point) => point[1]));
    assert.ok(longitudeSpan <= 3, `${story.title}: local geography should remain compact`);
    assert.ok(latitudeSpan <= 3, `${story.title}: local geography should remain compact`);

    for (const [longitude, latitude] of points) {
      assert.ok(
        longitude >= bounds.west &&
          longitude <= bounds.east &&
          latitude >= bounds.south &&
          latitude <= bounds.north,
        `${story.title}: ${longitude}, ${latitude} must remain inside its plausible terrestrial staging region`,
      );
    }
  }
});

test("story place registries cover every contextual edge location", () => {
  const knownPlaceIds = new Set(sample.places.map((place) => place.id));
  for (const story of sample.stories) {
    const declared = new Set(story.placeIds || []);
    assert.ok(declared.size >= 5, `${story.title}: reusable story places`);
    for (const placeId of declared) assert.ok(knownPlaceIds.has(placeId), placeId);

    const itemIds = new Set(story.itemIds);
    const used = new Set(
      sample.relationships
        .filter((relationship) =>
          (relationship.itemIds || []).some((itemId) => itemIds.has(itemId)),
        )
        .map((relationship) => relationship.placeId)
        .filter(Boolean),
    );
    for (const placeId of used) {
      assert.ok(declared.has(placeId), `${story.title}: declare used place ${placeId}`);
    }
  }
});

test("all sample relationships carry canonical time, place, and chronology context", () => {
  const knownPlaceIds = new Set(sample.places.map((place) => place.id));
  const knownItemIds = new Set(sample.items.map((item) => item.id));
  for (const relationship of sample.relationships) {
    assert.ok(relationship.time?.start?.value, `${relationship.id}: time`);
    assert.ok(knownPlaceIds.has(relationship.placeId), `${relationship.id}: place`);
    assert.ok(relationship.itemIds?.length, `${relationship.id}: item context`);
    assert.ok(
      relationship.itemIds.every((itemId) => knownItemIds.has(itemId)),
      `${relationship.id}: known item context`,
    );
  }
});

test("sample exercises focus compositions, media, source surfaces, and tags", () => {
  const variants = new Set(sample.items.map((item) => item.presentation?.variant).filter(Boolean));
  assert.deepEqual([...variants].sort(), ["editorial-mosaic", "evidence-dossier", "hero-split"]);
  assert.ok(sample.items.some((item) => item.media?.length === 3));
  assert.ok(sample.items.every((item) => item.media?.length >= 2));
  assert.ok(sample.items.every((item) => item.tags?.length));
  const evidenceTypes = new Set(sample.evidence.map((record) => record.type));
  assert.deepEqual([...evidenceTypes].sort(), ["article", "document", "note", "pdf"]);
  assert.ok(sample.evidence.every((record) => /fixture|Timeline demo/i.test(record.sourceName)));
});

test("the anthology keeps tales separate through narrative membership, not graph topology", () => {
  const storyIds = new Set(sample.stories.map((story) => story.id));
  const allStoryItems = new Set();

  for (const story of sample.stories) {
    assert.ok(story.itemIds.length > 0, story.id);
    for (const itemId of story.itemIds) {
      assert.equal(
        allStoryItems.has(itemId),
        false,
        `${itemId}: each fixture scene belongs to one tale`,
      );
      allStoryItems.add(itemId);
    }
  }

  assert.equal(allStoryItems.size, sample.items.length);
  assert.ok(
    sample.relationships.every(
      (relationship) =>
        !storyIds.has(relationship.subjectId) && !storyIds.has(relationship.objectId),
    ),
  );
});

test("sample graph satisfies canonical action-fact topology without synthetic containers", () => {
  const audit = graph.auditGraphStructure(sample);
  assert.deepEqual(audit.orphanEntityIds, []);
  assert.deepEqual(audit.duplicateFactGroups, []);
  assert.deepEqual(audit.mirroredFactPairs, []);
  assert.equal(
    sample.entities.some((entity) => entity.id === "storybook-anthology"),
    false,
  );
  assert.equal(
    sample.relationships.some((relationship) => relationship.predicate === "joinsSiblingGroup"),
    false,
  );
  assert.equal(
    sample.relationships.some((relationship) =>
      /AfterLaces|AfterComb|InDisguise|ToAttack|ForTest|VigilBeside|Circumstances/.test(
        relationship.predicate,
      ),
    ),
    false,
  );
  assert.ok(sample.relationships.every((relationship) => graph.relationshipFactKey(relationship)));
});

test("each tale demonstrates an event-driven relationship lifecycle", () => {
  const dynamicIds = new Set(
    sample.relationships
      .filter((relationship) => relationship.initialState === "inactive")
      .map((relationship) => relationship.id),
  );
  assert.deepEqual(
    dynamicIds,
    new Set(["rel-pigs-wolf-threat", "rel-snow-queen-threat", "rel-cinderella-prince-search"]),
  );

  const changes = sample.items.flatMap((item) =>
    (item.relationChanges || []).map((change) => ({ ...change, itemId: item.id })),
  );
  for (const relationshipId of dynamicIds) {
    const lifecycle = changes.filter((change) => change.relationshipId === relationshipId);
    assert.ok(
      lifecycle.some((change) => change.operation === "activate"),
      relationshipId,
    );
    assert.ok(
      lifecycle.some((change) => change.operation === "update"),
      relationshipId,
    );
    assert.ok(
      lifecycle.some((change) => change.operation === "deactivate"),
      relationshipId,
    );
  }
});

test("timed graph edges cover intervals, instants, attributes, entities, and reusable places", () => {
  const timed = sample.relationships.filter((relationship) => relationship.time?.start?.value);
  assert.ok(timed.length >= 12);
  assert.ok(timed.some((relationship) => relationship.time?.type === "interval"));
  assert.ok(timed.some((relationship) => relationship.time?.type === "instant"));
  assert.ok(timed.some((relationship) => Object.keys(relationship.attributes || {}).length > 0));
  const entityTypes = new Set(sample.entities.map((entity) => entity.type));
  for (const type of ["group", "object", "person"]) assert.ok(entityTypes.has(type));
  assert.equal(entityTypes.has("place"), false);
  assert.ok(sample.places.length >= 45);
});

test("storybook scenes remain recognizable through distributed media and semantic icons", () => {
  const supported = new Set(presentation.ICON_NAMES);
  const requiredStoryIcons = new Set(["home", "danger", "magic", "search", "crown", "object"]);
  for (const icon of requiredStoryIcons) assert.ok(supported.has(icon), icon);

  for (const story of sample.stories) {
    const items = storyItems(story);
    const mediaItems = items.filter((item) => item.media?.length);
    const icons = new Set(items.map((item) => item.tags?.[0]?.icon).filter(Boolean));
    assert.ok(mediaItems.length >= 3, `${story.title} should expose several visual scenes`);
    assert.ok(icons.size >= 4, `${story.title} should use several distinct semantic silhouettes`);
    for (const icon of icons)
      assert.ok(supported.has(icon), `${story.title}: unsupported icon ${icon}`);
  }
});

test("every storybook graph entity has a representative supported icon", () => {
  const genericTypeIcons = new Set(["person", "group", "object"]);
  for (const entity of sample.entities) {
    const icon = entity.attributes?.style?.icon;
    assert.equal(typeof icon, "string", `${entity.id}: authored entity icon`);
    assert.ok(presentation.ICON_NAMES.includes(icon), `${entity.id}: supported icon ${icon}`);
    assert.equal(genericTypeIcons.has(icon), false, `${entity.id}: avoid generic type icon`);
  }

  for (const story of sample.stories) {
    const storyIcons = new Set(
      sample.entities
        .filter((entity) => entity.attributes?.storyId === story.id)
        .map((entity) => entity.attributes?.style?.icon)
        .filter(Boolean),
    );
    assert.ok(storyIcons.size >= 3, `${story.title}: varied entity silhouettes`);
  }
});

test("storybook scene tags describe the scene instead of repeating story membership", () => {
  const storyById = new Map(sample.stories.map((story) => [story.id, story]));
  const genericLabels = new Set([
    "Character",
    "Background",
    "Material choice",
    "Place",
    "Conflict",
    "Choice",
    "Discovery",
    "Alliance",
    "Setback",
    "Escalation",
    "Rescue",
    "Transformation",
    "Encounter",
    "Departure",
    "Regroup",
    "Climax",
    "Preparation",
    "Consequence",
    "Investigation",
    "Test",
    "Decision",
    "Recognition",
    "Resolution",
  ]);

  for (const item of sample.items) {
    const storyId = item.extensions?.narrative?.storyId;
    const story = storyById.get(storyId);
    const tag = item.tags?.[0];
    assert.ok(tag, `${item.id}: primary semantic tag`);
    assert.notEqual(tag.label, story?.title, `${item.id}: tag must not repeat story title`);
    assert.equal(genericLabels.has(tag.label), false, `${item.id}: specific tag label`);
  }
});

test("storybook scenes use specific existing icons when the subject matter is known", () => {
  const expected = new Map([
    ["pigs-acquire-straw", "straw"],
    ["pigs-acquire-sticks", "sticks"],
    ["pigs-acquire-bricks", "bricks"],
    ["snow-mirror", "mirror"],
    ["snow-laces", "laces"],
    ["snow-comb", "comb"],
    ["snow-apple", "apple"],
    ["snow-coffin", "coffin"],
    ["cinderella-slipper", "slipper"],
    ["jack-bean-trade", "merchant"],
    ["jack-climbs", "beanstalk"],
    ["jack-goose", "goose"],
    ["frog-ball-lost", "ball"],
    ["rumpel-first-demand", "spindle"],
    ["rumpel-claim", "baby"],
  ]);

  const itemById = new Map(sample.items.map((item) => [item.id, item]));
  for (const [id, icon] of expected) {
    assert.equal(itemById.get(id)?.tags?.[0]?.icon, icon, `${id}: representative scene icon`);
  }
});

test("storybook ending categories remain event semantics while narrative phase carries resolution", () => {
  const expected = new Map([
    ["pigs-safe", "state-change"],
    ["snow-resolution", "relationship"],
    ["cinderella-resolution", "relationship"],
    ["red-resolution", "relationship"],
    ["hg-return-home", "relationship"],
    ["jack-cuts-beanstalk", "state-change"],
    ["rapunzel-reunion", "relationship"],
    ["frog-departure", "movement"],
    ["rumpel-name-found", "discovery"],
  ]);

  const itemById = new Map(sample.items.map((item) => [item.id, item]));
  for (const [id, categoryId] of expected) {
    const item = itemById.get(id);
    assert.equal(item?.categoryId, categoryId, `${id}: concrete event category`);
    assert.equal(item?.extensions?.narrative?.phase, "resolution", `${id}: narrative phase`);
  }

  assert.equal(
    sample.items.some((item) => item.categoryId === "resolution"),
    false,
    "resolution belongs to narrative phase rather than occurrence taxonomy",
  );
  assert.equal(
    sample.categories.some((category) => category.id === "resolution"),
    false,
    "resolution is not duplicated as a category",
  );
});

test("canonical place icons describe place identity rather than transient scene state", () => {
  const expected = new Map([
    ["pigs-market-place", "market"],
    ["place-three-little-pigs-straw-seller-s-field", "field"],
    ["place-snow-white-queen-s-mirror-chamber", "room"],
    ["place-three-little-pigs-timber-track", "road"],
    ["place-cinderella-garden-and-pumpkin-patch", "garden"],
    ["place-cinderella-moonlit-carriage-road", "road"],
    ["place-snow-white-deep-forest", "forest"],
    ["place-three-little-pigs-pigwood-escape-path", "road"],
    ["place-cinderella-royal-ballroom", "room"],
    ["place-snow-white-queen-s-castle", "castle"],
    ["red-forest-path-place", "road"],
    ["red-flower-meadow-place", "meadow"],
    ["red-cottage-bedroom-place", "room"],
    ["hg-stone-trail-place", "road"],
    ["hg-lost-forest-place", "forest"],
    ["hg-witch-kitchen-place", "kitchen"],
    ["jack-market-place", "market"],
    ["jack-bean-field-place", "field"],
    ["rapunzel-garden-place", "garden"],
    ["rapunzel-tower-chamber-place", "room"],
    ["rapunzel-thornwood-place", "forest"],
    ["frog-well-place", "well"],
    ["frog-castle-gate-place", "gate"],
    ["rumpel-spinning-room-place", "room"],
    ["rumpel-palace-place", "castle"],
  ]);
  const placeById = new Map(sample.places.map((place) => [place.id, place]));

  for (const [id, icon] of expected) {
    assert.equal(placeById.get(id)?.icon, icon, `${id}: representative place icon`);
  }

  const transientOccurrenceIcons = new Set(["danger", "search", "magic"]);
  for (const place of sample.places) {
    assert.equal(
      transientOccurrenceIcons.has(place.icon),
      false,
      `${place.id}: occurrence-state icon must not become canonical place identity`,
    );
    const suggestion = suggestSemanticIconForPlace(place);
    if (suggestion) {
      assert.equal(place.icon, suggestion.icon, `${place.id}: high-confidence place type icon`);
    }
  }
});

test("categories classify event semantics independently from story membership", () => {
  const categoryIds = new Set(sample.categories.map((category) => category.id));
  const categoryNames = new Set(sample.categories.map((category) => category.name));
  const storyTitles = new Set(sample.stories.map((story) => story.title));

  assert.equal(sample.categories.length, 11);
  for (const title of storyTitles) assert.equal(categoryNames.has(title), false, title);
  for (const item of sample.items) assert.ok(categoryIds.has(item.categoryId), item.id);

  for (const story of sample.stories) {
    const categories = new Set(storyItems(story).map((item) => item.categoryId));
    assert.ok(categories.size >= 4, `${story.title} should span multiple event categories`);
  }

  const storyIdsByCategory = new Map(sample.categories.map((category) => [category.id, new Set()]));
  for (const item of sample.items) {
    storyIdsByCategory.get(item.categoryId)?.add(item.extensions?.narrative?.storyId);
  }
  const sharedCategories = [...storyIdsByCategory.values()].filter((storyIds) => storyIds.size > 1);
  assert.ok(sharedCategories.length >= 4, "taxonomy should be reusable across stories");

  assert.deepEqual(
    sample.categories.map((category) => category.id),
    [
      "context",
      "movement",
      "creation",
      "conflict",
      "decision",
      "discovery",
      "relationship",
      "state-change",
      "deception",
      "exchange",
      "obligation",
    ],
  );
});

test("each story exposes a detailed causal sequence rather than summary-only beats", () => {
  const expectedMinimums = new Map([
    ["story-three-little-pigs", 16],
    ["story-snow-white", 20],
    ["story-cinderella", 19],
    ["story-little-red-riding-hood", 10],
    ["story-hansel-and-gretel", 10],
    ["story-jack-and-the-beanstalk", 10],
    ["story-rapunzel", 10],
    ["story-frog-prince", 10],
    ["story-rumpelstiltskin", 10],
  ]);
  for (const story of sample.stories) {
    const items = storyItems(story);
    assert.ok(items.length >= expectedMinimums.get(story.id), `${story.title}: narrative depth`);
    assert.deepEqual(
      items.map((item) => item.extensions?.narrative?.sequence),
      items.map((_, index) => index + 1),
      `${story.title}: sequence numbering`,
    );
    assert.ok(
      items.every((item) => item.description.length >= 80),
      `${story.title}: descriptions should carry causal context`,
    );
  }
});

test("new story fixtures cover obligation, displacement, object recovery, and identity resolution", () => {
  const expected = new Map([
    ["story-rapunzel", ["rapunzel-confined", "rapunzel-banished", "rapunzel-reunion"]],
    ["story-frog-prince", ["frog-promise", "frog-ball-retrieved", "frog-thrown"]],
    ["story-rumpelstiltskin", ["rumpel-final-bargain", "rumpel-promise", "rumpel-name-found"]],
  ]);

  for (const [storyId, itemIds] of expected) {
    const story = sample.stories.find((candidate) => candidate.id === storyId);
    assert.ok(story, storyId);
    const ids = new Set(story.itemIds);
    for (const itemId of itemIds) assert.ok(ids.has(itemId), itemId);
  }

  const obligationStories = new Set(
    sample.items
      .filter((item) => item.categoryId === "obligation")
      .map((item) => item.extensions?.narrative?.storyId),
  );
  assert.ok(obligationStories.has("story-rapunzel"));
  assert.ok(obligationStories.has("story-frog-prince"));
  assert.ok(obligationStories.has("story-rumpelstiltskin"));
});

test("Three Little Pigs includes material choices, escapes, regrouping and alternate-entry escalation", () => {
  const story = sample.stories.find((candidate) => candidate.id === "story-three-little-pigs");
  const ids = new Set(story.itemIds);
  for (const id of [
    "pigs-acquire-straw",
    "pigs-acquire-sticks",
    "pigs-acquire-bricks",
    "pigs-first-flees",
    "pigs-two-flee",
    "pigs-wolf-roof",
  ])
    assert.ok(ids.has(id), id);
  assert.ok(sample.entities.some((entity) => entity.id === "pigs-material-vendors"));
  assert.ok(
    sample.relationships.some(
      (relationship) => relationship.id === "rel-event-pigs-acquire-bricks-object-action",
    ),
  );
});

test("Snow White separates the disguised attacks, recoveries, apple preparation and coffin encounter", () => {
  const story = sample.stories.find((candidate) => candidate.id === "story-snow-white");
  const ids = new Set(story.itemIds);
  for (const id of [
    "snow-forest-flight",
    "snow-laces",
    "snow-laces-recovery",
    "snow-comb",
    "snow-comb-recovery",
    "snow-apple-prepared",
    "snow-prince-arrives",
  ])
    assert.ok(ids.has(id), id);
  for (const entityId of ["snow-laces-object", "snow-comb-object", "snow-coffin-object"]) {
    assert.ok(
      sample.entities.some((entity) => entity.id === entityId),
      entityId,
    );
  }
  assert.ok(
    sample.relationships.some((relationship) => relationship.id === "rel-snow-prince-coffin"),
  );
});

test("Cinderella includes household formation, practical transformation, palace encounters, flight and slipper trials", () => {
  const story = sample.stories.find((candidate) => candidate.id === "story-cinderella");
  const ids = new Set(story.itemIds);
  for (const id of [
    "cinderella-stepfamily-arrives",
    "cinderella-extra-chores",
    "cinderella-coach-created",
    "cinderella-prince-dance",
    "cinderella-first-return",
    "cinderella-midnight-flight",
    "cinderella-stepsisters-try",
    "cinderella-asks-to-try",
  ])
    assert.ok(ids.has(id), id);
  for (const entityId of [
    "cinderella-father",
    "cinderella-pumpkin",
    "cinderella-gown",
    "cinderella-herald",
  ]) {
    assert.ok(
      sample.entities.some((entity) => entity.id === entityId),
      entityId,
    );
  }
  assert.ok(
    sample.relationships.some(
      (relationship) => relationship.id === "rel-cinderella-herald-slipper",
    ),
  );
});

test("detailed stories add graph and place depth without conflating categories with stories", () => {
  assert.ok(sample.items.length >= 115);
  assert.ok(sample.entities.length >= 52);
  assert.ok(sample.places.length >= 45);
  assert.ok(sample.relationships.length >= 76);
  assert.ok(
    sample.relationships.filter((relationship) => relationship.time?.start?.value).length >= 60,
  );

  const storyTitles = new Set(sample.stories.map((story) => story.title));
  for (const category of sample.categories) assert.equal(storyTitles.has(category.name), false);

  const placesByStory = new Map(sample.stories.map((story) => [story.id, new Set()]));
  const placeById = new Map(sample.places.map((place) => [place.id, place]));
  for (const item of sample.items) {
    const storyId = item.extensions?.narrative?.storyId;
    for (const relationship of sample.relationships.filter((edge) =>
      (edge.itemIds || []).includes(item.id),
    )) {
      const place = placeById.get(relationship.placeId);
      if (place) placesByStory.get(storyId)?.add(place.name);
    }
  }
  for (const [storyId, places] of placesByStory) {
    assert.ok(places.size >= 5, `${storyId}: expected richer geography`);
  }
});

test("main-action chronology is spread across realistic multi-day spans without duplicate timestamps", () => {
  for (const story of sample.stories) {
    const items = storyItems(story).filter((item) => item.start.includes("T"));
    assert.ok(items.length >= 8, `${story.title}: enough precise action beats`);
    const starts = items.map((item) => temporal.sortKey(item.start));
    const spanDays = (Math.max(...starts) - Math.min(...starts)) / 86_400_000;
    assert.ok(spanDays >= 14, `${story.title}: main action should span at least two weeks`);

    const exactStarts = new Set();
    const startsPerDay = new Map();
    for (const item of items) {
      assert.equal(
        exactStarts.has(item.start),
        false,
        `${story.title}: duplicate exact timestamp ${item.start}`,
      );
      exactStarts.add(item.start);
      const day = item.start.slice(0, 10);
      startsPerDay.set(day, (startsPerDay.get(day) || 0) + 1);
    }
    assert.ok(
      Math.max(...startsPerDay.values()) <= 3,
      `${story.title}: too many events compressed onto one date`,
    );
    assert.ok(startsPerDay.size >= 8, `${story.title}: chronology should use many distinct dates`);
  }
});

test("every chronology item has public-domain illustrative media", () => {
  assert.equal(sample.items.filter((item) => item.media?.length).length, sample.items.length);
  for (const item of sample.items) {
    assert.ok(item.media.length >= 1, item.id);
    for (const media of item.media) {
      assert.match(
        media.src,
        /^https:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\//,
        item.id,
      );
      assert.match(
        media.caption || "",
        /Public-domain story illustration via Wikimedia Commons/i,
        item.id,
      );
    }
  }
});

test("chronology items remain edge context and never become graph nodes", () => {
  const itemIds = new Set(sample.items.map((item) => item.id));
  const entityIds = new Set(sample.entities.map((entity) => entity.id));
  const storyIds = new Set(sample.stories.map((story) => story.id));

  assert.deepEqual(graph.validateGraphInput(sample), []);

  for (const relationship of sample.relationships) {
    assert.ok(
      entityIds.has(relationship.subjectId),
      `${relationship.id}: subject must be an entity node`,
    );
    assert.ok(
      entityIds.has(relationship.objectId),
      `${relationship.id}: object must be an entity node`,
    );
    assert.notEqual(
      relationship.subjectId,
      relationship.objectId,
      `${relationship.id}: self-loop edges are forbidden`,
    );
    assert.equal(
      itemIds.has(relationship.subjectId),
      false,
      `${relationship.id}: event cannot be a subject node`,
    );
    assert.equal(
      itemIds.has(relationship.objectId),
      false,
      `${relationship.id}: event cannot be an object node`,
    );
    assert.equal(
      storyIds.has(relationship.subjectId),
      false,
      `${relationship.id}: story cannot be a subject node`,
    );
    assert.equal(
      storyIds.has(relationship.objectId),
      false,
      `${relationship.id}: story cannot be an object node`,
    );
    assert.equal(
      graph.validateActionPredicate(relationship.predicate).valid,
      true,
      `${relationship.id}: specific action predicate`,
    );
  }

  for (const item of sample.items) {
    const edges = sample.relationships.filter((relationship) =>
      (relationship.itemIds || []).includes(item.id),
    );
    assert.ok(edges.length >= 1, `${item.id}: expected at least one semantic action edge`);

    const itemStart = temporal.sortKey(item.start);
    const itemEnd = temporal.sortKey(item.end || item.start);
    const timedEdges = edges.filter((relationship) => relationship.time?.start?.value);
    assert.ok(
      timedEdges.some((edge) => {
        const edgeStart = temporal.sortKey(edge.time.start.value);
        const edgeEnd = temporal.sortKey(edge.time.end?.value || edge.time.start.value);
        return edgeEnd >= itemStart && edgeStart <= itemEnd;
      }),
      `${item.id}: expected at least one contemporaneous action edge; additional itemIds may provide causal/background context`,
    );
  }

  const evidenceById = new Map(sample.evidence.map((record) => [record.id, record]));
  const relationshipById = new Map(
    sample.relationships.map((relationship) => [relationship.id, relationship]),
  );
  for (const item of sample.items) {
    const contextualEdges = sample.relationships.filter((relationship) =>
      (relationship.itemIds || []).includes(item.id),
    );
    for (const change of item.relationChanges || []) {
      const relationship = relationshipById.get(change.relationshipId);
      if (relationship && !contextualEdges.includes(relationship))
        contextualEdges.push(relationship);
    }
    const contextualEntityIds = new Set(
      contextualEdges.flatMap((relationship) => [relationship.subjectId, relationship.objectId]),
    );
    for (const mention of graph.namedEntityMentions(item, sample.entities, evidenceById)) {
      assert.ok(
        mention.entityIds.some((entityId) => contextualEntityIds.has(entityId)),
        `${item.id}: named entity ${mention.label} must participate in an action edge linked to the event`,
      );
    }
  }

  const projected = graph.toTemporalGraph(sample);
  assert.equal(projected.nodes.length, sample.entities.length);
  assert.ok(projected.nodes.every((node) => entityIds.has(node.id)));
});

test("places are reusable spatial records and never graph nodes", () => {
  const placeIds = new Set(sample.places.map((place) => place.id));
  const entityIds = new Set(sample.entities.map((entity) => entity.id));
  assert.ok(sample.places.length >= 45);
  assert.ok(
    sample.entities.every((entity) => entity.type !== "place" && entity.type !== "location"),
  );

  for (const place of sample.places) {
    assert.equal(entityIds.has(place.id), false, `${place.id}: place ID must not be a graph node`);
    assert.ok(place.geometry, `${place.id}: geometry`);
    assert.ok(presentation.ICON_NAMES.includes(place.icon), `${place.id}: icon`);
    assert.ok(spatial.PLACE_MARKER_SHAPES.includes(place.markerShape), `${place.id}: shape`);
  }
  assert.ok(
    sample.places.some((place) => Number.isFinite(place.radiusMeters) && place.radiusMeters > 0),
    "radius example",
  );
  assert.ok(
    sample.places.some((place) => ["Polygon", "MultiPolygon"].includes(place.geometry?.type)),
    "area example",
  );

  for (const item of sample.items) {
    assert.equal("location" in item, false, `${item.id}: no duplicated item location`);
    const edges = sample.relationships.filter((edge) => (edge.itemIds || []).includes(item.id));
    assert.ok(
      edges.some((edge) => placeIds.has(edge.placeId)),
      `${item.id}: edge references canonical place`,
    );
  }
});

test("anthology chronology avoids cross-story day bunching", () => {
  const storiesPerDay = new Map();
  for (const item of sample.items.filter((candidate) => candidate.start.includes("T"))) {
    const day = item.start.slice(0, 10);
    const storyId = item.extensions?.narrative?.storyId;
    if (!storiesPerDay.has(day)) storiesPerDay.set(day, new Set());
    storiesPerDay.get(day).add(storyId);
  }
  assert.ok(
    [...storiesPerDay.values()].every((storyIds) => storyIds.size === 1),
    "a synthetic calendar day should belong to only one story presentation band",
  );
});

test("story membership stays narrative metadata rather than generic graph topology", () => {
  const storyIds = new Set(sample.stories.map((story) => story.id));
  for (const story of sample.stories) {
    assert.ok(story.itemIds.length > 0, `${story.id}: narrative membership retained`);
    for (const itemId of story.itemIds) {
      assert.ok(
        sample.items.some((item) => item.id === itemId),
        `${story.id}: known chronology item ${itemId}`,
      );
    }
  }
  assert.ok(
    sample.relationships.every(
      (relationship) =>
        !storyIds.has(relationship.subjectId) && !storyIds.has(relationship.objectId),
    ),
  );
});

test("every story scene carries multiple public-domain illustrations", () => {
  for (const item of sample.items) {
    assert.ok(item.media?.length >= 2, `${item.id}: at least two images`);
    const unique = new Set(item.media.map((media) => media.src));
    assert.equal(unique.size, item.media.length, `${item.id}: duplicate media source`);
  }
});

test("movement-heavy events keep movement in the action label and place in edge context", () => {
  const routedIds = new Set([
    "pigs-leave-home",
    "pigs-first-flees",
    "pigs-two-flee",
    "snow-forest-flight",
    "snow-disguises",
    "cinderella-first-return",
    "cinderella-midnight-flight",
    "cinderella-search",
  ]);
  const placeIds = new Set(sample.places.map((place) => place.id));
  for (const id of routedIds) {
    const edges = sample.relationships.filter((edge) => (edge.itemIds || []).includes(id));
    assert.ok(edges.length >= 1, id);
    assert.ok(
      edges.some((edge) => placeIds.has(edge.placeId)),
      `${id}: canonical place reference`,
    );
    assert.ok(
      edges.every(
        (edge) => !/(At|Near|During|Via|Along|Toward|From|Into|Onto|In)$/.test(edge.predicate),
      ),
      `${id}: no spatial suffix in predicate`,
    );
  }
});
