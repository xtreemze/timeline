/**
 * Timeline retained-scene renderer.
 *
 * Canonical chronology stays outside this adapter. This controller consumes projected
 * occurrences, owns only viewport/interaction state, and keeps keyed DOM identities
 * alive across pan/zoom so rendering does not become a destructive per-frame rebuild.
 */

import {
  type FlatItem,
  type ItemDisplayPlan,
  planItemDisplay,
  splitClusterMembers,
} from "../src/application/event-composition.ts";
import { shouldRevealRequestedFocus } from "../src/application/focus-reveal-policy.ts";
import { laneStackOrder } from "../src/application/lane-stacking.ts";
import type { ApplicationSelection } from "../src/application/selection.ts";
import { semanticZoomWindow } from "../src/application/semantic-zoom-window.ts";
import {
  projectTimelineSelection,
  selectionForTimelineItemEmphasis,
} from "../src/application/timeline-selection.ts";
import { describePrecisionReasons, type PrecisionReason } from "../src/domain/precision-audit.ts";
import { surfacePointerMayStartDirectManipulation } from "../src/interaction/surface-input-policy.ts";
import {
  geometryMeasurementKey,
  planAggregateLanes,
  planCardCrossOffsets,
  planCommittedTemporalLayout,
  type TemporalCommittedLayoutPlan,
  type TemporalLayoutCluster,
  type TemporalLayoutMeasurement,
} from "../src/layout/temporal-layout.ts";
import {
  contextualMomentMarks,
  type GuideRailContext,
  groupContextualMomentMarks,
  packRelationshipRail,
  planRelationshipOverflowChips,
  type RelationshipOverflowChip,
  type RelationshipRailKind,
  type RelationshipRailMark,
  type RelationshipRailPlan,
  visibleRelationshipRailIds,
} from "../src/layout/temporal-relationship-rail.ts";
import { clampRectToViewport, planWorkspacePlacement } from "../src/layout/workspace-layout.ts";
import {
  createRetainedTimelineMetrics,
  type RetainedTimelineSummary,
} from "../src/performance/retained-timeline-metrics.ts";
import { isolatedViewportOccurrenceIds } from "../src/projection/spatiotemporal-projection.ts";
import {
  beginRetention,
  commitRetention,
  createRenderWindow,
  extendRetention,
  itemOverlapsWindow,
  occurrenceSceneKey,
  queryOccurrences,
  relationshipBandSceneKey,
  type TemporalRetentionState,
  type TemporalWindow,
  tickSceneKey,
  visibleIntervalAnchor,
} from "../src/projection/temporal-scene.ts";
import {
  LuumOccurrenceDeckElement,
  type OccurrenceDeckChangeDetail,
} from "./components/occurrence-media-deck.ts";
import { LuumEventCardElement } from "./components/timeline-event-card.ts";
import { TimelinePresentation } from "./event-presentation.ts";
import { getBlob as getEvidenceBlob } from "./evidence-store.ts";
import { composerEditableSections } from "./occurrence-composer-model.ts";
import {
  type OccurrenceContextMediaFrame,
  type OccurrenceContextMediaKind,
  occurrenceContextDeckFrames,
} from "./occurrence-context-deck.ts";
import {
  createOccurrenceInteractionSession,
  resolveOccurrencePresentation,
  setPresentation,
  switchOccurrenceSelection,
} from "./occurrence-interaction-session.ts";
import { TimelineScale } from "./time-scale.ts";
import { TimelineClustering as clustering } from "./timeline-clustering.ts";
import { TimelineMotion as motion } from "./timeline-motion.ts";
import { TimelineViewportDates } from "./timeline-viewport-dates.ts";

const scale = TimelineScale;
const presentation = TimelinePresentation;

const VIEW_STORAGE_KEY = "timeline:view:v1";
const DEFAULT_SPAN_MS = 86_400_000;
const MIN_SPAN_MS = 1;
const KEYBOARD_ZOOM_IN_FACTOR = 0.9;
const KEYBOARD_ZOOM_OUT_FACTOR = 1 / KEYBOARD_ZOOM_IN_FACTOR;
const MAX_WHEEL_EXPONENT = 0.045;
const WHEEL_ZOOM_SENSITIVITY = 0.00065;
const OVERSCAN_RATIO = 0.6;
const POINTER_PREDICTION_HORIZON_MS = 260;
const WHEEL_COMMIT_DELAY_MS = 150;
const WHEEL_PAN_RELEASE_DELAY_MS = 48;
const DOUBLE_TAP_ZOOM_FACTOR = 0.5;
const TOUCH_DOUBLE_TAP_MS = 320;
const TOUCH_DOUBLE_TAP_DISTANCE_PX = 28;
const TOUCH_TAP_MOVE_TOLERANCE_PX = 12;
const CLICK_SUPPRESSION_MS = 450;
/** A stationary touch held this long is a long press. */
const TOUCH_LONG_PRESS_MS = 480;
const CONNECTOR_ROUTE_OFFSET_PX = 22;
const CONNECTOR_ROUTE_EDGE_INSET_PX = 32;
const TIMELINE_CARD_AXIS_OFFSET_PX = 34;
const TIMELINE_CARD_LANE_GAP_PX = 8;
const TIMELINE_CARD_ROUTING_SLACK_PX = CONNECTOR_ROUTE_OFFSET_PX * 2;
// Fallback geometry is used by overscan/retained records that are deliberately
// materialized before they participate in the committed layout plan. A single
// 240 px fallback treated horizontal card height like portrait card width and
// could push a buffered third lane more than 600 px away from the axis.
const TIMELINE_CARD_DEFAULT_HORIZONTAL_CROSS_SIZE_PX = 48;
const TIMELINE_CARD_DEFAULT_VERTICAL_CROSS_SIZE_PX = 200;
const MAX_COMMITTED_LANES = 3;
const COMPACT_HORIZONTAL_RAIL_MAX_PX = 300;
const COMPACT_HORIZONTAL_MAX_LANES = 2;
/** Distance from a horizontal card's near edge to its time anchor. */
const HORIZONTAL_CARD_ANCHOR_INSET_PX = 24;
const CLUSTER_ENTER_PX = 80;
const CLUSTER_EXIT_PX = 120;
const CLUSTER_DEFAULT_PRIMARY_SIZE_PX = 180;
const CLUSTER_DEFAULT_CROSS_SIZE_PX = 56;
const TEMPORAL_LABEL_GAP_PX = 10;
const GEOMETRY_EPSILON_PX = 0.75;
const LAYOUT_CORRECTION_DURATION_MS = 140;
const LAYOUT_CORRECTION_EPSILON_PX = 0.75;
const EDGE_ACCENT_HORIZONTAL_MIN_GAP_PX = 96;
const EDGE_ACCENT_VERTICAL_MIN_GAP_PX = 72;
const EDGE_ACCENT_HYSTERESIS_PX = 12;

type Orientation = "horizontal" | "vertical";
type WheelGestureMode = "pan" | "zoom";

interface TimelineWheelInput {
  mode: WheelGestureMode;
  deltaPixels: number;
}

interface TimelineItem {
  id: string;
  relationshipId?: string;
  composition?: string;
  kind?: string;
  title?: string;
  description?: string;
  categoryName?: string;
  color?: string;
  start: number;
  end?: number | null;
  startLabel?: string;
  endLabel?: string;
  recordedStartLabel?: string;
  recordedEndLabel?: string;
  terminalShape?: string;
  connectorStyle?: string;
  connectorRouting?: string;
  connectorWeight?: string;
  connectorEndpoint?: string;
  lane?: number | null;
  media?: Array<{ src?: string; alt?: string; caption?: string }>;
  tags?: Array<string | { label?: string; icon?: string; hue?: number }>;
  layoutVariant?: string;
  locationName?: string;
  location?: unknown;
  evidence?: unknown[];
  relations?: unknown[];
  relationChanges?: unknown[];
  graphContext?: unknown;
  editable?: boolean;
  precisionReasons?: PrecisionReason[];
  /** Entities taking part in an occurrence that has no relationship of its own. */
  participantIds?: string[];
  /** Authored group id from the project file; members collapse into one tile. */
  group?: string;
  /** Declared lead of its authored group (a compound event's parent, or clusterLead). */
  lead?: boolean;
  groupLabel?: string;
  /** 1 (minor) to 5 (defining); ranks the members of a cluster. */
  significance?: number;
  /** Dated sub-moments of a compound event, ticked on its range when there is room. */
  moments?: FlatItem["moments"];
}

interface RailLabelCandidate {
  label: HTMLElement;
  position: number;
  inset: number;
  end: number;
  current?: boolean;
}

interface PositionedDetailTick {
  tick: HTMLElement;
  position: number;
}

interface SemanticTickSpec {
  unit: string;
  step: number;
  approxMs: number;
}

interface TimelineOccurrenceIdentity {
  id: string;
  start: number;
  end: number;
}

interface TimelineRelationshipBand extends TimelineOccurrenceIdentity {
  predicate?: string;
  subjectId?: string;
  title?: string;
  mark?: RelationshipRailMark;
  context?: string;
  recordedStartLabel?: string;
  recordedEndLabel?: string;
  sourceTitles?: string[];
  color?: string;
}

interface RelationshipBandPresentation {
  title: string;
  name: string;
  notation: string;
  meaning: string;
  color: string | null;
  kind: RelationshipRailKind;
  context?: string;
  recordedStartLabel?: string;
  recordedEndLabel?: string;
  sourceTitles?: string[];
}

interface SetItemsOptions {
  focusId?: string | null;
  allCoordinates?: number[];
  relationships?: TimelineRelationshipBand[];
  /**
   * Canonical chronology identities used for shared Timeline/World activation.
   * When omitted, relationship bands remain the compatibility fallback.
   */
  occurrences?: TimelineOccurrenceIdentity[];
}

interface SceneRecord {
  item: TimelineItem;
  node: LuumEventCardElement;
  terminal: HTMLButtonElement;
  connector: HTMLElement | null;
  connectorTurn: HTMLElement | null;
  range: HTMLButtonElement | null;
  rangeLabel: HTMLElement | null;
  momentTicks: Map<string, HTMLButtonElement>;
  contentRevision: string;
  contentEpoch: number;
  selected: boolean | null;
  connectorGeometryDirty: boolean;
  labelBefore: boolean | null;
  crossPosition: number | null;
  visibilityAnimations?: Animation[];
}

interface ClusterSceneRecord {
  cluster: TemporalLayoutCluster;
  node: HTMLDivElement;
  terminal: HTMLButtonElement;
  connector: HTMLElement;
  connectorTurn: HTMLElement;
  lane: number;
  connectorGeometryDirty: boolean;
  labelBefore: boolean | null;
  crossPosition: number | null;
}

interface CachedGeometryMeasurement {
  key: string;
  measurement: TemporalLayoutMeasurement;
}

interface PointerDragState {
  pointerId: number;
  coordinate: number;
  usableLength: number;
  lastTime: number;
  viewport: TemporalWindow;
  samples: Array<{ coordinate: number; time: number }>;
}

interface TouchPointerState {
  pointerId: number;
  x: number;
  y: number;
}

interface PinchState {
  distance: number;
  viewport: TemporalWindow;
  anchorTime: number;
}

interface TouchTapState {
  pointerId: number;
  startX: number;
  startY: number;
  cancelled: boolean;
  interactive: boolean;
  zoomable: boolean;
  occurrenceId?: string;
}

interface LastTouchTap {
  occurrenceId?: string;
  time: number;
  x: number;
  y: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function axisCrossFromCss(value: string, crossExtent: number, fallbackRatio: number): number {
  const extent = Math.max(1, Number(crossExtent) || 1);
  const fallback = extent * clamp(Number(fallbackRatio) || 0, 0, 1);
  const normalized = String(value || "").trim();
  if (!normalized) return fallback;

  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed)) return fallback;
  if (normalized.endsWith("%")) return clamp((parsed * extent) / 100, 0, extent);
  if (normalized.endsWith("px") || /^-?\d+(?:\.\d+)?$/.test(normalized)) {
    return clamp(parsed, 0, extent);
  }
  return fallback;
}

function axisCrossFromRects(
  surfaceRect: Pick<DOMRectReadOnly, "left" | "top" | "width" | "height">,
  axisRect: Pick<DOMRectReadOnly, "left" | "top">,
  orientation: Orientation,
): number | null {
  const extent =
    orientation === "horizontal" ? Number(surfaceRect.height) : Number(surfaceRect.width);
  const surfaceStart =
    orientation === "horizontal" ? Number(surfaceRect.top) : Number(surfaceRect.left);
  const axisStart = orientation === "horizontal" ? Number(axisRect.top) : Number(axisRect.left);
  const cross = axisStart - surfaceStart;
  if (!Number.isFinite(extent) || extent <= 0 || !Number.isFinite(cross)) return null;
  if (cross < -GEOMETRY_EPSILON_PX || cross > extent + GEOMETRY_EPSILON_PX) return null;
  return clamp(cross, 0, extent);
}

function committedLaneLimit(
  orientation: Orientation,
  crossExtent: number,
  primaryExtent: number,
): number {
  if (
    orientation === "horizontal" &&
    Number.isFinite(crossExtent) &&
    Number.isFinite(primaryExtent) &&
    primaryExtent < 700 &&
    crossExtent < COMPACT_HORIZONTAL_RAIL_MAX_PX
  ) {
    return COMPACT_HORIZONTAL_MAX_LANES;
  }
  return MAX_COMMITTED_LANES;
}

function fallbackLaneIndex(id: string, maxLanes: number): number {
  const capacity = Math.max(1, Math.trunc(Number(maxLanes)) || 1);
  const stableIndex = Math.max(0, Math.abs(stableLane(id, null)) - 1);
  return Math.min(capacity - 1, stableIndex);
}

function normalizeWheelAxisDelta(
  deltaValue: unknown,
  deltaMode: number,
  pageLength: number,
): number {
  let delta = Number(deltaValue) || 0;
  if (deltaMode === 1) delta *= 16;
  if (deltaMode === 2) delta *= Math.max(1, pageLength);
  return delta;
}

function normalizeWheelDelta(
  event: Pick<WheelEvent, "deltaY" | "deltaMode" | "ctrlKey">,
  pageLength: number,
): number {
  let delta = Number(event.deltaY) || 0;
  if (event.deltaMode === 1) delta *= 16;
  if (event.deltaMode === 2) delta *= Math.max(1, pageLength);
  // Browser trackpad pinch is commonly exposed as a Ctrl-modified wheel
  // gesture. Match d3-zoom's normalization here, then let Lūm's existing
  // exponent cap keep the actual zoom response deliberately conservative.
  if (event.ctrlKey) delta *= 10;
  return delta;
}

function timelineWheelInput(
  event: Pick<WheelEvent, "deltaX" | "deltaY" | "deltaMode" | "ctrlKey">,
  orientation: Orientation,
  pageLength: number,
  lockedMode: WheelGestureMode | null,
): TimelineWheelInput | null {
  // A browser trackpad pinch is semantically zoom regardless of timeline
  // orientation; Chromium exposes it as a Ctrl-modified vertical wheel delta.
  if (event.ctrlKey) {
    const deltaPixels = normalizeWheelDelta(event, pageLength);
    return Math.abs(deltaPixels) > Number.EPSILON ? { mode: "zoom", deltaPixels } : null;
  }

  const deltaX = normalizeWheelAxisDelta(event.deltaX, event.deltaMode, pageLength);
  const deltaY = normalizeWheelAxisDelta(event.deltaY, event.deltaMode, pageLength);
  const primary = orientation === "horizontal" ? deltaX : deltaY;
  const perpendicular = orientation === "horizontal" ? deltaY : deltaX;
  const mode =
    lockedMode ??
    (Math.abs(primary) >= Math.abs(perpendicular) ? ("pan" as const) : ("zoom" as const));
  const deltaPixels = mode === "pan" ? primary : perpendicular;
  return Math.abs(deltaPixels) > Number.EPSILON ? { mode, deltaPixels } : null;
}

function loadViewPreferences(): { orientation: Orientation } {
  try {
    const raw = globalThis.localStorage?.getItem(VIEW_STORAGE_KEY);
    if (!raw) return { orientation: "horizontal" };
    const parsed = JSON.parse(raw) as { orientation?: unknown };
    return {
      orientation: parsed.orientation === "vertical" ? "vertical" : "horizontal",
    };
  } catch {
    return { orientation: "horizontal" };
  }
}

function saveViewPreferences(preferences: { orientation: Orientation }): void {
  try {
    globalThis.localStorage?.setItem(VIEW_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // View preferences are optional and must never block chronology interaction.
  }
}

function connectorSegment(axisCoordinate: number, terminalCoordinate: number) {
  const delta = Number(axisCoordinate) - Number(terminalCoordinate);
  if (!Number.isFinite(delta)) throw new TypeError("Connector coordinates must be finite.");
  return {
    offset: Math.min(0, delta),
    length: Math.abs(delta),
  };
}

function connectorRouteOffset(
  routing: string,
  position: number,
  extent: number,
  index = 0,
): number {
  if (routing !== "orthogonal") return 0;
  const anchor = Number(position);
  const available = Number(extent);
  if (!Number.isFinite(anchor) || !Number.isFinite(available) || available <= 0) return 0;
  const inset = Math.min(CONNECTOR_ROUTE_EDGE_INSET_PX, available / 2);
  const min = inset;
  const max = Math.max(inset, available - inset);
  const direction = index % 2 === 0 ? 1 : -1;
  const preferred = clamp(anchor + direction * CONNECTOR_ROUTE_OFFSET_PX, min, max);
  if (Math.abs(preferred - anchor) >= 1) return preferred - anchor;
  return clamp(anchor - direction * CONNECTOR_ROUTE_OFFSET_PX, min, max) - anchor;
}

function wheelZoomFactor(deltaPixels: number): number {
  const exponent = clamp(
    Number(deltaPixels) * WHEEL_ZOOM_SENSITIVITY,
    -MAX_WHEEL_EXPONENT,
    MAX_WHEEL_EXPONENT,
  );
  return Math.exp(exponent);
}

function labelBeforeForPosition(
  previous: boolean | null,
  primary: number,
  padding: number,
  usable: number,
  interacting: boolean,
): boolean {
  const ratio = clamp((primary - padding) / Math.max(1, usable), 0, 1);
  if (previous !== null && interacting) return previous;
  return ratio > 0.5;
}

function selectEdgeAccents<T extends { label?: string; position?: number }>(
  accents: readonly T[],
  limit: number,
  orientation: Orientation,
  previousCount = 1,
): T[] {
  const maximum = clamp(Math.trunc(limit) || 1, 1, 2);
  const ordered = [...accents].sort(
    (left, right) => Number(left.position) - Number(right.position),
  );
  let selected =
    ordered.length <= maximum
      ? ordered
      : maximum === 1
        ? ordered.slice(0, 1)
        : [ordered[0], ordered.at(-1)].filter((accent): accent is T => Boolean(accent));

  if (selected.length === 2) {
    const first = selected[0];
    const last = selected[1];
    if (first && last) {
      const labelLength = Math.max(
        String(first.label || "").length,
        String(last.label || "").length,
      );
      const baseGap =
        orientation === "horizontal"
          ? EDGE_ACCENT_HORIZONTAL_MIN_GAP_PX
          : EDGE_ACCENT_VERTICAL_MIN_GAP_PX;
      const glyphGap = labelLength * (orientation === "horizontal" ? 11 : 8);
      const projectedGap = Math.abs(Number(last.position) - Number(first.position));
      const requiredGap =
        Math.max(baseGap, glyphGap) +
        (previousCount >= 2 ? -EDGE_ACCENT_HYSTERESIS_PX : EDGE_ACCENT_HYSTERESIS_PX);
      if (projectedGap < requiredGap) {
        selected = [first];
      }
    }
  }

  return selected;
}

function itemOverlapsViewport(
  item: Pick<TimelineItem, "start" | "end">,
  viewport: TemporalWindow,
): boolean {
  return itemOverlapsWindow(item, viewport);
}

function stableLane(id: string, explicit: number | null | undefined): number {
  if (Number.isInteger(explicit)) return Number(explicit);
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) | 0;
  }
  const magnitude = Math.abs(hash);
  const distance = (magnitude % 3) + 1;
  return magnitude % 2 === 0 ? distance : -distance;
}

function normalizedViewport(start: number, end: number): TemporalWindow {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { start: 0, end: DEFAULT_SPAN_MS };
  if (end > start) return { start, end };
  return { start: start - DEFAULT_SPAN_MS / 2, end: start + DEFAULT_SPAN_MS / 2 };
}

function timelineViewportCenter(viewport: TemporalWindow): number {
  return viewport.start + (viewport.end - viewport.start) / 2;
}

function adjacentTimelineItem<T extends Pick<TimelineItem, "id" | "start">>(
  items: readonly T[],
  direction: number,
  referenceTime: number,
  focusedId: string | null = null,
  options: { wrap?: boolean } = {},
): T | null {
  if (!items.length) return null;
  const ordered = [...items].sort(
    (left, right) => left.start - right.start || left.id.localeCompare(right.id),
  );
  const step = direction < 0 ? -1 : 1;
  const currentIndex = focusedId ? ordered.findIndex((item) => item.id === focusedId) : -1;

  if (currentIndex >= 0) {
    let nextIndex = currentIndex + step;
    if (options.wrap) nextIndex = (nextIndex + ordered.length) % ordered.length;
    return ordered[nextIndex] ?? null;
  }

  const reference = Number.isFinite(referenceTime)
    ? referenceTime
    : (ordered[0]?.start ?? Number.NaN);
  if (!Number.isFinite(reference)) return null;

  if (step < 0) {
    for (let index = ordered.length - 1; index >= 0; index -= 1) {
      const candidate = ordered[index];
      if (candidate && candidate.start < reference) return candidate;
    }
    return options.wrap ? (ordered.at(-1) ?? null) : null;
  }

  const candidate = ordered.find((item) => item.start > reference);
  return candidate ?? (options.wrap ? (ordered[0] ?? null) : null);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function recordString(record: Record<string, unknown> | null, key: string): string {
  const value = record?.[key];
  return typeof value === "string" ? value : "";
}

function evidenceMediaKind(record: Record<string, unknown>): OccurrenceContextMediaKind | null {
  const file = isRecord(record.file) ? record.file : null;
  if (!file) return null;
  const type = recordString(record, "type").toLowerCase();
  const mimeType = recordString(file, "mimeType").toLowerCase();
  const name = recordString(file, "name").toLowerCase();
  if (
    type === "video" ||
    mimeType.startsWith("video/") ||
    /\.(?:mp4|webm|ogv|mov|m4v)$/.test(name)
  ) {
    return "video";
  }
  if (
    type === "audio" ||
    mimeType.startsWith("audio/") ||
    /\.(?:mp3|m4a|aac|wav|ogg|oga|flac|opus)$/.test(name)
  ) {
    return "audio";
  }
  if (
    type === "image" ||
    mimeType.startsWith("image/") ||
    /\.(?:png|jpe?g|webp|gif|avif)$/.test(name)
  ) {
    return "image";
  }
  return null;
}

function evidenceMediaRevision(records: readonly unknown[]): string {
  return records
    .filter(isRecord)
    .map((record) => {
      const file = isRecord(record.file) ? record.file : null;
      return [
        recordString(record, "id"),
        recordString(record, "type"),
        recordString(file, "blobKey"),
        recordString(file, "mimeType"),
        recordString(file, "sha256"),
      ].join("\u0001");
    })
    .join("\u0002");
}

function formatElapsedDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs < 0) return "";
  const units: Array<readonly [string, number]> = [
    ["year", 365.2425 * 86_400_000],
    ["month", 30.4375 * 86_400_000],
    ["day", 86_400_000],
    ["hour", 3_600_000],
    ["minute", 60_000],
    ["second", 1_000],
  ];
  let remaining = durationMs;
  const parts: string[] = [];
  for (const [label, size] of units) {
    const amount = label === "second" ? Math.round(remaining / size) : Math.floor(remaining / size);
    if (amount <= 0) continue;
    parts.push(`${amount} ${label}${amount === 1 ? "" : "s"}`);
    remaining = Math.max(0, remaining - amount * size);
    if (parts.length >= 2) break;
  }
  return parts.length ? parts.join(" ") : "0 seconds";
}

export class TimelineViewController {
  root: HTMLElement;
  surface: HTMLElement;
  focusView: HTMLElement;
  readout: HTMLElement;
  orientationToggle: HTMLButtonElement | null;
  zoomOutButton: HTMLButtonElement | null;
  zoomSlider: HTMLInputElement | null;
  zoomInButton: HTMLButtonElement | null;
  relationshipAccessButton: HTMLButtonElement | null;
  stage: HTMLDivElement;
  viewportDates: TimelineViewportDates;
  axis: HTMLDivElement;
  semanticList: HTMLOListElement;
  items: TimelineItem[] = [];
  displayPlan: ItemDisplayPlan | null = null;
  lastRequestedFocusId: string | null = null;
  itemEpoch = 0;
  relationships: TimelineRelationshipBand[] = [];
  occurrences: TimelineOccurrenceIdentity[] = [];
  allCoordinates: number[] = [];
  viewport: TemporalWindow = { start: 0, end: DEFAULT_SPAN_MS };
  renderWindow: TemporalWindow = { start: 0, end: DEFAULT_SPAN_MS };
  retention: TemporalRetentionState = commitRetention(this.renderWindow);
  focusedId: string | null = null;
  focusedMomentId: string | null = null;
  interactionSession = createOccurrenceInteractionSession();
  explicitDetailOpen = false;
  lastFocusPresentation: "resting" | "selected" | "focused" | "expanded" = "resting";
  applicationSelection: ApplicationSelection | null = null;
  applicationEmphasis: ApplicationSelection | null = null;
  emphasisTargets = new Map<
    "timeline-pointer" | "timeline-focus",
    { target: HTMLElement; selection: ApplicationSelection }
  >();
  emphasizedItemIds = new Set<string>();
  emphasizedRelationshipId: string | null = null;
  selectedItemIds = new Set<string>();
  emptyPress: { pointerId: number; x: number; y: number } | null = null;
  /** Events picked one by one with a long press; the map shows exactly these. */
  pickedIds = new Set<string>();
  selectedRelationshipId: string | null = null;
  focusMediaIndex = 0;
  focusTab: "overview" | "evidence" = "overview";
  orientation: Orientation = loadViewPreferences().orientation;
  scene = new Map<string, SceneRecord>();
  tickScene = new Map<string, HTMLDivElement>();
  tickLabelScene = new Map<string, HTMLSpanElement>();
  relationshipBandScene = new Map<string, HTMLButtonElement>();
  relationshipBandPresentation = new Map<string, RelationshipBandPresentation>();
  relationshipBandZone: HTMLDivElement | null = null;
  relationshipRailExtents: { id: string; start: number; end: number }[] = [];
  relationshipRailPlan: RelationshipRailPlan = { bands: [], overflow: [] };
  relationshipOverflowById = new Map<string, RelationshipOverflowChip>();
  guideContext: GuideRailContext | null = null;
  guideRailScene = new Map<string, HTMLElement>();
  committedLayout: TemporalCommittedLayoutPlan = {
    lanes: Object.freeze({}),
    anchorRatios: Object.freeze({}),
    clusters: Object.freeze([]),
    placements: Object.freeze([]),
  };
  committedCardPrimaryOffsets = new Map<string, number>();
  railLabels: RailLabelCandidate[] = [];
  committedCardCrossOffsets: Readonly<Record<string, number>> = Object.freeze({});
  committedClusterByItem = new Map<string, string>();
  clusterScene = new Map<string, ClusterSceneRecord>();
  expandedClusterItemIds = new Set<string>();
  clusterSignature: string | null = null;
  lastClusterHapticAt = 0;
  geometryMeasurements = new Map<string, CachedGeometryMeasurement>();
  committedTickSpecKey = "";
  committedTickSpec: SemanticTickSpec | null = null;
  performanceMetrics = createRetainedTimelineMetrics();
  frameCreatedObjects = 0;
  frameDestroyedObjects = 0;
  pendingPlannerDurationMs = 0;
  pendingQueryDurationMs = 0;
  pendingDirtyMeasurements = 0;
  pendingBufferExpanded = false;
  pendingInputStartedAt: number | null = null;
  pointerDrag: PointerDragState | null = null;
  touchPointers = new Map<number, TouchPointerState>();
  pinch: PinchState | null = null;
  touchTap: TouchTapState | null = null;
  /** A mouse press on an event card that becomes a camera drag once it moves. */
  mousePress: { pointerId: number; startX: number; startY: number } | null = null;
  longPressTimer = 0;
  /** The window to return to when a second long press leaves the overview. */
  /** log2 of the pinch zoom factor at the last haptic detent. */
  pinchDetent = 0;
  lastTouchTap: LastTouchTap | null = null;
  lastActivatedOccurrenceId: string | null = null;
  suppressClickUntil = 0;
  interactionVelocity = 0;
  inertiaAnimationFrame = 0;
  renderFrame = 0;
  geometryReflowFrame = 0;
  geometryReflowPending = false;
  geometryObserver: ResizeObserver | null = null;
  pendingViewportEmit = false;
  interactionSurfaceRect: DOMRect | null = null;
  lastRenderedAxisCross: number | null = null;
  lastRenderedAxisOrientation: Orientation | null = null;
  lastReadoutKey = "";
  layoutCorrectionAnimations = new Map<
    HTMLElement,
    { animation: Animation; deltaX: number; deltaY: number }
  >();
  wheelCommitTimer: ReturnType<typeof globalThis.setTimeout> | 0 = 0;
  wheelGestureMode: WheelGestureMode | null = null;
  wheelPanSamples: Array<{ coordinate: number; time: number }> = [];
  wheelPanCoordinate = 0;
  wheelPanUsableLength = 1;
  viewportInitialized = false;
  private zoomedOutSinceCommit = false;
  reducedMotionQuery: MediaQueryList | null =
    typeof globalThis.matchMedia === "function"
      ? globalThis.matchMedia("(prefers-reduced-motion: reduce)")
      : null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.surface =
      root.querySelector("#timeline-surface") || root.querySelector(".timeline-surface") || root;
    this.focusView =
      root.querySelector("#timeline-focus-view") ||
      root.querySelector(".timeline-focus-view") ||
      root.parentElement?.querySelector("#timeline-focus-view") ||
      root.parentElement?.querySelector(".timeline-focus-view") ||
      root;
    // View controls are footer-owned rather than children of the timeline
    // surface. Prefer legacy/local controls for isolated fixtures, then resolve
    // the persistent controls from the owning application shell.
    const controlsRoot = root.closest("#app-shell") ?? root.ownerDocument;
    this.readout =
      root.querySelector("#timeline-window-readout") ||
      root.querySelector(".timeline-window-readout") ||
      controlsRoot.querySelector("#timeline-window-readout") ||
      controlsRoot.querySelector(".timeline-window-readout") ||
      root;
    this.orientationToggle =
      root.querySelector("#timeline-orientation-toggle") ||
      controlsRoot.querySelector("#timeline-orientation-toggle");
    this.zoomOutButton =
      root.querySelector("#timeline-zoom-out") || controlsRoot.querySelector("#timeline-zoom-out");
    this.zoomSlider =
      root.querySelector("#timeline-zoom-level") ||
      controlsRoot.querySelector("#timeline-zoom-level");
    this.zoomInButton =
      root.querySelector("#timeline-zoom-in") || controlsRoot.querySelector("#timeline-zoom-in");
    this.relationshipAccessButton = controlsRoot.querySelector("#timeline-relationship-access");

    this.stage = document.createElement("div");
    this.stage.className = "timeline-stage timeline-retained-scene";
    this.stage.dataset.sceneState = "empty";
    this.axis = document.createElement("div");
    this.axis.className = "timeline-axis";
    this.stage.append(this.axis);
    this.viewportDates = new TimelineViewportDates(root.ownerDocument);
    this.stage.append(this.viewportDates.root);
    this.surface.replaceChildren(this.stage);

    this.semanticList = document.createElement("ol");
    this.semanticList.className = "timeline-semantic-list";
    this.semanticList.setAttribute("aria-label", "Chronological timeline navigation");
    this.semanticList.dataset.semanticChronology = "";
    this.surface.insertAdjacentElement("afterend", this.semanticList);

    this.installGeometryObserver();
    this.bind();
    this.applyOrientation();
  }

  bind(): void {
    this.orientationToggle?.addEventListener("click", () => {
      this.setOrientation(this.orientation === "horizontal" ? "vertical" : "horizontal");
    });
    this.zoomOutButton?.addEventListener("click", () => this.nudgeSemanticZoom(-10));
    this.zoomInButton?.addEventListener("click", () => this.nudgeSemanticZoom(10));
    this.relationshipAccessButton?.addEventListener("click", () => {
      const anchor = this.relationshipAccessButton;
      if (!anchor) return;
      if (anchor.getAttribute("aria-expanded") === "true") {
        this.closeClusterMembers();
        return;
      }
      const ids = visibleRelationshipRailIds(this.relationshipRailExtents, this.viewport);
      if (ids.length)
        this.openRelationshipMembers(ids, anchor, `${ids.length} relationships in view`);
    });
    this.zoomSlider?.addEventListener("input", () => {
      this.markInputForNextRender();
      this.setSemanticZoom(Number(this.zoomSlider?.value || 0), false);
    });
    this.zoomSlider?.addEventListener("change", () => {
      this.setSemanticZoom(Number(this.zoomSlider?.value || 0), true);
      this.surface.focus({ preventScroll: true });
    });

    this.surface.addEventListener(
      "wheel",
      (event) => {
        if (!this.items.length) return;
        event.preventDefault();

        const rect = this.interactionRect();
        const length = Math.max(1, this.orientation === "horizontal" ? rect.width : rect.height);
        const input = timelineWheelInput(event, this.orientation, length, this.wheelGestureMode);
        if (!input) return;

        this.cancelInertia();
        this.beginInteraction();

        const padding = this.axisPadding(length);
        const usable = Math.max(1, length - padding * 2);
        if (input.mode !== this.wheelGestureMode) {
          this.wheelGestureMode = input.mode;
          this.wheelPanSamples.length = 0;
          this.wheelPanCoordinate = 0;
        }

        if (input.mode === "pan") {
          const span = this.viewport.end - this.viewport.start;
          const temporalDelta = (input.deltaPixels / usable) * span;
          this.viewport = {
            start: this.viewport.start + temporalDelta,
            end: this.viewport.end + temporalDelta,
          };

          this.wheelPanCoordinate += input.deltaPixels;
          this.wheelPanUsableLength = usable;
          this.wheelPanSamples.push({
            coordinate: this.wheelPanCoordinate,
            time: Number(event.timeStamp) || performance.now(),
          });
          if (this.wheelPanSamples.length > 24) {
            this.wheelPanSamples.splice(0, this.wheelPanSamples.length - 24);
          }
          const wheelVelocity = motion.estimatePointerVelocity(this.wheelPanSamples);
          this.interactionVelocity = (wheelVelocity / usable) * span;
        } else {
          const primary =
            this.orientation === "horizontal"
              ? event.clientX - rect.left
              : event.clientY - rect.top;
          const ratio = clamp((primary - padding) / usable, 0, 1);
          const factor = wheelZoomFactor(input.deltaPixels);
          const currentSpan = this.viewport.end - this.viewport.start;
          const span = Math.max(MIN_SPAN_MS, currentSpan * factor);
          this.zoomedOutSinceCommit ||= span > currentSpan;
          const anchor = this.viewport.start + currentSpan * ratio;
          this.viewport = {
            start: anchor - span * ratio,
            end: anchor + span * (1 - ratio),
          };
          this.interactionVelocity = 0;
        }

        this.markInputForNextRender();
        this.scheduleInteractionRender();

        globalThis.clearTimeout(this.wheelCommitTimer);
        this.wheelCommitTimer = globalThis.setTimeout(
          () => this.finishWheelGesture(),
          input.mode === "pan" ? WHEEL_PAN_RELEASE_DELAY_MS : WHEEL_COMMIT_DELAY_MS,
        );
      },
      { passive: false },
    );

    const releasePointerCapture = (pointerId: number): void => {
      try {
        if (this.surface.hasPointerCapture(pointerId))
          this.surface.releasePointerCapture(pointerId);
      } catch {
        // Lifecycle cancellation may already have released capture.
      }
    };

    const beginSurfaceDrag = (
      pointerId: number,
      point: { x: number; y: number },
      sourceEvent: PointerEvent | null = null,
    ): void => {
      this.cancelWheelGesture();
      this.cancelInertia();
      this.beginInteraction();
      const rect = this.interactionRect();
      const length = Math.max(1, this.orientation === "horizontal" ? rect.width : rect.height);
      const coordinate = this.orientation === "horizontal" ? point.x : point.y;
      const usableLength = Math.max(1, length - this.axisPadding(length) * 2);
      this.pointerDrag = {
        pointerId,
        coordinate,
        usableLength,
        lastTime: sourceEvent
          ? Number(sourceEvent.timeStamp) || performance.now()
          : performance.now(),
        viewport: { ...this.viewport },
        samples: [],
      };
      if (sourceEvent)
        motion.appendPointerSamples(this.pointerDrag.samples, sourceEvent, this.orientation);
      try {
        if (!this.surface.hasPointerCapture(pointerId)) this.surface.setPointerCapture(pointerId);
      } catch {
        // Pointer capture is opportunistic.
      }
      this.root.dataset.sceneState = "interacting";
    };

    const pinchGeometry = (): { distance: number; ratio: number } | null => {
      if (this.touchPointers.size < 2) return null;
      const [first, second] = Array.from(this.touchPointers.values()).slice(0, 2);
      if (!first || !second) return null;
      const rect = this.interactionRect();
      const length = Math.max(1, this.orientation === "horizontal" ? rect.width : rect.height);
      const primary =
        this.orientation === "horizontal"
          ? (first.x + second.x) / 2 - rect.left
          : (first.y + second.y) / 2 - rect.top;
      const padding = this.axisPadding(length);
      const usable = Math.max(1, length - padding * 2);
      return {
        distance: Math.max(1, Math.hypot(second.x - first.x, second.y - first.y)),
        ratio: clamp((primary - padding) / usable, 0, 1),
      };
    };

    const cancelLongPress = (): void => {
      if (this.longPressTimer) clearTimeout(this.longPressTimer);
      this.longPressTimer = 0;
    };

    const scheduleLongPress = (pointerId: number, target: HTMLElement | null): void => {
      cancelLongPress();
      this.longPressTimer = window.setTimeout(() => {
        this.longPressTimer = 0;
        const tap = this.touchTap;
        if (!tap || tap.pointerId !== pointerId || tap.cancelled || this.pinch) return;
        // The press is spent: no tap, double-tap or click follows its release.
        tap.cancelled = true;
        tap.interactive = true;
        this.lastTouchTap = null;
        // An empty hold consumes the tap, but the same contact can still pan.
        // A busy renderer can delay the next move past the hold timer.
        if (target && this.pointerDrag?.pointerId === pointerId) this.pointerDrag = null;
        void motion.pulseHaptic("selection");
        // Hold a card: pick it, without opening its details or moving the view, so events far
        // apart in time can be picked one by one and shown together on the map.
        if (target?.dataset.id) this.togglePick(target.dataset.id);
        // Holding empty time does nothing: the view never moves unless the reader moves it.
        // The fit button shows the whole chronology on request.
        this.suppressClickUntil = performance.now() + CLICK_SUPPRESSION_MS;
      }, TOUCH_LONG_PRESS_MS);
    };

    const beginPinch = (): boolean => {
      const geometry = pinchGeometry();
      if (!geometry) return false;
      this.cancelWheelGesture();
      this.cancelInertia();
      this.beginInteraction();
      cancelLongPress();
      this.touchTap = null;
      this.lastTouchTap = null;
      this.pointerDrag = null;
      const span = this.viewport.end - this.viewport.start;
      this.pinchDetent = 0;
      void motion.pulseHaptic("tick");
      this.pinch = {
        distance: geometry.distance,
        viewport: { ...this.viewport },
        anchorTime: this.viewport.start + span * geometry.ratio,
      };
      for (const pointerId of this.touchPointers.keys()) {
        try {
          if (!this.surface.hasPointerCapture(pointerId)) this.surface.setPointerCapture(pointerId);
        } catch {
          // Browser gesture cancellation may prevent capture.
        }
      }
      return true;
    };

    const zoomTimelineAtClientPoint = (
      clientX: number,
      clientY: number,
      occurrenceId?: string,
    ): void => {
      const rect = this.surface.getBoundingClientRect();
      const length = Math.max(1, this.orientation === "horizontal" ? rect.width : rect.height);
      const primary = this.orientation === "horizontal" ? clientX - rect.left : clientY - rect.top;
      const padding = this.axisPadding(length);
      const usable = Math.max(1, length - padding * 2);
      const ratio = clamp((primary - padding) / usable, 0, 1);
      const span = Math.max(MIN_SPAN_MS, this.viewport.end - this.viewport.start);
      const nextSpan = Math.max(MIN_SPAN_MS, span * DOUBLE_TAP_ZOOM_FACTOR);
      const item = occurrenceId
        ? this.items.find((candidate) => candidate.id === occurrenceId)
        : undefined;
      if (occurrenceId && !item) return;
      // A card can be offset from its time anchor for collision avoidance. Use
      // its actual date/range midpoint, not the position of its visual label.
      const anchor = item
        ? item.start + (Number.isFinite(item.end) ? (Number(item.end) - item.start) / 2 : 0)
        : this.viewport.start + span * ratio;
      const anchorRatio = item ? 0.5 : ratio;
      this.cancelWheelGesture();
      this.cancelInertia();
      this.viewport = {
        start: anchor - nextSpan * anchorRatio,
        end: anchor + nextSpan * (1 - anchorRatio),
      };
      this.interactionVelocity = 0;
      this.commitInteraction();
    };

    const registerTouchTap = (event: PointerEvent, tap: TouchTapState | null): boolean => {
      if (!tap) return false;
      this.touchTap = null;
      // A first tap selects immediately; only a second tap on the same
      // occurrence adds centered zoom. Empty time keeps pointer-anchored zoom.
      // Clusters and unrelated controls keep their own activation.
      if (tap.cancelled || !tap.zoomable) {
        this.lastTouchTap = null;
        if (tap.cancelled && tap.interactive) {
          this.suppressClickUntil = performance.now() + CLICK_SUPPRESSION_MS;
        }
        return false;
      }
      // Input time, not handling time: a busy main thread must not stretch a
      // quick double-tap past its window.
      const now = Number(event.timeStamp) || performance.now();
      const previous = this.lastTouchTap;
      const point = { x: event.clientX, y: event.clientY };

      if (
        previous &&
        previous.occurrenceId === tap.occurrenceId &&
        now - previous.time <= TOUCH_DOUBLE_TAP_MS &&
        Math.hypot(point.x - previous.x, point.y - previous.y) <= TOUCH_DOUBLE_TAP_DISTANCE_PX
      ) {
        this.lastTouchTap = null;
        this.suppressClickUntil = performance.now() + CLICK_SUPPRESSION_MS;
        zoomTimelineAtClientPoint(point.x, point.y, tap.occurrenceId);
        if (tap.occurrenceId) this.activateOccurrence(tap.occurrenceId);
        return true;
      }

      const currentTap = { time: now, x: point.x, y: point.y, occurrenceId: tap.occurrenceId };
      this.lastTouchTap = currentTap;
      if (tap.occurrenceId) {
        // Pointer release is authoritative: compatibility clicks can be omitted.
        // Select now, but postpone the reader, which can cover the tapped card
        // on mobile. A second tap can then zoom before opening it exactly once.
        this.suppressClickUntil = performance.now() + CLICK_SUPPRESSION_MS;
        const id = tap.occurrenceId;
        if (!this.activateOccurrence(id, { openReader: false })) return false;
        window.setTimeout(() => {
          // A new tap, drag, pinch, cancellation or external selection supersedes
          // this pending reader. Never open a stale occurrence asynchronously.
          if (this.lastTouchTap !== currentTap) return;
          this.lastTouchTap = null;
          if (this.focusedId === id) this.requestOccurrenceReader(id);
        }, TOUCH_DOUBLE_TAP_MS);
        return true;
      }
      return false;
    };

    const abortSurfaceGesture = (): void => {
      const pointerIds = new Set(this.touchPointers.keys());
      if (this.pointerDrag) pointerIds.add(this.pointerDrag.pointerId);
      const interrupted = Boolean(
        this.pointerDrag || this.pinch || this.touchPointers.size || this.wheelGestureMode,
      );

      cancelLongPress();
      this.emptyPress = null;
      this.touchPointers.clear();
      this.pinch = null;
      this.touchTap = null;
      this.lastTouchTap = null;
      this.pointerDrag = null;
      this.cancelWheelGesture();
      this.cancelInertia();
      for (const pointerId of pointerIds) releasePointerCapture(pointerId);

      if (interrupted) {
        this.suppressClickUntil = performance.now() + CLICK_SUPPRESSION_MS;
        this.commitInteraction();
      }
    };

    this.surface.addEventListener(
      "click",
      (event) => {
        if (event.detail === 0 || performance.now() >= this.suppressClickUntil) return;
        event.preventDefault();
        event.stopPropagation();
      },
      true,
    );

    this.surface.addEventListener("dblclick", (event) => {
      if (!this.items.length || performance.now() < this.suppressClickUntil) return;
      const interactiveTarget =
        event.target instanceof Element
          ? event.target.closest("button, a, input, select, textarea")
          : null;
      const occurrenceTarget =
        interactiveTarget instanceof HTMLElement &&
        !interactiveTarget.classList.contains("timeline-cluster-terminal") &&
        interactiveTarget.matches(".timeline-event-terminal, .timeline-range-segment")
          ? interactiveTarget
          : null;
      if (interactiveTarget && !occurrenceTarget) return;
      event.preventDefault();
      zoomTimelineAtClientPoint(event.clientX, event.clientY, occurrenceTarget?.dataset.id);
    });

    this.surface.addEventListener("pointerdown", (event) => {
      if (!this.items.length || !surfacePointerMayStartDirectManipulation(event)) return;
      // Suppression belongs to the completed gesture's compatibility click,
      // not to a subsequent deliberate press (even within the timeout).
      if (!this.touchPointers.size && !this.pointerDrag && !this.pinch) {
        this.suppressClickUntil = 0;
      }
      if (event.pointerType !== "touch") this.lastTouchTap = null;
      const interactiveTarget =
        event.target instanceof Element
          ? event.target.closest("button, a, input, select, textarea")
          : null;
      const timelineOccurrenceTarget =
        interactiveTarget instanceof HTMLElement &&
        !interactiveTarget.classList.contains("timeline-cluster-terminal") &&
        interactiveTarget.matches(".timeline-event-terminal, .timeline-range-segment")
          ? interactiveTarget
          : null;
      const timelineInteractionTarget =
        timelineOccurrenceTarget ||
        (interactiveTarget instanceof HTMLElement &&
        interactiveTarget.matches(
          ".timeline-cluster-terminal, .timeline-detail-tick, .timeline-moment-tick",
        )
          ? interactiveTarget
          : null);

      // A press that starts on empty time may turn out to be a tap that deselects.
      this.emptyPress =
        !interactiveTarget && event.isPrimary !== false
          ? { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
          : null;

      if (event.pointerType === "touch") {
        this.touchPointers.set(event.pointerId, {
          pointerId: event.pointerId,
          x: event.clientX,
          y: event.clientY,
        });
        this.touchTap = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          cancelled: false,
          interactive: Boolean(timelineInteractionTarget),
          zoomable: !interactiveTarget || Boolean(timelineOccurrenceTarget),
          occurrenceId: timelineOccurrenceTarget?.dataset.id,
        };
        if (this.touchPointers.size >= 2) {
          beginPinch();
          return;
        }
        if (!interactiveTarget || timelineOccurrenceTarget) {
          scheduleLongPress(event.pointerId, timelineOccurrenceTarget);
        }
        if (interactiveTarget) return;
      } else if (interactiveTarget) {
        // Cards stay clickable, but a press that moves past the tap tolerance
        // pans the chronology, so dragging works wherever it starts.
        this.mousePress = timelineInteractionTarget
          ? { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY }
          : null;
        return;
      }

      const keyboardTarget =
        document.activeElement instanceof HTMLElement &&
        this.surface.contains(document.activeElement) &&
        document.activeElement.matches(
          ".timeline-event-terminal, .timeline-range-segment, .timeline-cluster-terminal, .timeline-detail-tick",
        );
      if (keyboardTarget) {
        // Background camera gestures must not steal the user's keyboard position.
        event.preventDefault();
      }

      if (!this.pinch) {
        beginSurfaceDrag(event.pointerId, { x: event.clientX, y: event.clientY });
        if (this.pointerDrag) {
          this.pointerDrag.lastTime = Number(event.timeStamp) || performance.now();
          motion.appendPointerSamples(this.pointerDrag.samples, event, this.orientation);
        }
      }
    });

    this.surface.addEventListener("pointermove", (event) => {
      const empty = this.emptyPress;
      if (
        empty?.pointerId === event.pointerId &&
        Math.hypot(event.clientX - empty.x, event.clientY - empty.y) > TOUCH_TAP_MOVE_TOLERANCE_PX
      ) {
        this.emptyPress = null;
      }
      const press = this.mousePress;
      if (press?.pointerId === event.pointerId && !this.pointerDrag) {
        if ((event.buttons & 1) !== 1) {
          this.mousePress = null;
        } else if (
          Math.hypot(event.clientX - press.startX, event.clientY - press.startY) >
          TOUCH_TAP_MOVE_TOLERANCE_PX
        ) {
          this.mousePress = null;
          this.suppressClickUntil = performance.now() + CLICK_SUPPRESSION_MS;
          beginSurfaceDrag(event.pointerId, { x: press.startX, y: press.startY });
        }
      }
      if (event.pointerType === "touch" && this.touchPointers.has(event.pointerId)) {
        this.touchPointers.set(event.pointerId, {
          pointerId: event.pointerId,
          x: event.clientX,
          y: event.clientY,
        });
        if (this.touchTap?.pointerId === event.pointerId && !this.touchTap.cancelled) {
          const distance = Math.hypot(
            event.clientX - this.touchTap.startX,
            event.clientY - this.touchTap.startY,
          );
          if (distance > TOUCH_TAP_MOVE_TOLERANCE_PX) {
            const tap = this.touchTap;
            tap.cancelled = true;
            this.lastTouchTap = null;
            cancelLongPress();
            if (!this.pinch) void motion.pulseHaptic("drag");
            if (tap.interactive && !this.pointerDrag && !this.pinch) {
              // A finger may start on a large occurrence target and still mean
              // to move the chronology. Promote the pending tap to a camera
              // drag only after the tap tolerance is crossed, and suppress the
              // synthetic click generated when that contact is released.
              event.preventDefault();
              this.suppressClickUntil = performance.now() + CLICK_SUPPRESSION_MS;
              beginSurfaceDrag(event.pointerId, { x: tap.startX, y: tap.startY });
            }
          }
        }
      }

      if (this.pinch && this.touchPointers.size >= 2) {
        const geometry = pinchGeometry();
        if (!geometry) return;
        event.preventDefault();
        const factor = clamp(this.pinch.distance / geometry.distance, 0.05, 20);
        const originalSpan = Math.max(
          MIN_SPAN_MS,
          this.pinch.viewport.end - this.pinch.viewport.start,
        );
        const nextSpan = Math.max(MIN_SPAN_MS, originalSpan * factor);
        // A light detent each time the zoom doubles or halves.
        const detent = Math.trunc(Math.log2(nextSpan / originalSpan));
        if (detent !== this.pinchDetent) {
          this.pinchDetent = detent;
          void motion.pulseHaptic("tick");
        }
        const start = this.pinch.anchorTime - nextSpan * geometry.ratio;
        this.zoomedOutSinceCommit ||= nextSpan > this.viewport.end - this.viewport.start;
        this.viewport = { start, end: start + nextSpan };
        this.interactionVelocity = 0;
        this.markInputForNextRender();
        this.scheduleInteractionRender();
        return;
      }

      const drag = this.pointerDrag;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const coordinate = this.orientation === "horizontal" ? event.clientX : event.clientY;
      motion.appendPointerSamples(drag.samples, event, this.orientation);
      const delta = coordinate - drag.coordinate;
      const span = drag.viewport.end - drag.viewport.start;
      const usable = drag.usableLength;
      const temporalDelta = -(delta / usable) * span;
      const target = {
        start: drag.viewport.start + temporalDelta,
        end: drag.viewport.end + temporalDelta,
      };

      drag.lastTime = Number(event.timeStamp) || performance.now();
      this.viewport = target;
      const pointerVelocity = motion.estimatePointerVelocity(drag.samples);
      this.interactionVelocity = -((pointerVelocity / usable) * span);
      this.markInputForNextRender();
      this.scheduleInteractionRender();
    });

    const finishPointer = (event: PointerEvent): void => {
      if (this.mousePress?.pointerId === event.pointerId) this.mousePress = null;
      if (this.touchTap?.pointerId === event.pointerId) cancelLongPress();
      const wasPinching = Boolean(this.pinch);
      const tap =
        event.pointerType === "touch" && this.touchTap?.pointerId === event.pointerId
          ? this.touchTap
          : null;
      if (event.pointerType === "touch") this.touchPointers.delete(event.pointerId);

      if (wasPinching) {
        this.emptyPress = null;
        this.touchTap = null;
        this.lastTouchTap = null;
        this.suppressClickUntil = performance.now() + CLICK_SUPPRESSION_MS;
        this.pointerDrag = null;

        if (this.touchPointers.size >= 2) {
          beginPinch();
          releasePointerCapture(event.pointerId);
          return;
        }

        this.pinch = null;
        const remaining = Array.from(this.touchPointers.values())[0];
        if (remaining) {
          beginSurfaceDrag(remaining.pointerId, remaining);
          releasePointerCapture(event.pointerId);
          return;
        }

        releasePointerCapture(event.pointerId);
        this.commitInteraction();
        return;
      }

      const drag = this.pointerDrag;
      let startedInertia = false;
      if (drag?.pointerId === event.pointerId) {
        motion.appendPointerSamples(drag.samples, event, this.orientation);
        const releaseVelocity =
          event.type === "pointercancel" ? 0 : motion.estimatePointerVelocity(drag.samples);
        this.pointerDrag = null;
        if (Math.abs(releaseVelocity) >= motion.STOP_VELOCITY_PX_PER_MS) {
          this.startInertia(releaseVelocity, drag.usableLength);
          startedInertia = true;
          void motion.pulseHaptic("release");
        }
      }

      if (event.type === "pointercancel") {
        this.emptyPress = null;
        this.touchTap = null;
        this.lastTouchTap = null;
        releasePointerCapture(event.pointerId);
        if (!startedInertia) this.commitInteraction();
        return;
      }

      const empty = this.emptyPress;
      this.emptyPress = null;
      if (
        empty?.pointerId === event.pointerId &&
        (this.focusedId || this.pickedIds.size > 0) &&
        (event.pointerType !== "touch" || (tap && !tap.cancelled)) &&
        Math.hypot(event.clientX - empty.x, event.clientY - empty.y) <= TOUCH_TAP_MOVE_TOLERANCE_PX
      ) {
        // A tap on empty time leaves the selection and returns to the overview.
        this.clearSelection({ transition: false });
      }

      const tapHandled = tap ? registerTouchTap(event, tap) : false;
      if (event.pointerType === "touch" && !tap) this.touchTap = null;
      releasePointerCapture(event.pointerId);
      if (!startedInertia && !tapHandled) this.commitInteraction();
    };

    this.surface.addEventListener("pointerup", finishPointer);
    this.surface.addEventListener("pointercancel", finishPointer);
    this.surface.addEventListener("lostpointercapture", (event) => {
      // A touch that starts on a card is implicitly captured by that card.
      // When the press becomes a drag the surface takes the capture, and the
      // card's own lostpointercapture bubbles here: that hand-over must not
      // abort the drag it just started.
      if (event.target !== this.surface) return;
      if (
        this.pointerDrag?.pointerId === event.pointerId ||
        this.touchPointers.has(event.pointerId)
      ) {
        abortSurfaceGesture();
      }
    });
    window.addEventListener("blur", abortSurfaceGesture);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) abortSurfaceGesture();
    });
    window.addEventListener("orientationchange", abortSurfaceGesture);
    globalThis.screen?.orientation?.addEventListener?.("change", abortSurfaceGesture);
    window.visualViewport?.addEventListener("resize", () => {
      if (this.pointerDrag || this.pinch || this.touchPointers.size || this.wheelGestureMode) {
        abortSurfaceGesture();
      }
    });

    this.surface.addEventListener("keydown", (event) => {
      // Document-level presentation navigation runs in capture. Once it owns
      // an arrow key, the retained timeline must not also pan its viewport.
      if (event.defaultPrevented || !this.items.length) return;
      if (event.key === "Home") {
        event.preventDefault();
        this.cancelInertia();
        this.clearSelection({ transition: false });
        event.shiftKey ? this.fitAll() : this.fitVisible();
        this.emitOverview();
        return;
      }
      const applyKeyboardZoom = (zoomIn: boolean): void => {
        const factor = zoomIn ? KEYBOARD_ZOOM_IN_FACTOR : KEYBOARD_ZOOM_OUT_FACTOR;
        const center = (this.viewport.start + this.viewport.end) / 2;
        const span = Math.max(MIN_SPAN_MS, (this.viewport.end - this.viewport.start) * factor);
        this.zoomedOutSinceCommit = !zoomIn;
        this.viewport = { start: center - span / 2, end: center + span / 2 };
        this.commitInteraction();
      };
      if (event.key === "+" || event.key === "=" || event.key === "-") {
        event.preventDefault();
        applyKeyboardZoom(event.key !== "-");
        return;
      }
      if (
        this.orientation === "horizontal" &&
        (event.key === "ArrowUp" || event.key === "ArrowDown")
      ) {
        event.preventDefault();
        applyKeyboardZoom(event.key === "ArrowUp");
        return;
      }
      if (
        event.key === "ArrowLeft" ||
        event.key === "ArrowRight" ||
        event.key === "ArrowUp" ||
        event.key === "ArrowDown"
      ) {
        const alongAxis =
          this.orientation === "horizontal"
            ? event.key === "ArrowLeft" || event.key === "ArrowRight"
            : event.key === "ArrowUp" || event.key === "ArrowDown";
        if (!alongAxis) return;
        event.preventDefault();
        const sign = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
        const delta = (this.viewport.end - this.viewport.start) * 0.12 * sign;
        this.viewport = { start: this.viewport.start + delta, end: this.viewport.end + delta };
        this.commitInteraction();
      }
    });

    document.addEventListener("graphselectionchange", (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.kind !== "node") return;
      const nodeId = String(detail.id);
      if (!nodeId.startsWith("cluster:")) return;
      const eventIds = nodeId.split(":")[1]?.split("|") || [];
      const firstEventId = eventIds[0];
      if (firstEventId) {
        this.focusItem(firstEventId);
      }
    });

    this.stage.addEventListener("click", (event) => {
      const button = (event.target as Element).closest<HTMLElement>("button[data-cluster-id]");
      if (!button) return;
      const clusterId = button.dataset.clusterId;
      if (!clusterId) return;
      const cluster = this.committedLayout.clusters.find((c) => c.id === clusterId);
      if (!cluster) return;
      // A tap never picks an event for the reader; it lists the members and lets them choose.
      this.openClusterMembers(cluster, button);
    });
  }

  setItems(items: TimelineItem[], options: SetItemsOptions = {}): void {
    if (this.clusterMembersTray?.querySelector("[data-relationship-member-id]"))
      this.closeClusterMembers();
    const previousItemIds = new Set(this.items.map((item) => item.id));
    this.items = (items || []).filter(
      (item) => item && typeof item.id === "string" && Number.isFinite(item.start),
    );
    this.itemEpoch += 1;
    if (this.pickedIds.size > 0) {
      const present = new Set(this.items.map((item) => item.id));
      this.setPicked(new Set([...this.pickedIds].filter((id) => present.has(id))));
    }
    this.relationships = Array.isArray(options.relationships)
      ? options.relationships
          .filter(
            (relationship): relationship is TimelineRelationshipBand =>
              Boolean(relationship) &&
              typeof relationship.id === "string" &&
              Number.isFinite(relationship.start) &&
              Number.isFinite(relationship.end),
          )
          .sort(
            (left, right) =>
              left.start - right.start || left.end - right.end || left.id.localeCompare(right.id),
          )
      : [];
    this.rebuildRelationshipBandPresentation();
    this.occurrences = Array.isArray(options.occurrences)
      ? options.occurrences
          .filter(
            (occurrence): occurrence is TimelineOccurrenceIdentity =>
              Boolean(occurrence) &&
              typeof occurrence.id === "string" &&
              Number.isFinite(occurrence.start) &&
              Number.isFinite(occurrence.end),
          )
          .sort(
            (left, right) =>
              left.start - right.start || left.end - right.end || left.id.localeCompare(right.id),
          )
      : this.relationships.map(({ id, start, end }) => ({ id, start, end }));
    this.allCoordinates = Array.isArray(options.allCoordinates)
      ? options.allCoordinates.filter(Number.isFinite)
      : this.items.flatMap((item) =>
          Number.isFinite(item.end) ? [item.start, Number(item.end)] : [item.start],
        );
    this.refreshCanonicalSelectionProjection();
    this.refreshEmphasisProjection();

    if (!this.items.length) {
      this.cancelWheelGesture();
      this.cancelInertia();
      this.pointerDrag = null;
      this.touchPointers.clear();
      this.pinch = null;
      this.touchTap = null;
      this.lastTouchTap = null;
      this.suppressClickUntil = 0;
      this.viewportInitialized = false;
      this.viewport = { start: 0, end: DEFAULT_SPAN_MS };
      this.expandedClusterItemIds.clear();
      this.clusterSignature = null;
      this.lastClusterHapticAt = 0;
      this.geometryMeasurements.clear();
      this.focusedId = null;
      this.focusedMomentId = null;
      this.explicitDetailOpen = false;
      this.interactionSession = createOccurrenceInteractionSession();
      this.lastFocusPresentation = "resting";
    }

    if (!this.viewportInitialized && this.items.length) {
      this.viewport = this.initialViewport();
      this.viewportInitialized = true;
    }

    const requestedFocusItem = options.focusId
      ? this.items.find((item) => item.id === options.focusId) || null
      : null;
    const itemSetChanged =
      previousItemIds.size !== this.items.length ||
      this.items.some((item) => !previousItemIds.has(item.id));
    const revealRequestedFocus = shouldRevealRequestedFocus({
      requestedId: requestedFocusItem?.id ?? null,
      previousRequestedId: this.lastRequestedFocusId,
      itemSetChanged,
      overlapsViewport: requestedFocusItem
        ? itemOverlapsViewport(requestedFocusItem, this.viewport)
        : false,
    });
    this.lastRequestedFocusId = requestedFocusItem?.id ?? null;

    this.focusedId = requestedFocusItem
      ? requestedFocusItem.id
      : this.focusedId && this.items.some((item) => item.id === this.focusedId)
        ? this.focusedId
        : null;

    this.renderWindow = createRenderWindow(this.viewport, { overscanRatio: OVERSCAN_RATIO });
    this.retention = commitRetention(this.renderWindow);
    this.syncSemanticChronology();
    this.render();
    this.measureCommittedGeometry();
    this.reconcileCommittedLayout();
    this.render();
    this.emitViewport(true);

    if (requestedFocusItem) {
      this.focusItem(requestedFocusItem.id, { moveViewport: revealRequestedFocus, source: "app" });
    }
  }

  setSelection(selection: ApplicationSelection | null): void {
    const same =
      selection === null
        ? this.applicationSelection === null
        : this.applicationSelection?.kind === selection.kind &&
          this.applicationSelection.id === selection.id &&
          (this.applicationSelection.itemId ?? "") === (selection.itemId ?? "");
    if (same) return;

    this.applicationSelection = selection
      ? Object.freeze({
          kind: selection.kind,
          id: selection.id,
          ...(selection.itemId ? { itemId: selection.itemId } : {}),
        })
      : null;
    this.refreshCanonicalSelectionProjection();

    for (const record of this.scene.values()) this.syncRecordSelection(record);
    this.syncClusterSelection();
    this.syncGuideRailSelection();
    this.syncMembersTrayHighlight();
    this.syncRelationshipBandSelection();
    this.syncSemanticChronologySelection();
  }

  setEmphasis(selection: ApplicationSelection | null): void {
    this.applicationEmphasis = selection;
    this.refreshEmphasisProjection();
    for (const record of this.scene.values()) this.syncRecordEmphasis(record);
    this.syncClusterEmphasis();
    this.syncGuideRailSelection();
    this.syncMembersTrayHighlight();
    for (const segment of this.relationshipBandScene.values()) {
      const group = this.relationshipOverflowById.get(segment.dataset.relationshipOverflow ?? "");
      segment.classList.toggle(
        "is-emphasized",
        group
          ? group.memberIds.includes(this.emphasizedRelationshipId ?? "")
          : segment.dataset.relationshipId === this.emphasizedRelationshipId,
      );
    }
  }

  refreshEmphasisProjection(): void {
    const projection = projectTimelineSelection(this.applicationEmphasis, this.items);
    this.emphasizedItemIds = new Set(projection.itemIds);
    this.emphasizedRelationshipId = projection.relationshipId;
  }

  syncRecordEmphasis(record: SceneRecord): void {
    const emphasized = this.emphasizedItemIds.has(record.item.id);
    record.node.classList.toggle("is-emphasized", emphasized);
    record.range?.classList.toggle("is-emphasized", emphasized);
    for (const tick of record.momentTicks.values()) {
      tick.classList.toggle("is-emphasized", emphasized);
    }
  }

  syncClusterEmphasis(): void {
    for (const record of this.clusterScene.values()) {
      record.node.classList.toggle(
        "is-emphasized",
        record.cluster.itemIds.some((id) => this.emphasizedItemIds.has(id)),
      );
      for (const tile of record.node.querySelectorAll<HTMLElement>("[data-cluster-item-id]")) {
        tile.classList.toggle(
          "is-emphasized",
          this.emphasizedItemIds.has(tile.dataset.clusterItemId ?? ""),
        );
      }
    }
  }

  syncMembersTrayHighlight(): void {
    const buttons = this.clusterMembersTray?.querySelectorAll<HTMLButtonElement>(
      "[data-relationship-member-id], [data-cluster-member-id]",
    );
    for (const button of buttons ?? []) {
      const relationshipId = button.dataset.relationshipMemberId;
      const itemId = button.dataset.clusterMemberId;
      const emphasized = relationshipId
        ? this.emphasizedRelationshipId === relationshipId
        : this.emphasizedItemIds.has(itemId ?? "");
      const selected = relationshipId
        ? this.selectedRelationshipId === relationshipId
        : this.selectedItemIds.has(itemId ?? "");
      button.classList.toggle("is-emphasized", emphasized);
      button.classList.toggle("is-selected", selected);
      if (relationshipId) button.setAttribute("aria-pressed", String(selected));
    }
  }

  relationshipForItem(item: TimelineItem): ApplicationSelection | null {
    return selectionForTimelineItemEmphasis(item);
  }

  publishEmphasis(
    selection: ApplicationSelection | null,
    source: "timeline-pointer" | "timeline-focus",
    active: boolean,
  ): void {
    this.root.dispatchEvent(
      new CustomEvent("timelineemphasischange", {
        bubbles: true,
        detail: { selection, source, active },
      }),
    );
  }

  bindEmphasisTarget(target: HTMLElement, getSelection: () => ApplicationSelection | null): void {
    const preview = (source: "timeline-pointer" | "timeline-focus"): void => {
      const selection = getSelection();
      if (!selection) return;
      this.emphasisTargets.set(source, { target, selection });
      this.publishEmphasis(selection, source, true);
    };
    target.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "touch" && !this.retention.active) preview("timeline-pointer");
    });
    target.addEventListener("focus", () => preview("timeline-focus"));
    for (const type of ["pointerleave", "pointercancel", "lostpointercapture", "blur"]) {
      target.addEventListener(type, () => {
        const source = type === "blur" ? "timeline-focus" : "timeline-pointer";
        const active = this.emphasisTargets.get(source);
        if (active?.target !== target) return;
        this.emphasisTargets.delete(source);
        this.publishEmphasis(active.selection, source, false);
      });
    }
  }

  clearEmphasisWithin(node: HTMLElement): void {
    for (const [source, active] of this.emphasisTargets) {
      if (!node.contains(active.target)) continue;
      this.emphasisTargets.delete(source);
      this.publishEmphasis(active.selection, source, false);
    }
  }

  refreshCanonicalSelectionProjection(): void {
    const projection = projectTimelineSelection(this.applicationSelection, this.items);
    this.selectedItemIds = new Set(projection.itemIds);
    this.selectedRelationshipId = projection.relationshipId;
  }

  syncClusterSelection(): void {
    for (const record of this.clusterScene.values()) {
      let clusterSelected = false;
      for (const tile of record.node.querySelectorAll<HTMLElement>("[data-cluster-item-id]")) {
        const selected = Boolean(
          tile.dataset.clusterItemId && this.selectedItemIds.has(tile.dataset.clusterItemId),
        );
        tile.classList.toggle("is-selected", selected);
        if (selected) clusterSelected = true;
      }
      record.node.classList.toggle("is-selected", clusterSelected);
    }
  }

  syncRelationshipBandSelection(): void {
    for (const segment of this.relationshipBandScene.values()) {
      const selected = segment.dataset.relationshipId
        ? segment.dataset.relationshipId === this.selectedRelationshipId
        : Boolean(
            this.relationshipOverflowById
              .get(segment.dataset.relationshipOverflow ?? "")
              ?.memberIds.includes(this.selectedRelationshipId ?? ""),
          );
      segment.classList.toggle("is-selected", selected);
      if (segment.dataset.relationshipId) segment.setAttribute("aria-pressed", String(selected));
    }
  }

  semanticChronologyLabel(item: TimelineItem): string {
    const temporalLabel =
      Number.isFinite(item.end) && item.endLabel
        ? `${item.startLabel || item.start} to ${item.endLabel}`
        : item.startLabel || String(item.start);
    return [
      temporalLabel,
      item.title || item.id,
      item.categoryName || "",
      item.locationName ? `at ${item.locationName}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }

  syncSemanticChronology(): void {
    const ordered = [...this.items].sort(
      (left, right) =>
        left.start - right.start ||
        (Number(left.end) || left.start) - (Number(right.end) || right.start) ||
        left.id.localeCompare(right.id),
    );
    const rows = ordered.map((item) => {
      const row = document.createElement("li");
      row.dataset.occurrenceId = item.id;

      const button = document.createElement("button");
      button.type = "button";
      button.className = "timeline-semantic-occurrence";
      button.dataset.id = item.id;
      this.bindEmphasisTarget(button, () => this.relationshipForItem(item));
      const semanticLabel = this.semanticChronologyLabel(item);
      const selected = this.selectedItemIds.has(item.id);
      button.textContent = semanticLabel;
      button.setAttribute("aria-label", selected ? `Selected: ${semanticLabel}` : semanticLabel);
      button.toggleAttribute("data-selected", selected);
      button.setAttribute("aria-current", String(item.id === this.focusedId));
      button.addEventListener("click", () => {
        if (this.focusedId !== item.id) this.focusItem(item.id);
        this.root.dispatchEvent(
          new CustomEvent("timelineoccurrenceeditrequest", {
            bubbles: true,
            detail: {
              id: item.id,
              relationshipId: item.relationshipId,
              selection: this.relationshipForItem(item),
            },
          }),
        );
      });
      row.append(button);
      return row;
    });
    this.clearEmphasisWithin(this.semanticList);
    this.semanticList.replaceChildren(...rows);
    this.semanticList.hidden = rows.length === 0;
  }

  syncSemanticChronologySelection(): void {
    for (const button of this.semanticList.querySelectorAll<HTMLButtonElement>(
      ".timeline-semantic-occurrence",
    )) {
      const item = this.items.find((candidate) => candidate.id === button.dataset.id);
      const selected = Boolean(item && this.selectedItemIds.has(item.id));
      const label = item ? this.semanticChronologyLabel(item) : button.textContent || "";
      button.toggleAttribute("data-selected", selected);
      button.setAttribute("aria-label", selected ? `Selected: ${label}` : label);
      button.setAttribute("aria-current", String(button.dataset.id === this.focusedId));
    }
  }

  initialViewport(): TemporalWindow {
    const sorted = [...this.items].sort((left, right) => left.start - right.start);
    if (!sorted.length) return { start: 0, end: DEFAULT_SPAN_MS };
    const local = sorted.slice(0, 3);
    const first = local[0];
    if (!first) return { start: 0, end: DEFAULT_SPAN_MS };
    const start = first.start;
    const end = Math.max(
      ...local.map((item) => (Number.isFinite(item.end) ? Number(item.end) : item.start)),
    );
    const raw = normalizedViewport(start, end);
    const span = Math.max(DEFAULT_SPAN_MS, raw.end - raw.start);
    const center = (raw.start + raw.end) / 2;
    return { start: center - span * 0.6, end: center + span * 0.6 };
  }

  itemCoordinates(items: readonly TimelineItem[] = this.items): number[] {
    return items.flatMap((item) =>
      Number.isFinite(item.end) ? [item.start, Number(item.end)] : [item.start],
    );
  }

  semanticZoomAnchorItem(): TimelineItem | null {
    if (!this.items.length) return null;
    if (this.focusedId) {
      const focused = this.items.find((item) => item.id === this.focusedId);
      if (focused) return focused;
    }
    const center = this.viewport.start + (this.viewport.end - this.viewport.start) / 2;
    return (
      [...this.items].sort(
        (left, right) =>
          Math.abs(left.start - center) - Math.abs(right.start - center) ||
          left.id.localeCompare(right.id),
      )[0] || null
    );
  }

  semanticZoomTargets(): {
    all: TemporalWindow;
    context: TemporalWindow;
    isolated: TemporalWindow;
  } | null {
    const coordinates = this.allCoordinates.length ? this.allCoordinates : this.itemCoordinates();
    if (!coordinates.length) return null;
    const all = scale.fit(coordinates, { paddingRatio: 0.1, minSpanMs: DEFAULT_SPAN_MS });
    const anchor = this.semanticZoomAnchorItem();
    if (!anchor) return { all, context: all, isolated: all };

    const ordered = [...this.items].sort(
      (left, right) => left.start - right.start || left.id.localeCompare(right.id),
    );
    const index = ordered.findIndex((item) => item.id === anchor.id);
    const contextItems = ordered.slice(Math.max(0, index - 1), Math.min(ordered.length, index + 2));
    const contextCoordinates = this.itemCoordinates(contextItems);
    const context = contextCoordinates.length
      ? scale.fit(contextCoordinates, { paddingRatio: 0.14, minSpanMs: MIN_SPAN_MS })
      : all;

    const anchorEnd = Number.isFinite(anchor.end) ? Number(anchor.end) : anchor.start;
    const anchorCenter = anchor.start + (anchorEnd - anchor.start) / 2;
    const distinctDistances = ordered
      .filter((item) => item.id !== anchor.id && item.start !== anchor.start)
      .map((item) => Math.abs(item.start - anchor.start))
      .filter((distance) => distance > 0);
    const nearestDistance = distinctDistances.length
      ? Math.min(...distinctDistances)
      : DEFAULT_SPAN_MS;
    const ownSpan = Math.max(MIN_SPAN_MS, Math.abs(anchorEnd - anchor.start));
    const contextSpan = Math.max(MIN_SPAN_MS, context.end - context.start);
    const minimumRequired = Math.max(MIN_SPAN_MS, ownSpan * 1.4);
    const preferred = Math.max(MIN_SPAN_MS, Math.min(nearestDistance * 0.45, contextSpan * 0.45));
    const isolatedSpan = Math.min(contextSpan, Math.max(minimumRequired, preferred));
    const isolated = {
      start: anchorCenter - isolatedSpan / 2,
      end: anchorCenter + isolatedSpan / 2,
    };

    return { all, context, isolated };
  }

  interpolateSemanticViewport(
    from: TemporalWindow,
    to: TemporalWindow,
    ratio: number,
  ): TemporalWindow {
    const t = clamp(ratio, 0, 1);
    const fromSpan = Math.max(MIN_SPAN_MS, from.end - from.start);
    const toSpan = Math.max(MIN_SPAN_MS, to.end - to.start);
    const fromCenter = from.start + fromSpan / 2;
    const toCenter = to.start + toSpan / 2;
    const center = fromCenter + (toCenter - fromCenter) * t;
    const span = Math.exp(Math.log(fromSpan) + (Math.log(toSpan) - Math.log(fromSpan)) * t);
    return { start: center - span / 2, end: center + span / 2 };
  }

  semanticZoomValueText(value: number): string {
    const normalized = clamp(value, 0, 100);
    if (normalized <= 2) return "Whole context";
    if (Math.abs(normalized - 50) <= 2) return "Focused occurrence plus neighboring context";
    if (normalized >= 98) return "Focused time window";
    return normalized < 50
      ? `Context to focus, ${Math.round(normalized)} percent`
      : `Focus to isolate, ${Math.round(normalized)} percent`;
  }

  nudgeSemanticZoom(delta: number): void {
    if (!this.zoomSlider || this.zoomSlider.disabled) return;
    const current = Number(this.zoomSlider.value || 0);
    const next = clamp(
      current + delta,
      Number(this.zoomSlider.min || 0),
      Number(this.zoomSlider.max || 100),
    );
    this.markInputForNextRender();
    this.setSemanticZoom(next, true);
  }

  setSemanticZoom(value: number, commit: boolean): void {
    if (!this.items.length) return;
    const targets = this.semanticZoomTargets();
    if (!targets) return;
    const normalized = clamp(value, 0, 100);
    const next = semanticZoomWindow(
      normalized,
      targets,
      this.viewport.start + (this.viewport.end - this.viewport.start) / 2,
    );

    this.cancelInertia();
    this.beginInteraction();
    this.viewport = next;
    this.interactionVelocity = 0;
    if (this.zoomSlider) {
      const label = this.semanticZoomValueText(normalized);
      this.zoomSlider.value = String(Math.round(normalized));
      this.zoomSlider.setAttribute("aria-valuetext", label);
      this.zoomSlider.title = label;
    }
    if (commit) {
      if (normalized === 0) this.clearSelection({ transition: false });
      this.commitInteraction();
      if (normalized === 0) this.emitOverview();
    } else {
      this.scheduleInteractionRender();
    }
  }

  emitOverview(): void {
    this.root.dispatchEvent(new CustomEvent("timelineoverview", { bubbles: true }));
  }

  semanticZoomValueForSpan(
    span: number,
    targets: {
      all: TemporalWindow;
      context: TemporalWindow;
      isolated: TemporalWindow;
    },
  ): number {
    const currentSpan = Math.max(MIN_SPAN_MS, span);
    const allSpan = Math.max(MIN_SPAN_MS, targets.all.end - targets.all.start);
    const contextSpan = Math.max(MIN_SPAN_MS, targets.context.end - targets.context.start);
    const isolatedSpan = Math.max(MIN_SPAN_MS, targets.isolated.end - targets.isolated.start);
    if (currentSpan >= contextSpan) {
      const denominator = Math.log(allSpan / contextSpan);
      if (Math.abs(denominator) < 1e-9) return currentSpan >= allSpan * 0.999 ? 0 : 50;
      return clamp(50 * (Math.log(allSpan / currentSpan) / denominator), 0, 50);
    }
    const denominator = Math.log(contextSpan / isolatedSpan);
    if (Math.abs(denominator) < 1e-9) return 100;
    return clamp(50 + 50 * (Math.log(contextSpan / currentSpan) / denominator), 50, 100);
  }

  syncZoomSlider(): void {
    if (!this.zoomSlider || this.retention.active) return;

    const disabled = !this.items.length;
    if (this.zoomSlider.disabled !== disabled) this.zoomSlider.disabled = disabled;
    if (this.zoomOutButton && this.zoomOutButton.disabled !== disabled) {
      this.zoomOutButton.disabled = disabled;
    }
    if (this.zoomInButton && this.zoomInButton.disabled !== disabled) {
      this.zoomInButton.disabled = disabled;
    }

    // View controls live in the persistent horizontal footer. The slider's
    // own physical orientation no longer follows the timeline axis.
    if (this.zoomSlider.getAttribute("aria-orientation") !== "horizontal") {
      this.zoomSlider.setAttribute("aria-orientation", "horizontal");
    }

    if (disabled) return;
    const targets = this.semanticZoomTargets();
    if (!targets) return;
    const value = Math.round(
      this.semanticZoomValueForSpan(this.viewport.end - this.viewport.start, targets),
    );
    const nextValue = String(value);
    if (this.zoomSlider.value !== nextValue) this.zoomSlider.value = nextValue;

    const label = this.semanticZoomValueText(value);
    if (this.zoomSlider.getAttribute("aria-valuetext") !== label) {
      this.zoomSlider.setAttribute("aria-valuetext", label);
    }
    if (this.zoomSlider.title !== label) this.zoomSlider.title = label;
  }

  positionTemporalNode(node: HTMLElement, time: number, padding: number, usable: number): void {
    const position = padding + scale.coordinateFor(time, this.viewport, usable);
    if (this.orientation === "horizontal") {
      node.style.left = "0px";
      node.style.top = "";
      node.style.translate = `${position}px 0`;
    } else {
      node.style.top = "0px";
      node.style.left = "";
      node.style.translate = `0 ${position}px`;
    }
  }

  resolveTickLabelCollisions(keep: ReadonlySet<string>, padding: number, usable: number): void {
    const minimum = padding;
    const maximum = padding + usable;
    const candidates: Array<{
      label: HTMLElement;
      position: number;
      extent: number;
      inViewport: boolean;
    }> = [];

    for (const key of keep) {
      const node = this.tickScene.get(key);
      const label = this.tickLabelScene.get(key);
      if (!node || !label) continue;
      const time = Number(node.dataset.time);
      const position = padding + scale.coordinateFor(time, this.viewport, usable);
      if (!Number.isFinite(position)) {
        label.hidden = true;
        continue;
      }
      const textLength = (label.textContent || "").trim().length;
      const extent = this.orientation === "horizontal" ? clamp(30 + textLength * 6.2, 42, 168) : 18;
      candidates.push({
        label,
        position,
        extent,
        inViewport: position >= minimum && position <= maximum,
      });
    }

    candidates.sort((left, right) => left.position - right.position);
    let lastEnd = Number.NEGATIVE_INFINITY;
    for (const candidate of candidates) {
      const start = candidate.position - candidate.extent / 2;
      const end = candidate.position + candidate.extent / 2;
      const collisionVisible = start >= lastEnd + TEMPORAL_LABEL_GAP_PX;
      candidate.label.hidden = !collisionVisible || !candidate.inViewport;
      if (collisionVisible) lastEnd = end;
    }
  }

  retainedObjectCount(): number {
    let ranges = 0;
    for (const record of this.scene.values()) {
      ranges += Number(Boolean(record.range)) + record.momentTicks.size;
    }
    return (
      this.scene.size +
      ranges +
      this.tickScene.size +
      this.relationshipBandScene.size +
      this.guideRailScene.size +
      this.clusterScene.size
    );
  }

  measuredQueryOccurrences(items: readonly TimelineItem[], extent: TemporalWindow): TimelineItem[] {
    const started = performance.now();
    const result = queryOccurrences(items, extent);
    this.pendingQueryDurationMs += performance.now() - started;
    return result;
  }

  getPerformanceMetrics(): RetainedTimelineSummary {
    return this.performanceMetrics.summary();
  }

  resetPerformanceMetrics(): void {
    this.performanceMetrics.reset();
    this.frameCreatedObjects = 0;
    this.frameDestroyedObjects = 0;
    this.pendingPlannerDurationMs = 0;
    this.pendingQueryDurationMs = 0;
    this.pendingDirtyMeasurements = 0;
    this.pendingBufferExpanded = false;
    this.pendingInputStartedAt = null;
  }

  markInputForNextRender(): void {
    if (this.pendingInputStartedAt === null) {
      this.pendingInputStartedAt = performance.now();
    }
  }

  tickSpecKey(spec: SemanticTickSpec): string {
    return `${spec.unit}:${spec.step}`;
  }

  animateTemporalContextEntry(node: HTMLElement): void {
    if (this.reducedMotionQuery?.matches || typeof node.animate !== "function") return;
    const animation = node.animate(
      [
        { opacity: 0.18, transform: "scale(0.98)" },
        { opacity: 1, transform: "scale(1)" },
      ],
      { duration: 140, easing: "ease-out" },
    );
    animation.addEventListener("finish", () => animation.cancel(), { once: true });
  }

  retireTemporalContextNode(node: HTMLElement): void {
    if (this.reducedMotionQuery?.matches || typeof node.animate !== "function") {
      node.remove();
      return;
    }
    const animation = node.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 120,
      easing: "ease-out",
    });
    animation.addEventListener(
      "finish",
      () => {
        node.remove();
        animation.cancel();
      },
      { once: true },
    );
  }

  materializeTickHierarchy(
    spec: SemanticTickSpec,
    extent: TemporalWindow,
    padding: number,
    usable: number,
    incoming: boolean,
  ): Set<string> {
    const ticks = scale.generateTicksForSpec(extent, spec, 240);
    const keep = new Set<string>();
    const hierarchyKey = this.tickSpecKey(spec);

    for (const tick of ticks) {
      const key = tickSceneKey({ unit: tick.spec.unit, value: tick.value });
      keep.add(key);
      let node = this.tickScene.get(key);
      let label = this.tickLabelScene.get(key);
      const created = !node;
      if (!node) {
        node = document.createElement("div");
        node.className = "timeline-tick";
        node.dataset.time = String(tick.value);
        label = document.createElement("span");
        label.className = "timeline-tick-label";
        node.append(label);
        this.tickScene.set(key, node);
        this.tickLabelScene.set(key, label);
        this.stage.append(node);
        this.frameCreatedObjects += 1;
      }

      const hierarchyKeys = new Set(
        String(node.dataset.tickHierarchies || "")
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean),
      );
      hierarchyKeys.add(hierarchyKey);
      node.dataset.tickHierarchies = [...hierarchyKeys].join(",");
      node.classList.toggle("is-incoming-hierarchy", incoming && created);
      if (incoming && created) {
        node.dataset.pendingHierarchy = hierarchyKey;
        node.style.opacity = "0.35";
      }

      if (label) {
        const nextLabel = clustering.compactTickLabel(tick.value, tick.spec) ?? tick.label;
        if (label.textContent !== nextLabel) label.textContent = nextLabel;
      }
      this.positionTemporalNode(node, tick.value, padding, usable);
    }

    return keep;
  }

  renderTemporalContext(padding: number, usable: number): void {
    const selectedSpec = scale.selectTickSpec(this.viewport, usable, 94) as SemanticTickSpec;
    const selectedKey = this.tickSpecKey(selectedSpec);
    const committedSpec = this.committedTickSpec || selectedSpec;
    const committedKey = this.tickSpecKey(committedSpec);
    const hierarchyChangedOnCommit =
      !this.retention.active && this.committedTickSpec !== null && selectedKey !== committedKey;
    // Keep one semantic hierarchy stable for the entire gesture. Rendering both the
    // committed and newly selected hierarchy caused year/month/date labels to overlap
    // and flap at zoom thresholds. The selected hierarchy becomes authoritative on commit.
    const incomingHierarchy = false;

    if (!this.retention.active) {
      this.committedTickSpec = selectedSpec;
      this.committedTickSpecKey = selectedKey;
    } else if (!this.committedTickSpec) {
      this.committedTickSpec = selectedSpec;
      this.committedTickSpecKey = selectedKey;
    }

    const authoritativeSpec = this.retention.active
      ? this.committedTickSpec || selectedSpec
      : selectedSpec;
    const keepTicks = this.materializeTickHierarchy(
      authoritativeSpec,
      this.retention.extent,
      padding,
      usable,
      false,
    );

    if (incomingHierarchy) {
      // Keep the committed hierarchy visually stable for the entire gesture.
      // The next hierarchy is recorded for diagnostics and adopted atomically on commit,
      // rather than rendering two competing year/date label systems at once.
      this.stage.dataset.incomingTickHierarchy = selectedKey;
      this.stage.dataset.committedTickHierarchy = committedKey;
    } else {
      delete this.stage.dataset.incomingTickHierarchy;
      this.stage.dataset.committedTickHierarchy = this.tickSpecKey(authoritativeSpec);
    }

    this.resolveTickLabelCollisions(keepTicks, padding, usable);
    // The only ambient calendar context is the fixed viewport edge display.
    // It owns six stable slots and never follows projected occurrence positions.
    this.viewportDates.update(
      clustering.planViewportDateLabels(this.viewport, authoritativeSpec),
      this.viewport,
      Boolean(this.reducedMotionQuery?.matches),
    );

    if (!this.retention.active) {
      for (const [key, node] of this.tickScene) {
        if (keepTicks.has(key)) {
          if (node.dataset.pendingHierarchy) {
            delete node.dataset.pendingHierarchy;
            node.classList.remove("is-incoming-hierarchy");
            node.style.opacity = "";
            this.animateTemporalContextEntry(node);
          }
          continue;
        }
        this.tickScene.delete(key);
        this.tickLabelScene.delete(key);
        this.frameDestroyedObjects += 1;
        if (hierarchyChangedOnCommit) node.remove();
        else this.retireTemporalContextNode(node);
      }
    }
  }

  rebuildRelationshipBandPresentation(): void {
    this.relationshipBandPresentation.clear();
    for (const relationship of this.relationships) {
      const kind =
        relationship.mark?.kind ?? (relationship.start === relationship.end ? "point" : "interval");
      const meaning =
        kind === "precision-window"
          ? "Time precision window, not duration"
          : kind === "open-end"
            ? "End not established"
            : "";
      const name = relationship.title || relationship.predicate || "Temporal relationship";
      const notation = relationship.mark?.label || "";
      this.relationshipBandPresentation.set(relationship.id, {
        name,
        notation,
        meaning,
        title: [name, notation, meaning].filter(Boolean).join(" · "),
        context: relationship.context,
        recordedStartLabel: relationship.recordedStartLabel,
        recordedEndLabel: relationship.recordedEndLabel,
        sourceTitles: relationship.sourceTitles,
        color: relationship.color || null,
        kind,
      });
    }
    this.relationshipRailExtents = this.relationships.map(({ id, start, end, mark }) => ({
      id,
      start: mark?.start ?? start,
      end: mark?.end ?? end,
    }));
    this.relationshipRailPlan = packRelationshipRail(this.relationshipRailExtents);
    this.relationshipOverflowById.clear();
  }

  setGuideContext(context: GuideRailContext | null): void {
    if (JSON.stringify(this.guideContext) === JSON.stringify(context)) return;
    this.guideContext = context;
    if (this.items.length) this.render();
  }

  syncGuideRailSelection(): void {
    for (const node of this.guideRailScene.values()) {
      const id = node.dataset.guideEventId;
      if (!id) continue;
      node.classList.toggle("is-emphasized", this.emphasizedItemIds.has(id));
      node.classList.toggle("is-selected", this.selectedItemIds.has(id));
    }
  }

  renderGuideRail(padding: number, usable: number): void {
    const context = this.guideContext;
    const marks = context
      ? [
          { id: `chapter:${context.id}`, start: context.start, end: context.end, leadId: null },
          ...context.leads.map((lead) => ({
            ...lead,
            id: `lead:${context.id}:${lead.id}`,
            leadId: lead.id,
          })),
        ]
      : [];
    const keep = new Set<string>();
    const visibleLeads: PositionedDetailTick[] = [];
    const coordinate = (time: number) => padding + scale.coordinateFor(time, this.viewport, usable);
    for (const mark of marks) {
      keep.add(mark.id);
      let node = this.guideRailScene.get(mark.id);
      const leadId = mark.leadId;
      const itemForLead = () => this.items.find((item) => item.id === leadId);
      if (!node) {
        if (leadId && context) {
          const button = this.createTimelineTick("timeline-guide-lead-tick");
          button.dataset.guideEventId = leadId;
          this.bindEmphasisTarget(button, () => {
            const item = itemForLead();
            return item ? this.relationshipForItem(item) : null;
          });
          button.addEventListener("click", () => {
            this.root.dispatchEvent(
              new CustomEvent("timelineguideactivate", {
                bubbles: true,
                detail: { eventId: leadId, chapterId: context.id },
              }),
            );
          });
          node = button;
        } else {
          node = document.createElement("div");
          node.className = "timeline-guide-chapter-rail";
          node.setAttribute("role", "img");
        }
        this.guideRailScene.set(mark.id, node);
        this.stage.append(node);
        this.frameCreatedObjects += 1;
      }
      const visible = itemOverlapsWindow(mark, this.viewport);
      if (!visible && !node.hidden) this.clearEmphasisWithin(node);
      node.hidden = !visible;
      if (leadId) {
        const item = itemForLead();
        const current = "current" in mark && Boolean(mark.current);
        node.classList.toggle("is-current", current);
        if (current) node.setAttribute("aria-current", "step");
        else node.removeAttribute("aria-current");
        this.syncTimelineTickText(
          node,
          item?.title || leadId,
          item?.startLabel ?? "",
          item?.title || leadId,
        );
        if (visible)
          visibleLeads.push({
            tick: node,
            position: coordinate(Math.max(mark.start, this.viewport.start)),
          });
      } else {
        node.setAttribute("aria-label", context?.title ?? "");
        if (!visible) continue;
        const low = coordinate(Math.max(mark.start, this.viewport.start));
        const high = coordinate(Math.min(mark.end, this.viewport.end));
        node.style.setProperty("--timeline-tick-position", `${low}px`);
        node.style.setProperty("--guide-duration", `${Math.max(3, high - low)}px`);
      }
    }
    this.positionTimelineTicks(visibleLeads, padding, padding + usable);
    for (const [key, node] of this.guideRailScene) {
      if (keep.has(key)) continue;
      this.clearEmphasisWithin(node);
      node.remove();
      this.guideRailScene.delete(key);
      this.frameDestroyedObjects += 1;
    }
    this.syncGuideRailSelection();
  }

  openRelationshipOverflow(id: string, anchor: HTMLElement): void {
    const group = this.relationshipOverflowById.get(id);
    if (!group) return;
    this.openRelationshipMembers(
      group.memberIds,
      anchor,
      `${group.memberIds.length} grouped relationships`,
    );
  }

  activateRelationshipBand(id: string): void {
    const selection: ApplicationSelection = { kind: "relationship", id };
    this.root.dispatchEvent(
      new CustomEvent("timelinerelationshipselect", { bubbles: true, detail: { selection } }),
    );
  }

  openRelationshipMembers(memberIds: readonly string[], anchor: HTMLElement, label: string): void {
    this.closeClusterMembers();
    const tray = document.createElement("div");
    tray.className = "timeline-cluster-members";
    tray.setAttribute("role", "group");
    tray.setAttribute("aria-label", label);
    const heading = document.createElement("p");
    heading.className = "timeline-cluster-members-heading";
    heading.textContent = label;
    tray.append(heading);
    for (const memberId of memberIds) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.relationshipMemberId = memberId;
      button.dataset.relationshipId = memberId;
      const presentation = this.relationshipBandPresentation.get(memberId);
      const name = document.createElement("strong");
      name.className = "timeline-member-title";
      name.textContent = presentation?.name || memberId;
      button.append(name);
      if (presentation) {
        const metadata = document.createElement("span");
        metadata.className = "timeline-member-meta";
        metadata.textContent = [presentation.notation, presentation.meaning]
          .filter(Boolean)
          .join(" · ");
        if (metadata.textContent) button.append(metadata);
        button.setAttribute("aria-label", presentation.title);
      }
      if (presentation?.color) button.style.setProperty("--member-color", presentation.color);
      button.setAttribute("aria-pressed", String(memberId === this.selectedRelationshipId));
      const selection: ApplicationSelection = { kind: "relationship", id: memberId };
      this.bindEmphasisTarget(button, () => selection);
      button.addEventListener("click", () => {
        this.dismissClusterMembers();
        this.activateRelationshipBand(memberId);
      });
      tray.append(button);
    }
    this.showMembersTray(tray, anchor, true);
    if (anchor === this.relationshipAccessButton) anchor.setAttribute("aria-expanded", "true");
  }

  renderRelationshipBands(padding: number, usable: number): void {
    if (!this.relationshipBandZone) {
      this.relationshipBandZone = document.createElement("div");
      this.relationshipBandZone.className = "timeline-relation-zone";
      this.stage.append(this.relationshipBandZone);
    }

    this.renderGuideRail(padding, usable);
    const chips = planRelationshipOverflowChips(
      this.relationshipRailPlan.overflow,
      this.relationshipRailExtents,
      this.viewport,
      (time) => padding + scale.coordinateFor(time, this.viewport, usable),
      padding,
      padding + usable,
    );
    this.relationshipOverflowById = new Map(chips.map((chip) => [chip.id, chip]));
    const retained = [
      ...this.relationshipRailPlan.bands.map((band) => ({
        ...band,
        memberIds: null as readonly string[] | null,
      })),
      ...chips,
    ].filter((relationship) => itemOverlapsWindow(relationship, this.retention.extent));
    this.relationshipBandZone.hidden = retained.length === 0;
    if (this.relationshipAccessButton) {
      this.relationshipAccessButton.hidden = !this.relationshipRailExtents.some((extent) =>
        itemOverlapsWindow(extent, this.viewport),
      );
      if (
        this.relationshipAccessButton.hidden &&
        this.relationshipAccessButton.getAttribute("aria-expanded") === "true"
      ) {
        this.closeClusterMembers();
      }
    }
    const keep = new Set<string>();

    for (const relationship of retained) {
      const memberIds = relationship.memberIds;
      const overflow = memberIds !== null;
      const key = overflow
        ? `relationship-overflow:${relationship.id}`
        : relationshipBandSceneKey(relationship.id);
      keep.add(key);
      let segment = this.relationshipBandScene.get(key);
      if (!segment) {
        const button = document.createElement("button");
        segment = button;
        segment.type = "button";
        segment.className = "timeline-relation-segment";
        if (overflow) {
          segment.dataset.relationshipOverflow = relationship.id;
          segment.addEventListener("click", () =>
            this.openRelationshipOverflow(relationship.id, button),
          );
        } else {
          segment.dataset.relationshipId = relationship.id;
          const selection: ApplicationSelection = { kind: "relationship", id: relationship.id };
          this.bindEmphasisTarget(segment, () => selection);
          segment.addEventListener("click", () => this.activateRelationshipBand(relationship.id));
        }
        this.relationshipBandScene.set(key, segment);
        this.relationshipBandZone.append(segment);
        this.frameCreatedObjects += 1;
      }

      const selected = overflow
        ? memberIds.includes(this.selectedRelationshipId ?? "")
        : relationship.id === this.selectedRelationshipId;
      const emphasized = overflow
        ? memberIds.includes(this.emphasizedRelationshipId ?? "")
        : relationship.id === this.emphasizedRelationshipId;
      segment.classList.toggle("is-selected", selected);
      segment.classList.toggle("is-emphasized", emphasized);
      if (!overflow) segment.setAttribute("aria-pressed", String(selected));

      const presentation = this.relationshipBandPresentation.get(relationship.id);
      const title = overflow
        ? `${memberIds.length} grouped relationships – open list`
        : presentation?.title || "Temporal relationship";
      segment.setAttribute("aria-label", title);
      if (overflow || presentation?.kind === "point") segment.title = title;
      else segment.removeAttribute("title");
      segment.dataset.railKind = overflow ? "overflow" : presentation?.kind || "interval";
      if (presentation && !overflow && presentation.kind !== "point") {
        const description = [
          presentation.recordedStartLabel,
          presentation.recordedEndLabel,
          presentation.context,
          presentation.sourceTitles?.join(", "),
        ]
          .filter(Boolean)
          .join("; ");
        segment.setAttribute("aria-description", description);
      } else {
        segment.removeAttribute("aria-description");
      }
      segment.textContent = overflow ? `+${memberIds.length}` : "";
      segment.style.setProperty("--relation-lane-offset", `${relationship.lane * 6}px`);
      const color = !overflow ? presentation?.color : null;
      if (color) segment.style.setProperty("--relation-event-color", color);
      else segment.style.removeProperty("--relation-event-color");

      const visible = itemOverlapsWindow(relationship, this.viewport);
      if (segment.hidden === visible) {
        if (!visible) this.clearEmphasisWithin(segment);
        segment.hidden = !visible;
      }
      const buffered = !visible;
      if (segment.classList.contains("is-buffered") !== buffered) {
        segment.classList.toggle("is-buffered", buffered);
      }
      const ariaHidden = String(!visible);
      if (segment.getAttribute("aria-hidden") !== ariaHidden) {
        segment.setAttribute("aria-hidden", ariaHidden);
      }
      if (!visible) continue;

      const clippedStart = Math.max(
        this.viewport.start,
        Math.min(relationship.start, relationship.end),
      );
      const clippedEnd = Math.min(
        this.viewport.end,
        Math.max(relationship.start, relationship.end),
      );
      const startPosition = padding + scale.coordinateFor(clippedStart, this.viewport, usable);
      const endPosition = padding + scale.coordinateFor(clippedEnd, this.viewport, usable);
      const low = Math.min(startPosition, endPosition);
      const high = Math.max(startPosition, endPosition);
      segment.classList.toggle("is-clipped-start", relationship.start < this.viewport.start);
      segment.classList.toggle("is-clipped-end", relationship.end > this.viewport.end);
      const chip = this.relationshipOverflowById.get(relationship.id);
      const length = overflow && chip ? chip.length : Math.min(usable, Math.max(6, high - low));
      const position =
        overflow && chip ? chip.position : presentation?.kind === "point" ? low - length / 2 : low;
      // A mark shorter than the hatch period cannot show a hatch: it reads as a broken glyph.
      segment.dataset.railFit = length < 12 ? "compact" : "wide";
      if (this.orientation === "horizontal") {
        segment.style.left = `${position}px`;
        segment.style.width = `${length}px`;
        segment.style.top = "";
        segment.style.height = "";
      } else {
        segment.style.top = `${position}px`;
        segment.style.height = `${length}px`;
        segment.style.left = "";
        segment.style.width = "";
      }
    }

    for (const [key, segment] of this.relationshipBandScene) {
      if (keep.has(key)) continue;
      if (this.retention.active && segment.dataset.relationshipOverflow) {
        segment.hidden = true;
        segment.setAttribute("aria-hidden", "true");
      } else if (!this.retention.active) {
        segment.remove();
        this.relationshipBandScene.delete(key);
        this.frameDestroyedObjects += 1;
      }
    }
  }

  /** Commit the linked interval without interpreting it as a manual zoom-out. */
  restoreViewport({ start, end }: TemporalWindow): boolean {
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      Math.abs(start) > 8.64e15 ||
      Math.abs(end) > 8.64e15 ||
      end - start < MIN_SPAN_MS
    )
      return false;
    this.zoomedOutSinceCommit = false;
    this.viewport = { start, end };
    this.viewportInitialized = true;
    this.commitInteraction();
    return true;
  }

  resetViewport(): boolean {
    if (!this.items.length) return false;
    this.cancelInertia();
    this.expandedClusterItemIds.clear();
    this.geometryMeasurements.clear();
    this.viewport = this.initialViewport();
    this.viewportInitialized = true;
    this.commitInteraction();
    return true;
  }

  fitVisible(): void {
    const coordinates = this.itemCoordinates();
    if (!coordinates.length) return;
    this.expandedClusterItemIds.clear();
    this.viewport = scale.fit(coordinates, {
      paddingRatio: 0.1,
      minSpanMs: DEFAULT_SPAN_MS,
    });
    this.commitInteraction();
    this.surface.focus({ preventScroll: true });
  }

  fitAll(): void {
    const coordinates = this.allCoordinates.length
      ? this.allCoordinates
      : this.items.flatMap((item) =>
          Number.isFinite(item.end) ? [item.start, Number(item.end)] : [item.start],
        );
    if (!coordinates.length) return;
    const min = Math.min(...coordinates);
    const max = Math.max(...coordinates);
    const raw = normalizedViewport(min, max);
    const span = Math.max(DEFAULT_SPAN_MS, raw.end - raw.start);
    const padding = span * 0.06;
    this.viewport = { start: raw.start - padding, end: raw.end + padding };
    this.commitInteraction();
  }

  axisPadding(length: number): number {
    return clamp(length * 0.075, 48, 80);
  }

  cancelWheelGesture(): void {
    globalThis.clearTimeout(this.wheelCommitTimer);
    this.wheelCommitTimer = 0;
    this.wheelGestureMode = null;
    this.wheelPanSamples.length = 0;
    this.wheelPanCoordinate = 0;
    this.wheelPanUsableLength = 1;
  }

  finishWheelGesture(): void {
    const mode = this.wheelGestureMode;
    const releaseVelocity =
      mode === "pan" ? motion.estimatePointerVelocity(this.wheelPanSamples) : 0;
    const releaseUsableLength = this.wheelPanUsableLength;
    this.cancelWheelGesture();

    if (mode === "pan" && Math.abs(releaseVelocity) >= motion.STOP_VELOCITY_PX_PER_MS) {
      this.startInertia(-releaseVelocity, releaseUsableLength);
      return;
    }
    this.commitInteraction();
  }

  cancelInertia(): void {
    if (this.inertiaAnimationFrame) cancelAnimationFrame(this.inertiaAnimationFrame);
    this.inertiaAnimationFrame = 0;
    this.interactionVelocity = 0;
  }

  startInertia(initialVelocityPxPerMs: number, usableLength: number): void {
    this.cancelWheelGesture();
    if (this.reducedMotionQuery?.matches) {
      this.commitInteraction();
      return;
    }
    this.cancelInertia();
    this.beginInteraction();

    const usable = Math.max(1, usableLength);
    const duration = motion.INERTIA_TAU_MS;
    const releaseVelocity = Number(initialVelocityPxPerMs) || 0;
    const span = this.viewport.end - this.viewport.start;
    const startViewport = { ...this.viewport };
    // Match the globe's bounded quadratic release: distance = v0 * duration / 2.
    // With releaseMomentumEasing(), the first derivative starts at v0 and ends
    // at zero, so pointer-up does not introduce a speed discontinuity.
    const travelPixels = motion.releaseMomentumDistance(releaseVelocity, duration);
    const travelTemporal = -((travelPixels / usable) * span);
    const startedAt = performance.now();

    const step = (now: number): void => {
      this.inertiaAnimationFrame = 0;
      const progress = clamp((now - startedAt) / duration, 0, 1);
      const eased = motion.releaseMomentumEasing(progress);
      const remainingVelocity = releaseVelocity * (1 - progress);

      this.interactionVelocity = -((remainingVelocity / usable) * span);
      this.viewport = {
        start: startViewport.start + travelTemporal * eased,
        end: startViewport.end + travelTemporal * eased,
      };
      this.scheduleInteractionRender();

      if (progress < 1 && Math.abs(remainingVelocity) >= motion.STOP_VELOCITY_PX_PER_MS) {
        this.inertiaAnimationFrame = requestAnimationFrame(step);
      } else {
        this.interactionVelocity = 0;
        this.commitInteraction();
      }
    };

    this.inertiaAnimationFrame = requestAnimationFrame(step);
  }

  interactionRect(): DOMRect {
    if (this.retention.active) {
      if (!this.interactionSurfaceRect) {
        this.interactionSurfaceRect = this.surface.getBoundingClientRect();
      }
      return this.interactionSurfaceRect;
    }
    return this.surface.getBoundingClientRect();
  }

  beginInteraction(): void {
    this.cancelLayoutCorrections();
    if (this.retention.active) return;
    if (this.geometryReflowFrame) {
      cancelAnimationFrame(this.geometryReflowFrame);
      this.geometryReflowFrame = 0;
      this.geometryReflowPending = true;
    }
    this.clearHoverStates();
    this.interactionSurfaceRect = this.surface.getBoundingClientRect();
    this.renderWindow = createRenderWindow(this.viewport, {
      overscanRatio: OVERSCAN_RATIO,
      velocityTemporalPerMs: this.interactionVelocity,
      predictionHorizonMs: POINTER_PREDICTION_HORIZON_MS,
    });
    this.retention = beginRetention(this.renderWindow);
    this.root.dataset.sceneState = "interacting";
  }

  commitInteraction(): void {
    const overview =
      this.zoomedOutSinceCommit &&
      (this.focusedId !== null || this.pickedIds.size > 0) &&
      this.allCoordinates.length > 0 &&
      this.allCoordinates.every((time) => time >= this.viewport.start && time <= this.viewport.end);
    this.zoomedOutSinceCommit = false;
    this.playbackPreview = false;
    this.cancelWheelGesture();
    const hadRetainedScene = this.retention.active;
    const hadPendingInteractionRender = hadRetainedScene && Boolean(this.renderFrame);
    this.cancelInertia();
    if (this.renderFrame) {
      cancelAnimationFrame(this.renderFrame);
      this.renderFrame = 0;
    }
    if (hadPendingInteractionRender) {
      // Flush the final pointer/wheel viewport while retention still owns stable gesture
      // geometry. This materializes newly-entered cards without running committed
      // relocation corrections, so the following measure/replan pass is complete.
      this.render();
    }
    this.pendingViewportEmit = false;
    this.interactionSurfaceRect = null;
    if (this.geometryReflowFrame) {
      cancelAnimationFrame(this.geometryReflowFrame);
      this.geometryReflowFrame = 0;
    }
    this.geometryReflowPending = false;
    this.renderWindow = createRenderWindow(this.viewport, { overscanRatio: OVERSCAN_RATIO });
    this.retention = commitRetention(this.renderWindow);
    if (overview) {
      this.setPicked(new Set());
      this.clearFocusedItem();
    }
    this.root.dataset.sceneState = this.focusedId
      ? "focused"
      : this.items.length
        ? "populated"
        : "empty";
    if (hadRetainedScene) {
      this.measureCommittedGeometry();
      this.reconcileCommittedLayout();
      this.render();
    } else {
      this.render();
      this.measureCommittedGeometry();
      this.reconcileCommittedLayout();
      this.render();
    }
    this.emitViewport(true);
    if (overview) this.emitOverview();
  }

  scheduleInteractionRender(): void {
    this.pendingViewportEmit = true;
    this.scheduleRender();
  }

  scheduleRender(): void {
    if (this.renderFrame) return;
    this.renderFrame = requestAnimationFrame(() => {
      this.renderFrame = 0;
      this.render();
      if (this.pendingViewportEmit) {
        this.pendingViewportEmit = false;
        this.emitViewport(false);
      }
    });
  }

  animateLayoutCorrection(target: HTMLElement, deltaX: number, deltaY: number): void {
    let startX = deltaX;
    let startY = deltaY;
    const existing = this.layoutCorrectionAnimations.get(target);
    if (existing) {
      const progress = clamp(
        Number(existing.animation.effect?.getComputedTiming().progress ?? 0),
        0,
        1,
      );
      startX += existing.deltaX * (1 - progress);
      startY += existing.deltaY * (1 - progress);
      existing.animation.cancel();
      this.layoutCorrectionAnimations.delete(target);
    }

    if (
      this.reducedMotionQuery?.matches ||
      typeof target.animate !== "function" ||
      (Math.abs(startX) <= LAYOUT_CORRECTION_EPSILON_PX &&
        Math.abs(startY) <= LAYOUT_CORRECTION_EPSILON_PX)
    ) {
      return;
    }

    const animation = target.animate(
      [{ translate: `${startX}px ${startY}px` }, { translate: "0 0" }],
      {
        duration: LAYOUT_CORRECTION_DURATION_MS,
        easing: "cubic-bezier(.2,.8,.2,1)",
      },
    );
    this.layoutCorrectionAnimations.set(target, {
      animation,
      deltaX: startX,
      deltaY: startY,
    });
    const release = (): void => {
      if (this.layoutCorrectionAnimations.get(target)?.animation === animation) {
        this.layoutCorrectionAnimations.delete(target);
      }
    };
    animation.addEventListener("finish", release, { once: true });
    animation.addEventListener("cancel", release, { once: true });
  }

  cancelLayoutCorrections(): void {
    for (const { animation } of this.layoutCorrectionAnimations.values()) animation.cancel();
    this.layoutCorrectionAnimations.clear();
  }

  resolvedAxisCross(crossExtent: number): number {
    if (
      this.retention.active &&
      this.lastRenderedAxisCross !== null &&
      this.lastRenderedAxisOrientation === this.orientation
    ) {
      return this.lastRenderedAxisCross;
    }

    // The rendered axis is authoritative. Desktop edge rails use calc()/var()
    // expressions that the lightweight CSS parser below cannot resolve, so
    // derive the cross coordinate from the actual laid-out axis before falling
    // back to simple percentage/pixel custom-property values.
    // The stage and its axis share the structural layout animation. Measure the
    // axis relative to that stage so its animated screen position cannot feed
    // back into the committed card and connector geometry.
    const renderedCross = axisCrossFromRects(
      this.stage.getBoundingClientRect(),
      this.axis.getBoundingClientRect(),
      this.orientation,
    );
    if (renderedCross !== null) return renderedCross;

    const fallbackRatio = this.orientation === "horizontal" ? 0.5 : 0.58;
    const cssValue = getComputedStyle(this.surface).getPropertyValue("--timeline-axis-cross");
    return axisCrossFromCss(cssValue, crossExtent, fallbackRatio);
  }

  stabilizeStructuralAxisCross(axisCross: number): void {
    const previous =
      this.lastRenderedAxisOrientation === this.orientation ? this.lastRenderedAxisCross : null;
    this.lastRenderedAxisCross = axisCross;
    this.lastRenderedAxisOrientation = this.orientation;

    if (
      this.retention.active ||
      previous === null ||
      Math.abs(previous - axisCross) <= LAYOUT_CORRECTION_EPSILON_PX
    ) {
      return;
    }

    const axisShift = axisCross - previous;
    for (const record of this.scene.values()) {
      if (record.crossPosition !== null) {
        record.crossPosition = record.crossPosition + axisShift;
      }
    }
    for (const record of this.clusterScene.values()) {
      if (record.crossPosition !== null) {
        record.crossPosition = record.crossPosition + axisShift;
      }
    }

    const correction = previous - axisCross;
    this.animateLayoutCorrection(
      this.stage,
      this.orientation === "horizontal" ? 0 : correction,
      this.orientation === "horizontal" ? correction : 0,
    );
  }

  itemContentRevision(item: TimelineItem): string {
    const media = (item.media || [])
      .map((entry) => [entry.src || "", entry.alt || "", entry.caption || ""].join("\u0001"))
      .join("\u0002");
    const tags = (item.tags || [])
      .map((entry) =>
        typeof entry === "string"
          ? entry
          : [entry.label || "", entry.icon || "", entry.hue ?? ""].join("\u0001"),
      )
      .join("\u0002");
    const evidenceMedia = evidenceMediaRevision(item.evidence || []);
    return [
      item.title || "",
      item.startLabel || "",
      item.endLabel || "",
      item.recordedStartLabel || "",
      item.recordedEndLabel || "",
      item.layoutVariant || "",
      item.terminalShape || "",
      item.color || "",
      item.connectorStyle || "",
      item.connectorRouting || "",
      item.connectorWeight || "",
      item.connectorEndpoint || "",
      tags,
      media,
      evidenceMedia,
    ].join("\u0003");
  }

  laneIndexFor(item: TimelineItem, fallbackLaneCount = MAX_COMMITTED_LANES): number {
    if (Number.isInteger(item.lane)) {
      return Math.max(0, Math.abs(Number(item.lane)) - 1);
    }
    const laneIndex = this.committedLayout.lanes[item.id];
    if (Number.isInteger(laneIndex)) return Math.max(0, Number(laneIndex));

    // Retained overscan records can exist before they join the committed
    // viewport plan. Keep their deterministic fallback inside the same compact
    // lane budget used by visible cards.
    return fallbackLaneIndex(item.id, fallbackLaneCount);
  }

  visualLaneFor(item: TimelineItem): number {
    // Timeline cards always expand toward the world view: up in landscape and
    // left in portrait. The outer side of the timeline is reserved for date
    // context and may sit directly against the viewport edge.
    return -(this.laneIndexFor(item) + 1);
  }

  crossDistanceForLaneIndex(laneIndex: number, connectorRouting = "straight"): number {
    const normalized = Math.max(0, Math.trunc(laneIndex));
    // Buffered overscan records are rendered before they are members of the
    // committed viewport plan. Keep their fallback lane pitch representative of
    // the cross-axis dimension: card height for horizontal time, card width for
    // vertical time. Straight connectors do not need orthogonal routing slack.
    const defaultCrossSize =
      this.orientation === "horizontal"
        ? TIMELINE_CARD_DEFAULT_HORIZONTAL_CROSS_SIZE_PX
        : TIMELINE_CARD_DEFAULT_VERTICAL_CROSS_SIZE_PX;
    const routingSlack = connectorRouting === "orthogonal" ? TIMELINE_CARD_ROUTING_SLACK_PX : 0;
    const pitch = defaultCrossSize + TIMELINE_CARD_LANE_GAP_PX + routingSlack;
    return TIMELINE_CARD_AXIS_OFFSET_PX + normalized * pitch;
  }

  installGeometryObserver(): void {
    if (typeof ResizeObserver !== "function") return;
    this.geometryObserver = new ResizeObserver((entries) => {
      let invalidated = false;
      for (const entry of entries) {
        const terminal = entry.target as HTMLElement;
        const itemId = terminal.dataset.timelineGeometryId;
        if (!itemId) continue;
        const cached = this.geometryMeasurements.get(itemId);
        if (!cached) {
          invalidated = true;
          continue;
        }
        const borderBox = Array.isArray(entry.borderBoxSize)
          ? entry.borderBoxSize[0]
          : entry.borderBoxSize;
        const width = borderBox?.inlineSize ?? entry.contentRect.width;
        const height = borderBox?.blockSize ?? entry.contentRect.height;
        const inlineSize = this.orientation === "horizontal" ? width : height;
        const blockSize = this.orientation === "horizontal" ? height : width;
        if (
          Math.abs(cached.measurement.inlineSize - inlineSize) <= GEOMETRY_EPSILON_PX &&
          Math.abs(cached.measurement.blockSize - blockSize) <= GEOMETRY_EPSILON_PX
        ) {
          continue;
        }
        this.geometryMeasurements.delete(itemId);
        invalidated = true;
      }

      if (!invalidated) return;
      if (this.retention.active) {
        this.geometryReflowPending = true;
        return;
      }
      this.scheduleCommittedGeometryReflow();
    });
  }

  scheduleCommittedGeometryReflow(): void {
    if (this.geometryReflowFrame) return;
    this.geometryReflowFrame = requestAnimationFrame(() => {
      this.geometryReflowFrame = 0;
      if (this.retention.active) {
        this.geometryReflowPending = true;
        return;
      }
      this.geometryReflowPending = false;
      this.measureCommittedGeometry();
      this.reconcileCommittedLayout();
      this.render();
    });
  }

  measureCommittedGeometry(): void {
    if (this.retention.active) return;
    for (const [sceneKey, record] of this.scene) {
      const key = geometryMeasurementKey(sceneKey, this.itemContentRevision(record.item));
      const cached = this.geometryMeasurements.get(record.item.id);
      if (cached?.key === key) continue;

      const wasHidden = record.node.hidden;
      if (wasHidden) record.node.hidden = false;
      const { offsetWidth: width, offsetHeight: height } = record.terminal;
      if (wasHidden) record.node.hidden = true;
      if (width <= 0 || height <= 0) continue;

      this.pendingDirtyMeasurements += 1;
      this.geometryMeasurements.set(record.item.id, {
        key,
        measurement: {
          inlineSize: this.orientation === "horizontal" ? width : height,
          blockSize: this.orientation === "horizontal" ? height : width,
        },
      });
    }
  }

  reconcileCommittedLayout(): void {
    if (this.retention.active || !this.items.length) return;
    const rect = this.surface.getBoundingClientRect();
    const width = Math.max(1, rect.width || this.surface.clientWidth || 800);
    const height = Math.max(1, rect.height || this.surface.clientHeight || 480);
    const primaryLength = this.orientation === "horizontal" ? width : height;
    const crossExtent = this.orientation === "horizontal" ? height : width;
    const usable = Math.max(1, primaryLength - this.axisPadding(primaryLength) * 2);
    const occurrences = this.measuredQueryOccurrences(this.items, this.viewport);
    const focused = this.focusedId
      ? this.items.find((item) => item.id === this.focusedId) || null
      : null;
    if (focused && !occurrences.some((item) => item.id === focused.id)) {
      occurrences.push(focused);
    }

    const measurements: Record<string, TemporalLayoutMeasurement> = {};
    for (const item of occurrences) {
      const cached = this.geometryMeasurements.get(item.id);
      if (cached) measurements[item.id] = cached.measurement;
    }

    this.displayPlan = planItemDisplay(this.items, {
      start: this.viewport.start,
      end: this.viewport.end,
      widthPx: usable,
      ...(this.focusedId ? { selectedId: this.focusedId } : {}),
    });
    // A group with a selected member opens into its own cards; the reader is looking inside it.
    const openGroups = new Set<string>();
    for (const item of this.items) {
      if (item.group && (item.id === this.focusedId || this.selectedItemIds.has(item.id))) {
        openGroups.add(item.group);
      }
    }
    const visibleOccurrences = occurrences.map((item) =>
      item.group && openGroups.has(item.group) ? { ...item, group: undefined } : item,
    );
    occurrences.splice(0, occurrences.length, ...visibleOccurrences);
    const openedItemIds = new Set(
      this.items.filter((item) => item.group && openGroups.has(item.group)).map((item) => item.id),
    );

    const maxLanes = committedLaneLimit(this.orientation, crossExtent, primaryLength);
    const plannerStarted = performance.now();
    const planned = planCommittedTemporalLayout({
      viewport: this.viewport,
      occurrences,
      pixelLength: usable,
      maxLanes,
      laneGapPx: TIMELINE_CARD_LANE_GAP_PX,
      allowPrimaryShift: true,
      unclusteredIds: this.expandedClusterItemIds,
      // Horizontal cards hang to one side of their anchor, so pack them by
      // that real extent rather than as if they were centred on it.
      ...(this.orientation === "horizontal"
        ? { cardAnchorInsetPx: HORIZONTAL_CARD_ANCHOR_INSET_PX }
        : {}),
      clusterThresholds: {
        enterPx: CLUSTER_ENTER_PX,
        exitPx: CLUSTER_EXIT_PX,
      },
      measurements,
      previous: {
        lanes: this.committedLayout.lanes,
        anchorRatios: this.committedLayout.anchorRatios,
        // The cluster of an opened group must not be kept alive by hysteresis.
        clusters: this.committedLayout.clusters.filter(
          (cluster) => !cluster.itemIds.some((id) => openedItemIds.has(id)),
        ),
      },
    });
    this.pendingPlannerDurationMs += performance.now() - plannerStarted;

    const clusters = planned.clusters;
    for (const cluster of clusters) {
      for (const id of cluster.itemIds) this.expandedClusterItemIds.delete(id);
    }
    const liveIds = new Set(occurrences.map((item) => item.id));
    for (const id of [...this.expandedClusterItemIds]) {
      if (!liveIds.has(id)) this.expandedClusterItemIds.delete(id);
    }

    this.committedLayout = {
      lanes: planned.lanes,
      anchorRatios: planned.anchorRatios,
      clusters,
      placements: planned.placements,
    };
    this.committedCardPrimaryOffsets = new Map(
      planned.placements.map(({ id, primaryOffset }) => [id, primaryOffset]),
    );
    this.committedClusterByItem.clear();
    for (const cluster of clusters) {
      for (const itemId of cluster.itemIds) {
        this.committedClusterByItem.set(itemId, cluster.id);
      }
    }

    // Cluster terminals are aggregate presentation objects, not ordinary member
    // cards. Materialize them before lane planning so their actual dimensions
    // participate in collision and cross-axis spacing.
    this.reconcileClusterScene(clusters);

    const hiddenClusterItemIds = new Set(clusters.flatMap((cluster) => cluster.itemIds));
    const occurrenceById = new Map(occurrences.map((item) => [item.id, item]));
    const visiblePlacements = planned.placements
      .filter(
        (placement) => !hiddenClusterItemIds.has(placement.id) || placement.id === this.focusedId,
      )
      .map((placement) => {
        const item = occurrenceById.get(placement.id);
        if (!item) return placement;
        const routedPlacement = {
          ...placement,
          routingOffsetPx: item.connectorRouting === "orthogonal" ? CONNECTOR_ROUTE_OFFSET_PX : 0,
        };
        if (!Number.isInteger(item.lane)) return routedPlacement;
        return {
          ...routedPlacement,
          lane: Math.max(0, Math.abs(Number(item.lane)) - 1),
          fixedLane: true,
        };
      });

    const clusterMeasurements = new Map<string, TemporalLayoutMeasurement>();
    const clusterAggregates = clusters.map((cluster) => {
      const record = this.clusterScene.get(cluster.id);
      const horizontal = this.orientation === "horizontal";
      const inlineSize =
        (horizontal ? record?.terminal.offsetWidth : record?.terminal.offsetHeight) ||
        (horizontal ? CLUSTER_DEFAULT_PRIMARY_SIZE_PX : CLUSTER_DEFAULT_CROSS_SIZE_PX);
      const blockSize =
        (horizontal ? record?.terminal.offsetHeight : record?.terminal.offsetWidth) ||
        (horizontal ? CLUSTER_DEFAULT_CROSS_SIZE_PX : CLUSTER_DEFAULT_PRIMARY_SIZE_PX);
      clusterMeasurements.set(cluster.id, { inlineSize, blockSize });
      const anchor = cluster.anchorTime;
      return {
        id: cluster.id,
        position: scale.coordinateFor(anchor, this.viewport, usable),
        inlineSize,
      };
    });

    const clusterLanes = planAggregateLanes(
      clusterAggregates,
      visiblePlacements.map((placement) => ({
        lane: placement.lane,
        position: placement.position,
        inlineSize: placement.inlineSize,
        primaryOffset: placement.primaryOffset,
      })),
      {
        // A compact rail caps cards at two lanes; a cluster that fits nowhere
        // may still take the third rather than cover a card.
        maxLanes: Math.max(maxLanes, Math.min(MAX_COMMITTED_LANES, maxLanes + 1)),
        laneGapPx: TIMELINE_CARD_LANE_GAP_PX,
        ...(this.orientation === "horizontal"
          ? { pixelLength: usable, cardAnchorInsetPx: HORIZONTAL_CARD_ANCHOR_INSET_PX }
          : {}),
      },
    );

    const clusterCrossAxisPlacements = clusterAggregates.map((aggregate) => {
      const lane = clusterLanes[aggregate.id] ?? 0;
      const record = this.clusterScene.get(aggregate.id);
      if (record) {
        // Visual lanes are one-based and inward/negative; aggregate lane
        // planning is zero-based.
        record.lane = -(lane + 1);
        record.node.style.setProperty("--lane-stack-order", String(laneStackOrder(lane)));
        record.connectorGeometryDirty = true;
      }
      return {
        ...aggregate,
        lane,
        blockSize:
          clusterMeasurements.get(aggregate.id)?.blockSize ?? CLUSTER_DEFAULT_CROSS_SIZE_PX,
      };
    });

    this.committedCardCrossOffsets = planCardCrossOffsets(
      [...visiblePlacements, ...clusterCrossAxisPlacements],
      {
        axisOffsetPx: TIMELINE_CARD_AXIS_OFFSET_PX,
        laneGapPx: TIMELINE_CARD_LANE_GAP_PX,
        crossAlignment: this.orientation === "horizontal" ? "center" : "end",
        pixelLength: usable,
        ...(this.orientation === "horizontal"
          ? { cardAnchorInsetPx: HORIZONTAL_CARD_ANCHOR_INSET_PX }
          : {}),
      },
    );

    this.updateClusterHaptics(clusters);
  }

  updateClusterHaptics(clusters: readonly TemporalLayoutCluster[]): void {
    const signature = clusters
      .map((cluster) => cluster.id)
      .sort()
      .join(";");
    if (this.clusterSignature === null) {
      this.clusterSignature = signature;
      return;
    }
    if (signature === this.clusterSignature) return;
    this.clusterSignature = signature;
    const now = performance.now();
    if (now - this.lastClusterHapticAt < 140) return;
    this.lastClusterHapticAt = now;
    void motion.pulseHaptic("cluster");
  }

  reconcileClusterScene(clusters: readonly TemporalLayoutCluster[]): void {
    const keep = new Set<string>();
    for (const cluster of clusters) {
      keep.add(cluster.id);
      let record = this.clusterScene.get(cluster.id);
      if (!record) {
        record = this.createClusterRecord(cluster);
        this.clusterScene.set(cluster.id, record);
      }
      record.cluster = cluster;
      this.updateClusterRecord(record);
    }
    for (const [id, record] of this.clusterScene) {
      if (keep.has(id)) continue;
      record.node.remove();
      this.clusterScene.delete(id);
      this.frameDestroyedObjects += 1;
    }
  }

  createClusterRecord(cluster: TemporalLayoutCluster): ClusterSceneRecord {
    const node = document.createElement("div");
    node.className = "timeline-event timeline-cluster";
    node.dataset.id = cluster.id;
    node.dataset.connectorRouting = "straight";

    const connector = document.createElement("span");
    connector.className = "timeline-event-connector";
    const connectorTurn = document.createElement("span");
    connectorTurn.className = "timeline-event-connector-turn";
    const terminal = document.createElement("button");
    terminal.type = "button";
    terminal.className = "timeline-event-terminal timeline-cluster-terminal";
    node.append(connector, connectorTurn, terminal);
    this.stage.append(node);
    this.frameCreatedObjects += 1;

    const record: ClusterSceneRecord = {
      cluster,
      node,
      terminal,
      connector,
      connectorTurn,
      lane: -1,
      connectorGeometryDirty: true,
      labelBefore: null,
      crossPosition: null,
    };
    terminal.setAttribute("data-cluster-id", cluster.id);

    // The tile's children are rebuilt on every update, which can swallow the browser's click
    // when a render lands between press and release. A press and release in the same place is
    // a tap whether or not a click follows; a keyboard activation still arrives as a click.
    let pressedAt: { x: number; y: number; time: number } | null = null;
    terminal.addEventListener("pointerdown", (event) => {
      pressedAt = { x: event.clientX, y: event.clientY, time: performance.now() };
    });
    terminal.addEventListener("pointerup", (event) => {
      const press = pressedAt;
      pressedAt = null;
      if (!press || performance.now() < this.suppressClickUntil) return;
      const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
      if (moved > 10 || performance.now() - press.time > 600) return;
      this.clusterTapAt = performance.now();
      this.openClusterMembers(record.cluster, terminal);
    });
    terminal.addEventListener("click", (event) => {
      event.stopPropagation();
      if (performance.now() - this.clusterTapAt < 500) return;
      // The tile outlives membership changes, so read the live cluster.
      this.openClusterMembers(record.cluster, terminal);
    });

    this.updateClusterRecord(record);
    return record;
  }

  updateClusterRecord(record: ClusterSceneRecord): void {
    const items = this.rankedClusterItems(record.cluster);
    if (!items.length) return;
    const first = items[0];
    if (!first) return;
    record.connectorGeometryDirty = true;
    record.node.style.setProperty("--event-color", first.color || "var(--accent)");
    record.terminal.setAttribute(
      "aria-label",
      `${first.title || first.id} +${items.length - 1} nearby · choose among ${items.length} timeline occurrences`,
    );

    const tiles = document.createElement("span");
    tiles.className = "timeline-cluster-tiles";
    // Photographs are unreadable when fanned over one another, so a cluster
    // that holds any shows one full thumbnail and a count of the rest.
    const photoItem = items.find((item) => item.media?.[0]?.src);
    const tileItems = photoItem ? [photoItem] : items.slice(0, 3);
    for (const item of tileItems) {
      const tile = document.createElement("span");
      tile.className = "timeline-cluster-tile";
      tile.dataset.clusterItemId = item.id;
      tile.classList.toggle("is-selected", this.selectedItemIds.has(item.id));
      tile.classList.toggle("is-emphasized", this.emphasizedItemIds.has(item.id));
      tile.title = item.title || item.startLabel || "Timeline occurrence";
      tile.style.setProperty("--cluster-tile-color", item.color || "var(--accent)");
      const media = item.media?.[0];
      if (media?.src) {
        const image = document.createElement("img");
        image.className = "timeline-cluster-image";
        image.src = media.src;
        image.alt = "";
        image.decoding = "async";
        image.loading = "lazy";
        tile.append(image);
        const badge = document.createElement("span");
        badge.className = "timeline-cluster-icon-badge";
        const icon =
          presentation && typeof presentation.createIcon === "function"
            ? presentation.createIcon("milestone", { size: 16 })
            : null;
        if (icon) badge.append(icon);
        tile.append(badge);
      } else {
        const icon =
          presentation && typeof presentation.createIcon === "function"
            ? presentation.createIcon("milestone", { size: 20 })
            : null;
        if (icon) tile.append(icon);
      }
      tiles.append(tile);
    }
    if (photoItem && items.length > 1) {
      const count = document.createElement("span");
      count.className = "timeline-cluster-count";
      count.textContent = `+${items.length - 1}`;
      count.setAttribute("aria-hidden", "true");
      tiles.append(count);
    }

    const copy = document.createElement("span");
    copy.className = "timeline-event-copy";
    const title = document.createElement("strong");
    title.textContent = first.title || first.id;
    const detail = document.createElement("span");
    detail.textContent = `+${items.length - 1} nearby · tap to choose`;
    copy.append(title, detail);
    record.terminal.replaceChildren(tiles, copy);
    record.node.classList.toggle(
      "is-selected",
      items.some((item) => this.selectedItemIds.has(item.id)),
    );
  }

  positionCommittedClusters(padding: number, usable: number, axisCross: number): void {
    for (const record of this.clusterScene.values()) {
      const { cluster, node, terminal } = record;
      const visible = itemOverlapsWindow({ start: cluster.start, end: cluster.end }, this.viewport);
      if (node.hidden === visible) node.hidden = !visible;
      const terminalTabIndex = visible ? 0 : -1;
      if (terminal.tabIndex !== terminalTabIndex) terminal.tabIndex = terminalTabIndex;
      if (!visible) continue;

      const anchor = cluster.anchorTime;
      const primary = padding + scale.coordinateFor(anchor, this.viewport, usable);
      const lane = record.lane;
      const laneIndex = Math.max(0, Math.abs(lane) - 1);
      const laneDistance =
        this.committedCardCrossOffsets[cluster.id] ?? this.crossDistanceForLaneIndex(laneIndex);
      const terminalCross = axisCross - laneDistance;
      const segment = connectorSegment(axisCross, terminalCross);

      const previousLabelBefore = record.labelBefore;
      const previousCrossPosition = record.crossPosition;
      const labelBefore =
        this.orientation === "horizontal"
          ? labelBeforeForPosition(
              previousLabelBefore,
              primary,
              padding,
              usable,
              this.retention.active,
            )
          : true;
      const sideCorrectionStart =
        !this.retention.active &&
        this.orientation === "horizontal" &&
        previousLabelBefore !== null &&
        previousLabelBefore !== labelBefore
          ? terminal.getBoundingClientRect()
          : null;
      const crossGeometryChanged =
        previousCrossPosition === null ||
        Math.abs(previousCrossPosition - terminalCross) > LAYOUT_CORRECTION_EPSILON_PX;
      record.labelBefore = labelBefore;
      record.crossPosition = terminalCross;
      if (previousLabelBefore !== labelBefore) {
        node.dataset.side = labelBefore ? "before" : "after";
        node.classList.toggle("label-before", labelBefore);
      }
      if (this.orientation === "horizontal") {
        node.style.transform = `translate3d(${primary}px, ${terminalCross}px, 0)`;
      } else {
        node.style.transform = `translate3d(${terminalCross}px, ${primary}px, 0)`;
      }
      if (sideCorrectionStart) {
        const sideCorrectionEnd = terminal.getBoundingClientRect();
        this.animateLayoutCorrection(
          terminal,
          sideCorrectionStart.left - sideCorrectionEnd.left,
          0,
        );
      }

      const connector = record.connector;
      if (connector && (record.connectorGeometryDirty || crossGeometryChanged)) {
        if (this.orientation === "horizontal") {
          connector.style.left = "0";
          connector.style.top = `${segment.offset}px`;
          connector.style.width = "2px";
          connector.style.height = `${Math.max(1, segment.length)}px`;
        } else {
          connector.style.left = `${segment.offset}px`;
          connector.style.top = "0";
          connector.style.width = `${Math.max(1, segment.length)}px`;
          connector.style.height = "2px";
        }
        record.connectorGeometryDirty = false;
      }
    }
  }

  /**
   * Choosing a member selects it where it is: the viewport, and with it the map, stays put.
   * The reader decides what to focus; the app never jumps to the first event on their behalf.
   */
  activateCommittedCluster(cluster: TemporalLayoutCluster, selectedId: string): void {
    if (!cluster.itemIds.includes(selectedId)) return;
    this.closeClusterMembers();
    this.focusItem(selectedId, { moveViewport: false, transition: false });
    // The group of the chosen member opens into its own cards.
    this.reconcileCommittedLayout();
    this.render();
    this.root.dispatchEvent(
      new CustomEvent("timelineoccurrenceeditrequest", {
        bubbles: true,
        detail: {
          id: selectedId,
          relationshipId: this.items.find((item) => item.id === selectedId)?.relationshipId,
        },
      }),
    );
    void motion.pulseHaptic("selection");
  }

  /** Cluster members, most significant first. */
  rankedClusterItems(cluster: TemporalLayoutCluster): TimelineItem[] {
    return (cluster.rankedItemIds ?? cluster.itemIds)
      .map((id) => this.items.find((item) => item.id === id))
      .filter((item): item is TimelineItem => Boolean(item));
  }

  /** What a cluster member shares with others: its place and the entities in its relations. */
  clusterFactsFor(item: TimelineItem): { id: string; placeKey: string; participantIds: string[] } {
    const place = (item.location as { id?: unknown } | null)?.id;
    const participantIds = new Set<string>(item.participantIds ?? []);
    for (const relation of item.relations ?? []) {
      const { subjectId, objectId } = relation as { subjectId?: unknown; objectId?: unknown };
      if (subjectId) participantIds.add(String(subjectId));
      if (objectId) participantIds.add(String(objectId));
    }
    return {
      id: item.id,
      placeKey: place ? String(place) : item.locationName || "",
      participantIds: [...participantIds],
    };
  }

  clusterTapAt = -Infinity;
  clusterMembersTray: HTMLElement | null = null;
  clusterMembersAnchor: HTMLElement | null = null;
  clusterMembersDismiss: ((event: Event) => void) | null = null;

  /** Consume application Back before it can leave the underlying story or selection. */
  dismissClusterMembers(): boolean {
    if (!this.clusterMembersTray) return false;
    const anchor = this.clusterMembersAnchor;
    this.closeClusterMembers();
    if (anchor?.isConnected && !anchor.hidden) anchor.focus({ preventScroll: true });
    return true;
  }

  closeClusterMembers(): void {
    if (this.clusterMembersTray) this.clearEmphasisWithin(this.clusterMembersTray);
    this.relationshipAccessButton?.setAttribute("aria-expanded", "false");
    if (this.clusterMembersAnchor?.hasAttribute("aria-expanded")) {
      this.clusterMembersAnchor.setAttribute("aria-expanded", "false");
    }
    this.clusterMembersTray?.remove();
    this.clusterMembersTray = null;
    this.clusterMembersAnchor = null;
    if (this.clusterMembersDismiss) {
      document.removeEventListener("pointerdown", this.clusterMembersDismiss, true);
      document.removeEventListener("keydown", this.clusterMembersDismiss, true);
      this.clusterMembersDismiss = null;
    }
  }

  /** A list of the cluster's members beside its tile, most significant first. Nothing else moves. */
  openClusterMembers(cluster: TemporalLayoutCluster, anchor: HTMLElement): void {
    this.closeClusterMembers();
    const items = this.rankedClusterItems(cluster);
    if (!items.length) return;
    const tray = document.createElement("div");
    tray.className = "timeline-cluster-members";
    tray.setAttribute("role", "group");
    tray.setAttribute("aria-label", `${items.length} nearby events, most significant first`);
    const expand = document.createElement("button");
    expand.type = "button";
    expand.textContent = "Show individual cards on timeline";
    expand.addEventListener("click", (event) => {
      event.stopPropagation();
      for (const id of cluster.itemIds) this.expandedClusterItemIds.add(id);
      this.commitInteraction();
      if (cluster.itemIds.some((id) => this.committedClusterByItem.has(id))) {
        expand.textContent = "Zoom in to separate these events";
        expand.disabled = true;
        return;
      }
      this.closeClusterMembers();
      this.surface.focus({ preventScroll: true });
    });
    const [leader, ...rest] = items;
    const byId = new Map(items.map((item) => [item.id, item]));
    const split = leader
      ? splitClusterMembers(
          this.clusterFactsFor(leader),
          rest.map((item) => this.clusterFactsFor(item)),
        )
      : { related: [], other: [] };
    const addButton = (item: TimelineItem): void => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.clusterMemberId = item.id;
      this.bindEmphasisTarget(button, () => this.relationshipForItem(item));
      button.style.setProperty("--member-color", item.color || "var(--accent)");
      const name = document.createElement("strong");
      name.textContent = item.title || item.id;
      const when = document.createElement("span");
      when.textContent = item.startLabel || "";
      button.append(name, when);
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        this.activateCommittedCluster(cluster, item.id);
      });
      tray.append(button);
    };
    const addHeading = (text: string): void => {
      const heading = document.createElement("p");
      heading.className = "timeline-cluster-members-heading";
      heading.textContent = text;
      tray.append(heading);
    };
    const pick = (facts: { id: string }[]): TimelineItem[] =>
      facts.map((fact) => byId.get(fact.id)).filter((item): item is TimelineItem => Boolean(item));
    if (leader) addButton(leader);
    tray.append(expand);
    const related = pick(split.related);
    const other = pick(split.other);
    if (related.length) {
      addHeading("Related to the lead");
      related.forEach(addButton);
    }
    if (other.length) {
      if (related.length) addHeading("Nearby");
      other.forEach(addButton);
    }
    this.showMembersTray(tray, anchor);
  }

  showMembersTray(tray: HTMLElement, anchor: HTMLElement, protectRail = false): void {
    document.body.append(tray);
    this.clusterMembersTray = tray;
    this.clusterMembersAnchor = anchor;
    this.syncMembersTrayHighlight();
    const anchorBox = anchor.getBoundingClientRect();
    const margin = 8;
    const rail = protectRail ? this.relationshipBandZone?.getBoundingClientRect() : undefined;
    // The relationship chooser must remain on the world side of the rail,
    // including when it is opened from the bottom workspace toolbar.
    const bottom =
      rail && this.orientation === "horizontal"
        ? Math.max(margin * 2 + 44, rail.top - 16)
        : window.innerHeight;
    const right =
      rail && this.orientation === "vertical" && rail.left >= 192
        ? rail.left - 16
        : window.innerWidth;
    const heading = protectRail
      ? this.root.querySelector(".timeline-project-heading")?.getBoundingClientRect()
      : undefined;
    const top = heading && bottom - heading.bottom > 96 ? heading.bottom : 0;
    const viewport = {
      x: 0,
      y: top,
      width: right,
      height: bottom - top,
      safeInsets: { top: margin, right: margin, bottom: margin, left: margin },
    };
    tray.style.setProperty("--members-max-height", `${viewport.height - margin * 2}px`);
    tray.style.maxInlineSize = `${viewport.width - margin * 2}px`;
    const box = tray.getBoundingClientRect();
    const above = Math.min(anchorBox.top, bottom) - box.height - margin;
    const candidate = {
      x: anchorBox.left + anchorBox.width / 2 - box.width / 2,
      y: above >= top + margin ? above : anchorBox.bottom + margin,
      width: box.width,
      height: box.height,
    };
    let placement = clampRectToViewport(candidate, viewport);
    if (protectRail && this.orientation === "horizontal") {
      // The chooser is navigational chrome, not an occurrence card. Prefer the
      // free world space just above the chronology instead of obscuring cards.
      const cards = [
        ...this.stage.querySelectorAll(".timeline-event:not([hidden]) .timeline-event-terminal"),
      ]
        .map((node) => node.getBoundingClientRect())
        .filter(
          (rect) => rect.width > 0 && rect.height > 0 && rect.bottom > top && rect.top < bottom,
        );
      const aboveCards = Math.min(bottom, ...cards.map((rect) => rect.top)) - margin - box.height;
      const layout = planWorkspacePlacement({
        viewport,
        anchor: { x: anchorBox.left + anchorBox.width / 2, y: anchorBox.top },
        protectedRegions: cards.map((rect, index) => ({
          id: `occurrence-card:${index}`,
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        })),
        candidates: [
          { id: "anchor", rect: candidate },
          { id: "above-cards", rect: { ...candidate, y: aboveCards } },
          { id: "world-left", rect: { ...candidate, x: margin } },
          { id: "world-right", rect: { ...candidate, x: right - margin - box.width } },
        ],
      });
      placement = layout.selected?.rect ?? placement;
    }
    tray.style.left = `${placement.x}px`;
    tray.style.top = `${placement.y}px`;
    this.clusterMembersDismiss = (event: Event) => {
      if (event.type === "keydown") {
        if ((event as KeyboardEvent).key === "Escape") {
          // This tray owns the dismiss gesture; do not also navigate out of a story or structure.
          event.preventDefault();
          event.stopPropagation();
          this.dismissClusterMembers();
        }
        return;
      }
      if (
        event.target instanceof Node &&
        (tray.contains(event.target) ||
          (anchor.hasAttribute("aria-expanded") && anchor.contains(event.target)))
      )
        return;
      this.closeClusterMembers();
    };
    document.addEventListener("pointerdown", this.clusterMembersDismiss, true);
    document.addEventListener("keydown", this.clusterMembersDismiss, true);
    tray.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }

  render(): void {
    const phase = this.retention.active ? "interaction" : "commit";
    const started = performance.now();
    const inputStartedAt = this.pendingInputStartedAt;
    this.renderScene();
    this.syncFocusedPresentation();
    const finished = performance.now();
    this.pendingInputStartedAt = null;
    this.performanceMetrics.recordFrame({
      phase,
      durationMs: finished - started,
      inputLatencyMs: inputStartedAt === null ? undefined : Math.max(0, finished - inputStartedAt),
      createdNodes: this.frameCreatedObjects,
      destroyedNodes: this.frameDestroyedObjects,
      retainedNodes: this.retainedObjectCount(),
      bufferExpanded: this.pendingBufferExpanded,
      plannerDurationMs: this.pendingPlannerDurationMs,
      queryDurationMs: this.pendingQueryDurationMs,
      dirtyMeasurements: this.pendingDirtyMeasurements,
      longTasks: 0,
    });
    this.frameCreatedObjects = 0;
    this.frameDestroyedObjects = 0;
    this.pendingPlannerDurationMs = 0;
    this.pendingQueryDurationMs = 0;
    this.pendingDirtyMeasurements = 0;
    this.pendingBufferExpanded = false;
  }

  renderScene(): void {
    this.railLabels.length = 0;
    const empty = !this.items.length;
    const emptyState = empty ? "true" : "false";
    if (this.root.dataset.empty !== emptyState) this.root.dataset.empty = emptyState;
    if (empty) {
      if (this.stage.dataset.sceneState !== "empty") this.stage.dataset.sceneState = "empty";
      if (this.readout.textContent !== "No visible events") {
        this.readout.textContent = "No visible events";
      }
      this.lastReadoutKey = "";
      for (const record of this.scene.values()) this.removeRecord(record);
      this.scene.clear();
      this.frameDestroyedObjects +=
        this.tickScene.size +
        this.relationshipBandScene.size +
        this.guideRailScene.size +
        this.clusterScene.size;
      for (const node of this.tickScene.values()) node.remove();
      this.tickScene.clear();
      this.tickLabelScene.clear();
      this.viewportDates.update(null, this.viewport, true);
      for (const node of this.relationshipBandScene.values()) {
        this.clearEmphasisWithin(node);
        node.remove();
      }
      this.relationshipBandScene.clear();
      for (const node of this.guideRailScene.values()) {
        this.clearEmphasisWithin(node);
        node.remove();
      }
      this.guideRailScene.clear();
      this.relationshipBandZone?.remove();
      this.relationshipBandZone = null;
      if (this.relationshipAccessButton) this.relationshipAccessButton.hidden = true;
      if (this.clusterMembersTray?.querySelector("[data-relationship-member-id]"))
        this.closeClusterMembers();
      for (const record of this.clusterScene.values()) record.node.remove();
      this.clusterScene.clear();
      this.committedClusterByItem.clear();
      this.committedLayout = {
        lanes: Object.freeze({}),
        anchorRatios: Object.freeze({}),
        clusters: Object.freeze([]),
        placements: Object.freeze([]),
      };
      this.committedCardPrimaryOffsets.clear();
      this.committedCardCrossOffsets = Object.freeze({});
      this.committedTickSpecKey = "";
      this.committedTickSpec = null;
      this.syncZoomSlider();
      return;
    }

    const rect = this.retention.active
      ? this.interactionRect()
      : this.surface.getBoundingClientRect();
    const width = Math.max(1, rect.width || this.surface.clientWidth || 800);
    const height = Math.max(1, rect.height || this.surface.clientHeight || 480);
    const primaryLength = this.orientation === "horizontal" ? width : height;
    const crossExtent = this.orientation === "horizontal" ? height : width;
    const axisCross = this.resolvedAxisCross(crossExtent);
    const padding = this.axisPadding(primaryLength);
    const usable = Math.max(1, primaryLength - padding * 2);
    this.stabilizeStructuralAxisCross(axisCross);

    this.renderWindow = createRenderWindow(this.viewport, {
      overscanRatio: OVERSCAN_RATIO,
      velocityTemporalPerMs: this.interactionVelocity,
      predictionHorizonMs: POINTER_PREDICTION_HORIZON_MS,
    });
    if (this.retention.active) {
      const previousExtent = this.retention.extent;
      this.retention = extendRetention(this.retention, this.renderWindow, this.viewport, 8);
      if (
        this.retention.extent.start < previousExtent.start ||
        this.retention.extent.end > previousExtent.end
      ) {
        this.pendingBufferExpanded = true;
      }
    } else {
      this.retention = commitRetention(this.renderWindow);
    }

    this.renderTemporalContext(padding, usable);
    this.renderRelationshipBands(padding, usable);

    const membershipWindow = this.retention.extent;
    const candidates = this.measuredQueryOccurrences(this.items, membershipWindow);
    const focused = this.focusedId
      ? this.items.find((item) => item.id === this.focusedId) || null
      : null;
    if (focused && !candidates.some((item) => item.id === focused.id)) candidates.push(focused);

    const keep = new Set<string>();
    for (const item of candidates) {
      const key = occurrenceSceneKey(item.id);
      keep.add(key);
      let record = this.scene.get(key);
      if (!record) {
        record = this.createRecord(item);
        this.scene.set(key, record);
        this.animateEntry(record);
      } else {
        record.item = item;
        if (record.contentEpoch !== this.itemEpoch) this.updateRecordContent(record);
        else this.syncRecordSelection(record);
      }
      this.positionRecord(
        record,
        primaryLength,
        axisCross,
        padding,
        usable,
        this.orientation === "horizontal" ? height : width,
      );
    }

    this.positionCommittedClusters(padding, usable, axisCross);
    this.positionRailLabels(padding + usable);

    if (!this.retention.active) {
      for (const [key, record] of this.scene) {
        if (keep.has(key)) continue;
        this.scene.delete(key);
        this.removeRecord(record);
      }
    }

    const sceneState = this.retention.active
      ? "interacting"
      : this.focusedId
        ? "focused"
        : "populated";
    if (this.stage.dataset.sceneState !== sceneState) this.stage.dataset.sceneState = sceneState;
    this.syncClusterEmphasis();
    this.syncZoomSlider();
    this.updateReadout();
  }

  /** A direct activation must keep the actual card hit-testable for a following tap. */
  activateOccurrence(id: string, { openReader = true } = {}): boolean {
    const item = this.items.find((candidate) => candidate.id === id);
    if (!item) return false;
    this.lastActivatedOccurrenceId = id;
    if (this.focusedId !== id) {
      // A full-document View Transition replaces the hit-test target with a
      // snapshot. Keep the existing retained card and commit the selection now.
      this.focusItem(id, { moveViewport: false, transition: false });
      void motion.pulseHaptic("selection");
    }
    if (openReader) this.requestOccurrenceReader(id);
    return true;
  }

  cancelPendingOccurrenceTap(): void {
    this.lastTouchTap = null;
  }

  requestOccurrenceReader(id: string): void {
    const item = this.items.find((candidate) => candidate.id === id);
    if (!item) return;
    this.root.dispatchEvent(
      new CustomEvent("timelineoccurrenceeditrequest", {
        bubbles: true,
        detail: {
          id,
          relationshipId: item.relationshipId,
          selection: this.relationshipForItem(item),
        },
      }),
    );
  }

  createRecord(item: TimelineItem): SceneRecord {
    const node = new LuumEventCardElement();
    node.className = "timeline-event";
    node.dataset.id = item.id;
    this.stage.append(node);
    node.setSemanticItem(item);

    const terminal = node.terminal;
    if (!terminal) throw new Error(`Timeline event card ${item.id} did not render a terminal.`);
    const connector = node.querySelector<HTMLElement>(".timeline-event-connector");
    const connectorTurn = node.querySelector<HTMLElement>(".timeline-event-connector-turn");
    terminal.dataset.timelineGeometryId = item.id;
    this.geometryObserver?.observe(terminal);
    const selectOccurrence = (event: MouseEvent): void => {
      // A mouse double-click emits two click events before dblclick. The
      // second must not reopen the reader/composer or reset its interaction.
      // Keyboard activation (detail = 0) and a different card stay independent.
      if (event.detail > 1 && this.lastActivatedOccurrenceId === record.item.id) return;
      this.lastTouchTap = null;
      this.activateOccurrence(record.item.id);
    };
    terminal.addEventListener("click", selectOccurrence);

    let range: HTMLButtonElement | null = null;
    let rangeLabel: HTMLElement | null = null;
    if (Number.isFinite(item.end)) {
      range = document.createElement("button");
      range.type = "button";
      range.className = "timeline-range-segment";
      range.dataset.id = item.id;
      rangeLabel = document.createElement("span");
      rangeLabel.className = "timeline-span-label";
      rangeLabel.hidden = true;
      rangeLabel.setAttribute("aria-hidden", "true");
      range.append(rangeLabel);
      range.addEventListener("click", selectOccurrence);
      const track = document.createElement("div");
      track.className = "timeline-range-track";
      track.append(range);
      this.stage.append(track);
    }

    this.frameCreatedObjects += range ? 3 : 1;
    const record: SceneRecord = {
      item,
      node,
      terminal,
      connector,
      connectorTurn,
      range,
      rangeLabel,
      momentTicks: new Map(),
      contentRevision: "",
      contentEpoch: -1,
      selected: null,
      connectorGeometryDirty: true,
      labelBefore: null,
      crossPosition: null,
    };
    this.bindRecordInteractionTarget(record, terminal);
    if (range) this.bindRecordInteractionTarget(record, range);
    this.updateRecordContent(record);
    return record;
  }

  bindRecordInteractionTarget(record: SceneRecord, target: HTMLButtonElement): void {
    this.bindEmphasisTarget(target, () => this.relationshipForItem(record.item));
    target.addEventListener("pointerenter", () => {
      if (this.retention.active) return;
      this.setRecordInteractionState(record, "hovered", true);
    });
    target.addEventListener("pointerleave", () => {
      this.setRecordInteractionState(record, "hovered", false);
    });
    target.addEventListener("focus", () => {
      this.setRecordInteractionState(record, "focused", true);
    });
    target.addEventListener("blur", () => {
      this.setRecordInteractionState(record, "focused", false);
    });
  }

  setRecordInteractionState(
    record: SceneRecord,
    state: "hovered" | "focused",
    active: boolean,
  ): void {
    const className = `is-${state}`;
    record.node.classList.toggle(className, active);
    record.range?.classList.toggle(className, active);
  }

  clearHoverStates(): void {
    this.emphasisTargets.delete("timeline-pointer");
    this.publishEmphasis(null, "timeline-pointer", false);
    for (const record of this.scene.values()) {
      record.node.classList.remove("is-hovered");
      record.range?.classList.remove("is-hovered");
    }
  }

  updateRecordContent(record: SceneRecord): void {
    const { item, node, range, rangeLabel } = record;
    const revision = this.itemContentRevision(item);
    if (record.contentRevision !== revision) {
      node.setSemanticItem(item);
      record.contentRevision = revision;
      record.connectorGeometryDirty = true;
      if (range && rangeLabel) {
        range.style.setProperty("--event-color", item.color || "var(--accent)");
        const name = item.title || item.id;
        const accessibleName = `${name} · ${item.recordedStartLabel || item.startLabel || item.start} → ${item.recordedEndLabel || item.endLabel || item.end}`;
        rangeLabel.textContent = name;
        range.dataset.rangeLabel = accessibleName;
        range.setAttribute("aria-label", accessibleName);
      }
    }
    record.contentEpoch = this.itemEpoch;
    this.syncRecordSelection(record);
  }

  syncRecordSelection(record: SceneRecord): void {
    this.syncRecordEmphasis(record);
    const focused = record.item.id === this.focusedId;
    const selected =
      focused || this.selectedItemIds.has(record.item.id) || this.pickedIds.has(record.item.id);
    for (const tick of record.momentTicks.values()) {
      tick.classList.toggle("is-selected", selected);
    }
    record.node.setFocused(focused);
    record.terminal.toggleAttribute("data-focus-anchor", focused);
    if (record.selected === selected) return;
    record.selected = selected;
    record.node.setSelected(selected);
    record.range?.classList.toggle("is-selected", selected);
  }

  hideLegacyFocusView(clear = false): void {
    // Isolated controller fixtures may not provide the legacy focus element and
    // therefore fall back to the timeline root. Never hide the owning timeline.
    if (this.focusView === this.root) return;
    this.focusView.hidden = true;
    if (clear && this.focusView.childElementCount) this.focusView.replaceChildren();
  }

  logicalOccurrenceIds(viewport: TemporalWindow = this.viewport): string[] {
    return this.items
      .filter((item) => itemOverlapsViewport(item, viewport))
      .map((item) => item.id)
      .sort();
  }

  demotionOccurrenceIds(viewport: TemporalWindow = this.viewport): string[] {
    const span = Math.max(MIN_SPAN_MS, viewport.end - viewport.start);
    const inset = Math.min(span * 0.08, Math.max(0, span / 2 - MIN_SPAN_MS));
    const inner =
      inset > 0 ? { start: viewport.start + inset, end: viewport.end - inset } : viewport;
    return this.logicalOccurrenceIds(inner);
  }

  resolveFocusedPresentation(): "resting" | "selected" | "focused" | "expanded" {
    if (!this.focusedId) {
      this.interactionSession = createOccurrenceInteractionSession();
      return "resting";
    }

    if (this.interactionSession.occurrenceId !== this.focusedId) {
      this.interactionSession = switchOccurrenceSelection(this.interactionSession, this.focusedId, {
        dirtyDraftPolicy: "preserve",
      }).session;
    }
    if (
      this.interactionSession.presentation === "resting" ||
      this.interactionSession.presentation === "selected"
    ) {
      this.interactionSession = setPresentation(this.interactionSession, "focused");
    }

    this.interactionSession = resolveOccurrencePresentation(this.interactionSession, {
      logicalOccurrenceIds: this.logicalOccurrenceIds(),
      demotionOccurrenceIds: this.demotionOccurrenceIds(),
      explicitDetailOpen: this.explicitDetailOpen,
      focused: true,
    });
    return this.interactionSession.presentation;
  }

  syncExpandedDetailGeometry(record: SceneRecord, detailHost: HTMLElement): void {
    if (detailHost.hidden) return;
    const surface = this.surface.getBoundingClientRect();
    const origin = record.node.getBoundingClientRect();
    const terminal = record.terminal.getBoundingClientRect();
    const safe = 8;
    const gap = 8;

    detailHost.style.maxWidth = `${Math.max(1, surface.width - safe * 2)}px`;
    detailHost.style.maxHeight = `${Math.max(1, surface.height - safe * 2)}px`;
    const detail = detailHost.getBoundingClientRect();

    const minX = surface.left + safe;
    const maxX = Math.max(minX, surface.right - detail.width - safe);
    const minY = surface.top + safe;
    const maxY = Math.max(minY, surface.bottom - detail.height - safe);
    let x = terminal.left + terminal.width / 2 - detail.width / 2;
    let y = terminal.top - detail.height - gap;
    let side: "above" | "below" | "left" | "right" = "above";

    if (this.orientation === "horizontal") {
      const above = terminal.top - surface.top - gap;
      const below = surface.bottom - terminal.bottom - gap;
      if (above < Math.min(detail.height, 160) && below > above) {
        y = terminal.bottom + gap;
        side = "below";
      }
    } else {
      const left = terminal.left - surface.left - gap;
      const right = surface.right - terminal.right - gap;
      y = terminal.top + terminal.height / 2 - detail.height / 2;
      if (left >= Math.min(detail.width, 220) || left >= right) {
        x = terminal.left - detail.width - gap;
        side = "left";
      } else {
        x = terminal.right + gap;
        side = "right";
      }
    }

    x = clamp(x, minX, maxX);
    y = clamp(y, minY, maxY);
    detailHost.style.left = `${x - origin.left}px`;
    detailHost.style.top = `${y - origin.top}px`;
    detailHost.dataset.anchorSide = side;
  }

  syncFocusedPresentation(): void {
    if (this.retention.active) return;

    const focusedId = this.focusedId;
    for (const candidate of this.scene.values()) {
      candidate.node.setExpanded(false);
    }

    if (!focusedId) {
      this.hideLegacyFocusView(true);
      delete this.root.dataset.focusPresentation;
      this.lastFocusPresentation = "resting";
      return;
    }

    const record = this.scene.get(occurrenceSceneKey(focusedId));
    if (!record) return;
    const presentationState = this.resolveFocusedPresentation();
    this.root.dataset.focusPresentation = presentationState;

    // The timeline retains only the temporal anchor. Occurrence detail,
    // context/media and authoring are owned by the persistent composer deck.
    this.hideLegacyFocusView(true);

    if (presentationState !== this.lastFocusPresentation) {
      this.lastFocusPresentation = presentationState;
      this.root.dispatchEvent(
        new CustomEvent("timelinefocusrender", {
          bubbles: true,
          detail: {
            id: focusedId,
            presentation: presentationState,
            presentationSurface: "card",
          },
        }),
      );
    }
  }

  syncFocusAttachment(): void {
    if (!this.focusedId || this.focusView.hidden) return;
    const record = [...this.scene.values()].find(
      (candidate) => candidate.item.id === this.focusedId,
    );
    const stage = this.focusView.parentElement;
    if (!record || !stage) return;

    const anchor = record.terminal.getBoundingClientRect();
    const host = stage.getBoundingClientRect();
    const anchorLeft = anchor.left - host.left;
    const anchorTop = anchor.top - host.top;
    const anchorRight = anchorLeft + anchor.width;
    const anchorBottom = anchorTop + anchor.height;
    const centerX = clamp(anchorLeft + anchor.width / 2, 0, host.width);
    const centerY = clamp(anchorTop + anchor.height / 2, 0, host.height);

    this.focusView.style.setProperty("--timeline-focus-anchor-x", `${centerX}px`);
    this.focusView.style.setProperty("--timeline-focus-anchor-y", `${centerY}px`);
    this.focusView.style.setProperty("--timeline-focus-anchor-width", `${anchor.width}px`);
    this.focusView.style.setProperty("--timeline-focus-anchor-height", `${anchor.height}px`);

    const detail = this.focusView.getBoundingClientRect();
    const safe = 8;
    const gap = 8;
    const maxInlineStart = Math.max(safe, host.width - detail.width - safe);
    const maxBlockStart = Math.max(safe, host.height - detail.height - safe);
    let inlineStart = clamp(centerX - detail.width / 2, safe, maxInlineStart);
    let blockStart = clamp(centerY - detail.height / 2, safe, maxBlockStart);
    let attachmentSide: "above" | "below" | "left" | "right";

    if (this.orientation === "horizontal") {
      const spaceAbove = anchorTop - gap - safe;
      const spaceBelow = host.height - anchorBottom - gap - safe;
      const attachAbove = spaceAbove >= Math.min(detail.height, 180) || spaceAbove >= spaceBelow;
      attachmentSide = attachAbove ? "above" : "below";
      blockStart = attachAbove ? anchorTop - detail.height - gap : anchorBottom + gap;
    } else {
      const spaceLeft = anchorLeft - gap - safe;
      const spaceRight = host.width - anchorRight - gap - safe;
      const attachLeft = spaceLeft >= Math.min(detail.width, 240) || spaceLeft >= spaceRight;
      attachmentSide = attachLeft ? "left" : "right";
      inlineStart = attachLeft ? anchorLeft - detail.width - gap : anchorRight + gap;
    }

    inlineStart = clamp(inlineStart, safe, maxInlineStart);
    blockStart = clamp(blockStart, safe, maxBlockStart);
    this.focusView.style.setProperty("--timeline-focus-inline-start", `${inlineStart}px`);
    this.focusView.style.setProperty("--timeline-focus-block-start", `${blockStart}px`);
    this.focusView.dataset.anchorOrientation =
      this.orientation === "horizontal" ? "landscape" : "portrait";
    this.focusView.dataset.anchorSide = attachmentSide;

    const positioned = this.focusView.getBoundingClientRect();
    this.focusView.style.setProperty(
      "--timeline-focus-anchor-local-x",
      `${clamp(
        anchor.left + anchor.width / 2 - positioned.left,
        18,
        Math.max(18, positioned.width - 18),
      )}px`,
    );
    this.focusView.style.setProperty(
      "--timeline-focus-anchor-local-y",
      `${clamp(
        anchor.top + anchor.height / 2 - positioned.top,
        18,
        Math.max(18, positioned.height - 18),
      )}px`,
    );
  }

  positionRecord(
    record: SceneRecord,
    primaryLength: number,
    axisCross: number,
    padding: number,
    usable: number,
    crossExtent: number,
  ): void {
    const { item, node, terminal, connector, connectorTurn, range } = record;
    const coordinate = (time: number): number =>
      padding + scale.coordinateFor(time, this.viewport, usable);

    const anchorRatio = this.committedLayout.anchorRatios[item.id] ?? 0.5;
    const anchor =
      visibleIntervalAnchor(item, this.viewport, anchorRatio) ??
      visibleIntervalAnchor(item, this.renderWindow, anchorRatio) ??
      item.start;
    const primary = coordinate(anchor);
    const fallbackLaneCount = committedLaneLimit(this.orientation, crossExtent, primaryLength);
    const laneIndex = this.laneIndexFor(item, fallbackLaneCount);
    const clusterId = this.committedClusterByItem.get(item.id);
    const hiddenByCluster = Boolean(clusterId) && item.id !== this.focusedId;
    if (node.hidden !== hiddenByCluster) {
      if (hiddenByCluster) {
        this.clearEmphasisWithin(node);
        if (range) this.clearEmphasisWithin(range);
      }
      node.hidden = hiddenByCluster;
    }
    if (range && range.hidden !== hiddenByCluster) range.hidden = hiddenByCluster;
    const laneDistance =
      this.committedCardCrossOffsets[item.id] ??
      this.crossDistanceForLaneIndex(laneIndex, item.connectorRouting || "straight");
    const terminalCross = axisCross - laneDistance;
    const routeOffset = connectorRouteOffset(
      item.connectorRouting || "straight",
      terminalCross,
      Math.max(1, crossExtent),
      laneIndex + 1,
    );
    const shiftedCross = terminalCross + routeOffset;

    const previousLabelBefore = record.labelBefore;
    const previousCrossPosition = record.crossPosition;
    const labelBefore =
      this.orientation === "horizontal"
        ? labelBeforeForPosition(
            previousLabelBefore,
            primary,
            padding,
            usable,
            this.retention.active,
          )
        : true;
    const plannedOffset = this.committedCardPrimaryOffsets.get(item.id);
    const offset = plannedOffset === undefined ? "" : `${plannedOffset}px`;
    const offsetChanged = terminal.style.getPropertyValue("--terminal-primary-offset") !== offset;
    const sideCorrectionStart =
      !this.retention.active &&
      previousLabelBefore !== null &&
      (offsetChanged || (this.orientation === "horizontal" && previousLabelBefore !== labelBefore))
        ? terminal.getBoundingClientRect()
        : null;
    if (offsetChanged) terminal.style.setProperty("--terminal-primary-offset", offset);
    const crossGeometryChanged =
      previousCrossPosition === null ||
      Math.abs(previousCrossPosition - shiftedCross) > LAYOUT_CORRECTION_EPSILON_PX;
    record.labelBefore = labelBefore;
    record.crossPosition = shiftedCross;
    node.style.setProperty("--lane-stack-order", String(laneStackOrder(laneIndex)));
    if (previousLabelBefore !== labelBefore) {
      node.dataset.side = labelBefore ? "before" : "after";
      node.classList.toggle("label-before", labelBefore);
    }
    const visible = itemOverlapsWindow(item, this.viewport);
    const buffered = !visible;
    if (node.classList.contains("is-buffered") !== buffered) {
      if (buffered) {
        this.clearEmphasisWithin(node);
        if (range) this.clearEmphasisWithin(range);
      }
      for (const animation of record.visibilityAnimations ?? []) animation.cancel();
      record.visibilityAnimations = [];
      node.classList.toggle("is-buffered", buffered);
      if (!buffered && !this.reducedMotionQuery?.matches) {
        for (const part of [terminal, connector, connectorTurn]) {
          if (part && typeof part.animate === "function") {
            record.visibilityAnimations.push(
              part.animate([{ opacity: 0 }, { opacity: 1 }], {
                duration: 140,
                easing: "ease-out",
              }),
            );
          }
        }
      }
    }

    if (this.orientation === "horizontal") {
      node.style.transform = `translate3d(${primary}px, ${shiftedCross}px, 0)`;
    } else {
      node.style.transform = `translate3d(${shiftedCross}px, ${primary}px, 0)`;
    }
    if (sideCorrectionStart) {
      const sideCorrectionEnd = terminal.getBoundingClientRect();
      this.animateLayoutCorrection(
        terminal,
        this.orientation === "horizontal" ? sideCorrectionStart.left - sideCorrectionEnd.left : 0,
        this.orientation === "vertical" ? sideCorrectionStart.top - sideCorrectionEnd.top : 0,
      );
    }

    const terminalTabIndex = visible ? 0 : -1;
    if (terminal.tabIndex !== terminalTabIndex) terminal.tabIndex = terminalTabIndex;

    if (connector && connectorTurn && (record.connectorGeometryDirty || crossGeometryChanged)) {
      const segment = connectorSegment(axisCross, shiftedCross);
      const connectorThickness =
        item.connectorWeight === "fine" ? 1 : item.connectorWeight === "strong" ? 4 : 2;
      if (this.orientation === "horizontal") {
        connector.style.left = "0";
        connector.style.top = `${segment.offset}px`;
        connector.style.width = `${connectorThickness}px`;
        connector.style.height = `${Math.max(1, segment.length)}px`;
        connectorTurn.style.left = "0";
        connectorTurn.style.top = `${Math.min(-routeOffset, 0)}px`;
        connectorTurn.style.width = `${Math.max(1, Math.abs(routeOffset))}px`;
        connectorTurn.style.height = `${connectorThickness}px`;
      } else {
        connector.style.left = `${segment.offset}px`;
        connector.style.top = "0";
        connector.style.width = `${Math.max(1, segment.length)}px`;
        connector.style.height = `${connectorThickness}px`;
        connectorTurn.style.left = `${Math.min(-routeOffset, 0)}px`;
        connectorTurn.style.top = "0";
        connectorTurn.style.width = `${connectorThickness}px`;
        connectorTurn.style.height = `${Math.max(1, Math.abs(routeOffset))}px`;
      }
      record.connectorGeometryDirty = false;
    }

    const track = range?.parentElement;
    if (range && track && Number.isFinite(item.end)) {
      const clippedStart = Math.max(item.start, this.renderWindow.start);
      const clippedEnd = Math.min(Number(item.end), this.renderWindow.end);
      const startPosition = coordinate(clippedStart);
      const endPosition = coordinate(clippedEnd);
      const length = Math.max(2, endPosition - startPosition);
      if (range.classList.contains("is-buffered") !== buffered) {
        range.classList.toggle("is-buffered", buffered);
      }
      if (range.tabIndex !== terminalTabIndex) range.tabIndex = terminalTabIndex;
      if (this.orientation === "horizontal") {
        track.style.transform = `translate3d(${startPosition}px, 0, 0)`;
        track.style.width = `${length}px`;
        track.style.height = "";
      } else {
        track.style.transform = `translate3d(0, ${startPosition}px, 0)`;
        track.style.height = `${length}px`;
        track.style.width = "";
      }
      const firstMomentIndex = this.railLabels.length;
      this.syncMomentTicks(
        record,
        track,
        range,
        hiddenByCluster ? undefined : this.displayPlan?.expanded.get(item.id),
        {
          start: Math.max(this.viewport.start, item.start),
          end: Math.min(this.viewport.end, Number(item.end)),
        },
        (time) => Math.min(length, Math.max(0, coordinate(time) - startPosition)),
        startPosition,
      );
      const { rangeLabel } = record;
      if (rangeLabel) {
        if (visible && !hiddenByCluster) {
          let position = coordinate(Math.max(item.start, this.viewport.start));
          const end = coordinate(Math.min(Number(item.end), this.viewport.end));
          const horizontal = this.orientation === "horizontal";
          const inset = horizontal ? 4 : 7;
          const firstMoment = this.railLabels[firstMomentIndex];
          if (firstMoment && firstMoment.position - position < 16) {
            // Give the start marker its own label when the span has room farther along the rail.
            const nextMark = this.railLabels[firstMomentIndex + 1]?.position ?? end;
            const gap = Math.min(end, nextMark) - firstMoment.position;
            if (gap >= (horizontal ? 72 : 40)) position = firstMoment.position + gap / 2;
          }
          rangeLabel.style.setProperty(
            "--span-label-offset",
            `${position - startPosition + inset}px`,
          );
          this.railLabels.push({ label: rangeLabel, position, inset, end });
        } else {
          rangeLabel.hidden = true;
        }
      }
    }
    node.setCompactMomentCount(
      (this.orientation === "vertical" || primaryLength <= 500) &&
        visible &&
        !hiddenByCluster &&
        !record.momentTicks.size
        ? (item.moments?.length ?? 0)
        : 0,
    );
  }

  createTimelineTick(className: string): HTMLButtonElement {
    const tick = document.createElement("button");
    tick.type = "button";
    tick.className = `timeline-detail-tick ${className}`;
    const label = document.createElement("span");
    label.className = "timeline-moment-label";
    label.setAttribute("aria-hidden", "true");
    const tooltip = document.createElement("span");
    tooltip.className = "timeline-moment-tooltip";
    tooltip.setAttribute("aria-hidden", "true");
    tick.append(label, tooltip);
    return tick;
  }

  syncTimelineTickText(
    tick: HTMLElement,
    name: string,
    date: string,
    accessibleName?: string,
  ): void {
    const detail = date ? `${name} · ${date}` : name;
    const label = tick.firstElementChild;
    const tooltip = tick.lastElementChild;
    if (label && label.textContent !== name) label.textContent = name;
    if (tooltip && tooltip.textContent !== detail) tooltip.textContent = detail;
    if (tick.getAttribute("aria-label") !== (accessibleName ?? detail)) {
      tick.setAttribute("aria-label", accessibleName ?? detail);
    }
  }

  positionTimelineTicks(entries: PositionedDetailTick[], start: number, end: number): void {
    entries.sort((a, b) => a.position - b.position);
    let lastLabelEnd = start;
    for (const [index, { tick, position }] of entries.entries()) {
      const previous = entries[index - 1]?.position ?? start - 44;
      const next = entries[index + 1]?.position ?? end + 44;
      const gap = Math.min(position - previous, next - position);
      const extent = Math.max(2, Math.min(44, gap));
      const after = Math.min(next - 6, end) - position - 6;
      const before = position - 6 - Math.max(previous + 6, lastLabelEnd + 4);
      const placeBefore = this.orientation === "horizontal" && after < 66 && before >= 66;
      const labelRoom =
        this.orientation === "horizontal" ? (placeBefore ? before : after) : gap >= 20 ? 132 : 0;
      const labelSize = Math.min(160, labelRoom);
      if (labelSize >= 66) lastLabelEnd = position + (placeBefore ? -6 : 6 + labelSize);
      const tooltipSize = Math.min(200, end - start);
      const tooltipStart = Math.max(start, Math.min(position - tooltipSize / 2, end - tooltipSize));
      tick.style.setProperty("--timeline-tick-position", `${position}px`);
      tick.style.setProperty("--timeline-tick-target", `${extent}px`);
      tick.style.setProperty("--timeline-tick-label-size", `${Math.max(0, labelSize)}px`);
      tick.style.setProperty("--timeline-tick-tooltip-size", `${tooltipSize}px`);
      tick.style.setProperty("--timeline-tick-tooltip-shift", `${tooltipStart - position}px`);
      tick.classList.toggle("label-before", placeBefore);
      const label = tick.firstElementChild;
      if (label instanceof HTMLElement) label.hidden = labelRoom < 66;
    }
  }

  /** One tick per moment along an expanded compound event's range; none when collapsed. */
  syncMomentTicks(
    record: SceneRecord,
    track: HTMLElement,
    range: HTMLButtonElement,
    moments: FlatItem["moments"],
    window: TemporalWindow,
    offsetFor: (time: number) => number,
    trackStart: number,
  ): void {
    if (!moments?.length && record.momentTicks.size === 0) return;
    const itemId = record.item.id;
    const wanted = contextualMomentMarks(moments ?? [], window);
    const clippedStarts = new Set(
      (moments ?? []).filter((moment) => moment.start < window.start).map(({ id }) => id),
    );
    const groups = groupContextualMomentMarks(wanted, offsetFor);

    const existing = record.momentTicks;
    const keep = new Set<string>();
    for (const group of groups) {
      const [moment] = group;
      if (!moment) continue;
      const grouped = group.length > 1;
      const key = grouped ? JSON.stringify(group.map(({ id }) => id)) : JSON.stringify(moment.id);
      keep.add(key);
      let tick = existing.get(key);
      if (!tick) {
        tick = document.createElement("button");
        tick.type = "button";
        tick.className = "timeline-moment-tick";
        tick.dataset.momentKey = key;
        this.bindEmphasisTarget(tick, () => this.relationshipForItem(record.item));
        tick.addEventListener("click", () => {
          this.root.dispatchEvent(
            new CustomEvent("timelinemomentactivate", {
              bubbles: true,
              detail: {
                selection: this.relationshipForItem(record.item),
                eventId: itemId,
                momentId: grouped ? undefined : moment.id,
              },
            }),
          );
        });
        existing.set(key, tick);
        track.append(tick);
      }
      tick.tabIndex = range.tabIndex;
      tick.classList.toggle("is-selected", record.selected === true);
      tick.classList.toggle("is-emphasized", this.emphasizedItemIds.has(itemId));
      const current =
        itemId === this.focusedId ? group.find(({ id }) => id === this.focusedMomentId) : undefined;
      if (current) tick.dataset.playbackMomentId = current.id;
      else delete tick.dataset.playbackMomentId;
      if (current) tick.setAttribute("aria-current", "time");
      else tick.removeAttribute("aria-current");
      const title = group
        .map(({ name, label }) => [name, label].filter(Boolean).join(" · "))
        .join("; ");
      tick.setAttribute("aria-label", title);
      const note = group
        .map(({ description }) => description)
        .filter(Boolean)
        .join(" ");
      if (note) tick.setAttribute("aria-description", note);
      else tick.removeAttribute("aria-description");
      const offset = offsetFor(moment.start);
      if (grouped) {
        tick.dataset.momentGroup = String(group.length);
        if (!tick.firstChild) tick.append(document.createTextNode(String(group.length)));
      } else {
        tick.dataset.momentId = moment.id;
        tick.dataset.momentKind = moment.kind ?? "point";
        tick.toggleAttribute("data-start-clipped", clippedStarts.has(moment.id));
        if (tick.dataset.momentIcon !== moment.icon) {
          if (moment.icon) {
            tick.dataset.momentIcon = moment.icon;
            tick.replaceChildren(presentation.createIcon(moment.icon, { size: 12 }));
          } else {
            delete tick.dataset.momentIcon;
            tick.replaceChildren();
          }
        }
        tick.style.setProperty(
          "--moment-length",
          `${Math.max(3, offsetFor(moment.end) - offset)}px`,
        );
      }
      let label = tick.querySelector<HTMLElement>(".timeline-moment-label");
      if (!label) {
        label = document.createElement("span");
        label.className = "timeline-moment-label";
        label.setAttribute("aria-hidden", "true");
        tick.append(label);
      }
      const inlineName = group
        .map(({ name }) => name)
        .filter(Boolean)
        .join(" / ");
      if (label.textContent !== inlineName) label.textContent = inlineName;
      const horizontal = this.orientation === "horizontal";
      const inset = horizontal ? (grouped ? 10.5 : 12) : 7;
      const position = trackStart + offset;
      this.railLabels.push({
        label,
        position,
        inset,
        end: clippedStarts.has(moment.id) || !inlineName ? position : Infinity,
        current: Boolean(current),
      });
      tick.style.setProperty("--moment-offset", `${offset}px`);
    }
    for (const [key, tick] of existing) {
      if (!keep.has(key)) {
        const restoreFocus = document.activeElement === tick;
        this.clearEmphasisWithin(tick);
        tick.remove();
        existing.delete(key);
        if (restoreFocus) range.focus({ preventScroll: true });
      }
    }
    const rangeLabel = range.dataset.rangeLabel ?? "";
    const summary = [
      rangeLabel,
      ...wanted.map((moment) => [moment.name, moment.label].filter(Boolean).join(" · ")),
    ]
      .filter(Boolean)
      .join("\n");
    if (range.getAttribute("aria-label") !== summary) {
      range.setAttribute("aria-label", summary);
    }
  }

  positionRailLabels(end: number): void {
    // All occurrence bands share the same label row. Stop each label before the
    // next mark or its own span boundary, even when bands overlap.
    const candidates = this.railLabels;
    candidates.sort(
      (a, b) => a.position - b.position || Number(a.current ?? false) - Number(b.current ?? false),
    );
    const horizontal = this.orientation === "horizontal";
    for (const [index, candidate] of candidates.entries()) {
      const start = candidate.position + candidate.inset;
      const limit = Math.min(candidate.end, end, (candidates[index + 1]?.position ?? end) - 4);
      const available = limit - start;
      candidate.label.hidden = available < (horizontal ? 10 : 12);
      if (!candidate.label.hidden) {
        candidate.label.style.setProperty(
          "--rail-label-size",
          horizontal ? `${available}px` : "112px",
        );
      }
    }
  }

  animateEntry(record: SceneRecord): void {
    if (this.reducedMotionQuery?.matches || typeof record.terminal.animate !== "function") return;
    if (!itemOverlapsWindow(record.item, this.viewport)) return;
    const entry = record.terminal.animate(
      [
        { opacity: 0, scale: "0.97" },
        { opacity: 1, scale: "1" },
      ],
      { duration: 150, easing: "cubic-bezier(.2,.8,.2,1)" },
    );
    record.visibilityAnimations = [entry];
    record.range?.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 150,
      easing: "ease-out",
    });
  }

  removeRecord(record: SceneRecord): void {
    this.geometryObserver?.unobserve(record.terminal);
    this.clearEmphasisWithin(record.node);
    record.node.remove();
    const track = record.range?.parentElement;
    if (track) this.clearEmphasisWithin(track);
    track?.remove();
    this.frameDestroyedObjects += record.range ? 3 : 1;
  }

  emitViewport(committed: boolean): void {
    // Logical activation is derived from the logical viewport only. Retention,
    // overscan and the render window are presentation state and never decide
    // which relationship occurrences are active for timeline or world.
    this.root.dispatchEvent(
      new CustomEvent("timelineviewportchange", {
        bubbles: true,
        detail: {
          viewport: {
            ...this.viewport,
            activeOccurrenceIds: isolatedViewportOccurrenceIds(this.occurrences, this.viewport),
          },
          committed,
          renderWindow: { ...this.renderWindow },
        },
      }),
    );
  }

  getViewport(): TemporalWindow {
    return { ...this.viewport };
  }

  hasFocusedItem(): boolean {
    return Boolean(this.focusedId);
  }

  focusedItemId(): string | null {
    return this.focusedId;
  }

  focusNavigationState(): { previous: boolean; next: boolean; editable: boolean } {
    const current = this.items.find((item) => item.id === this.focusedId) ?? null;
    const hasItems = this.items.length > 0;
    return {
      previous: hasItems,
      next: hasItems,
      editable: Boolean(current && current.editable !== false),
    };
  }

  setOrientation(orientation: string, options: { persist?: boolean; focus?: boolean } = {}): void {
    const normalized: Orientation =
      orientation === "vertical" || orientation === "portrait" ? "vertical" : "horizontal";
    if (normalized === this.orientation) return;
    this.runStructuralTransaction(() => {
      this.orientation = normalized;
      if (options.persist !== false) {
        saveViewPreferences({ orientation: normalized });
      }
      this.geometryMeasurements.clear();
      this.lastRenderedAxisCross = null;
      this.lastRenderedAxisOrientation = null;
      for (const record of this.scene.values()) {
        record.labelBefore = null;
        record.crossPosition = null;
        record.connectorGeometryDirty = true;
      }
      for (const record of this.clusterScene.values()) {
        record.labelBefore = null;
        record.crossPosition = null;
        record.connectorGeometryDirty = true;
      }
      this.applyOrientation();
      this.root.dispatchEvent(
        new CustomEvent("timelineorientationchange", {
          bubbles: true,
          detail: { orientation: normalized, options },
        }),
      );
    });
  }

  getOrientation(): Orientation {
    return this.orientation;
  }

  applyOrientation(): void {
    const portrait = this.orientation === "vertical";
    this.root.dataset.orientation = portrait ? "portrait" : "landscape";
    this.surface.classList.toggle("is-portrait", portrait);
    this.surface.classList.toggle("is-landscape", !portrait);
    if (this.zoomSlider) {
      // The persistent footer is always horizontal even when the timeline itself is portrait.
      this.zoomSlider.setAttribute("aria-orientation", "horizontal");
    }
    if (this.orientationToggle) {
      const label = portrait ? "Switch to landscape timeline" : "Switch to portrait timeline";
      const targetOrientationIcon = portrait ? "landscape" : "portrait";
      this.orientationToggle.setAttribute("aria-label", label);
      this.orientationToggle.title = label;
      this.orientationToggle.dataset.semanticIcon = targetOrientationIcon;
      const icon = presentation.createIcon(targetOrientationIcon, { size: 22 });
      const currentIcon = this.orientationToggle.querySelector(":scope > .semantic-icon");
      if (currentIcon) currentIcon.replaceWith(icon);
      else this.orientationToggle.prepend(icon);
      const accessibleLabel = this.orientationToggle.querySelector(":scope > .sr-only");
      if (accessibleLabel) accessibleLabel.textContent = label;
    }
  }

  refreshLayout(): void {
    if (this.retention.active) {
      // A gesture owns one geometry epoch. Defer container resize/reflow until commit
      // so pointer deltas and rendered projection never use different surface metrics.
      this.geometryReflowPending = true;
      return;
    }
    this.interactionSurfaceRect = null;
    this.scheduleCommittedGeometryReflow();
  }

  /**
   * `viewTransition: false` commits synchronously. A View Transition replaces the whole page
   * with snapshots and paints the named timeline surface above the details popover, so it must
   * not run while the reader steps between events.
   */
  runStructuralTransaction(update: () => void, options: { viewTransition?: boolean } = {}): void {
    this.zoomedOutSinceCommit = false;
    this.cancelWheelGesture();
    this.cancelInertia();
    this.beginInteraction();
    this.root.dataset.sceneState = "settling";
    this.stage.dataset.sceneState = "settling";

    const activeElement =
      document.activeElement instanceof HTMLElement && this.surface.contains(document.activeElement)
        ? document.activeElement
        : null;

    const commit = (): void => {
      update();
      this.commitInteraction();
      if (activeElement?.isConnected) {
        try {
          activeElement.focus({ preventScroll: true });
        } catch {
          // Structural composition should not fail if focus restoration is rejected.
        }
      }
    };

    const canTransition =
      options.viewTransition !== false &&
      !this.reducedMotionQuery?.matches &&
      typeof document.startViewTransition === "function" &&
      !(document as Document & { activeViewTransition?: unknown }).activeViewTransition;

    if (canTransition) {
      try {
        document.startViewTransition(commit);
        return;
      } catch {
        // Fall through to synchronous retained transaction.
      }
    }
    commit();
  }

  private async hydrateEvidenceMediaDeck(
    item: TimelineItem,
    deck: LuumOccurrenceDeckElement,
    hero: HTMLElement,
  ): Promise<void> {
    const descriptors = (item.evidence || [])
      .filter(isRecord)
      .map((record) => {
        const kind = evidenceMediaKind(record);
        const file = isRecord(record.file) ? record.file : null;
        const blobKey = recordString(file, "blobKey");
        return kind && file && blobKey ? { record, file, kind, blobKey } : null;
      })
      .filter(
        (
          entry,
        ): entry is {
          record: Record<string, unknown>;
          file: Record<string, unknown>;
          kind: OccurrenceContextMediaKind;
          blobKey: string;
        } => Boolean(entry),
      );

    if (!descriptors.length) return;

    const localMedia = (
      await Promise.all(
        descriptors.map(
          async ({ record, file, kind, blobKey }): Promise<OccurrenceContextMediaFrame | null> => {
            try {
              const blob = await getEvidenceBlob(blobKey);
              if (!blob) return null;
              const title = recordString(record, "title");
              const sourceName = recordString(record, "sourceName");
              const fileName = recordString(file, "name");
              const caption = [title, sourceName || fileName].filter(Boolean).join(" · ");
              return {
                kind,
                blob,
                mimeType: recordString(file, "mimeType") || blob.type,
                sha256: recordString(file, "sha256"),
                alt: title || fileName || `${kind} evidence`,
                caption,
              } satisfies OccurrenceContextMediaFrame;
            } catch (error) {
              console.warn("Could not load local evidence media:", error);
              return null;
            }
          },
        ),
      )
    ).filter((entry): entry is OccurrenceContextMediaFrame => entry !== null);

    if (!deck.isConnected || deck.occurrenceId !== item.id) return;
    if (!localMedia.length) {
      const frames = occurrenceContextDeckFrames(item.media, item.description);
      if (!frames.some((frame) => frame.kind !== "context")) {
        hero.classList.add("has-no-media");
        if (!hero.querySelector("[data-empty-media]")) {
          const fallback = document.createElement("div");
          fallback.className = "timeline-focus-hero-fallback";
          fallback.dataset.emptyMedia = "true";
          fallback.setAttribute("aria-hidden", "true");
          hero.append(fallback);
        }
      }
      return;
    }
    const frames = occurrenceContextDeckFrames(
      [...(item.media || []), ...localMedia],
      item.description,
    );
    deck.setDeck({
      occurrenceId: item.id,
      frames,
      activeIndex: deck.activeIndex,
    });
    hero.classList.toggle("has-no-media", !frames.some((frame) => frame.kind !== "context"));
    if (frames.some((frame) => frame.kind !== "context")) {
      hero.querySelector<HTMLElement>("[data-empty-media]")?.remove();
    }
  }

  createFocusHero(item: TimelineItem): HTMLElement {
    const hero = document.createElement("section");
    hero.className = "timeline-focus-hero";
    const frames = occurrenceContextDeckFrames(item.media, item.description);
    const hasPendingEvidenceMedia = (item.evidence || [])
      .filter(isRecord)
      .some((record) => evidenceMediaKind(record) !== null);

    const deck = new LuumOccurrenceDeckElement();
    deck.setDeck({
      occurrenceId: item.id,
      frames,
      activeIndex: this.focusMediaIndex,
    });
    this.focusMediaIndex = deck.activeIndex;
    deck.addEventListener("occurrencedeckchange", (event) => {
      const detail = (event as CustomEvent<OccurrenceDeckChangeDetail>).detail;
      if (detail.occurrenceId !== item.id) return;
      this.focusMediaIndex = detail.activeIndex;
    });
    hero.append(deck);
    void this.hydrateEvidenceMediaDeck(item, deck, hero);

    if (!frames.some((frame) => frame.kind !== "context") && !hasPendingEvidenceMedia) {
      hero.classList.add("has-no-media");
      const fallback = document.createElement("div");
      fallback.className = "timeline-focus-hero-fallback";
      fallback.dataset.emptyMedia = "true";
      fallback.setAttribute("aria-hidden", "true");
      hero.append(fallback);
    }

    const veil = document.createElement("div");
    veil.className = "timeline-focus-hero-veil";

    const kicker = document.createElement("p");
    kicker.className = "timeline-focus-kicker";
    kicker.textContent = item.categoryName || item.kind || "Occurrence";

    const heading = document.createElement("h2");
    heading.id = "timeline-focus-heading";
    heading.className = "timeline-focus-title";
    heading.textContent = item.title || item.id;

    const time = document.createElement("p");
    time.className = "timeline-focus-time";
    const duration = Number.isFinite(item.end)
      ? formatElapsedDuration(Math.max(0, Number(item.end) - item.start))
      : "";
    time.textContent =
      Number.isFinite(item.end) && item.endLabel
        ? `${item.startLabel || ""} → ${item.endLabel}${duration ? ` · Duration ${duration}` : ""}`
        : item.startLabel || "";

    veil.append(kicker, heading, time);
    const precisionText = describePrecisionReasons(item.precisionReasons ?? []);
    if (precisionText) {
      const flag = document.createElement("p");
      flag.className = "timeline-focus-precision-flag";
      flag.title = `Needs sharpening: ${precisionText}`;
      const icon = presentation.createIcon("search", { size: 14 });
      if (icon) flag.append(icon);
      const label = document.createElement("span");
      label.textContent = precisionText;
      flag.append(label);
      veil.append(flag);
    }
    hero.append(veil);
    return hero;
  }

  renderFocus(item: TimelineItem, host: HTMLElement | null = null): void {
    const focusHost =
      host ||
      (this.focusedId
        ? this.scene.get(occurrenceSceneKey(this.focusedId))?.node.detailHost
        : null) ||
      this.focusView;
    focusHost.tabIndex = -1;
    focusHost.style.setProperty("--event-color", item.color || "var(--accent)");
    focusHost.dataset.layout = item.layoutVariant || "evidence-dossier";
    focusHost.dataset.activeTab = this.focusTab;
    focusHost.setAttribute("aria-labelledby", "timeline-focus-heading");

    const hero = this.createFocusHero(item);

    const sentence = document.createElement("div");
    sentence.className = "timeline-occurrence-sentence";
    const sentenceLabel = document.createElement("span");
    sentenceLabel.className = "timeline-occurrence-sentence-label";
    sentenceLabel.textContent = "Occurrence";
    const sentenceText = document.createElement("p");
    sentenceText.textContent = item.composition || item.title || item.id;
    const fields = document.createElement("div");
    fields.className = "timeline-occurrence-fields";
    const sections = item.composition ? composerEditableSections(item.composition) : [];
    for (const section of sections) {
      const field = section.kind;
      const label = section.text;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "timeline-occurrence-field";
      button.textContent = label;
      button.setAttribute("aria-label", `Edit ${field} ${label} of ${item.title || item.id}`);
      button.addEventListener("click", () => {
        this.root.dispatchEvent(
          new CustomEvent("timelineoccurrenceeditrequest", {
            bubbles: true,
            detail: { id: item.id, relationshipId: item.relationshipId, field },
          }),
        );
      });
      fields.append(button);
    }
    const editSentence = document.createElement("button");
    editSentence.type = "button";
    editSentence.className = "timeline-occurrence-edit button secondary";
    editSentence.textContent = "Edit in composer";
    editSentence.setAttribute("aria-label", `Edit ${item.title || item.id} in composer`);
    editSentence.addEventListener("click", () => {
      this.root.dispatchEvent(
        new CustomEvent("timelineoccurrenceeditrequest", {
          bubbles: true,
          detail: { id: item.id, relationshipId: item.relationshipId },
        }),
      );
    });
    sentence.append(sentenceLabel, sentenceText, fields, editSentence);

    const summary = document.createElement("section");
    summary.id = "timeline-focus-context-panel";
    summary.className = "timeline-focus-section timeline-focus-summary";
    summary.setAttribute("aria-label", "Context");
    summary.setAttribute("role", "tabpanel");
    summary.setAttribute("aria-labelledby", "timeline-focus-context-tab");
    summary.tabIndex = 0;
    const description = document.createElement("p");
    description.className = "timeline-focus-description";
    description.textContent =
      item.description || "No narrative description has been recorded for this event.";
    summary.append(description);

    const evidence = document.createElement("section");
    evidence.id = "timeline-focus-evidence-panel";
    evidence.className = "timeline-focus-section timeline-focus-evidence";
    evidence.setAttribute("aria-label", "Evidence");
    evidence.setAttribute("role", "tabpanel");
    evidence.setAttribute("aria-labelledby", "timeline-focus-evidence-tab");
    evidence.tabIndex = 0;
    evidence.hidden = this.focusTab !== "evidence";
    const evidenceRecords = (item.evidence || []).filter(isRecord).slice(0, 6);
    if (evidenceRecords.length) {
      const grid = document.createElement("div");
      grid.className = "timeline-focus-evidence-grid";
      for (const record of evidenceRecords) {
        const card = document.createElement("article");
        card.className = "timeline-focus-evidence-card";
        const type = recordString(record, "type") || "source";
        card.dataset.type = type;

        const header = document.createElement("div");
        header.className = "timeline-focus-evidence-header";
        const icon =
          presentation && typeof presentation.createIcon === "function"
            ? presentation.createIcon("evidence", { size: 20 })
            : null;
        if (icon) header.append(icon);
        const typeLabel = document.createElement("span");
        typeLabel.className = "timeline-focus-evidence-type";
        typeLabel.textContent = type;
        header.append(typeLabel);

        const title = document.createElement("h4");
        title.className = "timeline-focus-evidence-title";
        title.textContent = recordString(record, "title") || "Untitled evidence";
        card.append(header, title);

        const meta = [recordString(record, "sourceName"), recordString(record, "publishedAt")]
          .filter(Boolean)
          .join(" · ");
        if (meta) {
          const metadata = document.createElement("p");
          metadata.className = "timeline-focus-evidence-meta";
          metadata.textContent = meta;
          card.append(metadata);
        }
        const note = recordString(record, "note");
        if (note) {
          const noteElement = document.createElement("p");
          noteElement.className = "timeline-focus-evidence-note";
          noteElement.textContent = note;
          card.append(noteElement);
        }
        const url = recordString(record, "url");
        const file = isRecord(record.file) ? record.file : null;
        const fileName = recordString(file, "name");
        const sha256 = recordString(file, "sha256");
        if (fileName || sha256) {
          const fileMetadata = document.createElement("p");
          fileMetadata.className = "timeline-focus-evidence-file-meta";
          if (fileName) {
            const name = document.createElement("span");
            name.textContent = fileName;
            fileMetadata.append(name);
          }
          if (sha256) {
            const fingerprint = document.createElement("code");
            fingerprint.textContent = `SHA-256 ${sha256}`;
            fileMetadata.append(fingerprint);
          }
          card.append(fileMetadata);
        }
        if (url || recordString(file, "blobKey")) {
          const evidenceActions = document.createElement("div");
          evidenceActions.className = "timeline-focus-evidence-actions";
          if (
            url &&
            (type === "pdf" ||
              type === "image" ||
              /\.(?:pdf|png|jpe?g|webp|gif|avif)(?:[?#]|$)/i.test(url))
          ) {
            const open = document.createElement("button");
            open.type = "button";
            open.className = "button secondary";
            open.textContent = "Open document";
            open.addEventListener("click", () => {
              this.root.dispatchEvent(
                new CustomEvent("timelineevidenceopen", {
                  bubbles: true,
                  detail: { id: recordString(record, "id") },
                }),
              );
            });
            evidenceActions.append(open);
          } else if (url) {
            const link = document.createElement("a");
            link.className = "button secondary";
            link.href = url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = type === "article" ? "Open source" : "Open document";
            evidenceActions.append(link);
          }
          const blobKey = recordString(file, "blobKey");
          if (blobKey) {
            const open = document.createElement("button");
            open.type = "button";
            open.className = "button secondary";
            open.textContent = "Open local file";
            open.addEventListener("click", () => {
              this.root.dispatchEvent(
                new CustomEvent("timelineevidenceopen", {
                  bubbles: true,
                  detail: { id: recordString(record, "id") },
                }),
              );
            });
            evidenceActions.append(open);
          }
          card.append(evidenceActions);
        }
        grid.append(card);
      }
      evidence.append(grid);
      const hiddenCount = Math.max(0, (item.evidence?.length || 0) - evidenceRecords.length);
      if (hiddenCount) {
        const more = document.createElement("p");
        more.className = "timeline-focus-evidence-more";
        more.textContent = `${hiddenCount} more evidence record${hiddenCount === 1 ? "" : "s"} available`;
        evidence.append(more);
      }
    } else {
      const missing = document.createElement("p");
      missing.className = "timeline-focus-muted";
      missing.textContent = "No supporting evidence attached.";
      evidence.append(missing);
    }

    const header = document.createElement("div");
    header.className = "timeline-focus-header";
    const tabs = document.createElement("div");
    tabs.className = "timeline-focus-tabs";
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Focused event views");
    const contextActions = document.createElement("div");
    contextActions.className = "timeline-focus-context-actions";
    contextActions.dataset.focusContextActions = "";
    contextActions.setAttribute("role", "group");
    contextActions.setAttribute("aria-label", "Focused event actions");
    const overviewTab = document.createElement("button");
    overviewTab.type = "button";
    overviewTab.id = "timeline-focus-context-tab";
    overviewTab.className = "timeline-focus-tab";
    overviewTab.textContent = "Context";
    overviewTab.setAttribute("role", "tab");
    overviewTab.setAttribute("aria-controls", "timeline-focus-context-panel");
    const evidenceTab = document.createElement("button");
    evidenceTab.type = "button";
    evidenceTab.id = "timeline-focus-evidence-tab";
    evidenceTab.className = "timeline-focus-tab";
    evidenceTab.textContent = "Evidence";
    evidenceTab.setAttribute("role", "tab");
    evidenceTab.setAttribute("aria-controls", "timeline-focus-evidence-panel");
    const close = document.createElement("button");
    close.type = "button";
    close.className = "timeline-focus-close timeline-focus-icon-action";
    close.setAttribute("aria-label", "Return to timeline");
    close.title = "Return to timeline";
    const closeIcon =
      presentation && typeof presentation.createIcon === "function"
        ? presentation.createIcon("close", { size: 16 })
        : null;
    if (closeIcon) {
      close.append(closeIcon);
    } else {
      const fallbackIcon = document.createElement("span");
      fallbackIcon.className = "timeline-focus-fallback-icon";
      fallbackIcon.setAttribute("aria-hidden", "true");
      fallbackIcon.textContent = "×";
      close.append(fallbackIcon);
    }
    const closeLabel = document.createElement("span");
    closeLabel.className = "sr-only";
    closeLabel.textContent = "Return to timeline";
    close.append(closeLabel);
    close.addEventListener("click", () => this.closeFocus());

    const applyFocusTab = (name: "overview" | "evidence"): void => {
      const evidenceActive = name === "evidence";
      this.focusTab = name;
      focusHost.dataset.activeTab = name;
      summary.hidden = evidenceActive;
      evidence.hidden = !evidenceActive;
      overviewTab.classList.toggle("is-active", !evidenceActive);
      evidenceTab.classList.toggle("is-active", evidenceActive);
      overviewTab.setAttribute("aria-selected", String(!evidenceActive));
      evidenceTab.setAttribute("aria-selected", String(evidenceActive));
      overviewTab.tabIndex = evidenceActive ? -1 : 0;
      evidenceTab.tabIndex = evidenceActive ? 0 : -1;
    };

    const setFocusTab = (name: "overview" | "evidence"): void => {
      const apply = () => {
        applyFocusTab(name);
      };
      if (
        !this.reducedMotionQuery?.matches &&
        typeof document.startViewTransition === "function" &&
        !(document as Document & { activeViewTransition?: unknown }).activeViewTransition
      ) {
        try {
          document.startViewTransition(apply);
        } catch {
          apply();
        }
      } else {
        apply();
      }
      requestAnimationFrame(() => {
        const record = this.scene.get(occurrenceSceneKey(item.id));
        if (record?.node.detailHost === focusHost && !focusHost.hidden) {
          this.syncExpandedDetailGeometry(record, focusHost);
        }
        this.root.dispatchEvent(
          new CustomEvent("timelinefocusrender", {
            bubbles: true,
            detail: {
              id: item.id,
              presentationSurface: focusHost === this.focusView ? "sidebar" : "card",
            },
          }),
        );
      });
    };
    overviewTab.addEventListener("click", () => setFocusTab("overview"));
    evidenceTab.addEventListener("click", () => setFocusTab("evidence"));
    tabs.addEventListener("keydown", (event) => {
      const target = event.target;
      if (
        !(target instanceof HTMLButtonElement) ||
        !target.classList.contains("timeline-focus-tab")
      ) {
        return;
      }
      let next: "overview" | "evidence" | null = null;
      if (event.key === "ArrowLeft" || event.key === "Home") {
        next = "overview";
      } else if (event.key === "ArrowRight" || event.key === "End") {
        next = "evidence";
      }
      if (!next) return;
      event.preventDefault();
      setFocusTab(next);
      const nextTab = next === "evidence" ? evidenceTab : overviewTab;
      nextTab.focus({ preventScroll: true });
    });
    tabs.append(overviewTab, evidenceTab);
    contextActions.append(close);
    header.append(tabs, contextActions);
    applyFocusTab(this.focusTab);

    focusHost.replaceChildren(header, sentence, hero, summary, evidence);
    this.root.dispatchEvent(
      new CustomEvent("timelinefocusrender", {
        bubbles: true,
        detail: {
          id: item.id,
          presentationSurface: focusHost === this.focusView ? "sidebar" : "card",
        },
      }),
    );
  }

  focusAdjacent(
    delta: number,
    options: { wrap?: boolean; reference?: "focused" | "viewport" } = {},
  ): boolean {
    const referenceFocusedId = options.reference === "viewport" ? null : this.focusedId;
    const next = adjacentTimelineItem(
      this.items,
      delta,
      timelineViewportCenter(this.viewport),
      referenceFocusedId,
      options,
    );
    if (!next) return false;
    this.focusMediaIndex = 0;
    return this.focusItem(next.id);
  }

  stepFocusMedia(delta: number): boolean {
    const item = this.items.find((candidate) => candidate.id === this.focusedId);
    const media = (item?.media || []).filter((entry) => Boolean(entry?.src?.trim()));
    if (!item || media.length < 2) return false;

    const direction = delta < 0 ? -1 : 1;
    const record = this.scene.get(occurrenceSceneKey(item.id));
    const deck =
      record?.node.detailHost?.querySelector<LuumOccurrenceDeckElement>("luum-occurrence-deck");
    if (deck?.stepBy(direction)) {
      this.focusMediaIndex = deck.activeIndex;
      return true;
    }

    this.focusMediaIndex = (this.focusMediaIndex + direction + media.length) % media.length;
    return true;
  }

  focusViewport(id: string, extent?: TemporalWindow): TemporalWindow | null {
    const item = this.items.find((candidate) => candidate.id === id);
    if (!item) return null;
    // Keep compound events in one frame unless the caller supplied a specific moment.
    const range =
      extent ??
      (typeof item.end === "number" && Number.isFinite(item.end) && item.end > item.start
        ? { start: item.start, end: item.end }
        : undefined);
    const sorted = range ? [] : [...this.items].sort((a, b) => a.start - b.start);
    const index = sorted.indexOf(item);
    const neighborhood = sorted.slice(Math.max(0, index - 1), index + 2);
    const raw = range
      ? normalizedViewport(range.start, range.end)
      : normalizedViewport(
          Math.min(...neighborhood.map(({ start }) => start)),
          Math.max(
            ...neighborhood.map(({ start, end }) => (Number.isFinite(end) ? Number(end) : start)),
          ),
        );
    const span = Math.max(range ? DEFAULT_SPAN_MS : DEFAULT_SPAN_MS / 24, raw.end - raw.start);
    const center = raw.start + (raw.end - raw.start) / 2;
    return { start: center - span * 0.6, end: center + span * 0.6 };
  }

  private playbackPreview = false;

  previewPlaybackViewport(from: TemporalWindow, to: TemporalWindow, ratio: number): void {
    if (this.reducedMotionQuery?.matches || ratio <= 0) return;
    if (from.start === to.start && from.end === to.end) return;
    if (!this.playbackPreview) {
      this.beginInteraction();
      this.playbackPreview = true;
    }
    this.viewport = this.interpolateSemanticViewport(from, to, ratio);
    // Keep the visual pan in the retained scene. The next selection commits activation.
    this.scheduleRender();
  }

  finishPlaybackPreview(): void {
    if (this.playbackPreview) this.commitInteraction();
  }

  // Keep this signature stable while callers migrate: focusItem(id, options = {})
  focusItem(
    id: string,
    options: {
      moveViewport?: boolean;
      source?: "app" | "timeline";
      direction?: number;
      detail?: "auto" | "open";
      momentId?: string;
      transition?: boolean;
      extent?: TemporalWindow;
    } = {},
  ) {
    const item = this.items.find((candidate) => candidate.id === id);
    if (!item) {
      // The app may be hiding it (a long period); it can reveal the item and ask again.
      const reveal = new CustomEvent("timelinefocusmissing", {
        bubbles: true,
        cancelable: true,
        detail: { id },
      });
      this.root.dispatchEvent(reveal);
      if (!reveal.defaultPrevented) return false;
      return this.items.some((candidate) => candidate.id === id)
        ? this.focusItem(id, options)
        : false;
    }
    // Opening an event is a new single selection; it replaces anything picked one by one.
    if (this.pickedIds.size > 0 && !this.pickedIds.has(id)) this.setPicked(new Set());
    const moveViewport = options.moveViewport !== false;
    const changedOccurrence = this.focusedId !== id;
    if (changedOccurrence) {
      this.focusMediaIndex = 0;
      this.focusTab = "overview";
      this.explicitDetailOpen = options.detail === "open";
    } else if (options.detail === "open") {
      this.explicitDetailOpen = true;
    }

    const update = () => {
      this.focusedId = id;
      this.focusedMomentId = options.momentId ?? null;
      const selection = switchOccurrenceSelection(this.interactionSession, id, {
        dirtyDraftPolicy: "preserve",
      });
      this.interactionSession = setPresentation(selection.session, "focused");
      this.syncSemanticChronologySelection();
      this.root.classList.add("is-event-card-focused");
      this.root.dataset.sceneState = "focused";
      this.hideLegacyFocusView(true);

      if (moveViewport) {
        const comparison = this.guideContext?.comparison;
        const extent =
          options.extent ?? (comparison?.ids.includes(id) ? comparison.window : undefined);
        this.viewport = this.focusViewport(id, extent) ?? this.viewport;
      }

      this.root.dispatchEvent(
        new CustomEvent("timelinefocuschange", {
          bubbles: true,
          detail: {
            focused: true,
            source: options.source ?? "timeline",
            id,
            momentId: options.momentId,
            relationshipId: item.relationshipId,
            selection: this.relationshipForItem(item),
            presentationSurface: "card",
          },
        }),
      );
    };

    // Opening from nothing may animate; stepping between events must not (see runStructuralTransaction).
    this.runStructuralTransaction(update, {
      viewTransition: options.transition !== false && this.focusedId === null,
    });
    return true;
  }

  focus(itemId: string): void {
    this.focusItem(itemId);
  }

  ensureFocusPopover(): void {
    if (!this.focusedId) return;
    const item = this.items.find((candidate) => candidate.id === this.focusedId);
    this.explicitDetailOpen = false;
    this.root.dispatchEvent(
      new CustomEvent("timelineoccurrenceeditrequest", {
        bubbles: true,
        detail: { id: this.focusedId, relationshipId: item?.relationshipId },
      }),
    );
  }

  /** Picks or unpicks one event. The first pick while an event is open keeps that event picked too. */
  togglePick(id: string): void {
    if (!this.items.some((item) => item.id === id)) return;
    const next = new Set(this.pickedIds);
    if (next.size === 0 && this.focusedId && this.focusedId !== id) next.add(this.focusedId);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.setPicked(next);
  }

  setPicked(ids: ReadonlySet<string>): void {
    const next = new Set(ids);
    if (next.size === this.pickedIds.size && [...next].every((id) => this.pickedIds.has(id)))
      return;
    this.pickedIds = next;
    for (const record of this.scene.values()) this.syncRecordSelection(record);
    this.root.dispatchEvent(
      new CustomEvent("timelinepickchange", { bubbles: true, detail: { ids: [...next].sort() } }),
    );
  }

  /** Back to the overview: nothing open, nothing picked. */
  clearSelection(options: { transition?: boolean } = {}): void {
    this.setPicked(new Set());
    this.closeFocus(options);
  }

  closeFocus(options: { transition?: boolean } = {}): void {
    if (!this.focusedId) return;
    this.runStructuralTransaction(() => this.clearFocusedItem(), {
      viewTransition: options.transition,
    });
  }

  private clearFocusedItem(): void {
    const previous = this.focusedId;
    if (!previous) return;
    const record = this.scene.get(occurrenceSceneKey(previous));
    record?.node.setExpanded(false);
    this.focusedId = null;
    this.focusedMomentId = null;
    this.explicitDetailOpen = false;
    this.interactionSession = createOccurrenceInteractionSession();
    this.lastFocusPresentation = "resting";
    this.syncSemanticChronologySelection();
    this.root.classList.remove("is-event-card-focused");
    this.root.dataset.sceneState = this.items.length ? "populated" : "empty";
    delete this.root.dataset.focusPresentation;
    this.hideLegacyFocusView(true);
    this.focusView.style.removeProperty("--event-color");
    this.focusView.removeAttribute("aria-labelledby");
    delete this.focusView.dataset.layout;
    delete this.focusView.dataset.activeTab;
    this.focusTab = "overview";
    this.focusMediaIndex = 0;
    this.render();
    this.root.dispatchEvent(
      new CustomEvent("timelinefocuschange", {
        bubbles: true,
        detail: { focused: false, id: previous, presentationSurface: "card" },
      }),
    );
  }

  unfocus(): void {
    this.closeFocus();
  }

  updateReadout(): void {
    const start = new Date(this.viewport.start);
    const end = new Date(this.viewport.end);
    const key = [
      start.getUTCFullYear(),
      start.getUTCMonth(),
      start.getUTCDate(),
      end.getUTCFullYear(),
      end.getUTCMonth(),
      end.getUTCDate(),
    ].join(":");
    if (key === this.lastReadoutKey) return;

    this.lastReadoutKey = key;
    const text = `${start.toLocaleDateString(undefined, { timeZone: "UTC" })} — ${end.toLocaleDateString(undefined, { timeZone: "UTC" })}`;
    if (this.readout.textContent !== text) this.readout.textContent = text;
  }
}

export const TimelineView = Object.freeze({
  create(root: HTMLElement): TimelineViewController | null {
    if (!(root instanceof HTMLElement)) return null;
    const ensureController = Reflect.get(root, "ensureTimelineController");
    if (typeof ensureController === "function") {
      return ensureController.call(root) as TimelineViewController;
    }
    return new TimelineViewController(root);
  },
  geometry: Object.freeze({
    connectorSegment,
    connectorRouteOffset,
    visibleIntervalAnchor,
    itemOverlapsViewport,
    normalizeWheelDelta,
    timelineWheelInput,
    wheelZoomFactor,
    selectEdgeAccents,
    axisCrossFromCss,
    axisCrossFromRects,
    committedLaneLimit,
    fallbackLaneIndex,
    timelineViewportCenter,
    adjacentTimelineItem,
  }),
});
