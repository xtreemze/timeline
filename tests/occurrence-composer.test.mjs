import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

import {
  formatTimelineCenter,
  spatialAccuracyForWorldZoom,
  temporalPrecisionForViewportSpan,
  timelineContextFromViewport,
  worldContextFromCamera,
} from "../site/occurrence-composer-context.ts";
import {
  acceptComposerSuggestion,
  advanceComposerMultiOption,
  composerCompletionSuffix,
  composerCursorSection,
  composerEditableSections,
  formatOccurrenceComposition,
  occurrenceComposerSuggestions,
  parseOccurrenceSentence,
  replaceComposerTail,
  toggleComposerMultiOption,
} from "../site/occurrence-composer-model.ts";

test("occurrence sentence maps grammar into canonical authoring slots", () => {
  const parsed = parseOccurrenceSentence(
    "Alice(type: person, icon: user) meets Bob at Stockholm on 2026-09-26T14:00Z [category: observation, tags: friend|work]",
  );

  assert.equal(parsed.stage, "complete");
  assert.equal(parsed.subject?.name, "Alice");
  assert.equal(parsed.subject?.properties.type, "person");
  assert.equal(parsed.subject?.properties.icon, "user");
  assert.equal(parsed.predicate, "meets");
  assert.equal(parsed.object?.name, "Bob");
  assert.equal(parsed.place?.name, "Stockholm");
  assert.deepEqual(parsed.time, {
    kind: "instant",
    start: "2026-09-26T14:00Z",
  });
  assert.equal(parsed.options.category, "observation");
  assert.deepEqual(parsed.options.tags, ["friend", "work"]);
  assert.deepEqual(parsed.diagnostics, []);
});

test("occurrence options preserve multiple categories and tags with a primary compatibility category", () => {
  const sentence = formatOccurrenceComposition({
    subjectId: "alice",
    predicate: "meets",
    objectId: "bob",
    categories: ["Observation", "Conflict"],
    tags: ["work", "urgent"],
  });
  assert.equal(sentence, "@alice meets @bob [categories: Observation|Conflict, tags: work|urgent]");

  const parsed = parseOccurrenceSentence(sentence);
  assert.deepEqual(parsed.options.categories, ["Observation", "Conflict"]);
  assert.equal(parsed.options.category, "Observation");
  assert.deepEqual(parsed.options.tags, ["work", "urgent"]);

  assert.deepEqual(
    composerEditableSections(sentence)
      .filter((section) => section.kind === "category")
      .map((section) => [section.index, sentence.slice(section.start, section.end)]),
    [
      [0, "Observation"],
      [1, "Conflict"],
    ],
  );
});

test("category and tag suggestion lists expose selected values for keyboard multi-select", () => {
  const categories = [
    { id: "observation", name: "Observation" },
    { id: "conflict", name: "Conflict" },
    { id: "decision", name: "Decision" },
  ];
  const tags = ["work", "urgent", "travel"];

  const categorySentence = "@alice meets @bob [categories: Observation|Conflict]";
  const categorySuggestions = occurrenceComposerSuggestions(categorySentence, {
    entities: [],
    places: [],
    categories,
    tags,
    cursorOffset: categorySentence.indexOf("Conflict") + "Conflict".length,
  }).filter((suggestion) => suggestion.kind === "category");
  assert.equal(
    categorySuggestions.find((suggestion) => suggestion.label === "Observation")?.selected,
    true,
  );
  assert.equal(
    categorySuggestions.find((suggestion) => suggestion.label === "Conflict")?.selected,
    true,
  );
  assert.equal(
    categorySuggestions.find((suggestion) => suggestion.label === "Decision")?.selected,
    false,
  );

  const tagSentence = "@alice meets @bob [categories: Observation|Conflict, tags: work|urgent]";
  const tagSuggestions = occurrenceComposerSuggestions(tagSentence, {
    entities: [],
    places: [],
    categories,
    tags,
    cursorOffset: tagSentence.indexOf("urgent") + "urgent".length,
  }).filter((suggestion) => suggestion.kind === "tag");
  assert.equal(tagSuggestions.find((suggestion) => suggestion.label === "work")?.selected, true);
  assert.equal(tagSuggestions.find((suggestion) => suggestion.label === "urgent")?.selected, true);
  assert.equal(tagSuggestions.find((suggestion) => suggestion.label === "travel")?.selected, false);
});

test("multi-select completes an unfinished tag without losing accepted categories or tags", () => {
  const input = '@alice meets @bob [category: "Research, Analysis", tags: work|fri';
  const options = {
    entities: [],
    places: [],
    categories: [{ id: "research", name: "Research, Analysis" }],
    tags: ["work", "friend", "urgent"],
  };
  const suggestion = occurrenceComposerSuggestions(input, options).find(
    (candidate) => candidate.kind === "tag" && candidate.label === "friend",
  );
  assert.ok(suggestion?.replaceRange, "partial tag is a replacement, not an accepted value");
  const toggled = toggleComposerMultiOption(
    input,
    "tag",
    suggestion.label,
    suggestion.replaceRange,
  );
  assert.equal(
    toggled.value,
    '@alice meets @bob [category: "Research, Analysis", tags: work|friend]',
  );
  assert.equal(toggled.cursorOffset, toggled.value.length - 1);
  assert.deepEqual(parseOccurrenceSentence(toggled.value).options.tags, ["work", "friend"]);
});

test("advancing an unfinished option block retains quoted values and earlier selections", () => {
  const input = '@alice meets @bob [categories: "Research, Analysis"|Conflict';
  const advanced = advanceComposerMultiOption(input, "category");
  assert.equal(
    advanced.value,
    '@alice meets @bob [categories: "Research, Analysis"|Conflict, tags: ]',
  );
  assert.equal(advanced.cursorOffset, advanced.value.length - 1);
});

test("multi-select suggests quoted tags with internal delimiters without treating them as grammar", () => {
  const input = '@alice meets @bob [category: Observation, tags: "red,blue"|ur';
  const options = {
    entities: [],
    places: [],
    categories: [],
    tags: ["red,blue", "urgent", "work"],
  };
  const suggestions = occurrenceComposerSuggestions(input, options);
  assert.equal(suggestions.find((candidate) => candidate.label === "red,blue")?.selected, true);
  const urgent = suggestions.find((candidate) => candidate.label === "urgent");
  assert.ok(urgent?.replaceRange);
  const toggled = toggleComposerMultiOption(input, "tag", urgent.label, urgent.replaceRange);
  assert.deepEqual(parseOccurrenceSentence(toggled.value).options.tags, ["red,blue", "urgent"]);
  assert.equal(parseOccurrenceSentence(toggled.value).options.category, "Observation");
});

test("quoted grammar words remain entity and place text instead of structural clauses", () => {
  const noContext = parseOccurrenceSentence('Alice reads "Meeting at Dawn"');
  assert.equal(noContext.stage, "complete");
  assert.equal(noContext.object?.name, "Meeting at Dawn");
  assert.equal(noContext.place, null);
  assert.equal(noContext.time, null);

  const parsed = parseOccurrenceSentence(
    '"Alice at Home" studies "War on Drugs" at "Museum on Main" on 2026-09-28',
  );
  assert.equal(parsed.stage, "complete");
  assert.equal(parsed.subject?.name, "Alice at Home");
  assert.equal(parsed.object?.name, "War on Drugs");
  assert.equal(parsed.place?.name, "Museum on Main");
  assert.deepEqual(parsed.time, { kind: "instant", start: "2026-09-28" });
});

test("quoted clause markers and brackets preserve literal text and editable spans", () => {
  const sentence =
    'Alice(note: "A, B)") reads "Status on Today" at "Office at West" [tags: "a[b]c"]';
  const parsed = parseOccurrenceSentence(sentence);
  assert.equal(parsed.stage, "complete");
  assert.equal(parsed.subject?.properties.note, "A, B)");
  assert.equal(parsed.object?.name, "Status on Today");
  assert.equal(parsed.place?.name, "Office at West");
  assert.equal(parsed.time, null);
  assert.deepEqual(parsed.options.tags, ["a[b]c"]);
  const sections = composerEditableSections(sentence);
  assert.equal(sections.find((section) => section.kind === "object")?.text, "Status on Today");
  assert.equal(sections.find((section) => section.kind === "place")?.text, "Office at West");
  assert.equal(sections.find((section) => section.kind === "tag")?.text, "a[b]c");
});

test("quoted option delimiters and tags round-trip without semantic loss", () => {
  const sentence = formatOccurrenceComposition({
    subjectId: "alice",
    predicate: "reports",
    objectId: "case-file",
    category: "Research, Analysis",
    tags: ["ops|critical", "red,blue", "plain"],
  });
  assert.equal(
    sentence,
    '@alice reports @case-file [category: "Research, Analysis", tags: "ops|critical"|"red,blue"|plain]',
  );

  const parsed = parseOccurrenceSentence(sentence);
  assert.equal(parsed.stage, "complete");
  assert.equal(parsed.options.category, "Research, Analysis");
  assert.deepEqual(parsed.options.tags, ["ops|critical", "red,blue", "plain"]);

  const sections = composerEditableSections(sentence);
  assert.equal(
    sentence.slice(
      sections.find((section) => section.kind === "category")?.start ?? 0,
      sections.find((section) => section.kind === "category")?.end ?? 0,
    ),
    '"Research, Analysis"',
  );
  assert.deepEqual(
    sections.filter((section) => section.kind === "tag").map((section) => section.text),
    ["ops|critical", "red,blue", "plain"],
  );
});

test("quoted entity property delimiters do not terminate properties or trigger false modes", () => {
  const sentence = 'Alice(note: "A, B)", icon: person) meets Bob';
  const parsed = parseOccurrenceSentence(sentence);
  assert.equal(parsed.stage, "complete");
  assert.equal(parsed.subject?.properties.note, "A, B)");
  assert.equal(parsed.subject?.properties.icon, "person");

  const entitySentence = '"Research (Beta)" meets Bob';
  const suggestions = occurrenceComposerSuggestions(entitySentence, {
    entities: [{ id: "research-beta", name: "Research (Beta)", type: "group" }],
    places: [],
    categories: [],
    cursorOffset: entitySentence.indexOf("Beta"),
  });
  assert.equal(
    suggestions.some((suggestion) => suggestion.kind === "property"),
    false,
  );
  assert.equal(suggestions[0]?.kind, "entity");

  const nextProperty = occurrenceComposerSuggestions("Alice(icon: person, ty", {
    entities: [],
    places: [],
    categories: [],
    cursorOffset: "Alice(icon: person, ty".length,
  });
  assert.ok(nextProperty.some((suggestion) => suggestion.label === "type: person"));
  assert.equal(
    nextProperty.some((suggestion) => suggestion.detail === "semantic icon"),
    false,
  );
});

test("quoted commas are preserved when accepting later property and option suggestions", () => {
  assert.equal(
    replaceComposerTail('Alice(note: "A, B", ic', "icon: person", "complete"),
    'Alice(note: "A, B", icon: person',
  );
  assert.equal(
    replaceComposerTail(
      'Alice meets Bob [category: "Research, Analysis", ta',
      "tags: plain",
      "complete",
    ),
    'Alice meets Bob [category: "Research, Analysis", tags: plain',
  );
});

test("selection-only composition preserves every previously accepted grammar component", () => {
  const options = {
    entities: [
      { id: "stick-house", name: "Stick House", type: "place-like object", icon: "object" },
      { id: "wolf", name: "Big Bad Wolf", type: "person", icon: "person" },
    ],
    places: [{ id: "forest-clearing", name: "Forest Clearing", icon: "forest" }],
    categories: [{ id: "encounter", name: "Encounter" }],
    tags: ["story", "danger"],
    predicates: ["calls"],
    timelineDefault: "2026-09-28",
  };

  let value = "";
  let cursorOffset = 0;
  const accept = (predicate) => {
    const suggestions = occurrenceComposerSuggestions(value, {
      ...options,
      cursorOffset,
    });
    const suggestion = suggestions.find(predicate);
    assert.ok(suggestion, `missing suggestion after: ${value}`);
    const accepted = acceptComposerSuggestion(
      value,
      suggestion,
      parseOccurrenceSentence(value).stage,
    );
    value = accepted.value;
    cursorOffset = accepted.cursorOffset;
    return value;
  };

  assert.equal(
    accept((suggestion) => suggestion.kind === "entity" && suggestion.label === "Stick House"),
    '"Stick House" ',
  );
  assert.equal(
    accept((suggestion) => suggestion.kind === "predicate" && suggestion.insertText === "calls"),
    '"Stick House" calls ',
  );
  assert.equal(
    accept((suggestion) => suggestion.kind === "entity" && suggestion.label === "Big Bad Wolf"),
    '"Stick House" calls "Big Bad Wolf" ',
  );
  assert.equal(
    accept((suggestion) => suggestion.kind === "place" && suggestion.label === "Forest Clearing"),
    '"Stick House" calls "Big Bad Wolf" at "Forest Clearing" ',
  );
  assert.equal(
    accept((suggestion) => suggestion.kind === "time" && suggestion.insertText === "on 2026-09-28"),
    '"Stick House" calls "Big Bad Wolf" at "Forest Clearing" on 2026-09-28 ',
  );
  assert.equal(
    accept((suggestion) => suggestion.kind === "category" && suggestion.label === "Encounter"),
    '"Stick House" calls "Big Bad Wolf" at "Forest Clearing" on 2026-09-28 [category: Encounter] ',
  );

  const parsed = parseOccurrenceSentence(value);
  assert.equal(parsed.subject?.name, "Stick House");
  assert.equal(parsed.predicate, "calls");
  assert.equal(parsed.object?.name, "Big Bad Wolf");
  assert.equal(parsed.place?.name, "Forest Clearing");
  assert.equal(parsed.time?.start, "2026-09-28");
  assert.equal(parsed.options.category, "Encounter");
});

test("accepting a missing predicate or object appends without reconstructing quoted or canonical prefixes", () => {
  const predicate = {
    kind: "predicate",
    label: "calls",
    detail: "action",
    insertText: "calls",
  };
  const entity = {
    kind: "entity",
    label: "Big Bad Wolf",
    detail: "person",
    insertText: '"Big Bad Wolf"',
  };

  const afterPredicate = acceptComposerSuggestion(
    '"Stick House" ',
    predicate,
    parseOccurrenceSentence('"Stick House" ').stage,
  );
  assert.equal(afterPredicate.value, '"Stick House" calls ');

  const afterObject = acceptComposerSuggestion(
    "@stick-house calls ",
    entity,
    parseOccurrenceSentence("@stick-house calls ").stage,
  );
  assert.equal(afterObject.value, '@stick-house calls "Big Bad Wolf" ');
});

test("cursor-local replacement changes only the selected component and preserves later components", () => {
  const original = '"Stick House" calls "Big Bad Wolf" at "Forest Clearing" on 2026-09-28';
  const cursorOffset = original.indexOf("calls") + 2;
  const suggestion = occurrenceComposerSuggestions(original, {
    entities: [],
    places: [],
    categories: [],
    predicates: ["visits"],
    cursorOffset,
  }).find((candidate) => candidate.kind === "predicate" && candidate.insertText === "visits");
  assert.ok(suggestion);
  const accepted = acceptComposerSuggestion(
    original,
    suggestion,
    parseOccurrenceSentence(original).stage,
  );
  assert.equal(
    accepted.value,
    '"Stick House" visits "Big Bad Wolf" at "Forest Clearing" on 2026-09-28',
  );
});

test("accepted terminal action advances from predicate to object suggestions", () => {
  const input = "Alice receives";
  const predicateSuggestions = occurrenceComposerSuggestions(input, {
    entities: [{ id: "bob", name: "Bob", type: "person" }],
    places: [],
    categories: [],
    cursorOffset: input.length,
  });
  const receives = predicateSuggestions.find(
    (suggestion) => suggestion.kind === "predicate" && suggestion.insertText === "receives",
  );
  assert.ok(receives);

  const accepted = acceptComposerSuggestion(input, receives, parseOccurrenceSentence(input).stage);

  assert.equal(accepted.value, "Alice receives ");
  assert.equal(accepted.cursorOffset, accepted.value.length);
  assert.equal(parseOccurrenceSentence(accepted.value).stage, "object");
  assert.equal(composerCursorSection(accepted.value, accepted.cursorOffset).kind, "tail");

  const objectSuggestions = occurrenceComposerSuggestions(accepted.value, {
    entities: [{ id: "bob", name: "Bob", type: "person" }],
    places: [],
    categories: [],
    cursorOffset: accepted.cursorOffset,
  });
  assert.equal(objectSuggestions[0]?.kind, "entity");
  assert.equal(objectSuggestions[0]?.label, "Bob");
});

test("accepted partial action and multi-word object advance exactly one grammar slot", () => {
  const actionInput = "Alice rece";
  const action = occurrenceComposerSuggestions(actionInput, {
    entities: [],
    places: [],
    categories: [],
    cursorOffset: actionInput.length,
  }).find((suggestion) => suggestion.insertText === "receives");
  assert.ok(action);

  const acceptedAction = acceptComposerSuggestion(
    actionInput,
    action,
    parseOccurrenceSentence(actionInput).stage,
  );
  assert.equal(acceptedAction.value, "Alice receives ");
  assert.equal(parseOccurrenceSentence(acceptedAction.value).stage, "object");

  const objectInput = `${acceptedAction.value}Big B`;
  const object = occurrenceComposerSuggestions(objectInput, {
    entities: [{ id: "big-bad-wolf", name: "Big Bad Wolf", type: "person" }],
    places: [],
    categories: [],
    cursorOffset: objectInput.length,
  })[0];
  assert.equal(object?.kind, "entity");

  const acceptedObject = acceptComposerSuggestion(
    objectInput,
    object,
    parseOccurrenceSentence(objectInput).stage,
  );
  assert.equal(acceptedObject.value, 'Alice receives "Big Bad Wolf" ');
  assert.equal(parseOccurrenceSentence(acceptedObject.value).stage, "complete");
});

test("partial multi-word object completion replaces only the fragment and preserves canonical identity", () => {
  const input = "@alice receives Big B";
  const suggestions = occurrenceComposerSuggestions(input, {
    entities: [
      { id: "wolf-a", name: "Big Bad Wolf", type: "person" },
      { id: "wolf-b", name: "Big Bad Wolf", type: "person" },
    ],
    places: [],
    categories: [],
    cursorOffset: input.length,
  });
  const suggestion = suggestions.find((candidate) => candidate.insertText === "@wolf-b");
  assert.ok(suggestion);
  assert.deepEqual(suggestion.replaceRange, { start: input.indexOf("Big"), end: input.length });
  const accepted = acceptComposerSuggestion(
    input,
    suggestion,
    parseOccurrenceSentence(input).stage,
  );
  assert.equal(accepted.value, "@alice receives @wolf-b ");
  assert.equal(accepted.cursorOffset, accepted.value.length);
  assert.equal(parseOccurrenceSentence(accepted.value).object?.name, "@wolf-b");
});

test("accepted place and time suggestions advance out of their cursor-local sections", () => {
  const placeInput = 'Alice meets Bob at "Deep Forst"';
  const placeSuggestion = occurrenceComposerSuggestions(placeInput, {
    entities: [],
    places: [{ id: "deep-forest", name: "Deep Forest", icon: "forest" }],
    categories: [],
    cursorOffset: placeInput.length,
  })[0];
  assert.equal(placeSuggestion?.kind, "place");

  const acceptedPlace = acceptComposerSuggestion(
    placeInput,
    placeSuggestion,
    parseOccurrenceSentence(placeInput).stage,
  );
  assert.equal(acceptedPlace.value, 'Alice meets Bob at "Deep Forest" ');
  assert.equal(composerCursorSection(acceptedPlace.value, acceptedPlace.cursorOffset).kind, "tail");

  const timeInput = "Alice meets Bob on 2026-09-27";
  const timeSuggestion = occurrenceComposerSuggestions(timeInput, {
    entities: [],
    places: [],
    categories: [],
    timelineDefault: "2026-09-28",
    cursorOffset: timeInput.length,
  })[0];
  assert.equal(timeSuggestion?.kind, "time");

  const acceptedTime = acceptComposerSuggestion(
    timeInput,
    timeSuggestion,
    parseOccurrenceSentence(timeInput).stage,
  );
  assert.equal(acceptedTime.value, "Alice meets Bob on 2026-09-28 ");
  assert.equal(composerCursorSection(acceptedTime.value, acceptedTime.cursorOffset).kind, "tail");
});

test("editing an existing action replaces in place without inserting another separator", () => {
  const input = "Alice meets Bob";
  const cursorOffset = input.indexOf("meets") + 2;
  const calls = occurrenceComposerSuggestions(input, {
    entities: [],
    places: [],
    categories: [],
    cursorOffset,
  }).find((suggestion) => suggestion.insertText === "calls");
  assert.ok(calls);

  const accepted = acceptComposerSuggestion(input, calls, parseOccurrenceSentence(input).stage);
  assert.equal(accepted.value, "Alice calls Bob");
  assert.equal(parseOccurrenceSentence(accepted.value).stage, "complete");
});

test("quoted endpoint names and ranges remain deterministic", () => {
  const parsed = parseOccurrenceSentence(
    '"Alice Smith" sends "Case File" at "Central Station" from 2026-09-26T14:00Z to 2026-09-26T14:30Z',
  );

  assert.equal(parsed.subject?.name, "Alice Smith");
  assert.equal(parsed.predicate, "sends");
  assert.equal(parsed.object?.name, "Case File");
  assert.equal(parsed.place?.name, "Central Station");
  assert.deepEqual(parsed.time, {
    kind: "range",
    start: "2026-09-26T14:00Z",
    end: "2026-09-26T14:30Z",
  });
});

test("composer identifies the grammatical section under the caret", () => {
  const sentence = 'Alice meets "The Wolf" at "Deep Forest" on 2026-09-28 [category: Conflict]';

  assert.equal(composerCursorSection(sentence, sentence.indexOf("Alice") + 2).kind, "subject");
  assert.equal(composerCursorSection(sentence, sentence.indexOf("meets") + 2).kind, "predicate");
  assert.equal(composerCursorSection(sentence, sentence.indexOf("The Wolf") + 3).kind, "object");
  assert.equal(composerCursorSection(sentence, sentence.indexOf("Deep Forest") + 3).kind, "place");
  assert.equal(composerCursorSection(sentence, sentence.indexOf("2026-09-28") + 2).kind, "time");
  assert.equal(composerCursorSection(sentence, sentence.indexOf("[category") + 2).kind, "options");
});

test("caret after an open terminal option list remains in options for keyboard multi-select", () => {
  for (const sentence of [
    "@alice meets @bob [categories: ]",
    "@alice meets @bob [categories: Observation|]",
    "@alice meets @bob [categories: Observation, tags: ]",
  ]) {
    assert.equal(composerCursorSection(sentence, sentence.length).kind, "options", sentence);
  }

  for (const sentence of [
    "@alice meets @bob [categories: Observation]",
    "@alice meets @bob [categories: Observation|Conflict, tags: work|urgent]",
  ]) {
    assert.equal(composerCursorSection(sentence, sentence.length).kind, "tail", sentence);
  }

  const sentence = "@alice meets @bob [categories: ]";
  const suggestions = occurrenceComposerSuggestions(sentence, {
    entities: [],
    places: [],
    categories: [
      { id: "observation", name: "Observation" },
      { id: "conflict", name: "Conflict" },
    ],
    tags: ["work", "urgent"],
    cursorOffset: sentence.length,
  });

  assert.deepEqual(
    suggestions.map((suggestion) => [suggestion.kind, suggestion.label, suggestion.multiSelect]),
    [
      ["category", "Observation", true],
      ["category", "Conflict", true],
    ],
  );
});

test("completed option values keep remaining multi-select choices available", () => {
  const categories = [
    { id: "observation", name: "Observation" },
    { id: "conflict", name: "Conflict" },
  ];
  const categoryValue = "@alice meets @bob [category: Observation]";
  assert.deepEqual(
    occurrenceComposerSuggestions(categoryValue, {
      entities: [],
      places: [],
      categories,
      cursorOffset: categoryValue.length - 1,
    }).map((suggestion) => [suggestion.label, suggestion.selected]),
    [
      ["Observation", true],
      ["Conflict", false],
    ],
  );

  const tagValue = "@alice meets @bob [category: Observation, tags: work]";
  assert.deepEqual(
    occurrenceComposerSuggestions(tagValue, {
      entities: [],
      places: [],
      categories,
      tags: ["work", "urgent"],
      cursorOffset: tagValue.length - 1,
    }).map((suggestion) => [suggestion.label, suggestion.selected]),
    [
      ["work", true],
      ["urgent", false],
    ],
  );
});

test("composer stays on the current grammatical token until whitespace advances it", () => {
  const baseOptions = {
    entities: [
      { id: "alice", name: "Alice", type: "person", icon: "person" },
      { id: "bob", name: "Bob", type: "person", icon: "person" },
    ],
    places: [{ id: "deep-forest", name: "Deep Forest", icon: "forest" }],
    categories: [{ id: "observation", name: "Observation" }],
    timelineDefault: "2026-09-28T10:00:00Z",
  };

  const subject = occurrenceComposerSuggestions("A", {
    ...baseOptions,
    cursorOffset: 1,
  });
  assert.equal(subject[0]?.kind, "entity");
  assert.equal(subject[0]?.label, "Alice");

  const predicate = occurrenceComposerSuggestions("Alice m", {
    ...baseOptions,
    cursorOffset: "Alice m".length,
  });
  assert.equal(predicate[0]?.kind, "predicate");
  assert.equal(predicate[0]?.label, "meets");

  const object = occurrenceComposerSuggestions("Alice meets B", {
    ...baseOptions,
    cursorOffset: "Alice meets B".length,
  });
  assert.equal(object[0]?.kind, "entity");
  assert.equal(object[0]?.label, "Bob");

  const objectAdvanced = occurrenceComposerSuggestions("Alice meets Bob ", {
    ...baseOptions,
    cursorOffset: "Alice meets Bob ".length,
  });
  assert.equal(
    objectAdvanced.some((suggestion) => suggestion.detail?.startsWith("nearest object")),
    false,
  );
  assert.ok(objectAdvanced.some((suggestion) => suggestion.kind === "place"));

  const placeText = 'Alice meets Bob at "Deep Forest"';
  const place = occurrenceComposerSuggestions(placeText, {
    ...baseOptions,
    cursorOffset: placeText.length,
  });
  assert.equal(place[0]?.kind, "place");
  assert.equal(place[0]?.label, "Deep Forest");

  const placeAdvancedText = `${placeText} `;
  const placeAdvanced = occurrenceComposerSuggestions(placeAdvancedText, {
    ...baseOptions,
    cursorOffset: placeAdvancedText.length,
  });
  assert.equal(
    placeAdvanced.some((suggestion) => suggestion.detail === "nearest place"),
    false,
  );
  assert.ok(placeAdvanced.some((suggestion) => suggestion.kind === "time"));
});

test("single object character does not advance into occurrence context", () => {
  const input = "Alice meets B";
  assert.equal(composerCursorSection(input, input.length).kind, "object");

  const suggestions = occurrenceComposerSuggestions(input, {
    entities: [{ id: "bob", name: "Bob", type: "person", icon: "person" }],
    places: [{ id: "stockholm", name: "Stockholm", icon: "place" }],
    categories: [{ id: "observation", name: "Observation" }],
    timelineDefault: "2026-09-28T10:00:00Z",
    cursorOffset: input.length,
  });

  assert.equal(suggestions[0]?.kind, "entity");
  assert.equal(suggestions[0]?.label, "Bob");
  assert.equal(
    suggestions.some((suggestion) => suggestion.kind === "time"),
    false,
  );
});

test("caret-local entity suggestions rank nearest canonical matches and show their icons", () => {
  const sentence = "Alic meets Bob";
  const suggestions = occurrenceComposerSuggestions(sentence, {
    entities: [
      { id: "wolf", name: "The Wolf", type: "person", icon: "wolf" },
      { id: "alice", name: "Alice", type: "person", icon: "person" },
      { id: "alicia", name: "Alicia", type: "person", icon: "person" },
    ],
    places: [],
    categories: [],
    cursorOffset: 2,
  });

  assert.equal(suggestions[0]?.label, "Alice");
  assert.equal(suggestions[0]?.icon, "person");
  assert.deepEqual(suggestions[0]?.replaceRange, { start: 0, end: 4 });
});

test("entity suggestions use canonical IDs when a primary name collides with another alias", () => {
  const entities = [
    { id: "alice", name: "Alice", type: "person", icon: "person" },
    {
      id: "alicia",
      name: "Alicia",
      type: "person",
      icon: "person",
      alternateNames: ["Alice"],
    },
  ];

  const forward = occurrenceComposerSuggestions("", {
    entities,
    places: [],
    categories: [],
    cursorOffset: 0,
  }).find((suggestion) => suggestion.label === "Alice");
  assert.ok(forward);
  assert.equal(forward.insertText, "@alice");
  assert.match(forward.detail ?? "", /alice/);

  const sentence = "Alce meets Bob";
  const local = occurrenceComposerSuggestions(sentence, {
    entities,
    places: [],
    categories: [],
    cursorOffset: 2,
  }).find((suggestion) => suggestion.label === "Alice");
  assert.ok(local);
  assert.equal(local.insertText, "@alice");
  assert.deepEqual(local.replaceRange, { start: 0, end: 4 });
});

test("editing a known action offers project alternatives before generic actions", () => {
  const input = "@alice meets @bob at Stockholm on 2026-09-28";
  const options = {
    entities: [],
    places: [],
    categories: [],
    predicates: [{ name: "reunitesWith", icon: "relation", color: "#42658a" }],
    cursorOffset: input.indexOf("meets") + 2,
  };
  const suggestions = occurrenceComposerSuggestions(input, options);
  assert.equal(suggestions[0]?.insertText, "meets");
  const alternate = suggestions[1];
  assert.equal(alternate?.insertText, "reunitesWith");
  assert.equal(alternate?.color, "#42658a");
  assert.equal(
    acceptComposerSuggestion(input, alternate, parseOccurrenceSentence(input).stage).value,
    "@alice reunitesWith @bob at Stockholm on 2026-09-28",
  );
  const blank = occurrenceComposerSuggestions("@alice ", { ...options, cursorOffset: 7 });
  assert.equal(blank[0]?.insertText, "reunitesWith");
});

test("caret-local action suggestions rank typo-nearest actions and carry semantic glyphs", () => {
  const sentence = "Alice attaks Bob";
  const cursorOffset = sentence.indexOf("attaks") + 3;
  const suggestions = occurrenceComposerSuggestions(sentence, {
    entities: [],
    places: [],
    categories: [],
    cursorOffset,
  });

  assert.equal(suggestions[0]?.label, "attacks");
  assert.equal(suggestions[0]?.icon, "danger");
  assert.equal(suggestions[0]?.kind, "predicate");
});

test("caret-local action suggestions include project predicates and infer their glyph family", () => {
  const sentence = "Alice confrnts Bob";
  const cursorOffset = sentence.indexOf("confrnts") + 4;
  const suggestions = occurrenceComposerSuggestions(sentence, {
    entities: [],
    places: [],
    categories: [],
    predicates: ["confronts", "reunitesWith"],
    cursorOffset,
  });

  assert.equal(suggestions[0]?.label, "confronts");
  assert.equal(suggestions[0]?.icon, "danger");
});

test("caret-local place suggestions show canonical and inferred place iconography", () => {
  const sentence = 'Alice visits Bob at "Deep Forst" on 2026-09-28';
  const cursorOffset = sentence.indexOf("Deep Forst") + 4;
  const suggestions = occurrenceComposerSuggestions(sentence, {
    entities: [],
    places: [
      { id: "deep-forest", name: "Deep Forest", icon: "forest" },
      { id: "market-road", name: "Market Road", icon: "road" },
    ],
    categories: [],
    cursorOffset,
  });

  assert.equal(suggestions[0]?.label, "Deep Forest");
  assert.equal(suggestions[0]?.icon, "forest");
  assert.equal(suggestions[0]?.kind, "place");
});

test("new semantic entity and place text exposes an icon suggestion at the caret", () => {
  const entitySuggestions = occurrenceComposerSuggestions("Wolf meets Bob", {
    entities: [],
    places: [],
    categories: [],
    cursorOffset: 2,
  });
  assert.equal(entitySuggestions[0]?.icon, "wolf");
  assert.match(entitySuggestions[0]?.detail ?? "", /suggested wolf icon/);
  assert.match(entitySuggestions[0]?.insertText ?? "", /icon: wolf/);

  const placeSentence = 'Alice visits Bob at "Old Well"';
  const placeSuggestions = occurrenceComposerSuggestions(placeSentence, {
    entities: [],
    places: [],
    categories: [],
    cursorOffset: placeSentence.indexOf("Old Well") + 2,
  });
  assert.equal(placeSuggestions[0]?.icon, "well");
  assert.match(placeSuggestions[0]?.detail ?? "", /suggested well icon/);
});

test("complete sentence tail keeps contextual suggestions after an explicit separator", () => {
  const sentence = "Alice meets Bob ";
  const suggestions = occurrenceComposerSuggestions(sentence, {
    entities: [{ id: "bob", name: "Bob", type: "person", icon: "person" }],
    places: [{ id: "stockholm", name: "Stockholm", icon: "place" }],
    categories: [{ id: "observation", name: "Observation" }],
    timelineDefault: "2026-09-28T10:00:00Z",
    locationDefault: "World center",
    cursorOffset: sentence.length,
  });

  assert.ok(suggestions.some((suggestion) => suggestion.kind === "place"));
  assert.ok(suggestions.some((suggestion) => suggestion.kind === "time"));
  assert.equal(
    suggestions.some((suggestion) => suggestion.detail?.startsWith("nearest object")),
    false,
  );
});

test("caret over the time section suggests the live timeline center with iconography", () => {
  const sentence = "Alice meets Bob on 2026-09-27";
  const suggestions = occurrenceComposerSuggestions(sentence, {
    entities: [],
    places: [],
    categories: [],
    timelineDefault: "2026-09-28T10:00:00Z",
    cursorOffset: sentence.indexOf("2026-09-27") + 3,
  });

  assert.equal(suggestions[0]?.kind, "time");
  assert.equal(suggestions[0]?.icon, "milestone");
  assert.equal(suggestions[0]?.insertText, "on 2026-09-28T10:00:00Z");
  const applied = acceptComposerSuggestion(
    sentence,
    suggestions[0],
    parseOccurrenceSentence(sentence).stage,
  );
  assert.deepEqual(parseOccurrenceSentence(applied.value).time, {
    kind: "instant",
    start: "2026-09-28T10:00:00Z",
  });
});

test("composer exposes cursor-local entity properties before generic entity completion", () => {
  const suggestions = occurrenceComposerSuggestions("Alice(type: ", {
    entities: [],
    places: [],
    categories: [],
    timelineDefault: "2026-09-26T14:00:00Z",
    locationDefault: "59.3293, 18.0686",
  });

  assert.ok(suggestions.some((suggestion) => suggestion.insertText === "type: person"));
  assert.equal(
    replaceComposerTail("Alice(type: ", "type: person", "subject"),
    "Alice(type: person",
  );
});

test("composer suggests only supported semantic icon properties", async () => {
  const { TimelinePresentation } = await import("../site/event-presentation.ts");
  const suggestions = occurrenceComposerSuggestions("Alice(icon: ", {
    entities: [],
    places: [],
    categories: [],
  });
  const iconSuggestions = suggestions
    .filter((suggestion) => suggestion.insertText.startsWith("icon: "))
    .map((suggestion) => suggestion.insertText.slice("icon: ".length));

  assert.ok(iconSuggestions.length >= 6);
  for (const icon of iconSuggestions) {
    assert.ok(TimelinePresentation.ICON_NAMES.includes(icon), icon);
  }
  assert.equal(iconSuggestions.includes("user"), false);
  assert.equal(iconSuggestions.includes("building"), false);
  assert.equal(iconSuggestions.includes("document"), false);
  assert.ok(iconSuggestions.includes("person"));
  assert.ok(iconSuggestions.includes("group"));
  assert.ok(iconSuggestions.includes("evidence"));
  for (const placeIcon of [
    "forest",
    "road",
    "garden",
    "well",
    "room",
    "gate",
    "market",
    "castle",
  ]) {
    assert.ok(iconSuggestions.includes(placeIcon), `${placeIcon}: shared composer vocabulary`);
  }
});

test("entity completions carry their resolved semantic icon into the composer", () => {
  const suggestions = occurrenceComposerSuggestions("", {
    entities: [{ id: "wolf", name: "The Wolf", type: "person", icon: "wolf" }],
    places: [],
    categories: [],
  });

  assert.equal(suggestions[0]?.kind, "entity");
  assert.equal(suggestions[0]?.icon, "wolf");
});

test("composer renders semantic glyphs beside entity completions", async () => {
  const source = await readFile(
    new URL("../site/components/occurrence-composer.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /iconPathData\(suggestion\.icon\)/);
  assert.match(source, /class="option-icon"/);
});

test("cursor-local ambiguous matches still replace with canonical IDs", () => {
  const sentence = "Alice meets Bob";
  const suggestions = occurrenceComposerSuggestions(sentence, {
    entities: [
      { id: "alice-a", name: "Alice", type: "person", icon: "person" },
      { id: "alice-b", name: "Alice", type: "person", icon: "person" },
      { id: "bob", name: "Bob", type: "person", icon: "person" },
    ],
    places: [],
    categories: [],
    cursorOffset: 2,
  });

  assert.deepEqual(
    suggestions.slice(0, 2).map((suggestion) => suggestion.insertText),
    ["@alice-a", "@alice-b"],
  );
});

test("ambiguous entity names complete by canonical ID", () => {
  const suggestions = occurrenceComposerSuggestions("", {
    entities: [
      { id: "alice-a", name: "Alice", type: "person" },
      { id: "alice-b", name: "Alice", type: "person" },
    ],
    places: [],
    categories: [],
  });

  assert.deepEqual(
    suggestions.map((suggestion) => suggestion.insertText),
    ["@alice-a", "@alice-b"],
  );
});

test("composer reuses existing tags and categories as contextual suggestions", () => {
  const cases = [
    { input: "Alice meets Bob [tags: fri", kind: "tag", label: "friend", tags: ["friend"] },
    {
      input: "Alice meets Bob [tags: friend|wo",
      kind: "tag",
      label: "work",
      tags: ["friend", "work"],
    },
    { input: "Alice meets Bob [category: obs", kind: "category", label: "Observation", tags: [] },
  ];
  for (const { input, kind, label, tags } of cases) {
    const suggestions = occurrenceComposerSuggestions(input, {
      entities: [],
      places: [],
      categories: [{ id: "observation", name: "Observation" }],
      tags: ["friend", "family", "work"],
      predicates: [],
    });
    const suggestion = suggestions.find(
      (candidate) => candidate.kind === kind && candidate.label === label,
    );
    assert.ok(suggestion?.multiSelect && suggestion.replaceRange, input);
    assert.equal(suggestion.selected, false);
    const accepted = acceptComposerSuggestion(
      input,
      suggestion,
      parseOccurrenceSentence(input).stage,
    );
    const parsed = parseOccurrenceSentence(accepted.value);
    assert.equal(parsed.stage, "complete", accepted.value);
    assert.deepEqual(parsed.options.tags, tags);
    assert.deepEqual(parsed.options.categories, kind === "category" ? [label] : []);
  }
});

test("composer exposes shell-style ghost completion text without mutating the draft", () => {
  const suggestion = {
    kind: "predicate",
    label: "reports",
    detail: "action",
    insertText: "reports",
  };
  assert.equal(composerCompletionSuffix("Alice rep", suggestion), "orts");
  assert.equal(
    composerCompletionSuffix("Alice meets Big B", {
      kind: "entity",
      label: "Big Bad Wolf",
      detail: "person · @big-bad-wolf",
      insertText: "@big-bad-wolf",
    }),
    "ad Wolf",
  );
  assert.equal(
    composerCompletionSuffix("Alice meets Bob at Central Sta", {
      kind: "place",
      label: "Central Station",
      detail: "existing place · @central-station",
      insertText: "at @central-station",
    }),
    "tion",
  );
  assert.equal(composerCompletionSuffix("Alice xyz", suggestion), "");
});

test("completed grammar offers live World and timeline defaults without writing them into text", () => {
  const suggestions = occurrenceComposerSuggestions("Alice meets Bob", {
    entities: [],
    places: [{ id: "stockholm", name: "Stockholm" }],
    categories: [{ id: "observation", name: "Observation" }],
    timelineDefault: "2026-09-26T14:00:00Z",
    locationDefault: "59.3293, 18.0686",
  });

  assert.ok(
    suggestions.some(
      (suggestion) =>
        suggestion.kind === "place" &&
        suggestion.detail === "current World center" &&
        suggestion.insertText === "",
    ),
  );
  assert.ok(
    suggestions.some(
      (suggestion) =>
        suggestion.kind === "time" && suggestion.insertText === "on 2026-09-26T14:00:00Z",
    ),
  );
});

test("timeline viewport span derives a bounded authoring precision", () => {
  const day = 86_400_000;
  assert.equal(temporalPrecisionForViewportSpan(20 * 365.2425 * day), "year");
  assert.equal(temporalPrecisionForViewportSpan(365 * day), "month");
  assert.equal(temporalPrecisionForViewportSpan(30 * day), "day");
  assert.equal(temporalPrecisionForViewportSpan(24 * 60 * 60 * 1000), "hour");
  assert.equal(temporalPrecisionForViewportSpan(2 * 60 * 60 * 1000), "minute");
  assert.equal(temporalPrecisionForViewportSpan(10 * 60 * 1000), "second");
});

test("timeline context formats the viewport center without manufacturing millisecond precision", () => {
  const center = Date.UTC(2026, 8, 26, 14, 37, 42, 987);
  const broad = timelineContextFromViewport(center - 30 * 86_400_000, center + 30 * 86_400_000);
  const narrow = timelineContextFromViewport(center - 5 * 60_000, center + 5 * 60_000);

  assert.equal(broad?.precision, "day");
  assert.equal(broad?.value, "2026-09-26");
  assert.equal(narrow?.precision, "second");
  assert.equal(narrow?.value, "2026-09-26T14:37:42Z");
  assert.equal(formatTimelineCenter(center, "month"), "2026-09");
});

test("World zoom derives coarser accuracy when zoomed out", () => {
  const continent = spatialAccuracyForWorldZoom(3, 0);
  const street = spatialAccuracyForWorldZoom(17, 0);
  assert.ok(continent !== null && street !== null);
  assert.ok(continent > street);
  assert.ok(continent >= 100_000);
  assert.ok(street <= 100);
});

test("World authoring context labels coordinates at accuracy-appropriate precision", () => {
  const coarse = worldContextFromCamera({
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 4,
  });
  const fine = worldContextFromCamera({
    longitude: 18.0686,
    latitude: 59.3293,
    zoom: 18,
  });

  assert.ok(coarse && fine);
  assert.ok(coarse.accuracyMeters > fine.accuracyMeters);
  assert.match(coarse.label, /±/);
  assert.match(fine.label, /±/);
  assert.ok(fine.label.length > coarse.label.length);
});

test("Lit composer is a touch-safe ARIA combobox with inline semantic context", async () => {
  const source = await readFile(
    new URL("../site/components/occurrence-composer.ts", import.meta.url),
    "utf8",
  );

  assert.match(source, /class LuumOccurrenceComposerElement extends LitElement/);
  assert.match(source, /customElements\.define\("luum-occurrence-composer"/);
  assert.match(source, /role="combobox"/);
  assert.match(source, /role="listbox"/);
  assert.match(source, /min-block-size:\s*44px/);
  assert.match(source, /class="compact"/);
  assert.match(source, /class="ghost-suffix"[^>]*>\$\{ghostSuffix\}/);
  assert.match(
    source,
    /this\.cursorOffset === this\.value\.length\s*\? composerCompletionSuffix\(this\.value, activeSuggestion\)/,
  );
  assert.match(source, /aria-autocomplete="both"/);
  assert.match(source, /suggestions\(\)\.slice\(0, 7\)/);
  assert.match(source, /Open occurrence composer/);
  assert.match(source, /occurrencecomposeropenrequest/);
  assert.doesNotMatch(source, /:host\(:not\(\[active\]\)\)\s*\{[\s\S]*display:\s*none/);
  assert.match(source, /occurrencecommit/);
  assert.match(source, /setTimelineViewport/);
  assert.match(source, /setWorldContext/);
  assert.match(source, /placeholder=\$\{`Who did what to whom · at/);
  assert.match(source, /private cursorOffset = 0/);
  assert.match(source, /selectionStart/);
  assert.match(source, /replaceRange/);
  assert.match(source, /class="input-decoration"/);
  assert.match(source, /class="input-token"/);
  assert.match(source, /class="composer-occurrence-card"/);
  assert.match(source, /class="composer-context-hints"/);
  assert.match(source, /data-chip-kind="live-place"/);
  assert.match(source, /data-chip-kind="live-time"/);
  assert.match(source, /class="approval"/);
  assert.match(source, /aria-label="Approve occurrence"/);
  assert.match(source, /event\.metaKey \|\| event\.ctrlKey/);
  assert.match(source, /event\.isComposing \|\| this\.composing/);
  assert.match(source, /@compositionstart=/);
  assert.match(source, /@compositionend=/);
  assert.match(source, /private sessionKey = ""/);
  assert.match(source, /hasPendingSelectionContext/);
  assert.match(source, /Use selected context/);
  assert.match(source, /dirtyDraft/);
  assert.match(source, /editTarget:/);
  assert.match(source, /beginSession\(\): void/);
  assert.match(source, /currentContextKey\(\)/);
  assert.match(source, /resetDraft\(\)/);
  assert.match(source, /hide\(\): void \{[\s\S]*sessionKey = this\.currentContextKey\(\)/);
  assert.doesNotMatch(source, /class="context-row"/);
  assert.doesNotMatch(source, /data-context-kind="details"/);
  assert.doesNotMatch(source, /id="occurrence-composer-metadata"/);
  assert.doesNotMatch(source, /event\.key === "Tab"/);
  const ordinarySuggestions =
    source
      .match(/private onKeyDown\(event: KeyboardEvent\): void \{[\s\S]*?\n {2}\}/)?.[0]
      ?.split("const suggestions = this.suggestions().slice(0, 7);")[1] ?? "";
  assert.ok(ordinarySuggestions);
  assert.doesNotMatch(ordinarySuggestions, /event\.key === "Home"|event\.key === "End"/);
  assert.match(source, /--composer-completion-max-height/);
});

test("application keeps timeline and World live while composer uses their centers as defaults", async () => {
  const source = await readFile(new URL("../site/app.ts", import.meta.url), "utf8");
  assert.match(
    source,
    /function syncOccurrenceComposerData\(\): void \{[\s\S]*occurrenceComposer\.setData\(/,
  );

  assert.match(source, /requiredElement<LuumOccurrenceComposerElement>\("#occurrence-composer"\)/);
  assert.match(
    source,
    /presentationStage\.inert = Boolean\([\s\S]*ui\.browserOpen[\s\S]*ui\.investigationOpen[\s\S]*ui\.editorOpen/,
  );
  assert.match(source, /const titleEditing = ui\.editorOpen/);
  assert.match(source, /occurrenceComposer\.hidden = ui\.importReviewOpen/);
  assert.match(source, /occurrencecomposeropenrequest[\s\S]*setOccurrenceComposerOpen\(true\)/);
  assert.match(
    source,
    /timelineviewportchange[\s\S]*setTimelineViewport\([\s\S]*viewport\.start[\s\S]*viewport\.end/,
  );
  assert.match(
    source,
    /setOccurrenceComposerOpen[\s\S]*timelineView\?\.getViewport\?\.\(\)[\s\S]*setTimelineViewport/,
  );
  assert.match(
    source,
    /setOccurrenceComposerOpen[\s\S]*temporalGraphView\?\.getCamera\?\.\(\)[\s\S]*setWorldContext/,
  );
  assert.match(source, /occurrenceComposer\.beginSession\(\)/);
  assert.match(source, /tags:\s*composerTagOptions\(\)/);
  assert.match(source, /predicates:\s*composerPredicateOptions\(\)/);
  const tags = source.match(/function composerTagOptions\(\) \{[\s\S]*?\n\}/)?.[0] ?? "";
  const predicates =
    source.match(/function composerPredicateOptions\(\) \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(tags, /for \(const item of state\.items\)/);
  assert.match(tags, /for \(const tag of item\.tags \?\? \[\]\)/);
  assert.match(tags, /options\.set\(label,/);
  assert.match(predicates, /for \(const relationship of state\.relationships\)/);
  assert.match(predicates, /options\.set\(name,/);
  assert.match(predicates, /composerSemanticVisual\(relationship\.attributes\)/);
  assert.match(
    source,
    /createPointPlace:[\s\S]*suggestSemanticIconForPlace\(\{ name \}\)\?\.icon \?\? "place"/,
  );
  assert.match(source, /function syncComposerVisualViewport\(\)/);
  assert.match(
    source,
    /visualViewport\?\.addEventListener\("resize", syncComposerVisualViewport\)/,
  );
  assert.match(source, /dataset\.composerOpen = String\(composerActive\)/);
  assert.match(source, /editorToggle\.setAttribute\("aria-pressed", String\(ui\.editorOpen\)\)/);
  assert.doesNotMatch(source, /const authoringActive = ui\.editorOpen \|\| composerActive/);
  assert.match(
    source,
    /restoreComposerFocus[\s\S]*getClientRects\(\)\.length > 0[\s\S]*els\.editorToggle/,
  );
  assert.match(
    source,
    /worldviewportchange[\s\S]*camera\?\.zoom[\s\S]*setWorldContext\(longitude, latitude, zoom\)/,
  );
  assert.match(
    source,
    /import \{[\s\S]*authorOccurrence,[\s\S]*updateOccurrence,[\s\S]*\} from ["']\.\.\/src\/application\/occurrence-authoring\.ts["']/,
  );
  assert.match(source, /authorOccurrence\(\s*state,[\s\S]*activeStoryId:[\s\S]*ui\.activeStoryId/);
  assert.match(
    source,
    /updateOccurrence\([\s\S]*relationshipId:\s*detail\.editTarget\.relationshipId/,
  );
  assert.match(source, /Occurrence unchanged\./);
  assert.match(source, /composerMetadataIdentity/);
  assert.match(source, /relationshipMetadataIdentity/);
  assert.match(source, /role:\s*detail\.metadata\.role/);
  assert.match(source, /sourceIds:\s*detail\.metadata\.sourceIds/);
  assert.match(source, /confidence:\s*detail\.metadata\.confidence/);
  assert.match(source, /occurrencecomposeradvancededitrequest/);
  assert.match(source, /result\.semanticReviewRequired/);
  assert.match(source, /Review its evidence, confidence, and semantic context/);
  assert.match(source, /composerItemIdForRelationship/);
  const commit =
    source.match(
      /function commitOccurrenceComposer\(detail: OccurrenceCommitDetail\): void \{[\s\S]*?\n\}/,
    )?.[0] ?? "";
  assert.ok(commit);
  assert.match(commit, /const result = updateOccurrence\(/);
  assert.match(commit, /const result = authorOccurrence\(/);
  assert.doesNotMatch(commit, /draft\.(?:entities|places|items|relationships)\.push\(/);
  assert.doesNotMatch(
    source,
    /function composerEntityByReference|function composerPlace|function composerCategory/,
  );
});

test("occurrence composer stays visibly integrated into the stable footer", async () => {
  const [markup, shellStyles] = await Promise.all([
    readFile(new URL("../site/lum/index.html", import.meta.url), "utf8"),
    readFile(new URL("../site/spatial-shell.css", import.meta.url), "utf8"),
  ]);

  assert.match(
    markup,
    /<nav class="app-tool-dock app-footer-bar"[\s\S]*<luum-occurrence-composer id="occurrence-composer"><\/luum-occurrence-composer>/,
  );
  const footerStart = markup.indexOf('<nav class="app-tool-dock app-footer-bar"');
  const footerEnd = markup.indexOf("</nav>", footerStart);
  assert.equal((markup.match(/id="occurrence-composer-toggle"/g) ?? []).length, 0);
  assert.match(markup.slice(footerStart, footerEnd), /id="occurrence-composer"/);

  assert.doesNotMatch(
    shellStyles,
    /#app-shell:has\(#occurrence-composer\[active\]\)[\s\S]*--workspace-footer-content-block-size:\s*116px/,
  );
  assert.match(
    shellStyles,
    /#occurrence-composer\[active\][\s\S]*grid-column:\s*2[\s\S]*grid-row:\s*1/,
  );
  assert.match(
    shellStyles,
    /#occurrence-composer:not\(\[active\]\)[\s\S]*grid-column:\s*2[\s\S]*min-inline-size:\s*160px/,
  );
  assert.match(
    shellStyles,
    /app-footer-actions[\s\S]*grid-row:\s*1[\s\S]*app-footer-view[\s\S]*grid-column:\s*3[\s\S]*grid-row:\s*1/,
  );
  assert.doesNotMatch(shellStyles, /app-footer-timeline/);
  assert.doesNotMatch(markup, /id="timeline-view-controls-toggle"/);
  assert.match(
    markup,
    /id="timeline-view-controls" class="app-footer-zone app-footer-view" role="group"/,
  );
});

test("World application view exposes current camera for immediate composer initialization", async () => {
  const source = await readFile(
    new URL("../site/world/world-view-factory.ts", import.meta.url),
    "utf8",
  );
  const selection = await readFile(
    new URL("../site/world/world-view-selection.ts", import.meta.url),
    "utf8",
  );

  assert.match(source, /getCamera\(\): WorldCameraState/);
  assert.match(source, /return this\.#surface\.getCamera\(\)/);
  assert.match(selection, /getCamera\?\(\): WorldCameraState/);
});

test("World surface publishes camera-center changes without persisting camera state", async () => {
  const source = await readFile(
    new URL("../site/world/deck-world-surface.ts", import.meta.url),
    "utf8",
  );

  assert.match(source, /#publishCameraContext\(\)/);
  assert.match(source, /new CustomEvent\("worldviewportchange"/);
  assert.match(source, /longitude:\s*this\.#camera\.longitude/);
  assert.match(source, /latitude:\s*this\.#camera\.latitude/);
});

test("composer exposes stable editable spans for every semantic sentence section", () => {
  const sentence =
    '@alice warns "Big Bad Wolf" at "Deep Forest" from 2026-09-28T08:00Z to 2026-09-28T09:00Z [category: "Critical Event", tags: work|urgent]';
  const sections = composerEditableSections(sentence);
  assert.deepEqual(
    sections.map((section) => [
      section.kind,
      section.index ?? null,
      sentence.slice(section.start, section.end),
    ]),
    [
      ["subject", null, "@alice"],
      ["predicate", null, "warns"],
      ["object", null, '"Big Bad Wolf"'],
      ["place", null, '"Deep Forest"'],
      ["time", null, "from 2026-09-28T08:00Z to 2026-09-28T09:00Z"],
      ["category", 0, '"Critical Event"'],
      ["tag", 0, "work"],
      ["tag", 1, "urgent"],
    ],
  );
});

test("completed category and tag suggestions replace their selected spans in place", () => {
  const base = "Alice meets Bob [category: Observation, tags: work|urgent]";
  const options = {
    entities: [],
    places: [],
    categories: [
      { id: "observation", name: "Observation" },
      { id: "conflict", name: "Conflict" },
    ],
    tags: ["work", "urgent", "travel"],
  };

  const category = composerEditableSections(base).find((section) => section.kind === "category");
  assert.ok(category);
  const conflict = occurrenceComposerSuggestions(base, {
    ...options,
    cursorOffset: category.end,
  }).find((suggestion) => suggestion.kind === "category" && suggestion.label === "Conflict");
  assert.ok(conflict?.replaceRange);
  const categoryEdit = acceptComposerSuggestion(
    base,
    conflict,
    parseOccurrenceSentence(base).stage,
  );
  assert.equal(categoryEdit.value, "Alice meets Bob [category: Conflict, tags: work|urgent]");

  const firstTag = composerEditableSections(categoryEdit.value).find(
    (section) => section.kind === "tag" && section.index === 0,
  );
  assert.ok(firstTag);
  const travel = occurrenceComposerSuggestions(categoryEdit.value, {
    ...options,
    cursorOffset: firstTag.end,
  }).find((suggestion) => suggestion.kind === "tag" && suggestion.label === "travel");
  assert.ok(travel?.replaceRange);
  const tagEdit = acceptComposerSuggestion(
    categoryEdit.value,
    travel,
    parseOccurrenceSentence(categoryEdit.value).stage,
  );
  assert.equal(tagEdit.value, "Alice meets Bob [category: Conflict, tags: travel|urgent]");
});

test("a complete sentence remains valid through reverse and unconventional edit order", () => {
  const options = {
    entities: [
      { id: "alice", name: "Alice", type: "person" },
      { id: "bob", name: "Bob", type: "person" },
      { id: "carol", name: "Carol", type: "person" },
      { id: "dana", name: "Dana", type: "person" },
    ],
    places: [
      { id: "stockholm", name: "Stockholm" },
      { id: "gothenburg", name: "Gothenburg" },
    ],
    categories: [{ id: "observation", name: "Observation" }],
    tags: ["work", "urgent", "travel"],
    timelineDefault: "2026-10-01T12:00Z",
    predicates: ["meets", "calls", "warns"],
  };
  let value =
    "Alice warns Dana at Stockholm from 2026-09-28T08:00Z to 2026-09-28T09:00Z [category: Observation, tags: work|urgent]";

  const apply = (kind, label, index = 0) => {
    const section = composerEditableSections(value).filter((candidate) => candidate.kind === kind)[
      index
    ];
    assert.ok(section, `missing ${kind}[${index}] in ${value}`);
    const suggestion = occurrenceComposerSuggestions(value, {
      ...options,
      cursorOffset: section.end,
    }).find((candidate) => candidate.label === label);
    assert.ok(suggestion, `missing ${kind} suggestion ${label}`);
    value = acceptComposerSuggestion(value, suggestion, parseOccurrenceSentence(value).stage).value;
    assert.equal(parseOccurrenceSentence(value).stage, "complete", value);
  };

  apply("time", "2026-10-01T12:00Z");
  apply("subject", "Carol");
  apply("tag", "travel", 0);
  apply("place", "Gothenburg");
  apply("predicate", "calls");
  apply("object", "Bob");

  const parsed = parseOccurrenceSentence(value);
  assert.equal(parsed.subject?.name, "Carol");
  assert.equal(parsed.predicate, "calls");
  assert.equal(parsed.object?.name, "Bob");
  assert.equal(parsed.place?.name, "Gothenburg");
  assert.deepEqual(parsed.time, { kind: "instant", start: "2026-10-01T12:00Z" });
  assert.equal(parsed.options.category, "Observation");
  assert.deepEqual(parsed.options.tags, ["travel", "urgent"]);
});

test("a full occurrence can be composed entirely by accepting suggestions", () => {
  const options = {
    entities: [
      { id: "alice", name: "Alice", type: "person" },
      { id: "bob", name: "Bob", type: "person" },
    ],
    places: [{ id: "stockholm", name: "Stockholm" }],
    categories: [{ id: "observation", name: "Observation" }],
    tags: ["work", "travel"],
    timelineDefault: "2026-09-28T12:00Z",
    predicates: ["meets"],
  };
  let value = "";
  const accept = (kind, label) => {
    const suggestions = occurrenceComposerSuggestions(value, {
      ...options,
      cursorOffset: value.length,
    });
    const suggestion = suggestions.find(
      (candidate) => candidate.kind === kind && candidate.label === label,
    );
    assert.ok(suggestion, `missing ${kind} suggestion ${label} for ${value}`);
    value = acceptComposerSuggestion(value, suggestion, parseOccurrenceSentence(value).stage).value;
  };

  accept("entity", "Alice");
  accept("predicate", "meets");
  accept("entity", "Bob");
  accept("place", "Stockholm");
  accept("time", "2026-09-28T12:00Z");
  accept("category", "Observation");
  accept("tag", "work");

  const parsed = parseOccurrenceSentence(value);
  assert.equal(parsed.stage, "complete");
  assert.equal(parsed.subject?.name, "Alice");
  assert.equal(parsed.predicate, "meets");
  assert.equal(parsed.object?.name, "Bob");
  assert.equal(parsed.place?.name, "Stockholm");
  assert.equal(parsed.time?.start, "2026-09-28T12:00Z");
  assert.equal(parsed.options.category, "Observation");
  assert.deepEqual(parsed.options.tags, ["work"]);
});

test("live composer preserves project tags for option completion", async () => {
  const source = await readFile(
    new URL("../site/components/occurrence-composer.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /tags:\s*Object\.freeze\(\[\.\.\.\(data\.tags \?\? \[\]\)\]\)/);
  assert.match(source, /composerEditableSections\(this\.value\)/);
  assert.match(source, /focusSection\([\s\S]*composerEditableSections\(this\.value\)\.find/);
  assert.match(source, /this\.focusInputRange\(start, end\)/);
  assert.match(
    source,
    /private focusInputRange\(start: number, end = start\)[\s\S]*input\.setSelectionRange\(start, end\)/,
  );
});

test("composer-local glyphs preserve the shared Lucide construction contract", async () => {
  const source = await readFile(
    new URL("../site/components/occurrence-composer.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /stroke-width:\s*1\.8/);
  assert.match(
    source,
    /\.preview-edge svg\s*\{[^}]*stroke:\s*currentColor;[^}]*stroke-width:\s*2;[^}]*stroke-linecap:\s*round;[^}]*stroke-linejoin:\s*round;/s,
  );
  assert.match(
    source,
    /class="preview-node"><img alt="" src=\$\{composerWorldNodeMarker\(node, this\.data\.entities, palette\)\.url\}/,
  );
  assert.match(source, /iconPathData\("check"\)/);
  assert.match(source, /iconPathData\("close"\)/);
  assert.doesNotMatch(source, />×<\/button>/);
});

test("composer suggestions preserve authored semantic icon and color metadata", () => {
  const options = {
    entities: [
      {
        id: "alice",
        name: "Alice",
        type: "person",
        icon: "person",
        attributes: { style: { color: "#42658a" } },
      },
      { id: "bob", name: "Bob", type: "person", icon: "child" },
    ],
    places: [{ id: "office", name: "Office", icon: "place", color: "#2f6f5f" }],
    categories: [{ id: "incident", name: "Incident", color: "#b42318", icon: "evidence" }],
    predicates: [{ name: "warns", icon: "danger", color: "#b54708" }],
    tags: [{ label: "urgent", icon: "danger", color: "hsl(28 64% 44%)" }],
  };

  const entity = occurrenceComposerSuggestions("", options).find(
    (suggestion) => suggestion.kind === "entity" && suggestion.label === "Alice",
  );
  assert.equal(entity?.icon, "person");
  assert.equal(entity?.color, "#42658a");

  const predicate = occurrenceComposerSuggestions("@alice ", options).find(
    (suggestion) => suggestion.kind === "predicate" && suggestion.label === "warns",
  );
  assert.equal(predicate?.icon, "danger");
  assert.equal(predicate?.color, "#b54708");

  const contextualPlace = occurrenceComposerSuggestions("@alice warns @bob", options).find(
    (suggestion) => suggestion.kind === "place" && suggestion.label === "Office",
  );
  assert.equal(contextualPlace?.icon, "place");
  assert.equal(contextualPlace?.color, "#2f6f5f");

  const placeDraft = "@alice warns @bob at Off";
  const cursorPlace = occurrenceComposerSuggestions(placeDraft, {
    ...options,
    cursorOffset: placeDraft.length,
  }).find((suggestion) => suggestion.kind === "place" && suggestion.label === "Office");
  assert.equal(cursorPlace?.icon, "place");
  assert.equal(cursorPlace?.color, "#2f6f5f");

  const category = occurrenceComposerSuggestions("@alice warns @bob [category: ", options).find(
    (suggestion) => suggestion.kind === "category" && suggestion.label === "Incident",
  );
  assert.equal(category?.icon, "evidence");
  assert.equal(category?.color, "#b42318");

  const tag = occurrenceComposerSuggestions("@alice warns @bob [tags: ", options).find(
    (suggestion) => suggestion.kind === "tag" && suggestion.label === "urgent",
  );
  assert.equal(tag?.icon, "danger");
  assert.equal(tag?.color, "hsl(28 64% 44%)");
});
test("composer suggestion rows and deck consume semantic styling", async () => {
  const [source, app] = await Promise.all([
    readFile(new URL("../site/components/occurrence-composer.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/app.ts", import.meta.url), "utf8"),
  ]);

  assert.match(source, /data-semantic-color=\$\{String\(Boolean\(deckAccent\)\)\}/);
  assert.match(source, /--composer-semantic-accent/);
  assert.match(source, /class="composer-heading-icon"/);
  assert.match(source, /--suggestion-accent/);
  assert.match(source, /class="option-color"/);
  assert.match(source, /\.option\[data-semantic-color="true"\] \.option-icon/);
  assert.match(source, /background: color-mix\(in srgb, var\(--suggestion-accent\) 9%/);
  assert.match(source, /normalizeComposerSemanticColor\(suggestion\.color\)/);
  assert.match(app, /function composerPredicateOptions\(\)/);
  assert.match(app, /function composerTagOptions\(\)/);
  assert.match(app, /tags: composerTagOptions\(\)/);
  assert.match(app, /predicates: composerPredicateOptions\(\)/);
  assert.match(source, /const semanticSuggestion = this\.previewSuggestion \?\? null;/);
  assert.match(source, /this\.selectionContext\?\.appearance\?\.color/);
  assert.match(source, /occurrenceAccent \?\?/);
  assert.match(app, /const selectedCategory = selectedItem/);
  assert.match(app, /appearance: \{/);
});

test("composer-local suggestion glyphs preserve the shared Lucide construction contract", async () => {
  const source = await readFile(
    new URL("../site/components/occurrence-composer.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /stroke-width:\s*1\.8/);
  assert.match(
    source,
    /\.option-icon svg\s*\{[^}]*stroke:\s*currentColor;[^}]*stroke-width:\s*2;[^}]*stroke-linecap:\s*round;[^}]*stroke-linejoin:\s*round;/s,
  );
});

test("a date written after an unquoted place is never swallowed into the place name", () => {
  // A date the composer cannot read used to become part of the place while the
  // event silently kept the timeline-center date.
  const parsed = parseOccurrenceSentence(
    '"Mother Pig" commands "First Pig" at Tegucigalpa on the 4th of March',
  );
  assert.notEqual(parsed.stage, "complete");
  assert.ok(
    parsed.diagnostics.some((message) => /date|on 2026|quote/i.test(message)),
    "the sentence explains how to write the date",
  );

  const range = parseOccurrenceSentence(
    '"Mother Pig" commands "First Pig" at Tegucigalpa from 4 March to 9 March',
  );
  assert.notEqual(range.stage, "complete");

  const valid = parseOccurrenceSentence(
    '"Mother Pig" commands "First Pig" at Tegucigalpa on 2012-03-04',
  );
  assert.equal(valid.stage, "complete");
  assert.equal(valid.place?.name, "Tegucigalpa");
  assert.deepEqual(valid.time, { kind: "instant", start: "2012-03-04" });
});

test("the composer reads the natural dates it highlights, keeping their precision", () => {
  const cases = [
    ["on 4 March 2012", "2012-03-04"],
    ["on 4 Mar 2012", "2012-03-04"],
    ["on March 4, 2012", "2012-03-04"],
    ["on March 4 2012", "2012-03-04"],
    ["on 04 march 2012", "2012-03-04"],
    ["on March 2012", "2012-03"],
    ["on 2012", "2012"],
  ];
  for (const [clause, iso] of cases) {
    const parsed = parseOccurrenceSentence(`"Mother Pig" commands "First Pig" ${clause}`);
    assert.equal(parsed.stage, "complete", clause);
    assert.deepEqual(parsed.time, { kind: "instant", start: iso }, clause);
  }

  const withPlace = parseOccurrenceSentence(
    '"Mother Pig" commands "First Pig" at Tegucigalpa on 4 March 2012',
  );
  assert.equal(withPlace.stage, "complete");
  assert.equal(withPlace.place?.name, "Tegucigalpa");
  assert.deepEqual(withPlace.time, { kind: "instant", start: "2012-03-04" });

  const range = parseOccurrenceSentence(
    '"Mother Pig" commands "First Pig" from 4 March 2012 to 9 March 2012',
  );
  assert.equal(range.stage, "complete");
  assert.deepEqual(range.time, { kind: "range", start: "2012-03-04", end: "2012-03-09" });

  // Impossible days are not turned into another date.
  const impossible = parseOccurrenceSentence(
    '"Mother Pig" commands "First Pig" on 31 February 2012',
  );
  assert.notEqual(impossible.stage, "complete");
  assert.equal(impossible.time, null);

  // Quoted names that look like dates stay names.
  const quoted = parseOccurrenceSentence('"Mother Pig" commands "Meeting on 4 March 2012"');
  assert.equal(quoted.object?.name, "Meeting on 4 March 2012");
  assert.equal(quoted.time, null);
});

test("the draft says plainly when no date was typed and where the event will be saved", async () => {
  const source = await readFile(
    new URL("../site/components/occurrence-composer.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /no date given/i);
  assert.match(source, /saves at the timeline center/i);
});
