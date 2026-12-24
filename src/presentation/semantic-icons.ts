export const SEMANTIC_ICON_NAMES = Object.freeze([
  "milestone",
  "decision",
  "evidence",
  "newspaper",
  "person",
  "group",
  "place",
  "media",
  "relation",
  "note",
  "home",
  "danger",
  "magic",
  "search",
  "crown",
  "object",
  "pig",
  "wolf",
  "straw",
  "sticks",
  "bricks",
  "mirror",
  "apple",
  "axe",
  "pickaxe",
  "laces",
  "comb",
  "coffin",
  "disguise",
  "slipper",
  "carriage",
  "pumpkin",
  "gown",
  "trumpet",
  "hood",
  "elder",
  "child",
  "witch",
  "merchant",
  "giant",
  "beanstalk",
  "goose",
  "hair",
  "frog",
  "ball",
  "spindle",
  "baby",
  "parent",
  "forest",
  "road",
  "meadow",
  "garden",
  "field",
  "tower",
  "well",
  "room",
  "kitchen",
  "gate",
  "market",
  "castle",
  "city",
  "town",
  "village",
  "airport",
  "region",
  "view",
  "organization",
  "authority",
  "court",
  "statement",
  "detention",
  "flight",
  "money",
  "message",
  "call",
  "protection",
  "vehicle",
  "train",
  "ship",
  "clock",
  "question",
  "flag",
] as const);

/**
 * Glyphs drawn for the sample stories (fairy-tale props and characters). They stay registered so
 * existing files keep rendering, but new files use the core vocabulary (docs/ICON-RULES.md).
 */
export type SemanticIconName = (typeof SEMANTIC_ICON_NAMES)[number];

export const LEGACY_STORY_ICONS: readonly SemanticIconName[] = Object.freeze([
  "magic",
  "crown",
  "pig",
  "wolf",
  "straw",
  "sticks",
  "bricks",
  "mirror",
  "apple",
  "axe",
  "pickaxe",
  "laces",
  "comb",
  "slipper",
  "carriage",
  "pumpkin",
  "gown",
  "trumpet",
  "hood",
  "elder",
  "witch",
  "merchant",
  "giant",
  "beanstalk",
  "goose",
  "hair",
  "frog",
  "ball",
  "spindle",
  "baby",
] as SemanticIconName[]);

/** The one general vocabulary: every glyph that is not a story prop. */
export const CORE_SEMANTIC_ICONS: readonly SemanticIconName[] = Object.freeze(
  SEMANTIC_ICON_NAMES.filter((name) => !LEGACY_STORY_ICONS.includes(name)),
);

const SEMANTIC_ICON_SET = new Set<string>(SEMANTIC_ICON_NAMES);

const SEMANTIC_ICON_ALIASES = new Map<string, SemanticIconName>([
  ["user", "person"],
  ["human", "person"],
  ["people", "person"],
  ["team", "group"],
  ["organisation", "organization"],
  ["company", "organization"],
  ["institution", "organization"],
  ["building", "organization"],
  ["government", "authority"],
  ["police", "authority"],
  ["ministry", "authority"],
  ["agency", "authority"],
  ["tribunal", "court"],
  ["judge", "court"],
  ["killing", "coffin"],
  ["death", "coffin"],
  ["kidnapping", "detention"],
  ["arrest", "detention"],
  ["threat", "danger"],
  ["fraud", "disguise"],
  ["complaint", "statement"],
  ["testimony", "statement"],
  ["email", "message"],
  ["letter", "message"],
  ["phone", "call"],
  ["car", "vehicle"],
  ["airplane", "flight"],
  ["railway", "train"],
  ["ferry", "ship"],
  ["payment", "money"],
  ["asylum", "protection"],
  ["deadline", "clock"],
  ["hypothesis", "question"],
  ["finding", "flag"],
  ["artifact", "object"],
  ["artefact", "object"],
  ["thing", "object"],
  ["document", "evidence"],
  ["article", "evidence"],
  ["newsprint", "newspaper"],
  ["pdf", "evidence"],
  ["file", "evidence"],
  ["location", "place"],
  ["house", "home"],
  ["residence", "home"],
]);

/**
 * The kind of a place (`attributes.kind` on a place record) and the glyph its map marker shows.
 * Kinds are plain nouns; a kind without an entry here keeps the generic `place` pin glyph.
 */
const PLACE_KIND_ICONS = new Map<string, SemanticIconName>([
  ["country", "region"],
  ["region", "region"],
  ["state", "region"],
  ["province", "region"],
  ["department", "region"],
  ["district", "region"],
  ["city", "city"],
  ["capital", "city"],
  ["metropolis", "city"],
  ["town", "town"],
  ["village", "village"],
  ["municipality", "town"],
  ["airport", "airport"],
  ["airfield", "airport"],
  ["house", "home"],
  ["home", "home"],
  ["residence", "home"],
  ["dwelling", "home"],
  ["building", "organization"],
  ["office", "organization"],
  ["court", "court"],
  ["border", "gate"],
  ["gate", "gate"],
  ["road", "road"],
  ["route", "road"],
  ["market", "market"],
  ["forest", "forest"],
]);

const ENTITY_TYPE_DEFAULTS = new Map<string, SemanticIconName>([
  ["person", "person"],
  ["human", "person"],
  ["people", "person"],
  ["group", "group"],
  ["organization", "organization"],
  ["organisation", "organization"],
  ["company", "organization"],
  ["institution", "organization"],
  ["authority", "authority"],
  ["government", "authority"],
  ["agency", "authority"],
  ["court", "court"],
  ["team", "group"],
  ["object", "object"],
  ["artifact", "object"],
  ["artefact", "object"],
  ["thing", "object"],
  ["document", "evidence"],
  ["article", "evidence"],
  ["newsprint", "newspaper"],
  ["pdf", "evidence"],
  ["note", "evidence"],
  ["place", "place"],
  ["location", "place"],
]);

function normalizedKey(value: unknown): string {
  return typeof value === "string" ? value.trim().toLocaleLowerCase() : "";
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};
}

export function normalizeSemanticIconName(value: unknown): SemanticIconName | null {
  const key = normalizedKey(value);
  if (!key) return null;
  if (SEMANTIC_ICON_SET.has(key)) return key as SemanticIconName;
  return SEMANTIC_ICON_ALIASES.get(key) ?? null;
}

export function semanticIconLabel(value: unknown): string {
  const icon = normalizeSemanticIconName(value);
  if (!icon) return "";
  return icon.replaceAll("-", " ").replace(/\b\p{L}/gu, (letter) => letter.toLocaleUpperCase());
}

export function defaultSemanticIconForEntityType(value: unknown): SemanticIconName | null {
  return ENTITY_TYPE_DEFAULTS.get(normalizedKey(value)) ?? null;
}

/** Glyph for a place kind such as city, town, airport or house; null when the kind is unknown. */
export function semanticIconForPlaceKind(value: unknown): SemanticIconName | null {
  return PLACE_KIND_ICONS.get(normalizedKey(value)) ?? null;
}

export function normalizeEntityPresentationAttributes(value: unknown): Record<string, unknown> {
  const attributes = record(value);
  const style = record(attributes["style"]);
  const iconCandidate = style["icon"] ?? attributes["icon"];
  if (iconCandidate !== undefined && iconCandidate !== null && String(iconCandidate).trim()) {
    const canonical = normalizeSemanticIconName(iconCandidate);
    style["icon"] = canonical ?? String(iconCandidate).trim().slice(0, 48);
  }
  delete attributes["icon"];
  if (Object.keys(style).length > 0) attributes["style"] = style;
  else delete attributes["style"];
  return attributes;
}

/** Outline weight of every glyph, in 24-unit grid units. Renderers may vary it within the range. */
export const ICON_STROKE_WIDTH = Object.freeze({ default: 2, min: 1, max: 3 });

export function clampIconStrokeWidth(value: unknown): number {
  const number =
    typeof value === "number" && Number.isFinite(value) ? value : ICON_STROKE_WIDTH.default;
  return Math.min(ICON_STROKE_WIDTH.max, Math.max(ICON_STROKE_WIDTH.min, number));
}

/**
 * Icons that draw two things because one glyph cannot carry the meaning
 * (docs/ICON-RULES.md). Everything else is a single outline glyph.
 */
export const PAIRED_SEMANTIC_ICONS: readonly SemanticIconName[] = Object.freeze([
  "group",
  "parent",
  "relation",
]);
