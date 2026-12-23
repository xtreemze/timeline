/**
 * Types shared by the timeline view controller and its helpers.
 */

import type { FlatItem } from "../../src/application/event-composition.ts";
import type { PrecisionReason } from "../../src/domain/precision-audit.ts";
import type {
  TemporalLayoutCluster,
  TemporalLayoutMeasurement,
} from "../../src/layout/temporal-layout.ts";
import type {
  RelationshipRailKind,
  RelationshipRailMark,
} from "../../src/layout/temporal-relationship-rail.ts";
import type { TemporalWindow } from "../../src/projection/temporal-scene.ts";
import type { LuumEventCardElement } from "../components/timeline-event-card.ts";

export type Orientation = "horizontal" | "vertical";
export type WheelGestureMode = "pan" | "zoom";

export interface TimelineWheelInput {
  mode: WheelGestureMode;
  deltaPixels: number;
}

export interface TimelineItem {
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

export interface RailLabelCandidate {
  label: HTMLElement;
  position: number;
  inset: number;
  end: number;
  current?: boolean;
}

export interface PositionedDetailTick {
  tick: HTMLElement;
  position: number;
}

export interface SemanticTickSpec {
  unit: string;
  step: number;
  approxMs: number;
}

export interface TimelineOccurrenceIdentity {
  id: string;
  start: number;
  end: number;
}

export interface TimelineRelationshipBand extends TimelineOccurrenceIdentity {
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

export interface RelationshipBandPresentation {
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

export interface SetItemsOptions {
  focusId?: string | null;
  allCoordinates?: number[];
  relationships?: TimelineRelationshipBand[];
  /**
   * Canonical chronology identities used for shared Timeline/World activation.
   * When omitted, relationship bands remain the compatibility fallback.
   */
  occurrences?: TimelineOccurrenceIdentity[];
}

export interface SceneRecord {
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

export interface ClusterSceneRecord {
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

export interface CachedGeometryMeasurement {
  key: string;
  measurement: TemporalLayoutMeasurement;
}

export interface PointerDragState {
  pointerId: number;
  coordinate: number;
  usableLength: number;
  lastTime: number;
  viewport: TemporalWindow;
  samples: Array<{ coordinate: number; time: number }>;
}

export interface TouchPointerState {
  pointerId: number;
  x: number;
  y: number;
}

export interface PinchState {
  distance: number;
  viewport: TemporalWindow;
  anchorTime: number;
}

export interface TouchTapState {
  pointerId: number;
  startX: number;
  startY: number;
  cancelled: boolean;
  interactive: boolean;
  zoomable: boolean;
  occurrenceId?: string;
}

export interface LastTouchTap {
  occurrenceId?: string;
  time: number;
  x: number;
  y: number;
}
