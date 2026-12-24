import {
  canonicalSemanticHueColor,
  normalizeSemanticColorSource,
} from "../src/presentation/semantic-color.ts";
import {
  suggestSemanticIcon,
  suggestSemanticIconForPlace,
} from "../src/presentation/semantic-icon-inference.ts";
import { CORE_SEMANTIC_ICONS, type SemanticIconName } from "../src/presentation/semantic-icons.ts";

export type OccurrenceComposerStage =
  "subject" | "predicate" | "object" | "place" | "time" | "options" | "complete";

export interface ComposerEntityReference {
  readonly name: string;
  readonly properties: Readonly<Record<string, string>>;
}

export interface ComposerPlaceReference {
  readonly name: string;
}

export interface ComposerTimeReference {
  readonly kind: "instant" | "range";
  readonly start: string;
  readonly end?: string;
}

export interface ComposerOccurrenceOptions {
  /** First selected category retained for compatibility with singular consumers. */
  readonly category?: string;
  readonly categories: readonly string[];
  readonly tags: readonly string[];
}

export interface OccurrenceInvestigativeQualifier {
  readonly id: string;
  readonly section: ComposerEditableSectionKind | "sentence";
  readonly start: number;
  readonly end: number;
  readonly operatorIndex: number;
  readonly rawText: string;
  readonly normalizedText: string;
  readonly scope: "section" | "sentence" | "ambiguous";
}

export interface OccurrenceInvestigationProjection {
  readonly qualifiers: readonly OccurrenceInvestigativeQualifier[];
  readonly sentenceQuestion: boolean;
  readonly hasAmbiguity: boolean;
}

export interface OccurrenceSentenceDraft {
  readonly subject: ComposerEntityReference | null;
  readonly predicate: string | null;
  readonly object: ComposerEntityReference | null;
  readonly place: ComposerPlaceReference | null;
  readonly time: ComposerTimeReference | null;
  readonly options: ComposerOccurrenceOptions;
  readonly stage: OccurrenceComposerStage;
  readonly diagnostics: readonly string[];
  readonly investigation: OccurrenceInvestigationProjection;
}

export interface ComposerEntityOption {
  readonly id: string;
  readonly name: string;
  readonly type?: string;
  readonly icon?: string;
  readonly alternateNames?: readonly string[];
  readonly attributes?: Readonly<Record<string, unknown>>;
  readonly sourceIds?: readonly string[];
}

export interface ComposerPredicateOption {
  readonly name: string;
  readonly icon?: string;
  readonly color?: string;
}

export interface ComposerTagOption {
  readonly label: string;
  readonly icon?: string;
  readonly color?: string;
}

export interface ComposerPlaceOption {
  readonly id: string;
  readonly name: string;
  readonly icon?: string;
  readonly color?: string;
  readonly longitude?: number;
  readonly latitude?: number;
}

export interface ComposerCategoryOption {
  readonly id: string;
  readonly name: string;
  readonly color?: string;
  readonly icon?: string;
}

export interface ComposerSuggestion {
  readonly kind: "entity" | "predicate" | "place" | "time" | "property" | "category" | "tag";
  readonly label: string;
  readonly detail?: string;
  readonly icon?: string;
  readonly color?: string;
  readonly insertText: string;
  readonly replaceRange?: Readonly<{ start: number; end: number }>;
  readonly multiSelect?: boolean;
  readonly selected?: boolean;
}

export type ComposerCursorSectionKind =
  "subject" | "predicate" | "object" | "place" | "time" | "options" | "tail";

export interface ComposerCursorSection {
  readonly kind: ComposerCursorSectionKind;
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export type ComposerEditableSectionKind =
  "subject" | "predicate" | "object" | "place" | "time" | "category" | "tag";

export interface ComposerEditableSection {
  readonly kind: ComposerEditableSectionKind;
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly index?: number;
}

const ACTION_SUGGESTIONS = Object.freeze([
  "meets",
  "calls",
  "visits",
  "sends",
  "receives",
  "finds",
  "observes",
  "creates",
  "moves",
  "joins",
  "leaves",
  "helps",
  "attacks",
  "warns",
  "asks",
  "answers",
  "reports",
  "transfers",
]);

const ACTION_ICON_HINTS = Object.freeze({
  meets: "relation",
  calls: "relation",
  visits: "relation",
  sends: "relation",
  receives: "relation",
  finds: "search",
  observes: "view",
  creates: "milestone",
  moves: "relation",
  joins: "relation",
  leaves: "relation",
  helps: "relation",
  attacks: "danger",
  warns: "danger",
  asks: "relation",
  answers: "relation",
  reports: "evidence",
  transfers: "relation",
} satisfies Partial<Record<string, SemanticIconName>>);

function actionIconHint(action: string): SemanticIconName {
  const direct = Reflect.get(ACTION_ICON_HINTS, action) as SemanticIconName | undefined;
  if (direct) return direct;
  const normalized = action.trim().toLocaleLowerCase();
  if (/attack|harm|threat|confront|fight|seize|rob|chase/.test(normalized)) return "danger";
  if (/find|discover|identify|search|question/.test(normalized)) return "search";
  if (/observe|watch|see|hear/.test(normalized)) return "view";
  if (/create|build|make|prepare/.test(normalized)) return "milestone";
  if (/decide|choose|order|instruct/.test(normalized)) return "decision";
  if (/report|record|document/.test(normalized)) return "evidence";
  return "relation";
}

export function normalizeComposerSemanticColor(value: unknown): string | undefined {
  const source = normalizeSemanticColorSource(value);
  if (source === null) return undefined;
  return typeof source === "number" ? canonicalSemanticHueColor(source) : source;
}

function composerEntityColor(entity: ComposerEntityOption): string | undefined {
  const attributes = entity.attributes;
  const style =
    attributes?.["style"] && typeof attributes["style"] === "object"
      ? (attributes["style"] as Readonly<Record<string, unknown>>)
      : attributes;
  return normalizeComposerSemanticColor(
    style?.["color"] ?? style?.["fill"] ?? style?.["fillColor"] ?? style?.["border"],
  );
}

function normalizePredicateOption(
  predicate: string | ComposerPredicateOption,
): ComposerPredicateOption | null {
  if (typeof predicate === "string") {
    const name = predicate.trim();
    return name ? Object.freeze({ name, icon: actionIconHint(name) }) : null;
  }
  const name = predicate.name.trim();
  if (!name) return null;
  return Object.freeze({
    name,
    icon: predicate.icon || actionIconHint(name),
    ...(normalizeComposerSemanticColor(predicate.color)
      ? { color: normalizeComposerSemanticColor(predicate.color) }
      : {}),
  });
}

function normalizeTagOption(tag: string | ComposerTagOption): ComposerTagOption | null {
  if (typeof tag === "string") {
    const label = tag.trim();
    return label ? Object.freeze({ label }) : null;
  }
  const label = tag.label.trim();
  if (!label) return null;
  const color = normalizeComposerSemanticColor(tag.color);
  return Object.freeze({
    label,
    ...(tag.icon ? { icon: tag.icon } : {}),
    ...(color ? { color } : {}),
  });
}

function availableActions(
  projectPredicates: readonly (string | ComposerPredicateOption)[] = [],
): readonly ComposerPredicateOption[] {
  const actions = new Map<string, ComposerPredicateOption>();
  // Authored predicates and their semantic metadata outrank generic defaults.
  for (const raw of projectPredicates) {
    const option = normalizePredicateOption(raw);
    if (!option) continue;
    const key = option.name.toLocaleLowerCase();
    const previous = actions.get(key);
    actions.set(
      key,
      Object.freeze({
        name: option.name,
        icon: option.icon ?? previous?.icon ?? actionIconHint(option.name),
        ...((option.color ?? previous?.color) ? { color: option.color ?? previous?.color } : {}),
      }),
    );
  }
  for (const name of ACTION_SUGGESTIONS) {
    if (!actions.has(name.toLocaleLowerCase())) {
      actions.set(name.toLocaleLowerCase(), Object.freeze({ name, icon: actionIconHint(name) }));
    }
  }
  return Object.freeze([...actions.values()]);
}

const PRIMARY_ENTITY_ICONS = Object.freeze(["person", "group", "object", "evidence"] as const);
/** Composing offers the core vocabulary only; story glyphs still render and import. */
export const ENTITY_ICON_PROPERTY_SUGGESTIONS = Object.freeze(
  CORE_SEMANTIC_ICONS.map((icon) => `icon: ${icon}`),
);
const ENTITY_PROPERTY_SUGGESTIONS = Object.freeze([
  "type: person",
  "type: organization",
  "type: group",
  "type: document",
  "type: object",
  ...PRIMARY_ENTITY_ICONS.map((icon) => `icon: ${icon}`),
  "color: #667085",
]);

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
  return trimmed;
}

export function quoteComposerName(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^[^\s()[\]"]+$/.test(trimmed)) return trimmed;
  return `"${trimmed.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function composerDelimitedSpans(
  value: string,
  delimiter: string,
): readonly Readonly<{ text: string; start: number; end: number }>[] {
  const segments: Array<Readonly<{ text: string; start: number; end: number }>> = [];
  let start = 0;
  let quoted = false;
  let escaped = false;
  const push = (end: number) => {
    segments.push(Object.freeze({ text: value.slice(start, end), start, end }));
  };
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === "\\") {
      escaped = true;
      continue;
    }
    if (character === '"') {
      quoted = !quoted;
      continue;
    }
    if (!quoted && character === delimiter) {
      push(index);
      start = index + 1;
    }
  }
  push(value.length);
  return Object.freeze(segments);
}

function splitComposerDelimited(value: string, delimiter: string): readonly string[] {
  return Object.freeze(composerDelimitedSpans(value, delimiter).map((segment) => segment.text));
}

function composerPropertyEntries(
  value: string,
): readonly Readonly<{ key: string; rawValue: string; valueStart: number }>[] {
  const entries: Array<Readonly<{ key: string; rawValue: string; valueStart: number }>> = [];
  for (const segment of composerDelimitedSpans(value, ",")) {
    const separator = segment.text.indexOf(":");
    if (separator < 1) continue;
    const key = segment.text.slice(0, separator).trim();
    const rawTail = segment.text.slice(separator + 1);
    const leading = rawTail.length - rawTail.trimStart().length;
    const rawValue = rawTail.trim();
    if (!key || !rawValue) continue;
    entries.push(
      Object.freeze({
        key,
        rawValue,
        valueStart: segment.start + separator + 1 + leading,
      }),
    );
  }
  return Object.freeze(entries);
}

function composerListValues(value: string): readonly string[] {
  return Object.freeze(
    splitComposerDelimited(value, "|")
      .map((entry) => unquote(entry))
      .map((entry) => entry.trim())
      .filter(Boolean),
  );
}

function composerListSyntax(values: readonly string[]): string {
  return values
    .map((value) => {
      const trimmed = value.trim();
      if (/[|,]/.test(trimmed)) {
        return `"${trimmed.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
      }
      return quoteComposerName(trimmed);
    })
    .join("|");
}

export interface OccurrenceCompositionInput {
  readonly subjectId: string;
  readonly predicate: string;
  readonly objectId: string;
  readonly placeId?: string | null;
  readonly start?: string | null;
  readonly end?: string | null;
  readonly category?: string | null;
  readonly categories?: readonly string[];
  readonly tags?: readonly string[];
}

export function formatOccurrenceComposition(input: OccurrenceCompositionInput): string {
  const subjectId = input.subjectId.trim();
  const objectId = input.objectId.trim();
  const predicate = input.predicate.trim();
  if (!subjectId || !objectId || !predicate) return "";
  let sentence = `@${subjectId} ${predicate} @${objectId}`;
  const placeId = input.placeId?.trim() ?? "";
  if (placeId) sentence += ` at @${placeId}`;
  const start = input.start?.trim() ?? "";
  const end = input.end?.trim() ?? "";
  if (start && end) sentence += ` from ${start} to ${end}`;
  else if (start) sentence += ` on ${start}`;
  const options: string[] = [];
  const categories = [
    ...new Set(
      (input.categories ?? (input.category ? [input.category] : []))
        .map((category) => category.trim())
        .filter(Boolean),
    ),
  ];
  if (categories.length) {
    options.push(
      `${categories.length > 1 ? "categories" : "category"}: ${composerListSyntax(categories)}`,
    );
  }
  const tags = [...new Set((input.tags ?? []).map((tag) => tag.trim()).filter(Boolean))];
  if (tags.length) options.push(`tags: ${composerListSyntax(tags)}`);
  if (options.length) sentence += ` [${options.join(", ")}]`;
  return sentence;
}

function parseProperties(value: string): Readonly<Record<string, string>> {
  return Object.freeze(
    Object.fromEntries(composerPropertyEntries(value).map((entry) => [entry.key, entry.rawValue])),
  );
}

// Preserve UTF-16 offsets while hiding literal text from grammar searches.
function structuralComposerText(input: string, hideGroupContents = false): string {
  let quoted = false;
  let escaped = false;
  let groupClose = "";
  let result = "";
  for (let index = 0; index < input.length; index += 1) {
    const character = input.charAt(index);
    if (quoted) {
      result += "\0";
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') quoted = false;
      continue;
    }
    if (character === '"') {
      quoted = true;
      result += "\0";
    } else if (groupClose) {
      if (character === groupClose) {
        groupClose = "";
        result += character;
      } else result += "\0";
    } else {
      result += character;
      if (hideGroupContents && character === "(") groupClose = ")";
      else if (hideGroupContents && character === "[") groupClose = "]";
    }
  }
  return result;
}

// Fold only grammar keywords; Unicode case folding can change string offsets.
function structuralComposerClauses(input: string): string {
  return structuralComposerText(input, true).replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

function parseEntityAtStart(input: string): {
  readonly entity: ComposerEntityReference | null;
  readonly rest: string;
} {
  const source = input.trimStart();
  if (!source) return { entity: null, rest: "" };

  let name = "";
  let offset = 0;
  if (source.startsWith('"')) {
    let escaped = false;
    let closedAt = -1;
    for (let index = 1; index < source.length; index += 1) {
      const character = source[index];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (character === "\\") {
        escaped = true;
        continue;
      }
      if (character === '"') {
        closedAt = index;
        break;
      }
    }
    if (closedAt < 0) return { entity: null, rest: source };
    name = unquote(source.slice(0, closedAt + 1));
    offset = closedAt + 1;
  } else {
    const match = source.match(/^([^\s()[\]]+)/);
    if (!match) return { entity: null, rest: source };
    name = match[0];
    offset = match[0].length;
  }

  let rest = source.slice(offset).trimStart();
  let properties: Readonly<Record<string, string>> = Object.freeze({});
  if (rest.startsWith("(")) {
    const close = structuralComposerText(rest).indexOf(")");
    if (close < 0) return { entity: null, rest: source };
    properties = Object.freeze(
      Object.fromEntries(
        Object.entries(parseProperties(rest.slice(1, close))).map(([key, value]) => [
          key,
          unquote(value),
        ]),
      ),
    );
    rest = rest.slice(close + 1).trimStart();
  }

  return {
    entity: Object.freeze({ name, properties }),
    rest,
  };
}

function composerDraftOptions(input: string): ComposerOccurrenceOptions {
  const open = structuralComposerText(input, true).lastIndexOf("[");
  const close = open < 0 ? -1 : structuralComposerText(input).indexOf("]", open + 1);
  const properties =
    open < 0 ? {} : parseProperties(input.slice(open + 1, close < 0 ? input.length : close));
  const categories = composerListValues(properties.categories ?? properties.category ?? "");
  const tags = composerListValues(properties.tags ?? "");
  return Object.freeze({
    ...(categories[0] ? { category: categories[0] } : {}),
    categories,
    tags,
  });
}

function stripOptions(input: string): {
  readonly source: string;
  readonly options: ComposerOccurrenceOptions;
  readonly malformed: boolean;
} {
  const trimmed = input.trim();
  if (!trimmed.endsWith("]")) {
    return {
      source: trimmed,
      options: Object.freeze({ categories: Object.freeze([]), tags: Object.freeze([]) }),
      malformed: false,
    };
  }
  const open = structuralComposerText(trimmed, true).lastIndexOf("[");
  if (open < 0) {
    return {
      source: trimmed,
      options: Object.freeze({ categories: Object.freeze([]), tags: Object.freeze([]) }),
      malformed: true,
    };
  }
  const properties = parseProperties(trimmed.slice(open + 1, -1));
  const categories = composerListValues(properties.categories ?? properties.category ?? "");
  const tags = composerListValues(properties.tags ?? "");
  return {
    source: trimmed.slice(0, open).trimEnd(),
    options: Object.freeze({
      ...(categories[0] ? { category: categories[0] } : {}),
      categories,
      tags,
    }),
    malformed: false,
  };
}

const COMPOSER_MONTHS: Readonly<Record<string, number>> = Object.freeze({
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
});

function composerMonthNumber(word: string | undefined): number | null {
  return (word && COMPOSER_MONTHS[word.toLocaleLowerCase("en")]) || null;
}

function isoMonth(year: number, month: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

function isoDay(year: number, month: number, day: number): string | null {
  const probe = new Date(Date.UTC(2000, month - 1, day));
  probe.setUTCFullYear(year);
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return `${isoMonth(year, month)}-${String(day).padStart(2, "0")}`;
}

/**
 * Reads the multi-word dates people type ("4 March 2012", "March 4, 2012",
 * "March 2012") into the ISO form the rest of the composer uses, keeping the
 * precision that was typed. Anything else, including impossible days, is left
 * unread so the sentence reports it instead of guessing.
 */
export function naturalComposerDate(text: string): string | null {
  const phrase = text.trim().replace(/\s+/g, " ");
  const dayFirst = phrase.match(/^(\d{1,2})(?:st|nd|rd|th)? ([A-Za-z]+),? (\d{4})$/);
  if (dayFirst) {
    const month = composerMonthNumber(dayFirst[2]);
    return month ? isoDay(Number(dayFirst[3]), month, Number(dayFirst[1])) : null;
  }
  const monthFirst = phrase.match(/^([A-Za-z]+) (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})$/);
  if (monthFirst) {
    const month = composerMonthNumber(monthFirst[1]);
    return month ? isoDay(Number(monthFirst[3]), month, Number(monthFirst[2])) : null;
  }
  const monthYear = phrase.match(/^([A-Za-z]+),? (\d{4})$/);
  if (monthYear) {
    const month = composerMonthNumber(monthYear[1]);
    return month ? isoMonth(Number(monthYear[2]), month) : null;
  }
  return null;
}

function composerTimeValue(raw: string): string {
  return naturalComposerDate(raw) ?? raw;
}

function stripTime(input: string): {
  readonly source: string;
  readonly time: ComposerTimeReference | null;
} {
  const structural = structuralComposerText(input, true);
  const range = structural.match(/\s+from\s+([^\0]+?)\s+to\s+([^\0]+?)\s*$/i);
  if (range?.[1] && range[2]) {
    const start = composerTimeValue(range[1]);
    const end = composerTimeValue(range[2]);
    if (
      (!/\s/.test(range[1]) || start !== range[1]) &&
      (!/\s/.test(range[2]) || end !== range[2])
    ) {
      return {
        source: input.slice(0, range.index).trimEnd(),
        time: Object.freeze({ kind: "range", start, end }),
      };
    }
  }
  const instant = structural.match(/\s+on\s+([^\s\0][^\0]*?)\s*$/i);
  if (instant?.[1]) {
    const start = composerTimeValue(instant[1]);
    if (!/\s/.test(instant[1]) || start !== instant[1]) {
      return {
        source: input.slice(0, instant.index).trimEnd(),
        time: Object.freeze({ kind: "instant", start }),
      };
    }
  }
  return { source: input, time: null };
}

function stripPlace(input: string): {
  readonly source: string;
  readonly place: ComposerPlaceReference | null;
  readonly swallowsTime: boolean;
} {
  const structural = structuralComposerClauses(input);
  const marker = structural.lastIndexOf(" at ");
  if (marker < 0) return { source: input, place: null, swallowsTime: false };
  const rawPlace = input.slice(marker + 4).trim();
  if (!rawPlace) return { source: input, place: null, swallowsTime: false };
  return {
    source: input.slice(0, marker).trimEnd(),
    place: Object.freeze({ name: unquote(rawPlace) }),
    // An unquoted "on" or "from" inside the place means a time clause that stripTime
    // could not read (for example "on 4 March 2012"), so it would be lost.
    swallowsTime: /\s(?:on|from)\s/.test(` ${structural.slice(marker + 4).trim()} `),
  };
}

export function parseOccurrenceSentence(input: string): OccurrenceSentenceDraft {
  const diagnostics: string[] = [];
  const investigation = projectOccurrenceInvestigation(input);
  const sourceInput = stripInvestigativeOperators(input, investigation.qualifiers);
  const optionPass = stripOptions(sourceInput);
  if (optionPass.malformed) diagnostics.push("Close the occurrence options with ].");
  const timePass = stripTime(optionPass.source);
  const placePass = stripPlace(timePass.source);
  if (placePass.swallowsTime) {
    diagnostics.push(
      'Write the date as one word after "on", such as on 2026-09-28, or as from 2026-09-28 to 2026-09-30. Quote place names that contain "on" or "from".',
    );
  }

  const subjectPass = parseEntityAtStart(placePass.source);
  if (!subjectPass.entity) {
    return Object.freeze({
      subject: null,
      predicate: null,
      object: null,
      place: placePass.place,
      time: timePass.time,
      options: optionPass.options,
      stage: "subject",
      diagnostics: Object.freeze(diagnostics),
      investigation,
    });
  }

  const predicateMatch = subjectPass.rest.match(/^([^\s()[\]]+)/);
  if (!predicateMatch) {
    return Object.freeze({
      subject: subjectPass.entity,
      predicate: null,
      object: null,
      place: placePass.place,
      time: timePass.time,
      options: optionPass.options,
      stage: "predicate",
      diagnostics: Object.freeze(diagnostics),
      investigation,
    });
  }

  const predicate = predicateMatch[0];
  const afterPredicate = subjectPass.rest.slice(predicateMatch[0].length).trimStart();
  const objectPass = parseEntityAtStart(afterPredicate);
  if (!objectPass.entity) {
    return Object.freeze({
      subject: subjectPass.entity,
      predicate,
      object: null,
      place: placePass.place,
      time: timePass.time,
      options: optionPass.options,
      stage: "object",
      diagnostics: Object.freeze(diagnostics),
      investigation,
    });
  }

  if (objectPass.rest.trim()) {
    diagnostics.push(
      'Unexpected text after the object. Quote multi-word names, then use "at", "on", "from … to …", or "[…]".',
    );
  }

  return Object.freeze({
    subject: subjectPass.entity,
    predicate,
    object: objectPass.entity,
    place: placePass.place,
    time: timePass.time,
    options: optionPass.options,
    stage: diagnostics.length ? "object" : "complete",
    diagnostics: Object.freeze(diagnostics),
    investigation,
  });
}

function currentToken(input: string): string {
  const match = input.match(/(?:^|\s)([^\s]*)$/);
  return (match?.[1] ?? "").replace(/^["([]/, "").toLocaleLowerCase();
}

function uniqueSuggestions(
  suggestions: readonly ComposerSuggestion[],
): readonly ComposerSuggestion[] {
  const seen = new Set<string>();
  const result: ComposerSuggestion[] = [];
  for (const suggestion of suggestions) {
    const key = `${suggestion.kind}:\0${suggestion.insertText}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(suggestion);
  }
  return Object.freeze(result);
}

function skipSpaces(input: string, offset: number): number {
  let cursor = Math.max(0, Math.min(input.length, offset));
  while (cursor < input.length && /\s/.test(input.charAt(cursor))) cursor += 1;
  return cursor;
}

function readEntitySpan(
  input: string,
  offset: number,
): { start: number; end: number; text: string } | null {
  const start = skipSpaces(input, offset);
  if (start >= input.length) return null;

  let nameEnd = start;
  if (input[start] === '"') {
    let escaped = false;
    nameEnd = start + 1;
    while (nameEnd < input.length) {
      const character = input.charAt(nameEnd);
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === '"') {
        nameEnd += 1;
        break;
      }
      nameEnd += 1;
    }
  } else {
    while (nameEnd < input.length && !/[\s()[\]]/.test(input.charAt(nameEnd))) nameEnd += 1;
  }
  if (nameEnd <= start) return null;

  let end = nameEnd;
  const propertyStart = skipSpaces(input, nameEnd);
  if (input[propertyStart] === "(") {
    const close = structuralComposerText(input).indexOf(")", propertyStart + 1);
    end = close >= 0 ? close + 1 : input.length;
  }
  if (input[end] === "?" && !questionMarkIsEscaped(input, end)) end += 1;

  return {
    start,
    end,
    text: unquote(input.slice(start, nameEnd)),
  };
}

function readTokenSpan(
  input: string,
  offset: number,
): { start: number; end: number; text: string } | null {
  const start = skipSpaces(input, offset);
  if (start >= input.length) return null;
  let end = start;
  while (end < input.length && !/[\s()[\]]/.test(input.charAt(end))) end += 1;
  return end > start ? { start, end, text: input.slice(start, end) } : null;
}

function trimRangeEnd(input: string, start: number, end: number): number {
  let cursor = Math.max(start, Math.min(input.length, end));
  while (cursor > start && /\s/.test(input.charAt(cursor - 1))) cursor -= 1;
  return cursor;
}

function cursorWithinSpan(
  offset: number,
  start: number,
  end: number,
  inputLength: number,
): boolean {
  return offset >= start && (offset < end || (offset === end && offset === inputLength));
}

export function composerCursorSection(input: string, cursorOffset: number): ComposerCursorSection {
  const offset = Math.max(0, Math.min(input.length, cursorOffset));
  const subject = readEntitySpan(input, 0);
  if (!subject) return Object.freeze({ kind: "tail", start: offset, end: offset, text: "" });

  if (
    cursorWithinSpan(offset, subject.start, subject.end, input.length) ||
    (offset === semanticEnd(input, subject.start, subject.end) &&
      input[offset] === "?" &&
      !questionMarkIsEscaped(input, offset))
  ) {
    return Object.freeze({
      kind: "subject",
      start: subject.start,
      end: semanticEnd(input, subject.start, subject.end),
      text: subject.text.replace(/\?$/, ""),
    });
  }

  const predicate = readTokenSpan(input, subject.end);
  if (!predicate) return Object.freeze({ kind: "tail", start: offset, end: offset, text: "" });
  if (
    cursorWithinSpan(offset, predicate.start, predicate.end, input.length) ||
    (offset === semanticEnd(input, predicate.start, predicate.end) &&
      input[offset] === "?" &&
      !questionMarkIsEscaped(input, offset))
  ) {
    return Object.freeze({
      kind: "predicate",
      start: predicate.start,
      end: semanticEnd(input, predicate.start, predicate.end),
      text: sectionText(input, predicate.start, predicate.end),
    });
  }

  const object = readEntitySpan(input, predicate.end);
  if (!object) return Object.freeze({ kind: "tail", start: offset, end: offset, text: "" });
  if (
    cursorWithinSpan(offset, object.start, object.end, input.length) ||
    (offset === semanticEnd(input, object.start, object.end) &&
      input[offset] === "?" &&
      !questionMarkIsEscaped(input, offset))
  ) {
    return Object.freeze({
      kind: "object",
      start: object.start,
      end: semanticEnd(input, object.start, object.end),
      text: object.text.replace(/\?$/, ""),
    });
  }

  const lower = structuralComposerClauses(input);
  const optionsStart = lower.indexOf("[", object.end);
  const onMarker = lower.indexOf(" on ", object.end);
  const fromMarker = lower.indexOf(" from ", object.end);
  const timeMarker =
    onMarker < 0 ? fromMarker : fromMarker < 0 ? onMarker : Math.min(onMarker, fromMarker);
  const placeMarker = lower.indexOf(" at ", object.end);

  if (placeMarker >= 0 && (timeMarker < 0 || placeMarker < timeMarker)) {
    const start = placeMarker + 4;
    const boundaryCandidates = [timeMarker, optionsStart, input.length].filter(
      (candidate) => candidate >= start,
    );
    const end = trimRangeEnd(input, start, Math.min(...boundaryCandidates));
    if (offset >= placeMarker && cursorWithinSpan(offset, start, end, input.length)) {
      return Object.freeze({
        kind: "place",
        start,
        end,
        text: unquote(input.slice(start, end)),
      });
    }
  }

  if (timeMarker >= 0) {
    const markerLength = timeMarker === onMarker ? 4 : 6;
    const start = timeMarker + markerLength;
    const end = trimRangeEnd(input, start, optionsStart >= start ? optionsStart : input.length);
    if (offset >= timeMarker && cursorWithinSpan(offset, start, end, input.length)) {
      return Object.freeze({ kind: "time", start, end, text: input.slice(start, end).trim() });
    }
  }

  if (optionsStart >= 0) {
    const optionsEnd = structuralComposerText(input).indexOf("]", optionsStart + 1);
    const end = optionsEnd >= 0 ? optionsEnd + 1 : input.length;
    // A caret resting after "]" at the end of input is still filling the list while its
    // last value is empty ("key: ]" or "a|]"); a completed list leaves the caret in the tail.
    const openTrailingList =
      offset === end && end === input.length && /(?::|\|)\s*\]$/.test(input.slice(0, end));
    if (offset >= optionsStart && (offset < end || openTrailingList)) {
      return Object.freeze({
        kind: "options",
        start: optionsStart,
        end,
        text: input.slice(optionsStart, end),
      });
    }
  }

  return Object.freeze({ kind: "tail", start: offset, end: offset, text: "" });
}

function trimmedValueRange(
  input: string,
  start: number,
  end: number,
): Readonly<{ start: number; end: number }> {
  let valueStart = Math.max(0, Math.min(input.length, start));
  let valueEnd = Math.max(valueStart, Math.min(input.length, end));
  while (valueStart < valueEnd && /\s/.test(input.charAt(valueStart))) valueStart += 1;
  while (valueEnd > valueStart && /\s/.test(input.charAt(valueEnd - 1))) valueEnd -= 1;
  return Object.freeze({ start: valueStart, end: valueEnd });
}

function composerDelimitedRanges(
  input: string,
  rawStart: number,
  rawValue: string,
): readonly Readonly<{ start: number; end: number; index: number }>[] {
  const ranges: Array<Readonly<{ start: number; end: number; index: number }>> = [];
  let segmentStart = 0;
  let quoted = false;
  let escaped = false;
  let itemIndex = 0;
  const push = (segmentEnd: number) => {
    const range = trimmedValueRange(input, rawStart + segmentStart, rawStart + segmentEnd);
    if (range.end > range.start) {
      ranges.push(Object.freeze({ ...range, index: itemIndex }));
      itemIndex += 1;
    }
  };
  for (let index = 0; index < rawValue.length; index += 1) {
    const character = rawValue[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === "\\") {
      escaped = true;
      continue;
    }
    if (character === '"') {
      quoted = !quoted;
      continue;
    }
    if (!quoted && character === "|") {
      push(index);
      segmentStart = index + 1;
    }
  }
  push(rawValue.length);
  return Object.freeze(ranges);
}

function questionMarkIsEscaped(input: string, index: number): boolean {
  if (index <= 0 || input[index] !== "?") return false;
  let slashCount = 0;
  for (let cursor = index - 1; cursor >= 0 && input[cursor] === "\\"; cursor -= 1) slashCount += 1;
  return slashCount > 0;
}

function semanticEnd(input: string, start: number, end: number): number {
  if (end <= start) return end;
  const operatorIndex = end - 1;
  return input[operatorIndex] === "?" && !questionMarkIsEscaped(input, operatorIndex)
    ? operatorIndex
    : end;
}

function sectionText(input: string, start: number, end: number, unquoteValue = false): string {
  const value = input.slice(start, semanticEnd(input, start, end)).trim();
  return unquoteValue ? unquote(value) : value;
}

export function composerEditableSections(input: string): readonly ComposerEditableSection[] {
  const sections: ComposerEditableSection[] = [];
  const subject = readEntitySpan(input, 0);
  if (!subject) return Object.freeze(sections);
  sections.push(
    Object.freeze({
      kind: "subject",
      start: subject.start,
      end: semanticEnd(input, subject.start, subject.end),
      text: subject.text.replace(/\?$/, ""),
    }),
  );

  const predicate = readTokenSpan(input, subject.end);
  if (!predicate) return Object.freeze(sections);
  sections.push(
    Object.freeze({
      kind: "predicate",
      start: predicate.start,
      end: semanticEnd(input, predicate.start, predicate.end),
      text: sectionText(input, predicate.start, predicate.end),
    }),
  );

  const object = readEntitySpan(input, predicate.end);
  if (!object) return Object.freeze(sections);
  sections.push(
    Object.freeze({
      kind: "object",
      start: object.start,
      end: semanticEnd(input, object.start, object.end),
      text: object.text.replace(/\?$/, ""),
    }),
  );

  const lower = structuralComposerClauses(input);
  const optionsStart = lower.indexOf("[", object.end);
  const onMarker = lower.indexOf(" on ", object.end);
  const fromMarker = lower.indexOf(" from ", object.end);
  const timeMarker =
    onMarker < 0 ? fromMarker : fromMarker < 0 ? onMarker : Math.min(onMarker, fromMarker);
  const placeMarker = lower.indexOf(" at ", object.end);

  if (placeMarker >= 0 && (timeMarker < 0 || placeMarker < timeMarker)) {
    const valueStart = placeMarker + 4;
    const boundaryCandidates = [timeMarker, optionsStart, input.length].filter(
      (candidate) => candidate >= valueStart,
    );
    const valueEnd = trimRangeEnd(input, valueStart, Math.min(...boundaryCandidates));
    if (valueEnd > valueStart) {
      sections.push(
        Object.freeze({
          kind: "place",
          start: valueStart,
          end: semanticEnd(input, valueStart, valueEnd),
          text: sectionText(input, valueStart, valueEnd, true),
        }),
      );
    }
  }

  if (timeMarker >= 0) {
    const clauseStart = timeMarker + 1;
    const clauseEnd = trimRangeEnd(
      input,
      clauseStart,
      optionsStart >= clauseStart ? optionsStart : input.length,
    );
    if (clauseEnd > clauseStart) {
      sections.push(
        Object.freeze({
          kind: "time",
          start: clauseStart,
          end: semanticEnd(input, clauseStart, clauseEnd),
          text: sectionText(input, clauseStart, clauseEnd),
        }),
      );
    }
  }

  if (optionsStart >= 0) {
    const optionsClose = structuralComposerText(input).indexOf("]", optionsStart + 1);
    const bodyEnd = optionsClose >= 0 ? optionsClose : input.length;
    const body = input.slice(optionsStart + 1, bodyEnd);
    const optionEntries = composerPropertyEntries(body);
    const categoryEntry = optionEntries.find((entry) =>
      /^(?:category|categories)$/i.test(entry.key),
    );
    if (categoryEntry) {
      const rawStart = optionsStart + 1 + categoryEntry.valueStart;
      for (const range of composerDelimitedRanges(input, rawStart, categoryEntry.rawValue)) {
        sections.push(
          Object.freeze({
            kind: "category",
            start: range.start,
            end: semanticEnd(input, range.start, range.end),
            text: sectionText(input, range.start, range.end, true),
            index: range.index,
          }),
        );
      }
    }

    const tagsEntry = optionEntries.find((entry) => /^tags$/i.test(entry.key));
    if (tagsEntry) {
      const rawStart = optionsStart + 1 + tagsEntry.valueStart;
      for (const range of composerDelimitedRanges(input, rawStart, tagsEntry.rawValue)) {
        sections.push(
          Object.freeze({
            kind: "tag",
            start: range.start,
            end: semanticEnd(input, range.start, range.end),
            text: sectionText(input, range.start, range.end, true),
            index: range.index,
          }),
        );
      }
    }
  }

  return Object.freeze(sections);
}

export function projectOccurrenceInvestigation(input: string): OccurrenceInvestigationProjection {
  const qualifiers: OccurrenceInvestigativeQualifier[] = [];
  const sections = composerEditableSections(input);
  const claimedOperators = new Set<number>();

  for (const section of sections) {
    const operatorIndex = section.end;
    if (input[operatorIndex] !== "?" || questionMarkIsEscaped(input, operatorIndex)) {
      continue;
    }
    const end = operatorIndex + 1;
    const rawText = input.slice(section.start, end);
    const trimmedEnd = input.trimEnd().length;
    const scope =
      operatorIndex === trimmedEnd - 1 && ["place", "time"].includes(section.kind)
        ? "ambiguous"
        : "section";
    qualifiers.push(
      Object.freeze({
        id: `${section.kind}:${section.start}:${end}`,
        section: section.kind,
        start: section.start,
        end,
        operatorIndex,
        rawText,
        normalizedText: section.text,
        scope,
      }),
    );
    claimedOperators.add(operatorIndex);
  }

  const trimmedEnd = input.trimEnd().length;
  const finalOperator = trimmedEnd - 1;
  const detachedSentenceQuestion =
    finalOperator >= 0 &&
    input[finalOperator] === "?" &&
    !questionMarkIsEscaped(input, finalOperator) &&
    !claimedOperators.has(finalOperator) &&
    /\s/.test(input[finalOperator - 1] ?? "");
  if (detachedSentenceQuestion) {
    qualifiers.push(
      Object.freeze({
        id: `sentence:0:${input.length}`,
        section: "sentence",
        start: 0,
        end: input.length,
        operatorIndex: finalOperator,
        rawText: input,
        normalizedText: input.slice(0, finalOperator).trimEnd(),
        scope: "sentence",
      }),
    );
  }

  return Object.freeze({
    qualifiers: Object.freeze(qualifiers),
    sentenceQuestion: detachedSentenceQuestion,
    hasAmbiguity: qualifiers.some((qualifier) => qualifier.scope === "ambiguous"),
  });
}

function stripInvestigativeOperators(
  input: string,
  qualifiers: readonly OccurrenceInvestigativeQualifier[],
): string {
  const operators = [...new Set(qualifiers.map((qualifier) => qualifier.operatorIndex))].sort(
    (left, right) => right - left,
  );
  let result = input;
  for (const operatorIndex of operators) {
    result = result.slice(0, operatorIndex) + result.slice(operatorIndex + 1);
  }
  return result;
}

function normalizedMatchText(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}@]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function editDistance(left: string, right: string): number {
  if (left === right) return 0;
  if (!left) return right.length;
  if (!right) return left.length;
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    // Both rows are dense: the current prefix and all previous columns exist.
    for (let column = 1; column <= right.length; column += 1) {
      const insertion = current[column - 1];
      const deletion = previous[column];
      const substitution = previous[column - 1];
      if (insertion === undefined || deletion === undefined || substitution === undefined) {
        throw new Error("Incomplete edit-distance row");
      }
      current[column] = Math.min(
        insertion + 1,
        deletion + 1,
        substitution + (left[row - 1] === right[column - 1] ? 0 : 1),
      );
    }
    previous.splice(0, previous.length, ...current);
  }
  const distance = previous[right.length];
  if (distance === undefined) throw new Error("Incomplete edit-distance result");
  return distance;
}

function entityReferenceNeedsCanonicalId(
  entity: ComposerEntityOption,
  entities: readonly ComposerEntityOption[],
): boolean {
  const key = normalizedMatchText(entity.name);
  if (!key) return true;
  let matches = 0;
  for (const candidate of entities) {
    if (
      [candidate.name, ...(candidate.alternateNames ?? [])].some(
        (name) => normalizedMatchText(name) === key,
      )
    ) {
      matches += 1;
      if (matches > 1) return true;
    }
  }
  return false;
}

function nearestMatchScore(query: string, candidates: readonly string[]): number {
  const needle = normalizedMatchText(query);
  if (!needle) return 0;
  let best = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const value = normalizedMatchText(candidate);
    if (!value) continue;
    if (value === needle) return 0;
    if (value.startsWith(needle) || needle.startsWith(value)) best = Math.min(best, 0.5);
    else if (value.includes(needle) || needle.includes(value)) best = Math.min(best, 1);
    const distance = editDistance(needle, value) / Math.max(needle.length, value.length, 1);
    best = Math.min(best, 2 + distance);
  }
  return best;
}

function cursorEntitySuggestions(
  section: ComposerCursorSection,
  entities: readonly ComposerEntityOption[],
  identityEntities = entities,
): readonly ComposerSuggestion[] {
  const ranked = entities
    .map((entity) => ({
      entity,
      score: nearestMatchScore(section.text, [
        entity.name,
        `@${entity.id}`,
        ...(entity.alternateNames ?? []),
      ]),
    }))
    .sort(
      (left, right) =>
        left.score - right.score || left.entity.name.localeCompare(right.entity.name),
    )
    .slice(0, 8)
    .map(({ entity }) => {
      const canonicalReferenceRequired = entityReferenceNeedsCanonicalId(entity, identityEntities);
      return {
        kind: "entity" as const,
        label: entity.name,
        detail: canonicalReferenceRequired
          ? `nearest ${section.kind} · ${entity.type || "entity"} · ${entity.id}`
          : `nearest ${section.kind} · ${entity.type || "entity"}`,
        ...(entity.icon ? { icon: entity.icon } : {}),
        ...(composerEntityColor(entity) ? { color: composerEntityColor(entity) } : {}),
        insertText: canonicalReferenceRequired ? `@${entity.id}` : quoteComposerName(entity.name),
        replaceRange: Object.freeze({ start: section.start, end: section.end }),
      };
    });

  if (section.text.startsWith("@")) return uniqueSuggestions(ranked);
  const inferred = suggestSemanticIcon({ name: section.text, type: "object" });
  const exact = entities.some((entity) =>
    [entity.name, ...(entity.alternateNames ?? [])].some(
      (name) => normalizedMatchText(name) === normalizedMatchText(section.text),
    ),
  );
  if (!inferred || exact || !section.text.trim()) return uniqueSuggestions(ranked);

  return uniqueSuggestions([
    {
      kind: "entity",
      label: `Use “${section.text.trim()}”`,
      detail: `new entity · suggested ${inferred.icon} icon`,
      icon: inferred.icon,
      insertText: `${quoteComposerName(section.text.trim())}(icon: ${inferred.icon})`,
      replaceRange: Object.freeze({ start: section.start, end: section.end }),
    },
    ...ranked,
  ]);
}

function cursorPredicateSuggestions(
  section: ComposerCursorSection,
  projectPredicates: readonly (string | ComposerPredicateOption)[] = [],
): readonly ComposerSuggestion[] {
  const actions = [...availableActions(projectPredicates)];
  const exact = actions.find(
    (action) => normalizedMatchText(action.name) === normalizedMatchText(section.text),
  );
  // An exact action is already authored; alternatives should be useful for editing,
  // not merely spellings that look similar to the current action.
  const ranked = exact
    ? [exact, ...actions.filter((action) => action !== exact)]
    : actions.sort(
        (left, right) =>
          nearestMatchScore(section.text, [left.name]) -
            nearestMatchScore(section.text, [right.name]) || left.name.localeCompare(right.name),
      );
  return Object.freeze(
    ranked.slice(0, 8).map((action) => ({
      kind: "predicate" as const,
      label: action.name,
      detail: "nearest action",
      icon: action.icon ?? actionIconHint(action.name),
      ...(action.color ? { color: action.color } : {}),
      insertText: action.name,
      replaceRange: Object.freeze({ start: section.start, end: section.end }),
    })),
  );
}

function cursorPlaceSuggestions(
  section: ComposerCursorSection,
  places: readonly ComposerPlaceOption[],
): readonly ComposerSuggestion[] {
  const ranked = places
    .map((place) => ({
      place,
      score: nearestMatchScore(section.text, [place.name, `@${place.id}`]),
    }))
    .sort(
      (left, right) => left.score - right.score || left.place.name.localeCompare(right.place.name),
    )
    .slice(0, 8)
    .map(({ place }) => {
      const sameNameCount = places.filter(
        (candidate) => normalizedMatchText(candidate.name) === normalizedMatchText(place.name),
      ).length;
      return {
        kind: "place" as const,
        label: place.name,
        detail: sameNameCount > 1 ? `nearest place · ${place.id}` : "nearest place",
        ...(place.icon ? { icon: place.icon } : {}),
        ...(normalizeComposerSemanticColor(place.color)
          ? { color: normalizeComposerSemanticColor(place.color) }
          : {}),
        insertText: sameNameCount > 1 ? `@${place.id}` : quoteComposerName(place.name),
        replaceRange: Object.freeze({ start: section.start, end: section.end }),
      };
    });

  if (section.text.startsWith("@")) return uniqueSuggestions(ranked);
  const inferred = suggestSemanticIconForPlace({ name: section.text });
  const exact = places.some(
    (place) => normalizedMatchText(place.name) === normalizedMatchText(section.text),
  );
  if (!inferred || exact || !section.text.trim()) return uniqueSuggestions(ranked);

  return uniqueSuggestions([
    {
      kind: "place",
      label: `Use “${section.text.trim()}”`,
      detail: `new place · suggested ${inferred.icon} icon`,
      icon: inferred.icon,
      insertText: quoteComposerName(section.text.trim()),
      replaceRange: Object.freeze({ start: section.start, end: section.end }),
    },
    ...ranked,
  ]);
}

export function occurrenceComposerSuggestions(
  input: string,
  options: {
    readonly entities: readonly ComposerEntityOption[];
    readonly places: readonly ComposerPlaceOption[];
    readonly categories: readonly ComposerCategoryOption[];
    readonly timelineDefault?: string | null;
    readonly locationDefault?: string | null;
    readonly preferredEntityIds?: readonly string[];
    readonly predicates?: readonly (string | ComposerPredicateOption)[];
    readonly tags?: readonly (string | ComposerTagOption)[];
    readonly cursorOffset?: number | null;
  },
): readonly ComposerSuggestion[] {
  const parsed = parseOccurrenceSentence(input);
  const cursorOffset =
    options.cursorOffset === null || options.cursorOffset === undefined
      ? input.length
      : Math.max(0, Math.min(input.length, options.cursorOffset));
  const prefix = input.slice(0, cursorOffset);
  const token = currentToken(prefix);
  const editableSections = composerEditableSections(input);
  const defaultTail =
    options.cursorOffset == null &&
    parsed.stage === "complete" &&
    Boolean(parsed.object) &&
    (!options.entities.length ||
      options.entities.some(
        (entity) =>
          normalizedMatchText(entity.name) === normalizedMatchText(parsed.object?.name ?? "") ||
          parsed.object?.name === `@${entity.id}`,
      ));
  const editableSection = editableSections.find(
    (section) =>
      cursorOffset >= section.start &&
      cursorOffset <= section.end &&
      !(defaultTail && section.kind === "object" && section.end === input.length),
  );

  const structuralPrefix = structuralComposerText(prefix);
  if (/\([^)]*$/.test(structuralPrefix)) {
    const iconValueActive = /(?:^|[,(])\s*icon\s*:\s*[^,)]*$/i.test(structuralPrefix);
    const properties = iconValueActive
      ? ENTITY_ICON_PROPERTY_SUGGESTIONS
      : ENTITY_PROPERTY_SUGGESTIONS;
    return Object.freeze(
      properties
        .filter((property) => !token || property.toLocaleLowerCase().includes(token))
        .map((property) => ({
          kind: "property" as const,
          label: property,
          detail: iconValueActive ? "semantic icon" : "entity property",
          ...(iconValueActive ? { icon: property.replace(/^icon:\s*/, "") } : {}),
          insertText: property,
        })),
    );
  }

  // "[categories: ]" with the caret after "]" is still an open list; read it without the "]".
  const openTrailingOption =
    cursorOffset === input.length && /\[[^\]]*(?::|\|)\s*\]$/.test(structuralPrefix);
  const optionPrefix = openTrailingOption ? prefix.slice(0, -1) : prefix;
  if (/\[[^\]]*$/.test(structuralComposerText(optionPrefix))) {
    const optionStart = structuralComposerText(optionPrefix).lastIndexOf("[");
    const optionText = optionPrefix.slice(optionStart + 1);
    const activeProperty = splitComposerDelimited(optionText, ",").at(-1) ?? "";
    const categoryMatch = activeProperty.match(/^\s*categor(?:y|ies)\s*:\s*(.*)$/is);
    const tagMatch = activeProperty.match(/^\s*tags\s*:\s*(.*)$/is);
    const draftOptions = composerDraftOptions(input);
    const partialOptionRange = (kind: "category" | "tag", choices: readonly string[]) => {
      if (editableSection?.kind !== kind) return undefined;
      const key = normalizedMatchText(editableSection.text);
      if (!key) return undefined;
      const isExisting = choices.some((choice) => normalizedMatchText(choice) === key);
      const isInteriorEdit =
        options.cursorOffset != null && /^\s*[,|]/.test(input.slice(editableSection.end));
      if (isExisting && !isInteriorEdit) return undefined;
      return Object.freeze({ start: editableSection.start, end: editableSection.end });
    };

    if (tagMatch) {
      const rawTags = tagMatch[1] ?? "";
      const selectedTags = draftOptions.tags;
      const selectedKeys = new Set(selectedTags.map(normalizedMatchText));
      const tagOptions = (options.tags ?? [])
        .map(normalizeTagOption)
        .filter((tag): tag is ComposerTagOption => Boolean(tag));
      const partialRange = partialOptionRange(
        "tag",
        tagOptions.map((option) => option.label),
      );
      const lastTag = normalizedMatchText(splitComposerDelimited(rawTags, "|").at(-1) ?? "");
      const activeTag =
        tagOptions.some((tag) => normalizedMatchText(tag.label) === lastTag) ||
        (editableSection?.kind === "tag" && !partialRange)
          ? ""
          : lastTag;
      return uniqueSuggestions(
        tagOptions
          .filter(
            (tag) =>
              !activeTag ||
              selectedKeys.has(normalizedMatchText(tag.label)) ||
              normalizedMatchText(tag.label).includes(activeTag),
          )
          .slice(0, 10)
          .map((tag) => ({
            kind: "tag" as const,
            label: tag.label,
            detail: selectedKeys.has(normalizedMatchText(tag.label)) ? "selected tag" : "tag",
            ...(tag.icon ? { icon: tag.icon } : {}),
            ...(tag.color ? { color: tag.color } : {}),
            insertText: quoteComposerName(tag.label),
            ...(partialRange &&
            !selectedKeys.has(normalizedMatchText(tag.label)) &&
            (!activeTag || normalizedMatchText(tag.label).includes(lastTag))
              ? { replaceRange: partialRange }
              : {}),
            multiSelect: true,
            selected: selectedKeys.has(normalizedMatchText(tag.label)),
          })),
      );
    }

    const rawCategories = categoryMatch?.[1] ?? "";
    const selectedCategories = draftOptions.categories;
    const selectedKeys = new Set(selectedCategories.map(normalizedMatchText));
    const partialRange = partialOptionRange(
      "category",
      options.categories.map((option) => option.name),
    );
    const lastCategory = normalizedMatchText(
      splitComposerDelimited(rawCategories, "|").at(-1) ?? "",
    );
    const activeCategory =
      options.categories.some((category) => normalizedMatchText(category.name) === lastCategory) ||
      (editableSection?.kind === "category" && !partialRange)
        ? ""
        : lastCategory;
    const categorySuggestions = options.categories
      .filter(
        (category) =>
          !activeCategory ||
          selectedKeys.has(normalizedMatchText(category.name)) ||
          normalizedMatchText(category.name).includes(activeCategory),
      )
      .slice(0, 10)
      .map((category) => ({
        kind: "category" as const,
        label: category.name,
        detail: selectedKeys.has(normalizedMatchText(category.name))
          ? "selected category"
          : "category",
        ...(category.icon ? { icon: category.icon } : {}),
        ...(normalizeComposerSemanticColor(category.color)
          ? { color: normalizeComposerSemanticColor(category.color) }
          : {}),
        insertText: quoteComposerName(category.name),
        ...(partialRange &&
        !selectedKeys.has(normalizedMatchText(category.name)) &&
        (!activeCategory || normalizedMatchText(category.name).includes(lastCategory))
          ? { replaceRange: partialRange }
          : {}),
        multiSelect: true,
        selected: selectedKeys.has(normalizedMatchText(category.name)),
      }));

    if (categoryMatch) return uniqueSuggestions(categorySuggestions);

    return uniqueSuggestions(categorySuggestions);
  }

  // An unquoted multi-word object is temporarily parsed as its first token plus
  // unexpected tail text. Only replace that tail if a known entity matches the full
  // fragment, never by guessing away later grammar or explicit authoring syntax.
  const objectSection = editableSections.find((section) => section.kind === "object");
  if (
    parsed.stage === "object" &&
    objectSection &&
    cursorOffset === input.length &&
    objectSection.end < cursorOffset &&
    !parsed.place &&
    !parsed.time &&
    !parsed.options.categories.length &&
    !parsed.options.tags.length
  ) {
    const fragment = input.slice(objectSection.start, cursorOffset);
    if (!/[@"()[\]?!]/.test(fragment) && fragment === fragment.trimEnd()) {
      const query = normalizedMatchText(fragment);
      const matching = options.entities.filter((entity) =>
        [entity.name, ...(entity.alternateNames ?? [])].some((name) =>
          normalizedMatchText(name).startsWith(query),
        ),
      );
      if (query && matching.length) {
        const insertTexts = new Set(
          matching.map((entity) =>
            entityReferenceNeedsCanonicalId(entity, options.entities)
              ? `@${entity.id}`
              : quoteComposerName(entity.name),
          ),
        );
        return Object.freeze(
          cursorEntitySuggestions(
            { kind: "object", start: objectSection.start, end: cursorOffset, text: fragment },
            matching,
            options.entities,
          ).filter((suggestion) => insertTexts.has(suggestion.insertText)),
        );
      }
    }
  }

  const cursorSection = composerCursorSection(input, cursorOffset);
  if (editableSection?.kind === "subject" || editableSection?.kind === "object") {
    return cursorEntitySuggestions(
      Object.freeze({
        kind: editableSection.kind,
        start: editableSection.start,
        end: editableSection.end,
        text: editableSection.text,
      }),
      options.entities,
    );
  }
  if (editableSection?.kind === "predicate") {
    return cursorPredicateSuggestions(
      Object.freeze({
        kind: "predicate",
        start: editableSection.start,
        end: editableSection.end,
        text: editableSection.text,
      }),
      options.predicates,
    );
  }
  if (editableSection?.kind === "place") {
    return cursorPlaceSuggestions(
      Object.freeze({
        kind: "place",
        start: editableSection.start,
        end: editableSection.end,
        text: editableSection.text,
      }),
      options.places,
    );
  }
  if (cursorSection.kind === "subject" || (cursorSection.kind === "object" && !defaultTail)) {
    return cursorEntitySuggestions(cursorSection, options.entities);
  }
  if (cursorSection.kind === "predicate") {
    return cursorPredicateSuggestions(cursorSection, options.predicates);
  }
  if (cursorSection.kind === "place") {
    return cursorPlaceSuggestions(cursorSection, options.places);
  }
  if (
    (cursorSection.kind === "time" || editableSection?.kind === "time") &&
    options.timelineDefault
  ) {
    const editableTime =
      editableSection?.kind === "time"
        ? editableSection
        : Object.freeze({
            start: cursorSection.start,
            end: cursorSection.end,
          });
    return Object.freeze([
      {
        kind: "time" as const,
        label: options.timelineDefault,
        detail: "current timeline center",
        icon: "milestone",
        insertText:
          editableSection?.kind === "time"
            ? `on ${options.timelineDefault}`
            : options.timelineDefault,
        replaceRange: Object.freeze({ start: editableTime.start, end: editableTime.end }),
      },
    ]);
  }

  if (parsed.stage === "subject" || parsed.stage === "object") {
    const preferredEntityIds = options.preferredEntityIds ?? [];
    const priority = new Map(preferredEntityIds.map((id, index) => [id, index] as const));
    const entitySuggestions = [...options.entities]
      .sort(
        (left, right) =>
          (priority.get(left.id) ?? Number.MAX_SAFE_INTEGER) -
          (priority.get(right.id) ?? Number.MAX_SAFE_INTEGER),
      )
      .filter((entity) => {
        if (!token) return true;
        return [entity.name, ...(entity.alternateNames ?? [])].some((name) =>
          name.toLocaleLowerCase().includes(token),
        );
      })
      .slice(0, 12)
      .map((entity) => {
        const canonicalReferenceRequired = entityReferenceNeedsCanonicalId(
          entity,
          options.entities,
        );
        return {
          kind: "entity" as const,
          label: entity.name,
          detail: canonicalReferenceRequired
            ? `${entity.type || "entity"} · ${entity.id}`
            : entity.type || "entity",
          ...(entity.icon ? { icon: entity.icon } : {}),
          ...(composerEntityColor(entity) ? { color: composerEntityColor(entity) } : {}),
          insertText: canonicalReferenceRequired ? `@${entity.id}` : quoteComposerName(entity.name),
        };
      });
    return uniqueSuggestions(entitySuggestions);
  }

  if (parsed.stage === "predicate") {
    return Object.freeze(
      availableActions(options.predicates)
        .filter((action) => !token || action.name.toLocaleLowerCase().includes(token))
        .slice(0, 12)
        .map((action) => ({
          kind: "predicate" as const,
          label: action.name,
          detail: "action",
          icon: action.icon ?? actionIconHint(action.name),
          ...(action.color ? { color: action.color } : {}),
          insertText: action.name,
        })),
    );
  }

  const placeSuggestions = options.places.slice(0, 10).map((place) => {
    const sameNameCount = options.places.filter(
      (candidate) => candidate.name.toLocaleLowerCase() === place.name.toLocaleLowerCase(),
    ).length;
    return {
      kind: "place" as const,
      label: place.name,
      detail: sameNameCount > 1 ? `place · ${place.id}` : "place",
      ...(place.icon ? { icon: place.icon } : {}),
      ...(normalizeComposerSemanticColor(place.color)
        ? { color: normalizeComposerSemanticColor(place.color) }
        : {}),
      insertText: sameNameCount > 1 ? `at @${place.id}` : `at ${quoteComposerName(place.name)}`,
    };
  });
  const contextSuggestions: ComposerSuggestion[] = [];
  if (!parsed.place) {
    if (options.locationDefault) {
      contextSuggestions.push({
        kind: "place",
        label: options.locationDefault,
        detail: "current World center",
        insertText: "",
      });
    }
    contextSuggestions.push(...placeSuggestions);
  }
  if (!parsed.time && options.timelineDefault) {
    contextSuggestions.push({
      kind: "time",
      label: options.timelineDefault,
      detail: "current timeline center",
      insertText: `on ${options.timelineDefault}`,
    });
  }
  const selectedCategoryKeys = new Set(parsed.options.categories.map(normalizedMatchText));
  contextSuggestions.push(
    ...options.categories.slice(0, 8).map((category) => ({
      kind: "category" as const,
      label: category.name,
      detail: selectedCategoryKeys.has(normalizedMatchText(category.name))
        ? "selected category"
        : "occurrence category",
      ...(category.icon ? { icon: category.icon } : {}),
      ...(normalizeComposerSemanticColor(category.color)
        ? { color: normalizeComposerSemanticColor(category.color) }
        : {}),
      insertText: quoteComposerName(category.name),
      multiSelect: true,
      selected: selectedCategoryKeys.has(normalizedMatchText(category.name)),
    })),
  );

  const selectedTagKeys = new Set(parsed.options.tags.map(normalizedMatchText));
  contextSuggestions.push(
    ...(options.tags ?? [])
      .map(normalizeTagOption)
      .filter((tag): tag is ComposerTagOption => Boolean(tag))
      .slice(0, 8)
      .map((tag) => ({
        kind: "tag" as const,
        label: tag.label,
        detail: selectedTagKeys.has(normalizedMatchText(tag.label))
          ? "selected tag"
          : "occurrence tag",
        ...(tag.icon ? { icon: tag.icon } : {}),
        ...(tag.color ? { color: tag.color } : {}),
        insertText: quoteComposerName(tag.label),
        multiSelect: true,
        selected: selectedTagKeys.has(normalizedMatchText(tag.label)),
      })),
  );
  return uniqueSuggestions(contextSuggestions);
}

function composerOptionSentence(
  input: string,
  categories: readonly string[],
  tags: readonly string[],
  options: { readonly includeEmptyTags?: boolean } = {},
): { readonly value: string; readonly categoryEnd: number; readonly tagEnd: number } {
  const open = structuralComposerText(input, true).lastIndexOf("[");
  const close = open >= 0 ? structuralComposerText(input).indexOf("]", open + 1) : -1;
  const base = (open >= 0 ? input.slice(0, open) : input).trimEnd();
  const parts: string[] = [];
  let categoryEnd = -1;
  let tagEnd = -1;
  const normalizedCategories = [
    ...new Set(categories.map((value) => value.trim()).filter(Boolean)),
  ];
  const normalizedTags = [...new Set(tags.map((value) => value.trim()).filter(Boolean))];

  if (normalizedCategories.length) {
    const key = normalizedCategories.length > 1 ? "categories" : "category";
    parts.push(`${key}: ${composerListSyntax(normalizedCategories)}`);
  }
  if (normalizedTags.length || options.includeEmptyTags) {
    parts.push(`tags: ${composerListSyntax(normalizedTags)}`);
  }

  if (!parts.length) {
    return Object.freeze({ value: base, categoryEnd: base.length, tagEnd: base.length });
  }

  const block = `[${parts.join(", ")}]`;
  const value = `${base}${base ? " " : ""}${block}`;
  const blockStart = base.length + (base ? 2 : 1);
  const categoryPart = parts.find((part) => /^categor(?:y|ies):/i.test(part));
  const tagPart = parts.find((part) => /^tags:/i.test(part));
  if (categoryPart) {
    const offset = value.indexOf(categoryPart, blockStart);
    categoryEnd = offset + categoryPart.length;
  }
  if (tagPart) {
    const offset = value.indexOf(tagPart, blockStart);
    tagEnd = offset + tagPart.length;
  }

  // Preserve trailing non-option text only when a caller supplied it intentionally.
  // Canonical composer options are terminal, so text after a closed option block is discarded.
  void close;
  return Object.freeze({
    value,
    categoryEnd: categoryEnd >= 0 ? categoryEnd : value.length,
    tagEnd: tagEnd >= 0 ? tagEnd : value.length,
  });
}

export function toggleComposerMultiOption(
  input: string,
  kind: "category" | "tag",
  value: string,
  replaceRange?: Readonly<{ start: number; end: number }>,
): ComposerSuggestionApplication {
  const normalized = value.trim();
  if (!normalized) return Object.freeze({ value: input, cursorOffset: input.length });
  const section =
    replaceRange &&
    composerEditableSections(input).find(
      (candidate) =>
        candidate.kind === kind &&
        candidate.start === replaceRange.start &&
        candidate.end === replaceRange.end,
    );
  if (section) {
    const source =
      input.slice(0, section.start) + composerListSyntax([normalized]) + input.slice(section.end);
    const draft = composerDraftOptions(source);
    const result = composerOptionSentence(source, draft.categories, draft.tags);
    return Object.freeze({
      value: result.value,
      cursorOffset: kind === "category" ? result.categoryEnd : result.tagEnd,
    });
  }
  const source = input;
  const draftOptions = composerDraftOptions(source);
  const current = kind === "category" ? [...draftOptions.categories] : [...draftOptions.tags];
  const key = normalizedMatchText(normalized);
  const existingIndex = current.findIndex((entry) => normalizedMatchText(entry) === key);
  if (existingIndex >= 0) current.splice(existingIndex, 1);
  else current.push(normalized);

  const categories = kind === "category" ? current : [...draftOptions.categories];
  const tags = kind === "tag" ? current : [...draftOptions.tags];
  const result = composerOptionSentence(source, categories, tags);
  return Object.freeze({
    value: result.value,
    cursorOffset: kind === "category" ? result.categoryEnd : result.tagEnd,
  });
}

export function advanceComposerMultiOption(
  input: string,
  kind: "category" | "tag",
): ComposerSuggestionApplication {
  const draftOptions = composerDraftOptions(input);
  if (kind === "category") {
    const result = composerOptionSentence(input, draftOptions.categories, draftOptions.tags, {
      includeEmptyTags: true,
    });
    return Object.freeze({ value: result.value, cursorOffset: result.tagEnd });
  }
  const result = composerOptionSentence(input, draftOptions.categories, draftOptions.tags);
  return Object.freeze({ value: result.value, cursorOffset: result.value.length });
}

export function composerCompletionSuffix(
  input: string,
  suggestion: ComposerSuggestion | null | undefined,
): string {
  if (!suggestion) return "";
  const trimmed = input.trimEnd();
  const inputParts = trimmed.split(/\s+/);
  for (const candidate of [suggestion.label, suggestion.insertText]) {
    const candidateLower = candidate.toLocaleLowerCase();
    for (let start = 0; start < inputParts.length; start += 1) {
      const fragment = inputParts
        .slice(start)
        .join(" ")
        .replace(/^[@"'([]+/, "");
      if (!fragment) continue;
      if (candidateLower.startsWith(fragment.toLocaleLowerCase())) {
        return candidate.slice(fragment.length);
      }
    }
  }
  return "";
}

export function replaceComposerTail(
  input: string,
  insertText: string,
  stage: OccurrenceComposerStage,
): string {
  if (!insertText) return input;
  const trimmed = input.trimEnd();

  const structural = structuralComposerText(trimmed);
  const openEntityProperties = structural.lastIndexOf("(");
  const closeEntityProperties = structural.lastIndexOf(")");
  if (openEntityProperties > closeEntityProperties) {
    const prefix = trimmed.slice(0, openEntityProperties + 1);
    const current = trimmed.slice(openEntityProperties + 1);
    const comma = structuralComposerText(current).lastIndexOf(",");
    const retained = comma >= 0 ? current.slice(0, comma + 1) : "";
    return `${prefix}${retained}${retained ? " " : ""}${insertText}`;
  }

  const openOptions = structuralComposerText(trimmed, true).lastIndexOf("[");
  const closeOptions = structural.lastIndexOf("]");
  if (openOptions > closeOptions) {
    const prefix = trimmed.slice(0, openOptions + 1);
    const current = trimmed.slice(openOptions + 1);
    const comma = structuralComposerText(current).lastIndexOf(",");
    const retained = comma >= 0 ? current.slice(0, comma + 1) : "";
    return `${prefix}${retained}${retained ? " " : ""}${insertText}`;
  }

  if (stage === "subject") return `${insertText} `;
  if (stage === "predicate" || stage === "object") {
    // At these parser stages there is no predicate/object token yet. Explicit suggestion
    // acceptance must append the next grammar component instead of reconstructing or
    // trimming the already-accepted prefix (which can contain quoted/multi-word entities
    // or canonical @ids).
    return `${trimmed}${trimmed ? " " : ""}${insertText} `;
  }
  const separator = trimmed ? " " : "";
  return `${trimmed}${separator}${insertText} `;
}

export interface ComposerSuggestionApplication {
  readonly value: string;
  readonly cursorOffset: number;
}

export function acceptComposerSuggestion(
  input: string,
  suggestion: ComposerSuggestion,
  stage: OccurrenceComposerStage,
): ComposerSuggestionApplication {
  if (suggestion.multiSelect && (suggestion.kind === "category" || suggestion.kind === "tag")) {
    const accepted = toggleComposerMultiOption(
      input,
      suggestion.kind,
      suggestion.label,
      suggestion.replaceRange,
    );
    if (suggestion.replaceRange) return accepted;
    const value = accepted.value + " ";
    return Object.freeze({ value, cursorOffset: value.length });
  }
  if (!suggestion.insertText) {
    return Object.freeze({ value: input, cursorOffset: input.length });
  }

  const range = suggestion.replaceRange;
  if (!range) {
    const value = replaceComposerTail(input, suggestion.insertText, stage);
    return Object.freeze({ value, cursorOffset: value.length });
  }

  const before = input.slice(0, range.start);
  const after = input.slice(range.end);
  const terminalGrammarSuggestion =
    range.end === input.length &&
    (suggestion.kind === "entity" ||
      suggestion.kind === "predicate" ||
      suggestion.kind === "place" ||
      suggestion.kind === "time");
  const separator = terminalGrammarSuggestion && !suggestion.insertText.endsWith(" ") ? " " : "";
  const value = `${before}${suggestion.insertText}${separator}${after}`;
  return Object.freeze({
    value,
    cursorOffset: range.start + suggestion.insertText.length + separator.length,
  });
}
