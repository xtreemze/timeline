import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";
import { iconPathData } from "../site/event-presentation.ts";
import {
  CORE_SEMANTIC_ICONS,
  defaultSemanticIconForEntityType,
  LEGACY_STORY_ICONS,
  normalizeSemanticIconName,
  SEMANTIC_ICON_NAMES,
  semanticIconLabel,
} from "../src/presentation/semantic-icons.ts";

const NEW_CORE = [
  "organization",
  "authority",
  "newspaper",
  "court",
  "statement",
  "detention",
  "flight",
  "train",
  "ship",
  "money",
  "message",
  "call",
  "protection",
  "vehicle",
  "clock",
  "question",
  "flag",
];

test("the vocabulary is split into one general core and a retained story set, with no overlap", () => {
  assert.equal(
    new Set([...CORE_SEMANTIC_ICONS, ...LEGACY_STORY_ICONS]).size,
    SEMANTIC_ICON_NAMES.length,
  );
  assert.equal(CORE_SEMANTIC_ICONS.length + LEGACY_STORY_ICONS.length, SEMANTIC_ICON_NAMES.length);
  for (const name of [
    ...NEW_CORE,
    "person",
    "group",
    "place",
    "evidence",
    "danger",
    "coffin",
    "decision",
    "road",
  ]) {
    assert.ok(CORE_SEMANTIC_ICONS.includes(name), `${name} is core`);
  }
  for (const name of ["pig", "wolf", "beanstalk", "slipper", "magic", "crown"]) {
    assert.ok(LEGACY_STORY_ICONS.includes(name), `${name} is in the story set`);
  }
});

test("every new core icon is a registered outline glyph with a label", () => {
  for (const name of NEW_CORE) {
    assert.ok(SEMANTIC_ICON_NAMES.includes(name), `${name} registered`);
    const paths = iconPathData(name);
    assert.ok(paths.length > 0, `${name} has path data`);
    assert.notDeepEqual(paths, iconPathData("note"), `${name} has its own paths`);
    for (const path of paths)
      assert.match(path, /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/, `${name}: path data only`);
    assert.ok(semanticIconLabel(name).length > 0);
  }
});

test("case and everyday words resolve to core icons, so one set serves every file", () => {
  const expected = {
    government: "authority",
    police: "authority",
    ministry: "authority",
    tribunal: "court",
    judge: "court",
    killing: "coffin",
    death: "coffin",
    kidnapping: "detention",
    arrest: "detention",
    threat: "danger",
    fraud: "disguise",
    complaint: "statement",
    testimony: "statement",
    email: "message",
    letter: "message",
    phone: "call",
    car: "vehicle",
    airplane: "flight",
    railway: "train",
    ferry: "ship",
    payment: "money",
    asylum: "protection",
    deadline: "clock",
    hypothesis: "question",
    finding: "flag",
  };
  for (const [word, icon] of Object.entries(expected))
    assert.equal(normalizeSemanticIconName(word), icon, word);
});

test("organizations, authorities and courts have their own icons rather than the group glyph", () => {
  assert.equal(defaultSemanticIconForEntityType("organization"), "organization");
  assert.equal(defaultSemanticIconForEntityType("company"), "organization");
  assert.equal(defaultSemanticIconForEntityType("authority"), "authority");
  assert.equal(defaultSemanticIconForEntityType("court"), "court");
  assert.equal(defaultSemanticIconForEntityType("group"), "group");
  assert.equal(normalizeSemanticIconName("building"), "organization");
});

test("the icon standard names the core vocabulary and the retained story set", async () => {
  const text = await readFile(new URL("../docs/ICON-RULES.md", import.meta.url), "utf8");
  for (const heading of ["One vocabulary", "Core vocabulary", "Story set", "Naming"]) {
    assert.ok(text.includes(heading), `ICON-RULES.md covers "${heading}"`);
  }
  for (const name of NEW_CORE)
    assert.ok(text.includes(`\`${name}\``), `ICON-RULES.md lists ${name}`);
});

test("authoring pickers offer only the core vocabulary while the full registry still renders and imports", async () => {
  const { ENTITY_ICON_PROPERTY_SUGGESTIONS } = await import("../site/occurrence-composer-model.ts");
  const { TimelinePresentation } = await import("../site/event-presentation.ts");
  const { AUTHORING_ICON_NAMES, ICON_NAMES } = TimelinePresentation;
  const offered = new Set(
    ENTITY_ICON_PROPERTY_SUGGESTIONS.map((entry) => entry.replace(/^icon: /, "")),
  );
  for (const legacy of LEGACY_STORY_ICONS) {
    assert.equal(offered.has(legacy), false, `${legacy} is not offered when composing`);
    assert.equal(
      AUTHORING_ICON_NAMES.includes(legacy),
      false,
      `${legacy} is not in the icon picker`,
    );
    assert.ok(ICON_NAMES.includes(legacy), `${legacy} still renders`);
    assert.ok(iconPathData(legacy).length > 0, `${legacy} still has a glyph`);
    assert.equal(normalizeSemanticIconName(legacy), legacy, `${legacy} still imports`);
  }
  assert.deepEqual([...offered].sort(), [...CORE_SEMANTIC_ICONS].sort());
  assert.deepEqual([...AUTHORING_ICON_NAMES].sort(), [...CORE_SEMANTIC_ICONS].sort());
});

test("newspaper identifies a medium without changing generic article or evidence icons", () => {
  assert.equal(normalizeSemanticIconName("newsprint"), "newspaper");
  assert.equal(normalizeSemanticIconName("article"), "evidence");
  assert.equal(normalizeSemanticIconName("media"), "media");
  for (const neighbor of ["note", "evidence", "statement", "media", "message"])
    assert.notDeepEqual(iconPathData("newspaper"), iconPathData(neighbor));
});
