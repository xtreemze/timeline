/**
 * Renderer-neutral node and edge styling shared by world and structure surfaces. Each object's own style (an entity or
 * relationship `attributes.style`, a place `style.marker`) overrides the
 * defaults; anything invalid or missing falls back to them.
 */

import {
  normalizeSemanticColorSource,
  type SemanticColorSource,
  type SemanticColorState,
  semanticColorHex,
  semanticHue,
  semanticThemeForSurface,
} from "../presentation/semantic-color.ts";

export type WorldNodeShape = "circle" | "square" | "diamond" | "hexagon" | "pin";

/** Theme colours, resolved by the host from its light/dark tokens. */
export interface WorldGraphPalette {
  readonly ink: string;
  readonly muted: string;
  readonly paper: string;
  readonly focus: string;
  readonly story: string;
  readonly line: string;
}

export const WORLD_LIGHT_PALETTE: WorldGraphPalette = Object.freeze({
  ink: "#171717",
  muted: "#6b6965",
  paper: "#fffdf9",
  focus: "#1d64d8",
  story: "#5b4ab8",
  line: "#d9d2c7",
});

export const WORLD_DARK_PALETTE: WorldGraphPalette = Object.freeze({
  ink: "#f1ede7",
  muted: "#aaa39a",
  paper: "#171716",
  focus: "#78a9ff",
  story: "#a79bf4",
  line: "#393633",
});

/**
 * Nodes share one physical footprint across rendering, picking, and collision.
 * The minimum 44px diameter is therefore visible rather than hidden inside a
 * larger interaction-only target.
 */
export const WORLD_NODE_SCALE = 1;
/** Minimum visible/touch/collision radius (44px diameter). */
export const WORLD_ENTITY_MIN_HIT_RADIUS_PX = 22;
/** Full pixel floor for visible world strokes across device pixel ratios. */
export const WORLD_MIN_VISIBLE_STROKE_PX = 1;
/** Slightly stronger default entity outline; authored widths still win. */
export const WORLD_NODE_DEFAULT_BORDER_WIDTH_PX = 2.5;

export interface WorldNodeStyle {
  readonly fill: string;
  readonly border: string;
  /** Theme-neutral glyph colour; quiet normally and high-contrast only when active. */
  readonly foreground: string;
  readonly borderWidth: number;
  readonly shape: WorldNodeShape;
  /** Icon name from the shared icon set, or null for no glyph. */
  readonly icon: string | null;
  /** Optional image URL drawn inside the marker instead of the icon. */
  readonly image: string | null;
  /** Marker radius in screen pixels. */
  readonly radius: number;
}

export interface WorldEdgeStyle {
  readonly color: string;
  readonly width: number;
  readonly dashed: boolean;
  readonly arrow: boolean;
}

const SHAPES: readonly WorldNodeShape[] = ["circle", "square", "diamond", "hexagon", "pin"];

/**
 * Radius multiplier that gives the common geometric shapes approximately the
 * same filled area for one authored semantic radius. Collision and marker
 * atlases use the same multiplier, so perceptual normalization never clips.
 */
export function worldNodeShapeVisualRadiusScale(shape: WorldNodeShape): number {
  switch (shape) {
    case "square":
      return Math.sqrt(Math.PI) / 2;
    case "diamond":
      return Math.sqrt(Math.PI / 2);
    case "hexagon":
      return Math.sqrt(Math.PI / ((3 * Math.sqrt(3)) / 2));
    default:
      return 1;
  }
}

/**
 * Authoritative screen-space marker radius. Rendering, picking/collision,
 * force layout, and relationship direction geometry must derive from this
 * footprint so they cannot drift independently.
 *
 * The hard collision footprint is exactly the rendered shape extent plus the
 * authored border. There is no hidden collision padding; connectivity spacing
 * is modeled separately by the force scene.
 */
export function worldNodeStyleFootprintRadiusPx(
  style: Pick<WorldNodeStyle, "radius" | "borderWidth" | "shape">,
): number {
  const bodyRadius = style.radius * worldNodeShapeVisualRadiusScale(style.shape);
  return bodyRadius + Math.max(0, style.borderWidth);
}

function record(value: unknown): Readonly<Record<string, unknown>> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : null;
}

function color(value: unknown): SemanticColorSource | null {
  return normalizeSemanticColorSource(value);
}

function number(value: unknown, min: number, max: number): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : null;
}

function text(value: unknown, max = 200): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

function styleOf(attributes: unknown): Readonly<Record<string, unknown>> {
  return record(record(attributes)?.["style"]) ?? {};
}

function semanticState(
  selected: boolean | undefined,
  emphasized: boolean | undefined,
  subdued = false,
): SemanticColorState {
  if (selected) return "active";
  if (emphasized) return "preview";
  return subdued ? "subdued" : "ambient";
}

function semanticPresentationColor(
  value: SemanticColorSource,
  palette: WorldGraphPalette,
  state: SemanticColorState,
  fallbackHue = 30,
): string {
  return semanticColorHex(value, semanticThemeForSurface(palette.paper), state, fallbackHue);
}

function defaultNodeFill(type: string, palette: WorldGraphPalette): string {
  switch (type) {
    case "event":
      return palette.focus;
    case "story":
      return palette.story;
    case "evidence":
      return "#8a4f2b";
    case "place":
      return "#3e6d5b";
    case "person":
      return "#4b5f86";
    case "organization":
      return "#6b526f";
    default:
      return "#5d6b82";
  }
}

function defaultNodeShape(type: string): WorldNodeShape {
  if (type === "event" || type === "evidence") return "diamond";
  if (type === "story" || type === "device" || type === "account") return "hexagon";
  if (type === "organization") return "square";
  return "circle";
}

export interface WorldNodeStyleInput {
  readonly type?: string;
  readonly attributes?: unknown;
  readonly selected?: boolean;
  /** Connected-neighborhood emphasis without changing canonical selection. */
  readonly emphasized?: boolean;
  readonly visualWeight?: number;
}

function worldNodeMetrics(input: WorldNodeStyleInput): {
  readonly radius: number;
  readonly borderWidth: number;
} {
  const own = styleOf(input.attributes);
  const baseRadius = Math.round(10 + Math.min(1, Math.max(0, input.visualWeight ?? 0)) * 2);
  // Portable marker semantics: `size` and `diameter` are visible diameters;
  // `radius` is the only radius-valued property. Authored geometry may grow a
  // node beyond the shared target, but may not make its physical footprint
  // smaller than the minimum touch/collision target.
  const authoredDiameter = number(own["size"], 8, 64) ?? number(own["diameter"], 8, 64);
  const authoredRadius =
    number(own["radius"], 4, 32) ?? (authoredDiameter === null ? null : authoredDiameter / 2);
  const resolvedRadius = Math.round(authoredRadius ?? baseRadius * WORLD_NODE_SCALE);
  const authoredBorderWidth =
    number(own["borderWidth"], 0, 8) ??
    number(own["strokeWidth"], 0, 8) ??
    WORLD_NODE_DEFAULT_BORDER_WIDTH_PX;
  return Object.freeze({
    // Interaction state is presentation-only. Never feed hover/selection into
    // visible geometry or collision/force footprints.
    radius: resolvedRadius,
    borderWidth: authoredBorderWidth,
  });
}

function worldNodeShape(input: WorldNodeStyleInput): WorldNodeShape {
  const type = (input.type ?? "").toLowerCase();
  const own = styleOf(input.attributes);
  const ownShape = text(own["shape"] ?? own["markerShape"], 16)?.toLowerCase();
  return SHAPES.includes(ownShape as WorldNodeShape)
    ? (ownShape as WorldNodeShape)
    : defaultNodeShape(type);
}

function worldNodeDisplayMetrics(input: WorldNodeStyleInput): {
  readonly radius: number;
  readonly borderWidth: number;
  readonly shape: WorldNodeShape;
} {
  const metrics = worldNodeMetrics(input);
  const shape = worldNodeShape(input);
  const shapeScale = worldNodeShapeVisualRadiusScale(shape);
  const footprintBorder = Math.max(0, metrics.borderWidth);
  const minimumBodyRadius = Math.max(
    0,
    (WORLD_ENTITY_MIN_HIT_RADIUS_PX - footprintBorder) / shapeScale,
  );
  return Object.freeze({
    // Whole-pixel body radii keep the marker atlas bounded while guaranteeing
    // that the full visible footprint is never smaller than the touch target.
    radius: Math.max(metrics.radius, Math.ceil(minimumBodyRadius)),
    borderWidth: metrics.borderWidth,
    shape,
  });
}

/** Full visible/touch/collision marker radius, including shape extent and border. */
export function worldNodeVisualFootprintRadiusPx(input: WorldNodeStyleInput): number {
  const metrics = worldNodeDisplayMetrics(input);
  return worldNodeStyleFootprintRadiusPx(metrics);
}

/**
 * Radius the spacing solver keeps clear around a node. Squares reach further
 * at their corners than their picking circle does, so two of them placed
 * diagonally would touch; other shapes already fit inside their footprint.
 */
export function worldNodeSpacingRadiusPx(input: WorldNodeStyleInput): number {
  const metrics = worldNodeDisplayMetrics(input);
  const footprint = worldNodeStyleFootprintRadiusPx(metrics);
  return metrics.shape === "square" ? footprint * WORLD_SQUARE_CORNER_REACH : footprint;
}

/** Rounded squares reach about this far beyond their equal-area footprint circle. */
const WORLD_SQUARE_CORNER_REACH = 1.12;

/** Collision and picking use the exact same radius as the rendered node. */
export function worldNodeFootprintRadiusPx(input: WorldNodeStyleInput): number {
  return worldNodeVisualFootprintRadiusPx(input);
}

export function worldNodeStyle(
  input: WorldNodeStyleInput,
  palette: WorldGraphPalette,
): WorldNodeStyle {
  const type = (input.type ?? "").toLowerCase();
  const own = styleOf(input.attributes);
  const metrics = worldNodeDisplayMetrics(input);
  const fallbackSource = defaultNodeFill(type, palette);
  const fallbackHue = semanticHue(fallbackSource, 220);
  const fillSource =
    color(own["fillColor"]) ??
    color(own["fill"]) ??
    color(own["backgroundColor"]) ??
    color(own["color"]) ??
    fallbackSource;
  const fillHue = semanticHue(fillSource, fallbackHue);
  const borderSource =
    color(own["borderColor"]) ??
    color(own["border"]) ??
    color(own["stroke"]) ??
    color(own["strokeColor"]) ??
    fillSource;
  const state = semanticState(input.selected, input.emphasized);
  const fill = semanticPresentationColor(fillSource, palette, state, fallbackHue);
  const border = semanticPresentationColor(
    borderSource,
    palette,
    state === "active" ? "active" : input.emphasized ? "ambient" : "subdued",
    fillHue,
  );
  return Object.freeze({
    // Interaction changes only chroma/lightness; semantic hue and geometry stay invariant.
    fill,
    border,
    foreground: state === "active" ? palette.paper : palette.line,
    borderWidth: metrics.borderWidth,
    shape: metrics.shape,
    icon: text(own["icon"], 48) ?? (type || null),
    image: text(own["image"] ?? own["imageUrl"], 2048),
    radius: metrics.radius,
  });
}

/** Default place pin radius: large enough that its glyph reads on a phone at arm's length. */
const WORLD_PLACE_DEFAULT_RADIUS_PX = 18;

interface WorldPlaceMarkerMetrics {
  readonly radius: number;
  readonly borderWidth: number;
  readonly shape: WorldNodeShape;
}

function worldPlaceMarkerMetrics(placeStyle: unknown): WorldPlaceMarkerMetrics {
  const own = record(placeStyle) ?? {};
  const marker = record(own["marker"]) ?? {};
  const ownShape = text(
    marker["shape"] ?? marker["markerShape"] ?? own["markerShape"] ?? own["shape"],
    16,
  )?.toLowerCase();
  const borderWidth =
    number(marker["borderWidth"], 0, 8) ??
    number(marker["strokeWidth"], 0, 8) ??
    number(marker["weight"], 0, 8) ??
    number(own["borderWidth"], 0, 8) ??
    2;
  const authoredDiameter =
    number(marker["size"], 8, 64) ??
    number(marker["diameter"], 8, 64) ??
    number(own["size"], 8, 64) ??
    number(own["diameter"], 8, 64);
  const authoredRadius =
    number(marker["radius"], 4, 32) ??
    number(own["radius"], 4, 32) ??
    (authoredDiameter === null ? WORLD_PLACE_DEFAULT_RADIUS_PX : authoredDiameter / 2);

  return Object.freeze({
    radius: Math.round(authoredRadius),
    borderWidth,
    shape: SHAPES.includes(ownShape as WorldNodeShape) ? (ownShape as WorldNodeShape) : "pin",
  });
}

/** Full visible footprint of a place marker, including shape extent and border. */
export function worldPlaceVisualFootprintRadiusPx(placeStyle: unknown): number {
  return worldNodeStyleFootprintRadiusPx(worldPlaceMarkerMetrics(placeStyle));
}

/**
 * Layout/picking footprint for a place anchor. Like entity nodes, an anchor
 * reserves at least the 44px interaction footprint even when its marker is
 * visually smaller.
 */
export function worldPlaceFootprintRadiusPx(placeStyle: unknown): number {
  return Math.max(WORLD_ENTITY_MIN_HIT_RADIUS_PX, worldPlaceVisualFootprintRadiusPx(placeStyle));
}

/** Place anchors use the same marker grammar as graph nodes without becoming semantic graph nodes. */
export function worldPlaceStyle(
  placeStyle: unknown,
  selected: boolean,
  palette: WorldGraphPalette,
  emphasized = false,
): WorldNodeStyle {
  const own = record(placeStyle) ?? {};
  const marker = record(own["marker"]) ?? {};
  const metrics = worldPlaceMarkerMetrics(placeStyle);
  const semanticSource =
    color(marker["color"]) ?? color(own["color"]) ?? defaultNodeFill("place", palette);
  const fallbackHue = semanticHue(semanticSource, 145);
  const fillSource =
    color(marker["fillColor"]) ??
    color(marker["fill"]) ??
    color(own["fillColor"]) ??
    color(own["fill"]) ??
    semanticSource;
  const fillHue = semanticHue(fillSource, fallbackHue);
  const borderSource =
    color(marker["borderColor"]) ??
    color(marker["stroke"]) ??
    color(own["borderColor"]) ??
    color(own["stroke"]) ??
    semanticSource;
  const state = semanticState(selected, emphasized);
  return Object.freeze({
    fill: semanticPresentationColor(fillSource, palette, state, fallbackHue),
    border: semanticPresentationColor(
      borderSource,
      palette,
      state === "active" ? "active" : emphasized ? "ambient" : "subdued",
      fillHue,
    ),
    // A pin glyph is drawn on the pin's own fill, which the palette keeps opposite to the paper, so
    // the paper colour is the one that always contrasts with it.
    foreground: palette.paper,
    borderWidth: metrics.borderWidth,
    shape: metrics.shape,
    icon: text(marker["icon"] ?? own["icon"], 48) ?? "place",
    image: text(marker["image"] ?? marker["imageUrl"] ?? own["image"] ?? own["imageUrl"], 2048),
    // The visible marker respects authored geometry. The renderer maintains
    // the separate >=44px acquisition target, so a deliberately small marker
    // does not have to be visually inflated for touch accessibility.
    radius: metrics.radius,
  });
}

function semanticEdgeColor(predicate: string, palette: WorldGraphPalette): string {
  const label = predicate.toLowerCase();
  if (/threat|attack|assault|kill|kidnap|coerc|intimidat|tortur/.test(label)) return "#b13d45";
  if (/protect|rescu|safeguard|shelter/.test(label)) return "#287b56";
  if (/petition|complain|denounc|report|file|appeal/.test(label)) return "#6852bb";
  if (/call|message|email|contact|communicat/.test(label)) return "#496f8c";
  if (/transfer|own|pay|send|receive|deliver/.test(label)) return "#8a5b2d";
  if (/authoriz|approv|decid|permit/.test(label)) return palette.story;
  if (/investigat|review|audit|inspect|verify/.test(label)) return "#596b86";
  if (/occur|locat|visit|travel|arriv/.test(label)) return "#3e6d5b";
  if (/interview|witness|particip|meet|corroborat/.test(label)) return "#6b526f";
  return palette.focus;
}

export interface WorldEdgeStyleInput {
  readonly predicate?: string;
  readonly attributes?: unknown;
  readonly selected?: boolean;
  /** Incident-edge emphasis without changing canonical selection. */
  readonly emphasized?: boolean;
  readonly inactive?: boolean;
  /** Visual de-emphasis for edges outside the active interaction neighborhood. */
  readonly subdued?: boolean;
  /** Legacy endpoint-derived colour used only when there is no authored edge colour. */
  readonly fallbackColor?: string;
}

export function worldEdgeStyle(
  input: WorldEdgeStyleInput,
  palette: WorldGraphPalette,
): WorldEdgeStyle {
  const own = styleOf(input.attributes);
  const lineStyle = text(own["lineStyle"] ?? own["strokeStyle"], 16)?.toLowerCase();
  const semanticColor =
    color(own["color"]) ??
    color(own["stroke"]) ??
    color(own["lineColor"]) ??
    color(own["categoryColor"]) ??
    color(input.fallbackColor) ??
    semanticEdgeColor(input.predicate ?? "", palette);
  const authoredWidth =
    number(own["width"], WORLD_MIN_VISIBLE_STROKE_PX, 10) ??
    number(own["strokeWidth"], WORLD_MIN_VISIBLE_STROKE_PX, 10) ??
    number(own["lineWidth"], WORLD_MIN_VISIBLE_STROKE_PX, 10) ??
    WORLD_MIN_VISIBLE_STROKE_PX;
  const state = semanticState(
    input.selected,
    input.emphasized,
    input.subdued === true || input.inactive === true,
  );
  return Object.freeze({
    // Interaction changes contrast only; routing and semantic hue stay invariant.
    color: semanticPresentationColor(
      semanticColor,
      palette,
      state,
      semanticHue(semanticEdgeColor(input.predicate ?? "", palette), 212),
    ),
    width: authoredWidth,
    dashed:
      lineStyle === "dashed" ||
      lineStyle === "dash" ||
      (lineStyle === undefined && input.inactive === true),
    arrow: own["arrow"] !== false,
  });
}

/** `#rrggbb[aa]` / `#rgb` to an RGBA byte tuple. */
export function worldColorBytes(hex: string, alpha = 255): [number, number, number, number] {
  const value = hex.replace("#", "");
  const full =
    value.length === 3
      ? value
          .split("")
          .map((digit) => digit + digit)
          .join("")
      : value;
  const channel = (offset: number) => Number.parseInt(full.slice(offset, offset + 2), 16) || 0;
  const ownAlpha = full.length === 8 ? channel(6) : 255;
  return [channel(0), channel(2), channel(4), Math.round((ownAlpha * alpha) / 255)];
}
