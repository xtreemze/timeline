/**
 * Timeline application orchestrator
 * Main entry point coordinating all modules, UI state, and persistence
 */

import { isLongPeriod } from "../src/application/long-period.ts";
import {
  authorOccurrence,
  type OccurrenceAuthoringDependencies,
  updateOccurrence,
} from "../src/application/occurrence-authoring.ts";
import {
  type StagedProjectImport,
  stageProjectImportReview,
  verifyStagedProjectImport,
} from "../src/application/project-import-review.ts";
import { applyProjectTransaction } from "../src/application/project-transaction.ts";
import {
  type ApplicationSelection,
  createApplicationEmphasisController,
  createApplicationSelectionController,
  type EmphasisSource,
  selectionForTimelineFocus,
} from "../src/application/selection.ts";
import { standaloneOccurrencePlacement } from "../src/application/standalone-occurrence-placement.ts";
import { describeTemporalExtent } from "../src/application/temporal-notation.ts";
import {
  createViewerGraphSearch,
  type ViewerGraphHit,
} from "../src/application/viewer-graph-search.ts";
import { surfaceKeyboardTargetIsEditable } from "../src/interaction/surface-input-policy.ts";
import {
  composerKeyboardInsetPx,
  mobileKeyboardOcclusionPx,
} from "../src/layout/mobile-viewport-occlusion.ts";
import {
  guideRailContext,
  relationshipRailMark,
} from "../src/layout/temporal-relationship-rail.ts";
import {
  WORLD_DARK_PALETTE,
  WORLD_LIGHT_PALETTE,
  worldEdgeStyle,
} from "../src/layout/world-graph-style.ts";
import {
  canonicalSemanticHueColor,
  normalizeSemanticColorSource,
  semanticColorCss,
  semanticColorHex,
  semanticHue,
} from "../src/presentation/semantic-color.ts";
import { suggestSemanticIconForPlace } from "../src/presentation/semantic-icon-inference.ts";
import {
  defaultSemanticIconForEntityType,
  normalizeEntityPresentationAttributes,
  normalizeSemanticIconName,
  semanticIconLabel,
} from "../src/presentation/semantic-icons.ts";
import {
  previewPlaybackStops,
  type StoryPlaybackMap,
  storyPlaybackMap,
  storyPlaybackPosition,
  storyPlaybackStop,
} from "../src/projection/story-playback-map.ts";
import { type RouteCoordinate, storyRoutes } from "../src/projection/story-routes.ts";
import {
  guidedTimelinePlayback,
  PLAYBACK_DWELL_FRACTION,
  type PlaybackInterval,
  type PlaybackPoint,
  type PlaybackStep,
  playbackEase,
  playbackIntervals,
  playbackReferenceClock,
  playbackTransition,
  timelinePlayback,
} from "../src/projection/timeline-playback.ts";
import { projectTimelineOccurrences } from "../src/projection/timeline-projection.ts";
import {
  type ReaderView,
  readView,
  viewFragment,
  viewKey,
  viewPrefix,
} from "./reader-view-link.ts";
import "./components/occurrence-composer.ts";
import "./components/edit-request-sheet-element.ts";
import {
  addEditTarget,
  buildEditRequest,
  type EditTarget,
  editTargetFromSelection,
  editTargetsFromPicks,
  pruneEditTargets,
  removeEditTarget,
} from "../src/application/edit-request.ts";
import {
  buildAssertionDraft,
  buildIdentityHypothesisDrafts,
  buildObservationDraft,
} from "../src/application/investigative-query.ts";
import type {
  LuumOccurrenceComposerElement,
  OccurrenceCommitDetail,
  OccurrenceComposerSelectionContext,
} from "./components/occurrence-composer.ts";
import type {
  EditRequestDraft,
  ReusableEditRequestSheetElement as EditRequestSheetHost,
} from "./components/reusable/edit-request-sheet.ts";
import { createIcon } from "./event-presentation.ts";
import { TimelineEvidence } from "./evidence-store.ts";
import { TimelineGraphInference } from "./graph-inference.ts";
import { wireHostedAccount } from "./hosted-account-entry.ts";
import { TimelineInterchangeAdapter } from "./interchange-adapter.ts";
import { createLocalLlmAgent } from "./local-llm-agent.ts";
import { createMcpRelayBridge, type McpRelayConnectOptions } from "./mcp-relay.ts";
import { combineSelectedProjectFiles } from "./module-selection.ts";
import {
  type ComposerTimeReference,
  formatOccurrenceComposition,
  parseOccurrenceSentence,
} from "./occurrence-composer-model.ts";
import { proposeInvestigationAction } from "./occurrence-composer-preview.ts";
import {
  itemScopeForRelationship,
  shouldOpenComposerForSelection,
  timelineItemIdForRelationshipSelection,
} from "./occurrence-composer-selection.ts";
import { editorSnapshot } from "./persistence/editor-snapshot.ts";
import {
  canShareProjectFile,
  observeInstallAvailability,
  openNativeProjectFile,
  promptInstall,
  registerProjectLaunchConsumer,
  requestPersistentStorage,
  saveNativeProjectFile,
  setPresentationWakeLock,
  shareProjectFile,
  supportsNativeProjectOpen,
} from "./platform-capabilities.ts";
import {
  assertPortableSourceChecksum,
  createPortableProjectFile,
  PORTABLE_PROJECT_MIME,
  readPortableProjectFile,
} from "./portable-project-file.ts";
import { drainSharedProjectFiles } from "./shared-file-inbox.ts";
import { mirrorRootFlags, mirrorShownState } from "./shown-state.ts";
import { TimelineSpatial } from "./spatial.ts";
import {
  addItemToStory,
  auditStoryAuthoring,
  reconcileStoryContext,
  storyIdsForItem,
} from "./story-authoring.js";
import {
  createInvestigationWorkspace,
  type InvestigationFocusTarget,
  type InvestigationWorkspaceController,
} from "./ui/investigation-workspace.ts";
// Import ESM modules
import "./components/timeline-element.ts";
import type { FlatItem } from "../src/application/event-composition.ts";
import {
  type GuidedOverview,
  type GuideExploration,
  type GuideRecord,
  guideInputSignature,
  guideWaypointIndex,
  isWalkthroughGuideStory,
  planGuidedOverview,
} from "../src/application/guided-overview.ts";
import {
  formatResourceLink,
  parseResourceLink,
  projectKeyOf,
  type ResourceKind,
  resolveResourceLink,
} from "../src/application/resource-link.ts";
import { auditTimelinePrecision } from "../src/domain/precision-audit.ts";
import {
  inferFocusedRadialGraph,
  type StructureGraphConfig,
  storyGraphConfig,
} from "../src/layout/story-graph-layout.ts";
import { openMediaExplorer } from "./components/media-explorer.ts";
import {
  GuidedOverviewElement,
  type GuideFocusDetail,
} from "./components/reusable/guided-overview.ts";
import { occurrenceReaderModel, renderOccurrenceReader } from "./occurrence-reader.ts";
import { readingModeEnabled, setEditingEnabled } from "./reading-mode.ts";
import { createSurfaceHistory, type SurfaceHistoryController } from "./surface-history.ts";
import { TimelineTemporal } from "./temporal-standards.ts";
import { TimelineView } from "./timeline-view.ts";
import { createSettledTemporalWindowSink } from "./world/settled-temporal-window.ts";
import { selectPrimarySpatialViewFactory } from "./world/world-view-selection.ts";

// Import globals that still use globalThis (not yet converted)
const graph = globalThis.TimelineGraph;
const presentation = globalThis.TimelinePresentation;
const dateRangeFactory = globalThis.TimelineDateRangePicker;
const navigationFactory = globalThis.TimelineNavigation;
const evidenceStore = TimelineEvidence;
const graphInference = TimelineGraphInference;
const temporalGraphFactory = selectPrimarySpatialViewFactory(
  Reflect.get(globalThis, "TimelineWorldView"),
);
const presentationLayout = globalThis.TimelinePresentationLayout;
const caseReasoning = globalThis.TimelineCaseReasoning;
const migration = globalThis.TimelineMigration;
const memgraphInterchange = globalThis.TimelineMemgraphInterchange;
const webMcp = globalThis.TimelineWebMCP;

if (!graph) throw new Error("TimelineGraph must load before app.ts.");
if (!presentation) throw new Error("TimelinePresentation must load before app.ts.");
if (!dateRangeFactory) throw new Error("TimelineDateRangePicker must load before app.ts.");
if (!navigationFactory) throw new Error("TimelineNavigation must load before app.ts.");
if (!evidenceStore) throw new Error("TimelineEvidence must load before app.ts.");
if (!presentationLayout) throw new Error("TimelinePresentationLayout must load before app.ts.");
if (!caseReasoning) throw new Error("TimelineCaseReasoning must load before app.ts.");
if (!migration) throw new Error("TimelineMigration must load before app.ts.");
if (!memgraphInterchange) throw new Error("TimelineMemgraphInterchange must load before app.ts.");
if (!webMcp) throw new Error("TimelineWebMCP must load before app.ts.");

const temporal = TimelineTemporal;
const spatial = TimelineSpatial;
const interchangeAdapter = TimelineInterchangeAdapter;

// Get sample data from globalThis, or fallback to blankTimeline if not available
function getSample() {
  return globalThis.TimelineSampleCase || null;
}

type TemporalExtent = NonNullable<ReturnType<typeof TimelineTemporal.normalizeExtent>>;
type EvidenceRecord = ReturnType<typeof TimelineEvidence.normalizeRecords>[number];
type CustodyAction = ReturnType<typeof TimelineEvidence.normalizeCustodyActions>[number];

interface CategoryRecord {
  id: string;
  name: string;
  color: string;
  extensions?: Record<string, unknown>;
}

interface MediaRecord {
  src: string;
  alt?: string;
  caption?: string;
  momentId?: string;
}

interface TagRecord {
  label: string;
  icon?: string;
  hue?: number;
}

interface ItemPresentationRecord {
  variant: string;
  terminalShape: string;
  connectorStyle: string;
  connectorRouting: string;
  connectorWeight: string;
  connectorEndpoint: string;
  lane: number | null;
}

interface RelationChangeRecord {
  relationshipId: string;
  operation: string;
  predicate?: string;
  role?: string;
  properties?: Record<string, unknown>;
}

interface TimelineItemRecord {
  id: string;
  kind: "event" | "range";
  start: string;
  end: string | null;
  time: TemporalExtent;
  title: string;
  description: string;
  categoryId: string;
  categoryIds?: string[];
  media?: MediaRecord[];
  tags?: TagRecord[];
  /** Hypotheses, investigations, findings and outcomes; never facts (docs/EVENT-ASSESSMENTS.md). */
  assessments?: Record<string, unknown>[];
  presentation: ItemPresentationRecord;
  relationChanges: RelationChangeRecord[];
  evidenceIds: string[];
  extensions?: Record<string, unknown>;
  location?: Record<string, unknown>;
}

interface StoryRecord {
  id: string;
  title: string;
  description: string;
  itemIds: string[];
  placeIds: string[];
  extensions?: Record<string, unknown>;
}

interface EntityRecord {
  id: string;
  name: string;
  type?: string;
  alternateNames?: string[];
  identityResolution?: "identified" | "unresolved" | "disputed";
  identifiers?: unknown[];
  appellations?: unknown[];
  semanticMappings?: unknown[];
  sourceIds?: string[];
  attributes?: Record<string, unknown>;
}

type PlaceRecord = NonNullable<ReturnType<typeof TimelineSpatial.placeFromForm>>;

interface RelationshipRecord {
  id: string;
  subjectId: string;
  objectId: string;
  predicate: string;
  role?: string;
  occurrenceType?: string;
  subjectContext?: Record<string, unknown>;
  objectContext?: Record<string, unknown>;
  semanticMappings?: unknown[];
  placeId?: string;
  itemIds?: string[];
  initialState?: "active" | "inactive";
  time?: TemporalExtent | null;
  sourceIds?: string[];
  confidence?: number | null;
  attributes?: Record<string, unknown>;
}

interface ProjectionOccurrenceRecord {
  id: string;
  title: string;
  time: TemporalExtent;
  placeId?: string;
  participantContexts: Array<{ entityId: string }>;
  relationshipIds: string[];
  confidence: number | null;
  attributes: Record<string, unknown>;
  start: number;
  end: number;
}

interface PresentationMapController {
  refresh?(): void;
  destroy?(): void;
}

interface AutoAdvanceState {
  running: boolean;
  paused: boolean;
  intervalMs: number;
  pauseReason: string;
  progress: number;
}

interface AutoAdvanceController {
  readonly intervalMs: number;
  running: boolean;
  paused: boolean;
  state(): AutoAdvanceState;
  toggle(): void;
  resume(): void;
  pause(reason?: string): void;
  stop(): void;
  setIntervalMs(value: number): void;
}

interface NavigationControllerBundle {
  auto: AutoAdvanceController;
}

interface PresentationCommandMeta {
  source?: string;
  event?: KeyboardEvent;
}

interface TimelineState {
  version: number;
  title: string;
  categories: CategoryRecord[];
  items: TimelineItemRecord[];
  stories: StoryRecord[];
  entities: EntityRecord[];
  places: PlaceRecord[];
  relationships: RelationshipRecord[];
  evidence: EvidenceRecord[];
  custodyActions: CustodyAction[];
  reasoning: unknown;
  extensions?: Record<string, unknown>;
}

interface CategoryInputRecord {
  id?: unknown;
  name?: unknown;
  color?: unknown;
  extensions?: unknown;
  [key: string]: unknown;
}

interface TimelineItemInputRecord {
  id?: unknown;
  kind?: unknown;
  start?: unknown;
  end?: unknown;
  time?: {
    start?: { value?: unknown };
    end?: { value?: unknown };
    [key: string]: unknown;
  };
  title?: unknown;
  description?: unknown;
  categoryId?: unknown;
  categoryIds?: unknown;
  category?: unknown;
  media?: unknown;
  tags?: unknown;
  presentation?: {
    variant?: unknown;
    terminalShape?: unknown;
    connectorStyle?: unknown;
    connectorRouting?: unknown;
    connectorWeight?: unknown;
    connectorEndpoint?: unknown;
    lane?: unknown;
    [key: string]: unknown;
  };
  relationChanges?: unknown;
  evidenceIds?: unknown;
  extensions?: unknown;
  [key: string]: unknown;
}

interface LegacyEventInputRecord {
  id?: unknown;
  date?: unknown;
  title?: unknown;
  description?: unknown;
  category?: unknown;
}

interface StoryInputRecord {
  id?: unknown;
  title?: unknown;
  description?: unknown;
  itemIds?: unknown;
  placeIds?: unknown;
  extensions?: unknown;
  [key: string]: unknown;
}

interface TimelineInputRecord {
  title?: unknown;
  categories?: Array<CategoryInputRecord | CategoryRecord>;
  items?: Array<TimelineItemInputRecord | TimelineItemRecord>;
  events?: LegacyEventInputRecord[];
  stories?: Array<StoryInputRecord | StoryRecord>;
  evidence?: unknown;
  custodyActions?: unknown;
  reasoning?: unknown;
  extensions?: unknown;
  entities?: unknown[];
  places?: unknown[];
  relationships?: unknown[];
  [key: string]: unknown;
}

// Application version constant
const VERSION = 2;
const STORAGE_KEY = "timeline:v2";
const LEGACY_STORAGE_KEY = "timeline:v1";
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const DEFAULT_CATEGORIES: ReadonlyArray<CategoryRecord> = Object.freeze([
  { id: "incident", name: "Incident", color: "#b42318" },
  { id: "witness", name: "Witness / Interview", color: "#7a5af8" },
  { id: "communication", name: "Communication", color: "#2563eb" },
  { id: "evidence", name: "Evidence", color: "#027a48" },
  { id: "document", name: "Document / Record", color: "#667085" },
  { id: "decision", name: "Decision / Action", color: "#b54708" },
  { id: "transaction", name: "Transaction", color: "#0e7090" },
  { id: "observation", name: "Observation", color: "#475467" },
]);

type EvidenceExtractionDraft = NonNullable<
  ReturnType<(typeof TimelineEvidence)["normalizeExtraction"]>
>;

interface EvidenceExtractionProgress {
  phase?: string;
  page?: number;
  total?: number;
  loaded?: number;
  method?: string;
}

interface EvidenceExtractionApi {
  extract(
    blob: Blob,
    options?: {
      mimeType?: string;
      fileName?: string;
      onProgress?: (progress: EvidenceExtractionProgress) => void;
    },
  ): Promise<EvidenceExtractionDraft | null>;
}

interface ItemInferenceDraft {
  fingerprint: string;
  graphContractVersion: string;
  proposal: ReturnType<(typeof TimelineGraphInference)["reconcileProposal"]>;
}

let evidenceExtractionPromise: Promise<EvidenceExtractionApi> | null = null;

function loadEvidenceExtraction(): Promise<EvidenceExtractionApi> {
  evidenceExtractionPromise ??= import("../src/evidence-extraction-entry.js").then(
    ({ TimelineEvidenceExtraction }) => TimelineEvidenceExtraction as EvidenceExtractionApi,
  );
  return evidenceExtractionPromise;
}

function requiredElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Required Timeline UI element is missing: ${selector}`);
  return element;
}

function requiredElements<T extends Element>(selector: string): T[] {
  return [...document.querySelectorAll<T>(selector)];
}

function requiredDescendant<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Required Timeline UI descendant is missing: ${selector}`);
  return element;
}

function eventTargetElement(event: Event): HTMLElement | null {
  return event.target instanceof HTMLElement ? event.target : null;
}

function closestEventTarget<T extends HTMLElement>(event: Event, selector: string): T | null {
  return eventTargetElement(event)?.closest<T>(selector) ?? null;
}

const els = {
  title: requiredElement<HTMLInputElement>("#timeline-title"),
  itemCount: requiredElement<HTMLElement>("#item-count"),
  storyCount: requiredElement<HTMLElement>("#story-count"),
  categoryCount: requiredElement<HTMLElement>("#category-count"),
  visibleCount: requiredElement<HTMLElement>("#visible-count"),
  appShell: requiredElement<HTMLElement>("#app-shell"),
  appToolDock: requiredElement<HTMLElement>(".app-tool-dock"),
  occurrenceComposer: requiredElement<LuumOccurrenceComposerElement>("#occurrence-composer"),
  controlPanel: requiredElement<HTMLElement>("#control-panel"),
  controlPanelClose: requiredElement<HTMLButtonElement>("#control-panel-close"),
  editorToggle: requiredElement<HTMLButtonElement>("#editor-toggle"),
  occurrenceReader: requiredElement<HTMLElement>("#occurrence-reader"),
  occurrenceReaderTitle: requiredElement<HTMLElement>("#occurrence-reader-title"),
  occurrenceReaderBody: requiredElement<HTMLElement>("#occurrence-reader-body"),
  occurrenceReaderClose: requiredElement<HTMLButtonElement>("#occurrence-reader-close"),
  occurrenceReaderPrev: requiredElement<HTMLButtonElement>("#occurrence-reader-prev"),
  occurrenceReaderNext: requiredElement<HTMLButtonElement>("#occurrence-reader-next"),
  occurrenceReaderPosition: requiredElement<HTMLElement>("#occurrence-reader-position"),
  occurrenceReaderEdit: requiredElement<HTMLButtonElement>("#occurrence-reader-edit"),
  suggestChangeToggle: requiredElement<HTMLButtonElement>("#suggest-change-toggle"),
  occurrenceReaderLink: requiredElement<HTMLButtonElement>("#occurrence-reader-link"),
  occurrenceReaderSuggest: requiredElement<HTMLButtonElement>("#occurrence-reader-suggest"),
  editRequestSheet: requiredElement<EditRequestSheetHost>("#edit-request-sheet"),
  readingHint: requiredElement<HTMLElement>("#reading-hint"),
  readingHintText: requiredElement<HTMLElement>("#reading-hint-text"),
  readingHintDismiss: requiredElement<HTMLButtonElement>("#reading-hint-dismiss"),
  editingModeToggle: requiredElement<HTMLButtonElement>("#editing-mode-toggle"),
  storyStrip: requiredElement<HTMLElement>("#story-strip"),
  editorSurfaceTitle: requiredElement<HTMLElement>("#editor-surface-title"),
  panelOpeners: requiredElements<HTMLElement>("[data-open-panel]"),
  semanticIconTargets: requiredElements<HTMLElement>("[data-semantic-icon]"),
  projectMenu: requiredElement<HTMLElement>("#project-menu"),
  projectMenuTitle: requiredElement<HTMLElement>("#project-menu-title"),
  projectMenuToggle: requiredElement<HTMLButtonElement>("#project-menu-toggle"),
  importJsonTrigger: requiredElement<HTMLButtonElement>("#import-json-trigger"),
  importInterchangeTrigger: requiredElement<HTMLButtonElement>("#import-interchange-trigger"),
  installApp: requiredElement<HTMLButtonElement>("#install-app"),
  shareProject: requiredElement<HTMLButtonElement>("#share-project"),
  browserSheet: requiredElement<HTMLElement>("#timeline-browser-sheet"),
  browserToggle: requiredElement<HTMLButtonElement>("#timeline-browser-toggle"),
  viewerSearchForm: requiredElement<HTMLFormElement>("#viewer-graph-search"),
  viewerSearchQuery: requiredElement<HTMLInputElement>("#viewer-graph-query"),
  viewerSearchStatus: requiredElement<HTMLElement>("#viewer-graph-status"),
  viewerSearchResults: requiredElement<HTMLUListElement>("#viewer-graph-results"),
  viewerSearchOpenEvent: requiredElement<HTMLButtonElement>("#viewer-graph-open-event"),
  browserClose: requiredElement<HTMLButtonElement>("#timeline-browser-close"),
  browserStoryList: requiredElement<HTMLElement>("#browser-story-list"),
  browserStoryCount: requiredElement<HTMLElement>("#browser-story-count"),
  browserStructureList: requiredElement<HTMLElement>("#browser-structure-list"),
  browserStructureCount: requiredElement<HTMLElement>("#browser-structure-count"),
  projectImportReviewSheet: requiredElement<HTMLElement>("#project-import-review-sheet"),
  projectImportReviewStatus: requiredElement<HTMLElement>("#project-import-review-status"),
  projectImportReviewSummary: requiredElement<HTMLElement>("#project-import-review-summary"),
  projectImportReviewFingerprint: requiredElement<HTMLElement>(
    "#project-import-review-fingerprint",
  ),
  projectImportReviewSources: requiredElement<HTMLUListElement>("#project-import-review-sources"),
  projectImportReviewUnresolved: requiredElement<HTMLUListElement>(
    "#project-import-review-unresolved",
  ),
  projectImportReviewFindings: requiredElement<HTMLUListElement>("#project-import-review-findings"),
  projectImportReviewNotes: requiredElement<HTMLElement>("#project-import-review-notes"),
  projectImportReviewInstructions: requiredElement<HTMLUListElement>(
    "#project-import-review-instructions",
  ),
  projectImportReviewApprove: requiredElement<HTMLButtonElement>("#project-import-review-approve"),
  projectImportReviewCancel: requiredElement<HTMLButtonElement>("#project-import-review-cancel"),
  projectImportReviewClose: requiredElement<HTMLButtonElement>("#project-import-review-close"),
  focusPrev: requiredElement<HTMLButtonElement>("#timeline-focus-prev"),
  focusNext: requiredElement<HTMLButtonElement>("#timeline-focus-next"),
  relatedZoom: requiredElement<HTMLButtonElement>("#timeline-related-zoom"),
  relatedFit: requiredElement<HTMLButtonElement>("#timeline-related-fit"),
  loadSample: requiredElement<HTMLButtonElement>("#load-sample"),
  importJson: requiredElement<HTMLInputElement>("#import-json"),
  importInterchange: requiredElement<HTMLInputElement>("#import-interchange"),
  exportJson: requiredElement<HTMLButtonElement>("#export-json"),
  exportInterchange: requiredElement<HTMLButtonElement>("#export-interchange"),
  exportMarkdown: requiredElement<HTMLButtonElement>("#export-markdown"),
  clear: requiredElement<HTMLButtonElement>("#clear-timeline"),
  tabs: requiredElements<HTMLElement>(".tab"),
  panels: requiredElements<HTMLElement>(".editor-section"),

  itemForm: requiredElement<HTMLFormElement>("#item-form"),
  itemId: requiredElement<HTMLInputElement>("#item-id"),
  itemKind: requiredElement<HTMLSelectElement>("#item-kind"),
  itemCategory: requiredElement<HTMLSelectElement>("#item-category"),
  itemCategoryHue: requiredElement<HTMLInputElement>("#item-category-hue"),
  itemCategoryHueNumber: requiredElement<HTMLInputElement>("#item-category-hue-number"),
  itemCategoryHueOutput: requiredElement<HTMLOutputElement>("#item-category-hue-output"),
  itemSecondaryCategoryHues: requiredElement<HTMLElement>("#item-secondary-category-hues"),
  itemStoryContext: requiredElement<HTMLSelectElement>("#item-story-context"),
  itemLayoutVariant: requiredElement<HTMLSelectElement>("#item-layout-variant"),
  itemTerminalShape: requiredElement<HTMLSelectElement>("#item-terminal-shape"),
  itemConnectorStyle: requiredElement<HTMLSelectElement>("#item-connector-style"),
  itemConnectorRouting: requiredElement<HTMLSelectElement>("#item-connector-routing"),
  itemConnectorWeight: requiredElement<HTMLSelectElement>("#item-connector-weight"),
  itemConnectorEndpoint: requiredElement<HTMLSelectElement>("#item-connector-endpoint"),
  itemLane: requiredElement<HTMLInputElement>("#item-lane"),
  itemDateRange: requiredElement<HTMLInputElement>("#item-date-range"),
  itemCalendarPopover: requiredElement<HTMLElement>("#item-calendar-popover"),
  itemCalendarGrid: requiredElement<HTMLElement>("#item-calendar-grid"),
  itemCalendarMonth: requiredElement<HTMLElement>("#item-calendar-month"),
  itemCalendarYear: requiredElement<HTMLInputElement>("#item-calendar-year"),
  itemCalendarPrev: requiredElement<HTMLButtonElement>("#item-calendar-prev"),
  itemCalendarNext: requiredElement<HTMLButtonElement>("#item-calendar-next"),
  itemCalendarClear: requiredElement<HTMLButtonElement>("#item-calendar-clear"),
  itemStartDate: requiredElement<HTMLInputElement>("#item-start-date"),
  itemStartTime: requiredElement<HTMLInputElement>("#item-start-time"),
  itemStartPrecision: requiredElement<HTMLSelectElement>("#item-start-precision"),
  itemStartCertainty: requiredElement<HTMLSelectElement>("#item-start-certainty"),
  itemStartZone: requiredElement<HTMLInputElement>("#item-start-zone"),
  itemStartTimeField: requiredElement<HTMLLabelElement>("#item-start-time-field"),
  itemStartZoneField: requiredElement<HTMLLabelElement>("#item-start-zone-field"),
  itemEndDate: requiredElement<HTMLInputElement>("#item-end-date"),
  itemEndTime: requiredElement<HTMLInputElement>("#item-end-time"),
  itemEndPrecision: requiredElement<HTMLSelectElement>("#item-end-precision"),
  itemEndCertainty: requiredElement<HTMLSelectElement>("#item-end-certainty"),
  itemEndZone: requiredElement<HTMLInputElement>("#item-end-zone"),
  itemEndTimeField: requiredElement<HTMLLabelElement>("#item-end-time-field"),
  itemEndZoneField: requiredElement<HTMLLabelElement>("#item-end-zone-field"),
  timeZoneOptions: requiredElement<HTMLDataListElement>("#time-zone-options"),
  endField: requiredElement<HTMLElement>("#end-field"),
  itemTitle: requiredElement<HTMLInputElement>("#item-title"),
  itemDescription: requiredElement<HTMLTextAreaElement>("#item-description"),
  itemMediaDetails: requiredElement<HTMLDetailsElement>("#item-media-details"),
  itemMediaRows: requiredElements<HTMLElement>("[data-media-slot]"),
  itemMediaAdd: requiredElement<HTMLButtonElement>("#item-media-add"),
  itemTagsDetails: requiredElement<HTMLDetailsElement>("#item-tags-details"),
  itemTagRows: requiredElements<HTMLElement>("[data-tag-slot]"),
  itemRelationChangesDetails: requiredElement<HTMLDetailsElement>("#item-relation-changes-details"),
  itemRelationChangeRows: requiredElements<HTMLElement>("[data-relation-change-slot]"),
  itemEvidenceDetails: requiredElement<HTMLDetailsElement>("#item-evidence-details"),
  itemEvidenceRows: requiredElements<HTMLElement>("[data-evidence-slot]"),
  itemInferenceDetails: requiredElement<HTMLDetailsElement>("#item-inference-details"),
  itemInferenceRun: requiredElement<HTMLButtonElement>("#item-inference-run"),
  itemInferenceClear: requiredElement<HTMLButtonElement>("#item-inference-clear"),
  itemInferenceStatus: requiredElement<HTMLParagraphElement>("#item-inference-status"),
  itemInferenceResults: requiredElement<HTMLElement>("#item-inference-results"),
  itemLocationDetails: requiredElement<HTMLDetailsElement>("#item-location-details"),
  itemLocationName: requiredElement<HTMLInputElement>("#item-location-name"),
  itemLocationIdentifier: requiredElement<HTMLInputElement>("#item-location-identifier"),
  itemLocationAddress: requiredElement<HTMLInputElement>("#item-location-address"),
  itemLocationLatitude: requiredElement<HTMLInputElement>("#item-location-latitude"),
  itemLocationLongitude: requiredElement<HTMLInputElement>("#item-location-longitude"),
  itemLocationSource: requiredElement<HTMLInputElement>("#item-location-source"),
  itemLocationAccuracy: requiredElement<HTMLInputElement>("#item-location-accuracy"),
  itemGeolocation: requiredElement<HTMLElement>("#item-geolocation"),
  itemLocationClear: requiredElement<HTMLButtonElement>("#item-location-clear"),
  itemLocationMap: requiredElement<HTMLElement>("#item-location-map"),
  itemFormError: requiredElement<HTMLParagraphElement>("#item-form-error"),
  saveItem: requiredElement<HTMLButtonElement>("#save-item"),
  cancelItemEdit: requiredElement<HTMLButtonElement>("#cancel-item-edit"),
  deleteItemEdit: requiredElement<HTMLButtonElement>("#delete-item-edit"),

  storyForm: requiredElement<HTMLFormElement>("#story-form"),
  storyId: requiredElement<HTMLInputElement>("#story-id"),
  storyTitle: requiredElement<HTMLInputElement>("#story-title"),
  storyDescription: requiredElement<HTMLTextAreaElement>("#story-description"),
  storyPicker: requiredElement<HTMLElement>("#story-picker"),
  storyPickerCount: requiredElement<HTMLElement>("#story-picker-count"),
  storySequence: requiredElement<HTMLOListElement>("#story-sequence"),
  storySequenceCount: requiredElement<HTMLElement>("#story-sequence-count"),
  storyPlacePicker: requiredElement<HTMLElement>("#story-place-picker"),
  storyPlacePickerCount: requiredElement<HTMLElement>("#story-place-picker-count"),
  storyFormError: requiredElement<HTMLParagraphElement>("#story-form-error"),
  saveStory: requiredElement<HTMLButtonElement>("#save-story"),
  cancelStoryEdit: requiredElement<HTMLButtonElement>("#cancel-story-edit"),
  storyList: requiredElement<HTMLElement>("#story-list"),
  savedStoryCount: requiredElement<HTMLElement>("#saved-story-count"),

  categoryForm: requiredElement<HTMLFormElement>("#category-form"),
  categoryId: requiredElement<HTMLInputElement>("#category-id"),
  categoryName: requiredElement<HTMLInputElement>("#category-name"),
  categoryHue: requiredElement<HTMLInputElement>("#category-hue"),
  categoryHueNumber: requiredElement<HTMLInputElement>("#category-hue-number"),
  categoryHueOutput: requiredElement<HTMLOutputElement>("#category-hue-output"),
  categoryFormError: requiredElement<HTMLParagraphElement>("#category-form-error"),
  saveCategory: requiredElement<HTMLButtonElement>("#save-category"),
  cancelCategoryEdit: requiredElement<HTMLButtonElement>("#cancel-category-edit"),
  categoryList: requiredElement<HTMLElement>("#category-list"),

  graphNodeForm: requiredElement<HTMLFormElement>("#graph-node-form"),
  graphNodeId: requiredElement<HTMLInputElement>("#graph-node-id"),
  graphNodeName: requiredElement<HTMLInputElement>("#graph-node-name"),
  graphNodeType: requiredElement<HTMLInputElement>("#graph-node-type"),
  graphNodeIcon: requiredElement<HTMLInputElement>("#graph-node-icon"),
  graphNodeIconPreview: requiredElement<HTMLElement>("#graph-node-icon-preview"),
  graphNodeIconStatus: requiredElement<HTMLElement>("#graph-node-icon-status"),
  semanticIconSuggestions: requiredElement<HTMLDataListElement>("#semantic-icon-suggestions"),
  graphNodeAlternateNames: requiredElement<HTMLTextAreaElement>("#graph-node-alternate-names"),
  graphNodeIdentifiers: requiredElement<HTMLTextAreaElement>("#graph-node-identifiers"),
  graphNodeSourceIds: requiredElement<HTMLTextAreaElement>("#graph-node-source-ids"),
  graphNodeProperties: requiredElement<HTMLTextAreaElement>("#graph-node-properties"),
  graphNodeError: requiredElement<HTMLParagraphElement>("#graph-node-error"),
  saveGraphNode: requiredElement<HTMLButtonElement>("#save-graph-node"),
  cancelGraphNodeEdit: requiredElement<HTMLButtonElement>("#cancel-graph-node-edit"),
  graphNodeList: requiredElement<HTMLElement>("#graph-node-list"),
  graphNodeCount: requiredElement<HTMLElement>("#graph-node-count"),
  graphPlaceForm: requiredElement<HTMLFormElement>("#graph-place-form"),
  graphPlaceId: requiredElement<HTMLInputElement>("#graph-place-id"),
  graphPlaceName: requiredElement<HTMLInputElement>("#graph-place-name"),
  graphPlaceIdentifier: requiredElement<HTMLInputElement>("#graph-place-identifier"),
  graphPlaceAddress: requiredElement<HTMLInputElement>("#graph-place-address"),
  graphPlaceLatitude: requiredElement<HTMLInputElement>("#graph-place-latitude"),
  graphPlaceLongitude: requiredElement<HTMLInputElement>("#graph-place-longitude"),
  graphPlaceRadius: requiredElement<HTMLInputElement>("#graph-place-radius"),
  graphPlaceIcon: requiredElement<HTMLInputElement>("#graph-place-icon"),
  graphPlaceMarkerShape: requiredElement<HTMLSelectElement>("#graph-place-marker-shape"),
  graphPlaceMarkerColor: requiredElement<HTMLInputElement>("#graph-place-marker-color"),
  graphPlaceMarkerFillColor: requiredElement<HTMLInputElement>("#graph-place-marker-fill-color"),
  graphPlaceMarkerOpacity: requiredElement<HTMLInputElement>("#graph-place-marker-opacity"),
  graphPlaceMarkerSize: requiredElement<HTMLInputElement>("#graph-place-marker-size"),
  graphPlaceMarkerWeight: requiredElement<HTMLInputElement>("#graph-place-marker-weight"),
  graphPlacePathStroke: requiredElement<HTMLSelectElement>("#graph-place-path-stroke"),
  graphPlacePathColor: requiredElement<HTMLInputElement>("#graph-place-path-color"),
  graphPlacePathWeight: requiredElement<HTMLInputElement>("#graph-place-path-weight"),
  graphPlacePathOpacity: requiredElement<HTMLInputElement>("#graph-place-path-opacity"),
  graphPlacePathDashArray: requiredElement<HTMLInputElement>("#graph-place-path-dash-array"),
  graphPlacePathDashOffset: requiredElement<HTMLInputElement>("#graph-place-path-dash-offset"),
  graphPlacePathLineCap: requiredElement<HTMLSelectElement>("#graph-place-path-line-cap"),
  graphPlacePathLineJoin: requiredElement<HTMLSelectElement>("#graph-place-path-line-join"),
  graphPlaceAreaFill: requiredElement<HTMLSelectElement>("#graph-place-area-fill"),
  graphPlaceAreaFillColor: requiredElement<HTMLInputElement>("#graph-place-area-fill-color"),
  graphPlaceAreaFillOpacity: requiredElement<HTMLInputElement>("#graph-place-area-fill-opacity"),
  graphPlaceAreaFillRule: requiredElement<HTMLSelectElement>("#graph-place-area-fill-rule"),
  graphPlaceArea: requiredElement<HTMLTextAreaElement>("#graph-place-area"),
  graphPlaceError: requiredElement<HTMLParagraphElement>("#graph-place-error"),
  saveGraphPlace: requiredElement<HTMLButtonElement>("#save-graph-place"),
  cancelGraphPlaceEdit: requiredElement<HTMLButtonElement>("#cancel-graph-place-edit"),
  graphPlaceList: requiredElement<HTMLElement>("#graph-place-list"),
  graphPlaceCount: requiredElement<HTMLElement>("#graph-place-count"),
  graphEdgeForm: requiredElement<HTMLFormElement>("#graph-edge-form"),
  graphEdgeId: requiredElement<HTMLInputElement>("#graph-edge-id"),
  graphEdgeSubject: requiredElement<HTMLSelectElement>("#graph-edge-subject"),
  graphEdgePredicate: requiredElement<HTMLInputElement>("#graph-edge-predicate"),
  graphEdgeObject: requiredElement<HTMLSelectElement>("#graph-edge-object"),
  graphEdgePlace: requiredElement<HTMLSelectElement>("#graph-edge-place"),
  graphEdgeItemIds: requiredElement<HTMLSelectElement>("#graph-edge-item-ids"),
  graphEdgeRole: requiredElement<HTMLInputElement>("#graph-edge-role"),
  graphEdgeInitialState: requiredElement<HTMLSelectElement>("#graph-edge-initial-state"),
  graphEdgeSourceIds: requiredElement<HTMLTextAreaElement>("#graph-edge-source-ids"),
  graphEdgeConfidence: requiredElement<HTMLInputElement>("#graph-edge-confidence"),
  graphEdgeProperties: requiredElement<HTMLTextAreaElement>("#graph-edge-properties"),
  graphEdgeTimeKind: requiredElement<HTMLSelectElement>("#graph-edge-time-kind"),
  graphEdgeDateField: requiredElement<HTMLLabelElement>("#graph-edge-date-field"),
  graphEdgeDateRange: requiredElement<HTMLInputElement>("#graph-edge-date-range"),
  graphEdgeCalendarPopover: requiredElement<HTMLElement>("#graph-edge-calendar-popover"),
  graphEdgeCalendarGrid: requiredElement<HTMLElement>("#graph-edge-calendar-grid"),
  graphEdgeCalendarMonth: requiredElement<HTMLElement>("#graph-edge-calendar-month"),
  graphEdgeCalendarYear: requiredElement<HTMLInputElement>("#graph-edge-calendar-year"),
  graphEdgeCalendarPrev: requiredElement<HTMLButtonElement>("#graph-edge-calendar-prev"),
  graphEdgeCalendarNext: requiredElement<HTMLButtonElement>("#graph-edge-calendar-next"),
  graphEdgeCalendarClear: requiredElement<HTMLButtonElement>("#graph-edge-calendar-clear"),
  graphEdgeStartDate: requiredElement<HTMLInputElement>("#graph-edge-start-date"),
  graphEdgeEndDate: requiredElement<HTMLInputElement>("#graph-edge-end-date"),
  graphEdgeError: requiredElement<HTMLParagraphElement>("#graph-edge-error"),
  saveGraphEdge: requiredElement<HTMLButtonElement>("#save-graph-edge"),
  cancelGraphEdgeEdit: requiredElement<HTMLButtonElement>("#cancel-graph-edge-edit"),
  graphEdgeList: requiredElement<HTMLElement>("#graph-edge-list"),
  graphEdgeCount: requiredElement<HTMLElement>("#graph-edge-count"),
  graphViewRoot: requiredElement<HTMLElement>("#temporal-graph-view"),
  graphLens: requiredElement<HTMLElement>("#graph-lens"),
  storyChart: requiredElement<HTMLElement>("#story-chart"),
  storyChartHub: requiredElement<HTMLElement>("#story-chart-hub"),
  worldControls: requiredElement<HTMLFieldSetElement>("[data-world-controls-slot]"),
  structureControls: requiredElement<HTMLElement>("#structure-view-controls"),
  contextProjectionToggle: requiredElement<HTMLButtonElement>("#context-projection-toggle"),
  presentationStage: requiredElement<HTMLElement>("#presentation-stage"),
  presentationFullscreenToggle: requiredElement<HTMLButtonElement>(
    "#presentation-fullscreen-toggle",
  ),
  presentationMapPanel: requiredElement<HTMLElement>("#presentation-map-panel"),
  presentationMap: requiredElement<HTMLElement>("#presentation-map"),
  presentationMapLabel: requiredElement<HTMLElement>("#presentation-map-label"),

  search: requiredElement<HTMLInputElement>("#timeline-search"),
  categoryFilter: requiredElement<HTMLSelectElement>("#category-filter"),
  tagFilter: requiredElement<HTMLSelectElement>("#tag-filter"),
  clearFilters: requiredElement<HTMLButtonElement>("#clear-filters"),
  togglePeriods: requiredElement<HTMLButtonElement>("#toggle-periods"),
  timelineViewRoot: requiredElement<HTMLElement>("#timeline-view"),
  autoToggle: requiredElement<HTMLButtonElement>("#timeline-auto-toggle"),
  autoSeconds: requiredElement<HTMLInputElement>("#timeline-auto-seconds"),
  autoStatus: requiredElement<HTMLElement>("#timeline-auto-status"),
  playbackProgress: requiredElement<HTMLElement>("#timeline-playback-progress"),
  playbackStep: requiredElement<HTMLElement>("#timeline-playback-step"),
  playbackClock: requiredElement<HTMLElement>("#timeline-playback-clock"),
  playbackSourceClock: requiredElement<HTMLElement>("#timeline-playback-source-clock"),
  playbackMapStatus: requiredElement<HTMLElement>("#timeline-playback-map"),
  playbackInterval: requiredElement<HTMLElement>("#timeline-playback-interval"),
  journeyRoutes: requiredElement<HTMLDetailsElement>("#journey-routes"),
  journeyRouteList: requiredElement<HTMLElement>("#journey-route-list"),
  journeyRouteFit: requiredElement<HTMLButtonElement>("#journey-route-fit"),
  storyFocus: requiredElement<HTMLElement>("#story-focus"),
  storyFocusTitle: requiredElement<HTMLElement>("#story-focus-title"),
  storyFocusDescription: requiredElement<HTMLElement>("#story-focus-description"),
  storyFocusPosition: requiredElement<HTMLElement>("#story-focus-position"),
  storyPrev: requiredElement<HTMLButtonElement>("#story-prev"),
  storyNext: requiredElement<HTMLButtonElement>("#story-next"),
  storyExit: requiredElement<HTMLButtonElement>("#story-exit"),
  empty: requiredElement<HTMLElement>("#empty-state"),
  filteredEmpty: requiredElement<HTMLElement>("#filtered-empty-state"),
  list: requiredElement<HTMLElement>("#timeline-list"),
  status: requiredElement<HTMLElement>("#status"),
};

function populateSemanticIconSuggestions() {
  els.semanticIconSuggestions.replaceChildren(
    ...presentation.AUTHORING_ICON_NAMES.map((icon) => {
      const option = document.createElement("option");
      option.value = icon;
      option.label = semanticIconLabel(icon);
      return option;
    }),
  );
}
populateSemanticIconSuggestions();
// Panels the stylesheet tests inside :has() carry data-shown (see site/shown-state.ts).
mirrorShownState(document);
mirrorRootFlags(document);

const privateReader = location.pathname === "/hosted/interactive/lum/";
let hostedPort: MessagePort | undefined;
let hostedDigest = "";
const snapshot = editorSnapshot<TimelineState>(() => localStorage, STORAGE_KEY, LEGACY_STORAGE_KEY);
let state = await loadState();
let viewerGraphSearch: ReturnType<typeof createViewerGraphSearch> | undefined;
let pendingProjectImportReview: StagedProjectImport<TimelineState> | null = null;
let storyDraftIds: string[] = [];
let storyDraftPlaceIds: string[] = [];
const evidenceExtractionDrafts = new Map<string, EvidenceExtractionDraft>();
let itemInferenceDraft: ItemInferenceDraft | null = null;
let inferenceAbortController: AbortController | null = null;
let statusTimer = 0;
if (snapshot.warning) showStatus(snapshot.warning);
let persistentStorageRequested = false;
let slideshowPlaying = false;
let navigationController: NavigationControllerBundle | null = null;
let playback: {
  readonly steps: PlaybackStep[];
  readonly intervals: PlaybackInterval[];
  readonly scope: string;
  readonly items: TimelineItemRecord[];
  readonly map: StoryPlaybackMap;
  readonly stops: readonly (RouteCoordinate | undefined)[];
  initialMapZoom?: number;
  index: number;
  viewportTransition?: { from: { start: number; end: number }; to: { start: number; end: number } };
} | null = null;
let playbackFrame = 0;
const playbackReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let storyRouteContext: { story: StoryRecord | null; places: typeof state.places } | null = null;
const ui = {
  activePanel: "items",
  search: "",
  categoryFilter: "all",
  tagFilter: "all",
  showPeriods: false,
  activeStoryId: null as string | null,
  structureIds: new Set<string>(),
  storyCursor: 0,
  mode: "view",
  editorOpen: false,
  browserOpen: false,
  resumeComposerAfterBrowse: false,
  investigationOpen: false,
  importReviewOpen: false,
  collapsedCategoryIds: new Set(state.categories.map((category) => category.id)),
};
let investigationWorkspace: InvestigationWorkspaceController | null = null;

function decorateSemanticControls() {
  for (const element of els.semanticIconTargets) {
    if (element.querySelector(":scope > .semantic-icon")) continue;
    const iconName = element.dataset.semanticIcon || "note";
    element.prepend(createIcon(iconName, { size: 22 }));
  }
}

function setSemanticControlIcon(element, iconName, label) {
  if (!element) return;
  const icon = createIcon(iconName, { size: 22 });
  const currentIcon = element.querySelector(":scope > .semantic-icon");
  if (currentIcon) currentIcon.replaceWith(icon);
  else element.prepend(icon);
  element.dataset.semanticIcon = iconName;
  element.setAttribute("aria-label", label);
  element.title = label;
  const accessibleLabel = element.querySelector(":scope > .sr-only");
  if (accessibleLabel) accessibleLabel.textContent = label;
}

decorateSemanticControls();

const timelineView = TimelineView.create(els.timelineViewRoot);
if (!timelineView) throw new Error("TimelineView could not initialize the timeline root.");
let temporalGraphView: ReturnType<typeof temporalGraphFactory.create> | null = null;
try {
  temporalGraphView = temporalGraphFactory.create(els.graphViewRoot);
} catch (error) {
  console.error("Failed to initialize the world view:", error);
}
// Structure chart: a deck.gl Cartesian surface shares the world graph presentation.
type StoryChartView = {
  setStoryGraph(config: StructureGraphConfig): void;
  setModel(model: unknown): void;
  setWindow(viewport: unknown): void;
  refreshLayout(): void;
  resetView(): void;
  zoomIn(): void;
  zoomOut(): void;
  setSelection(selection: ApplicationSelection | null): void;
  setEmphasis(selection: ApplicationSelection | null): void;
  destroy(): void;
};
let storyChartView: StoryChartView | null = null;
let storyChartLoading = false;
let storyChartId: string | null = null;
let storyChartModel: unknown = null;
let storyChartViewport: unknown = null;
let contextualMapOverride: string | null = null;
let contextualChartKey: string | null = null;
let pendingContextFit = false;

/** Contextual projection is view state: do not select a structure story or
 * change the guide's membership, timeline scope, or canonical selection. */
function contextualStoryGraph() {
  if (ui.mode === "edit") return null;
  const story = getStory(ui.activeStoryId);
  const stop = currentWalkthroughStop();
  if (
    stop?.routeStoryId ||
    stop?.fitComparison ||
    (story && storyRoutes(state.places, story.placeIds ?? []).length)
  )
    return null;
  const focusedId = timelineView?.focusedItemId?.() ?? null;
  const occurrenceIds = focusedId
    ? stop?.compareIds.includes(focusedId)
      ? stop.compareIds
      : [focusedId]
    : (story?.itemIds ?? []);
  if (!occurrenceIds.length) return null;
  const scope = new Set(occurrenceIds.map(String));
  const placeIds = canonicalProjectionOccurrences().flatMap((occurrence) =>
    scope.has(String(occurrence.id)) && occurrence.placeId ? [String(occurrence.placeId)] : [],
  );
  const graph = inferFocusedRadialGraph({
    occurrenceIds,
    relationships: state.relationships,
    placeIds,
    geographicPriority: storyRoutes(state.places, placeIds).length > 0,
  });
  return graph ? { graph, key: JSON.stringify(["context", [...scope].sort(), graph]) } : null;
}

function storyChartPresentation() {
  const structures = selectedStructures();
  const explicit: StructureGraphConfig | undefined =
    structures.length > 1
      ? { layout: "comparison", graphs: structures.map(({ graph }) => graph) }
      : structures[0]?.graph;
  const context = explicit ? null : contextualStoryGraph();
  if (context?.key !== contextualChartKey) {
    contextualChartKey = context?.key ?? null;
    contextualMapOverride = null;
  }
  const contextual = context && contextualMapOverride !== context.key ? context : null;
  return {
    config: explicit ?? contextual?.graph,
    chartId: explicit
      ? JSON.stringify(structures.map(({ story }) => story.id))
      : (contextual?.key ?? null),
    context,
  };
}

function syncStoryChart(): void {
  const { config, chartId, context } = storyChartPresentation();
  els.contextProjectionToggle.hidden = !context;
  const mapOverride = Boolean(context && !config);
  setSemanticControlIcon(
    els.contextProjectionToggle,
    mapOverride ? "relation" : "place",
    mapOverride ? "Show structure view" : "Show map view",
  );
  if (!config) pendingContextFit = false;
  // Keep the live surface and manual offsets while changing the comparison.
  if (storyChartView && !config) {
    applicationEmphasis.reset();
    storyChartView.destroy();
    storyChartView = null;
    storyChartId = null;
  }
  els.storyChart.hidden = !config;
  els.storyChart.toggleAttribute("data-contextual", Boolean(config && context));
  const hub = context?.graph.layout === "radial" ? context.graph : null;
  const hubName = hub && state.entities.find((entity) => String(entity.id) === hub.centerId)?.name;
  els.storyChartHub.textContent = hubName || "";
  els.storyChartHub.hidden = !config || !hubName || !hub || hub.entityIds.length <= 8;
  els.graphViewRoot.inert = Boolean(config);
  els.worldControls.hidden = Boolean(config);
  els.structureControls.hidden = !config;
  if (!config) return;
  if (!storyChartView) {
    if (storyChartLoading) return;
    storyChartLoading = true;
    void Promise.all([
      import("./temporal-graph-view.ts"),
      import("./world/deck-structure-surface.ts"),
      import("./world/deck-world-runtime.ts"),
      import("./world/deck-world-bindings.ts"),
    ])
      .then(
        ([
          { TemporalGraphView },
          { createDeckStructureSurfaceFactory },
          { createDeckWorldRuntime },
          { realDeckWorldBindings },
        ]) => {
          // The user may have closed or switched the chart while the chunk loaded.
          if (!storyChartPresentation().config) return;
          storyChartView = TemporalGraphView.create(
            els.storyChart,
            createDeckStructureSurfaceFactory(createDeckWorldRuntime(realDeckWorldBindings)),
          ) as StoryChartView | null;
          syncStoryChart();
        },
      )
      .catch((error) => {
        console.error("Failed to initialize the story chart:", error);
        // Keep a geographic presentation available if the optional chart fails.
        const { context: failedContext } = storyChartPresentation();
        if (failedContext) {
          contextualMapOverride = failedContext.key;
          syncStoryChart();
        }
      })
      .finally(() => {
        storyChartLoading = false;
      });
    return;
  }
  storyChartView.setStoryGraph(config);
  if (storyChartModel) storyChartView.setModel(storyChartModel);
  storyChartView.setWindow(storyChartViewport);
  storyChartView.setSelection(applicationSelection.current);
  storyChartView.setEmphasis(applicationEmphasis.current?.selection ?? null);
  storyChartView.refreshLayout();
  if (storyChartId !== chartId) {
    storyChartId = chartId;
    storyChartView.resetView();
    pendingContextFit = Boolean(context);
  }
}

els.contextProjectionToggle.addEventListener("click", () => {
  if (!contextualChartKey) return;
  contextualMapOverride = contextualMapOverride === contextualChartKey ? null : contextualChartKey;
  syncStoryChart();
  syncTimelineContextControls();
  schedulePresentationGeometryRefresh({ recenterGraph: true });
});

let surfaceHistory: SurfaceHistoryController | null = null;
// Projects open for reading; editing tools appear once the reader asks.
let readingMode = readingModeEnabled(safeLocalStorage());
const applicationSelection = createApplicationSelectionController();
const applicationEmphasis = createApplicationEmphasisController();
applicationEmphasis.subscribe((value) => {
  const selection = value?.selection ?? null;
  timelineView.setEmphasis(selection);
  temporalGraphView?.setEmphasis?.(selection);
  storyChartView?.setEmphasis(selection);
});
function bindWorldEmphasis(root: HTMLElement, source: "world" | "structure"): void {
  root.addEventListener("worldemphasischange", (event) => {
    event.preventDefault();
    const { selection, input } = (
      event as CustomEvent<{
        selection: ApplicationSelection | null;
        input?: "pointer" | "focus";
      }>
    ).detail;
    const owner = source === "world" && input === "focus" ? "world-focus" : source;
    if (selection) applicationEmphasis.preview(selection, owner);
    else applicationEmphasis.clear(owner);
  });
  for (const type of ["pointerleave", "pointercancel", "lostpointercapture", "pointerdown"]) {
    root.addEventListener(type, () => applicationEmphasis.clear(source));
  }
}
bindWorldEmphasis(els.graphViewRoot, "world");
bindWorldEmphasis(els.storyChart, "structure");
els.timelineViewRoot.addEventListener("timelineemphasischange", (event) => {
  const { selection, source, active } = (
    event as CustomEvent<{
      selection: ApplicationSelection | null;
      source: EmphasisSource;
      active: boolean;
    }>
  ).detail;
  if (active && selection) applicationEmphasis.preview(selection, source);
  else applicationEmphasis.clear(source, selection ?? undefined);
});
els.timelineViewRoot.addEventListener("timelinerelationshipselect", (event) => {
  const { selection } = (event as CustomEvent<{ selection: ApplicationSelection }>).detail;
  if (readingMode && selection.itemId && currentWalkthroughStop()) {
    focusGuideRecord({ eventId: selection.itemId });
  }
  applicationSelection.select(selection, "timeline");
});
els.timelineViewRoot.addEventListener("pointercancel", () =>
  applicationEmphasis.clear("timeline-pointer"),
);
els.timelineViewRoot.addEventListener("lostpointercapture", () =>
  applicationEmphasis.clear("timeline-pointer"),
);
applicationSelection.subscribe((change) => {
  const { selection } = change;
  temporalGraphView?.setSelection?.(selection);
  storyChartView?.setSelection(selection);
  timelineView?.setSelection(selection);
  syncOccurrenceComposerSelection(selection);
  if (!readingMode && shouldOpenComposerForSelection(change)) {
    requestAnimationFrame(() => {
      if (applicationSelection.current === selection) setOccurrenceComposerOpen(true);
    });
  }
});
const dateRangePicker = dateRangeFactory.create({
  input: els.itemDateRange,
  popover: els.itemCalendarPopover,
  grid: els.itemCalendarGrid,
  heading: els.itemCalendarMonth,
  yearInput: els.itemCalendarYear,
  previousButton: els.itemCalendarPrev,
  nextButton: els.itemCalendarNext,
  clearButton: els.itemCalendarClear,
  startInput: els.itemStartDate,
  endInput: els.itemEndDate,
  mode: "event",
});
const graphEdgeDatePicker = dateRangeFactory.create({
  input: els.graphEdgeDateRange,
  popover: els.graphEdgeCalendarPopover,
  grid: els.graphEdgeCalendarGrid,
  heading: els.graphEdgeCalendarMonth,
  yearInput: els.graphEdgeCalendarYear,
  previousButton: els.graphEdgeCalendarPrev,
  nextButton: els.graphEdgeCalendarNext,
  clearButton: els.graphEdgeCalendarClear,
  startInput: els.graphEdgeStartDate,
  endInput: els.graphEdgeEndDate,
  mode: "range",
});
let presentationResizeObserver: ResizeObserver | null = null;
let presentationResizeFrame = 0;
let timelineOrientationBeforeFullscreen: "horizontal" | "vertical" | null = null;
let presentationMap: PresentationMapController | null = null;
let presentationMapKey = "";
let focusedGraphContextAvailable = false;

const presentationMapAnchor = document.createComment("timeline-map-home");
els.presentationMap.after(presentationMapAnchor);

const appToolDockAnchor = document.createComment("timeline-tool-dock-home");
els.appToolDock.after(appToolDockAnchor);

function mountFullscreenToolDock() {
  if (!els.appToolDock || !els.presentationStage) return;
  if (els.appToolDock.parentNode !== els.presentationStage) {
    els.presentationStage.append(els.appToolDock);
  }
}

function restoreToolDock() {
  if (!els.appToolDock || !appToolDockAnchor?.parentNode) return;
  if (els.appToolDock.parentNode !== appToolDockAnchor.parentNode) {
    appToolDockAnchor.parentNode.insertBefore(els.appToolDock, appToolDockAnchor);
  }
}

function restoreMapSurface() {
  if (!els.presentationMap || !presentationMapAnchor?.parentNode) return;
  if (els.presentationMap.parentNode !== presentationMapAnchor.parentNode) {
    presentationMapAnchor.parentNode.insertBefore(els.presentationMap, presentationMapAnchor);
  }
}

function mountMapBackdrop() {
  const slot = els.timelineViewRoot?.querySelector("[data-focus-map-slot]");
  if (!slot || !els.presentationMap) {
    restoreMapSurface();
    return false;
  }
  const moved = els.presentationMap.parentNode !== slot;
  if (moved) slot.replaceChildren(els.presentationMap);
  els.presentationMap.setAttribute("role", "application");
  if (moved) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => presentationMap?.refresh?.());
    });
  }
  return true;
}

function destroyPresentationMap() {
  presentationMap?.destroy?.();
  presentationMap = null;
  presentationMapKey = "";
  restoreMapSurface();
  if (els.presentationMap) {
    els.presentationMap.replaceChildren();
    els.presentationMap.setAttribute("role", "img");
  }
  if (els.presentationMapPanel) els.presentationMapPanel.hidden = true;
}

function focusedPresentationItem() {
  const id = timelineView?.focusedItemId?.();
  return id ? getItem(id) : null;
}

function renderPresentationMap() {
  // Integrated focus detail deliberately emits no map slot. Keep this guard so
  // stale map state is torn down without duplicating location inside the card.
  if (!els.timelineViewRoot?.querySelector("[data-focus-map-slot]")) {
    destroyPresentationMap();
    return false;
  }
  const item = focusedPresentationItem();
  const mapApi = globalThis.TimelineLocationMap;
  const place = item ? placeForItem(item.id) : null;
  if (!item || !place || !mapApi?.hasRenderableGeometry?.(place)) {
    destroyPresentationMap();
    return false;
  }

  const narrativeExtension = state.extensions?.narrative;
  const spatialReferenceFrame =
    narrativeExtension &&
    typeof narrativeExtension === "object" &&
    !Array.isArray(narrativeExtension)
      ? (narrativeExtension as Record<string, unknown>).spatialReferenceFrame
      : null;
  const fictionalReferenceFrame =
    spatialReferenceFrame &&
    typeof spatialReferenceFrame === "object" &&
    !Array.isArray(spatialReferenceFrame) &&
    (spatialReferenceFrame as Record<string, unknown>).fictional === true;
  const mapKey = JSON.stringify({
    id: item.id,
    place,
    fictionalReferenceFrame,
  });

  if (presentationMap && presentationMapKey === mapKey) {
    if (!mountMapBackdrop()) return false;
    requestAnimationFrame(() => presentationMap?.refresh?.());
    return true;
  }

  destroyPresentationMap();
  if (!mountMapBackdrop()) return false;

  const name = place.name || place.geographicIdentifier || place.address || item.title;
  if (els.presentationMapLabel) els.presentationMapLabel.textContent = name;
  const category = getCategory(item.categoryId);
  presentationMap =
    mapApi.createReadOnly?.({
      container: els.presentationMap,
      location: place,
      color: semanticColorHex(
        category?.color || "#315fbd",
        window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light",
        "active",
      ),
      iconName: place.icon || "place",
      markerShape: place.markerShape || "pin",
      label: name,
      interactive: true,
      countryContextIntro: true,
      fictionalReferenceFrame,
    }) || null;
  presentationMapKey = presentationMap ? mapKey : "";
  return Boolean(presentationMap);
}

function syncContextualPresentationPanels() {
  const focused = Boolean(timelineView?.hasFocusedItem?.());
  // Focus detail emits no map slot, so this returns false and disposes any stale
  // map instance while preserving the shared map machinery for other surfaces.
  const mapVisible = focused ? renderPresentationMap() : (destroyPresentationMap(), false);

  if (els.graphLens) els.graphLens.hidden = false;
  if (els.presentationMapPanel) els.presentationMapPanel.hidden = true;

  if (els.presentationStage) {
    els.presentationStage.dataset.eventFocused = String(focused);
    els.presentationStage.dataset.hasContextGraph = String(
      Boolean(focused && focusedGraphContextAvailable),
    );
    els.presentationStage.dataset.hasContextMap = String(Boolean(mapVisible));
  }
  return { graphVisible: Boolean(els.graphLens), mapVisible: Boolean(mapVisible) };
}

function presentationIsFullscreen() {
  return document.fullscreenElement === els.presentationStage;
}

function presentationFullscreenAvailable() {
  return Boolean(
    document.fullscreenEnabled &&
      els.presentationStage &&
      typeof els.presentationStage.requestFullscreen === "function",
  );
}

function presentationModeActive() {
  return ui.mode !== "edit";
}

function runApplicationViewTransition(update) {
  const reducedMotion =
    typeof globalThis.matchMedia === "function" &&
    globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canTransition =
    !reducedMotion &&
    typeof document.startViewTransition === "function" &&
    !document.activeViewTransition;
  if (!canTransition) {
    update();
    return null;
  }
  try {
    return document.startViewTransition(update);
  } catch {
    update();
    return null;
  }
}

function updatePresentationStageLayout() {
  if (!els.presentationStage) return false;
  const rect = els.presentationStage.getBoundingClientRect();
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  const nextShape = presentationLayout.classifyStageShape(width, height, {
    fullscreen: presentationIsFullscreen(),
  });
  const viewportOrientation = presentationLayout.physicalOrientation(width, height);
  if (presentationIsFullscreen() && timelineView?.hasFocusedItem?.()) {
    const fullscreenOrientation = viewportOrientation === "portrait" ? "vertical" : "horizontal";
    timelineView?.setOrientation?.(fullscreenOrientation, { persist: false, focus: false });
  }
  const orientation = timelineView?.getOrientation?.() || "horizontal";
  const changed =
    els.presentationStage.dataset.stageShape !== nextShape ||
    els.presentationStage.dataset.timelineOrientation !== orientation ||
    els.presentationStage.dataset.viewportOrientation !== viewportOrientation;
  els.presentationStage.dataset.stageShape = nextShape;
  els.presentationStage.dataset.timelineOrientation = orientation;
  els.presentationStage.dataset.viewportOrientation = viewportOrientation;
  return changed;
}

function refreshPresentationGeometry({ recenterGraph = false } = {}) {
  updatePresentationStageLayout();
  timelineView?.refreshLayout?.();
  presentationMap?.refresh?.();
  if (recenterGraph) temporalGraphView?.refreshLayout?.();
  storyChartView?.refreshLayout();
}

function schedulePresentationGeometryRefresh({ recenterGraph = false } = {}) {
  window.cancelAnimationFrame(presentationResizeFrame);
  presentationResizeFrame = window.requestAnimationFrame(() => {
    presentationResizeFrame = window.requestAnimationFrame(() => {
      refreshPresentationGeometry({ recenterGraph });
    });
  });
}

function syncPresentationFullscreenState() {
  const active = presentationIsFullscreen();
  setPresentationWakeLock(active || slideshowPlaying);
  runApplicationViewTransition(() => {
    els.presentationStage?.classList.toggle("is-fullscreen", active);
    if (active) {
      mountFullscreenToolDock();
    } else {
      restoreToolDock();
      if (timelineOrientationBeforeFullscreen) {
        timelineView?.setOrientation?.(timelineOrientationBeforeFullscreen, {
          persist: false,
          focus: false,
        });
        timelineOrientationBeforeFullscreen = null;
      }
    }
    if (els.presentationFullscreenToggle) {
      const available = presentationFullscreenAvailable();
      const label = !available
        ? "Full-screen presentation unavailable"
        : active
          ? "Exit full screen"
          : "Enter full screen";
      els.presentationFullscreenToggle.disabled = !available;
      els.presentationFullscreenToggle.setAttribute("aria-pressed", String(active));
      setSemanticControlIcon(
        els.presentationFullscreenToggle,
        active ? "minimize" : "fullscreen",
        label,
      );
    }
    syncContextualPresentationPanels();
    temporalGraphView?.setPresentationMode?.(presentationModeActive());
  });
  if (active && timelineView?.hasFocusedItem?.()) {
    requestAnimationFrame(() => {
      timelineView?.ensureFocusPopover?.();
      requestAnimationFrame(() => timelineView?.ensureFocusPopover?.());
    });
  }
  schedulePresentationGeometryRefresh({ recenterGraph: true });
}

async function togglePresentationFullscreen() {
  if (!els.presentationStage) return;
  if (presentationIsFullscreen()) {
    await document.exitFullscreen?.();
    return;
  }
  if (!prepareTimelinePlayback()) {
    showStatus("No visible timeline items to present.");
    return;
  }
  if (!presentationFullscreenAvailable()) {
    showStatus("Full-screen presentation is not available in this browser.");
    return;
  }
  timelineOrientationBeforeFullscreen = timelineView?.getOrientation?.() || null;
  syncContextualPresentationPanels();
  try {
    await els.presentationStage.requestFullscreen({ navigationUI: "hide" });
  } catch {
    try {
      await els.presentationStage.requestFullscreen();
    } catch (error) {
      if (timelineOrientationBeforeFullscreen) {
        timelineView?.setOrientation?.(timelineOrientationBeforeFullscreen, {
          persist: false,
          focus: false,
        });
        timelineOrientationBeforeFullscreen = null;
      }
      console.warn("Could not enter full-screen presentation:", error);
      showStatus("Could not enter full-screen presentation.");
    }
  }
}

const localTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
const locationMap =
  globalThis.TimelineLocationMap?.create({
    container: els.itemLocationMap,
    details: els.itemLocationDetails,
    latitude: els.itemLocationLatitude,
    longitude: els.itemLocationLongitude,
    accuracy: els.itemLocationAccuracy,
    source: els.itemLocationSource,
    geolocation: els.itemGeolocation,
    clearButton: els.itemLocationClear,
  }) || null;

function newId(prefix = "id") {
  const random =
    globalThis.crypto && typeof globalThis.crypto.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${random}`;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function parseJsonObject(value: unknown, label = "Properties"): Record<string, unknown> {
  const source = String(value || "").trim();
  if (!source) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    throw new Error(`${label} must be valid JSON.`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return parsed as Record<string, unknown>;
}

function parseJsonArray(value: unknown, label = "Identifiers"): unknown[] {
  const source = String(value || "").trim();
  if (!source) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    throw new Error(`${label} must be valid JSON.`);
  }
  if (!Array.isArray(parsed)) throw new Error(`${label} must be a JSON array.`);
  return parsed;
}

function parseLineList(
  value: unknown,
  { maxItems = 48, maxLength = 180 }: { maxItems?: number; maxLength?: number } = {},
): string[] {
  return [
    ...new Set(
      String(value || "")
        .split(/\r?\n/)
        .map((entry) => entry.trim().slice(0, maxLength))
        .filter(Boolean),
    ),
  ].slice(0, maxItems);
}

function normalizeExtensions(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  try {
    return clone(value as Record<string, unknown>);
  } catch {
    return undefined;
  }
}

/** Ids of events that have parts, so a parent leads the group of its parts. */
function authoredParentIds(items) {
  return new Set(
    items
      .map((item) => item.extensions?.eventComposition?.partOf)
      .filter((id) => typeof id === "string" && id),
  );
}

function eventCompositionForItem(
  item,
  authoredParents = new Set(),
): {
  group?: string;
  lead?: boolean;
  groupLabel?: string;
  significance?: number;
  moments?: FlatItem["moments"];
} {
  const composition = item.extensions?.eventComposition;
  const group = composition?.cluster
    ? {
        group: `cluster:${composition.cluster}`,
        ...(composition.clusterLead ? { lead: true } : {}),
      }
    : composition?.partOf
      ? { group: `part:${composition.partOf}` }
      : authoredParents.has(item.id)
        ? { group: `part:${item.id}`, lead: true }
        : {};
  if (!composition) return group;
  const moments = (Array.isArray(composition.moments) ? composition.moments : []).flatMap(
    (moment) => {
      const bounds = temporal.extentBounds(moment.time);
      if (
        !moment.id ||
        !bounds.locatable ||
        !Number.isFinite(bounds.start) ||
        !Number.isFinite(bounds.end)
      )
        return [];
      const kind =
        moment.time?.type === "interval"
          ? ("interval" as const)
          : bounds.start === bounds.end
            ? ("point" as const)
            : ("precision-window" as const);
      const notation = describeTemporalExtent(moment.time);
      const timeLabel = ["day", "month", "year"].includes(notation.precision ?? "")
        ? notation.edtf
        : temporal.intervalRepresentation(moment.time);
      const label = [
        timeLabel,
        moment.time?.start?.certainty,
        kind === "precision-window" ? "Time precision window, not duration" : "",
      ]
        .filter(Boolean)
        .join(" · ");
      return [
        {
          id: String(moment.id),
          name: String(moment.name ?? ""),
          ...(typeof moment.description === "string" && moment.description.trim()
            ? { description: moment.description.trim() }
            : {}),
          start: bounds.start,
          end: bounds.end,
          kind,
          label,
          icon: normalizeSemanticIconName(moment.icon) ?? undefined,
        },
      ];
    },
  );
  return {
    ...group,
    ...(composition.clusterLabel ? { groupLabel: String(composition.clusterLabel) } : {}),
    ...(Number.isFinite(composition.significance)
      ? { significance: composition.significance }
      : {}),
    ...(moments.length > 0 ? { moments } : {}),
  };
}

function parseDate(value) {
  const parsed = temporal.parse(value);
  if (!parsed) return null;
  const sortKey = temporal.sortKey(value);
  if (!Number.isFinite(sortKey)) return null;
  return { ...parsed, sortKey };
}

function formatDateParts(value) {
  const parsed = parseDate(value);
  if (!parsed) return { date: value || "Unknown", time: "" };

  const dateObject = new Date(0);
  dateObject.setUTCFullYear(parsed.year, (parsed.month ?? 1) - 1, parsed.day ?? 1);
  dateObject.setUTCHours(
    parsed.hour || 0,
    parsed.minute || 0,
    parsed.second || 0,
    parsed.millisecond || 0,
  );

  const date = new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(dateObject);

  let time = "";
  if (parsed.hasTime) {
    const options: Intl.DateTimeFormatOptions = {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: "UTC",
    };
    if (parsed.precision === "second" || parsed.precision === "millisecond")
      options.second = "2-digit";
    if (parsed.precision === "millisecond") options.fractionalSecondDigits = 3;
    time = new Intl.DateTimeFormat(undefined, options).format(dateObject);
  }
  return { date, time };
}

function formatDateInline(value) {
  const parts = formatDateParts(value);
  return parts.time ? `${parts.date}, ${parts.time}` : parts.date;
}

function recordedBoundary(
  point: { value?: string | null; certainty?: string } | null | undefined,
  fallback?: string | null,
): string | undefined {
  return [point?.value || fallback, point?.certainty].filter(Boolean).join(" · ") || undefined;
}

function normalizeColor(value, fallback = "#667085") {
  return typeof value === "string" && COLOR_PATTERN.test(value) ? value.toLowerCase() : fallback;
}

function categoryLabelFromId(id) {
  return String(id || "Category")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .slice(0, 60);
}

function normalizedChoice(value: unknown, allowed: readonly string[], fallback: string): string {
  return typeof value === "string" && allowed.includes(value) ? value : fallback;
}

function normalizeTimeline(
  input: TimelineInputRecord | TimelineState,
  { strictGraph = false }: { strictGraph?: boolean } = {},
): TimelineState {
  if (!input || typeof input !== "object") throw new Error("Expected a timeline object.");
  const retainedMigrationExtensions = migration.extensionsWithRetainedV2(input);
  input = graph.migrateLegacySpatialModel(input, spatial) as TimelineInputRecord;

  const categories: CategoryRecord[] = [];
  const categoryIds = new Set<string>();
  const sourceCategories: readonly (CategoryInputRecord | CategoryRecord)[] =
    Array.isArray(input.categories) && input.categories.length
      ? input.categories
      : DEFAULT_CATEGORIES;

  sourceCategories.forEach((raw, index) => {
    if (!raw || typeof raw !== "object") return;
    const fallbackId = `category-${index + 1}`;
    const id =
      String(raw.id || fallbackId)
        .trim()
        .slice(0, 80) || fallbackId;
    if (categoryIds.has(id)) return;
    const name =
      String(raw.name || categoryLabelFromId(id))
        .trim()
        .slice(0, 60) || categoryLabelFromId(id);
    const category: CategoryRecord = { id, name, color: normalizeColor(raw.color) };
    const extensions = normalizeExtensions(raw.extensions);
    if (extensions) category.extensions = extensions;
    categories.push(category);
    categoryIds.add(id);
  });

  if (!categories.length) {
    for (const category of DEFAULT_CATEGORIES) {
      categories.push({ ...category });
      categoryIds.add(category.id);
    }
  }

  const defaultCategory = categories[0];
  if (!defaultCategory) {
    throw new Error("Timeline normalization requires at least one category.");
  }

  const ensureCategory = (rawId: unknown): string => {
    const candidate =
      String(rawId || defaultCategory.id)
        .trim()
        .slice(0, 80) || defaultCategory.id;
    if (!categoryIds.has(candidate)) {
      categories.push({ id: candidate, name: categoryLabelFromId(candidate), color: "#667085" });
      categoryIds.add(candidate);
    }
    return candidate;
  };

  const evidence = evidenceStore.normalizeRecords(input.evidence);
  const evidenceIds = new Set(evidence.map((record) => record.id));
  const custodyActions = evidenceStore.normalizeCustodyActions(input.custodyActions);
  const reasoning = caseReasoning.normalizeReasoning(input.reasoning);

  const sourceItems: Array<TimelineItemInputRecord | TimelineItemRecord> = Array.isArray(
    input.items,
  )
    ? input.items
    : Array.isArray(input.events)
      ? input.events.map(
          (legacy): TimelineItemInputRecord => ({
            id: legacy.id,
            kind: "event",
            start: legacy.date,
            end: null,
            title: legacy.title,
            description: legacy.description,
            categoryId: legacy.category,
          }),
        )
      : [];

  const items: TimelineItemRecord[] = sourceItems.map((raw, index): TimelineItemRecord => {
    if (!raw || typeof raw !== "object") throw new Error(`Item ${index + 1} is not an object.`);
    const kind = raw.kind === "range" ? "range" : "event";
    const rawStart = raw.time?.start?.value ?? raw.start;
    const rawEnd = kind === "range" ? (raw.time?.end?.value ?? raw.end) : null;
    const start = typeof rawStart === "string" ? rawStart.trim() : "";
    const end = kind === "range" && typeof rawEnd === "string" ? rawEnd.trim() : null;
    const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 160) : "";
    const time = temporal.normalizeExtent(raw.time, start, end, kind);
    if (!time?.start?.value || !Number.isFinite(temporal.sortKey(time.start))) {
      throw new Error(
        `Item ${index + 1} requires a known, locatable ISO 8601 start value; open or unbounded-unknown chronology starts cannot be placed on the timeline.`,
      );
    }
    if (!title) throw new Error(`Item ${index + 1} is missing a title.`);
    if (kind === "range") {
      if (!time.end?.value || !Number.isFinite(temporal.sortKey(time.end))) {
        throw new Error(
          `Range ${index + 1} requires a known, locatable ISO 8601 end value; open or unbounded-unknown chronology ends are not rendered as finite ranges.`,
        );
      }
      if (temporal.sortKey(time.end) < temporal.sortKey(time.start)) {
        throw new Error(`Range ${index + 1} ends before it starts.`);
      }
    }

    const item: TimelineItemRecord = {
      id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 120) : newId("item"),
      kind,
      start: time.start.value,
      end: kind === "range" ? (time.end?.value ?? null) : null,
      time,
      title,
      description: typeof raw.description === "string" ? raw.description.slice(0, 2000) : "",
      categoryId: ensureCategory(raw.categoryId || ("category" in raw ? raw.category : undefined)),
      categoryIds: [
        ...new Set(
          (Array.isArray(raw.categoryIds)
            ? raw.categoryIds
            : [raw.categoryId || ("category" in raw ? raw.category : undefined)]
          )
            .filter(
              (value): value is string | number =>
                typeof value === "string" || typeof value === "number",
            )
            .map((value) => ensureCategory(value)),
        ),
      ],
      presentation: {
        variant: "hero-split",
        terminalShape: "rounded",
        connectorStyle: "solid",
        connectorRouting: "straight",
        connectorWeight: "normal",
        connectorEndpoint: "none",
        lane: null,
      },
      relationChanges: [],
      evidenceIds: [],
    };
    const media = presentation.normalizeMedia(raw.media);
    const tags = presentation.normalizeTags(raw.tags);
    if (media.length) item.media = media;
    if (tags.length) item.tags = tags;
    if (Array.isArray(raw.assessments) && raw.assessments.length) {
      item.assessments = clone(raw.assessments);
    }
    const variant = normalizedChoice(
      raw.presentation?.variant,
      ["hero-split", "evidence-dossier", "editorial-mosaic"],
      "hero-split",
    );
    const terminalShape = normalizedChoice(
      raw.presentation?.terminalShape,
      ["rounded", "circle", "square", "diamond"],
      "rounded",
    );
    const connectorStyle = normalizedChoice(
      raw.presentation?.connectorStyle,
      ["solid", "dashed", "dotted"],
      "solid",
    );
    const connectorRouting = normalizedChoice(
      raw.presentation?.connectorRouting,
      ["straight", "orthogonal"],
      "straight",
    );
    const connectorWeight = normalizedChoice(
      raw.presentation?.connectorWeight,
      ["fine", "normal", "strong"],
      "normal",
    );
    const connectorEndpoint = normalizedChoice(
      raw.presentation?.connectorEndpoint,
      ["none", "dot", "arrow"],
      "none",
    );
    const laneCandidate = raw.presentation?.lane;
    const lane =
      laneCandidate === null || laneCandidate === undefined || laneCandidate === ""
        ? null
        : Number.isInteger(Number(laneCandidate)) &&
            Number(laneCandidate) >= 0 &&
            Number(laneCandidate) <= 31
          ? Number(laneCandidate)
          : null;
    item.presentation = {
      variant,
      terminalShape,
      connectorStyle,
      connectorRouting,
      connectorWeight,
      connectorEndpoint,
      lane,
    };
    item.relationChanges = graph.normalizeRelationChanges(raw.relationChanges);
    item.evidenceIds = (Array.isArray(raw.evidenceIds) ? raw.evidenceIds : [])
      .filter((id) => typeof id === "string" && evidenceIds.has(id))
      .slice(0, 12);
    const extensions = normalizeExtensions(raw.extensions);
    if (extensions) item.extensions = extensions;
    return item;
  });

  const itemIds = new Set<string>(items.map((item) => item.id));
  const seenStoryIds = new Set<string>();
  const storyIdsNeedingPlaceInference = new Set<string>();
  const stories = (Array.isArray(input.stories) ? input.stories : []).map((raw, index) => {
    if (!raw || typeof raw !== "object") throw new Error(`Story ${index + 1} is not an object.`);
    let id =
      typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 120) : newId("story");
    if (seenStoryIds.has(id)) id = newId("story");
    seenStoryIds.add(id);
    const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 160) : "";
    if (!title) throw new Error(`Story ${index + 1} is missing a title.`);
    const uniqueIds: string[] = [];
    const seenItems = new Set<string>();
    for (const itemId of Array.isArray(raw.itemIds) ? raw.itemIds : []) {
      if (typeof itemId === "string" && itemIds.has(itemId) && !seenItems.has(itemId)) {
        uniqueIds.push(itemId);
        seenItems.add(itemId);
      }
    }
    const hasExplicitPlaceIds = Array.isArray(raw.placeIds);
    if (!hasExplicitPlaceIds) storyIdsNeedingPlaceInference.add(id);
    const story: StoryRecord = {
      id,
      title,
      description: typeof raw.description === "string" ? raw.description.slice(0, 1500) : "",
      itemIds: uniqueIds,
      placeIds: hasExplicitPlaceIds
        ? [
            ...new Set(
              (raw.placeIds as unknown[])
                .filter(
                  (placeId): placeId is string =>
                    typeof placeId === "string" && Boolean(placeId.trim()),
                )
                .map((placeId) => placeId.trim().slice(0, 120)),
            ),
          ]
        : [],
    };
    const extensions = normalizeExtensions(raw.extensions);
    if (extensions) story.extensions = extensions;
    return story;
  });

  const graphErrors = graph.validateGraphInput({ ...input, items });
  if (strictGraph && graphErrors.length) {
    throw new Error(`Graph semantics are invalid: ${graphErrors[0]}`);
  }
  const graphData = graph.normalizeGraphData(input, temporal);
  const normalizedPlaceIds = new Set(graphData.places.map((place) => String(place.id)));
  for (const story of stories) {
    const inferredPlaceIds = storyIdsNeedingPlaceInference.has(story.id)
      ? graphData.places
          .filter((place) => String(place.attributes?.storyId || "") === story.id)
          .map((place) => String(place.id))
      : [];
    story.placeIds = [...new Set([...(story.placeIds || []), ...inferredPlaceIds])].filter(
      (placeId) => normalizedPlaceIds.has(String(placeId)),
    );
  }
  for (const relationship of graphData.relationships) {
    relationship.itemIds = (relationship.itemIds || []).filter((id) => itemIds.has(String(id)));
  }
  const graphEndpointIds = new Set(graphData.entities.map((entity) => entity.id));
  graphData.relationships = graphData.relationships.filter(
    (relationship) =>
      graphEndpointIds.has(relationship.subjectId) && graphEndpointIds.has(relationship.objectId),
  );
  // relationship.itemIds[] remains a v2 compatibility link for chronology/presentation
  // context. It does not prove that the linked item is a one-to-one temporal projection
  // of the relationship occurrence, so strict graph normalization must not require their
  // time extents to match. Authored occurrence edits keep true linked projections in sync
  // through occurrence-authoring.ts; explicit projection identity can enforce this again
  // once it is modeled independently from legacy itemIds[].
  const relationshipIds = new Set(graphData.relationships.map((relationship) => relationship.id));
  for (const item of items) {
    item.relationChanges = (item.relationChanges || []).filter((change) =>
      relationshipIds.has(change.relationshipId),
    );
  }
  const normalized: TimelineState = {
    version: VERSION,
    title: typeof input.title === "string" ? input.title.slice(0, 120) : "",
    categories,
    items,
    stories,
    entities: graphData.entities,
    places: graphData.places,
    relationships: graphData.relationships,
    evidence,
    custodyActions,
    reasoning,
  };
  const extensions = normalizeExtensions(retainedMigrationExtensions || input.extensions);
  if (extensions) normalized.extensions = extensions;
  return normalized;
}

function blankTimeline(): TimelineState {
  return {
    version: VERSION,
    title: "",
    categories: DEFAULT_CATEGORIES.map((category) => ({ ...category })),
    items: [],
    stories: [],
    entities: [],
    places: [],
    relationships: [],
    evidence: [],
    custodyActions: [],
    reasoning: caseReasoning.normalizeReasoning({}),
  };
}

async function loadState(): Promise<TimelineState> {
  if (privateReader) return blankTimeline();
  // A saved example is a user project. Only the explicit Load example action may refresh it.
  const restored = await snapshot.read((input) => normalizeTimeline(input as TimelineInputRecord));
  if (restored) return restored;
  // A first launch should demonstrate the complete application rather than an empty shell.
  // Persisted current/legacy timelines still take precedence above this sample fallback.
  const sample = getSample();
  if (sample?.items && sample.items.length > 0) {
    return normalizeTimeline(clone(sample));
  }
  return blankTimeline();
}

function warnBeforeLeaving(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}

let pendingStatus = "";
let lastSave = Promise.resolve(!snapshot.warning);

async function persist(reason?: "title") {
  if (privateReader) return;
  // The editor can mutate the inventory in place. Discard its old bookmark
  // key and any in-flight encoding before publishing the updated view.
  bookmarkKey = undefined;
  lastView = "";
  queueView();
  window.addEventListener("beforeunload", warnBeforeLeaving);
  lastSave = snapshot.save(state, reason === "title");
  const saved = await lastSave;
  if (snapshot.saving) return;
  const message = pendingStatus;
  pendingStatus = "";
  if (!saved) {
    showStatus(snapshot.warning);
    return;
  }
  window.removeEventListener("beforeunload", warnBeforeLeaving);
  if (message || els.status.textContent === "Saving changes…")
    showStatus(message || "Changes saved.");
  if (!persistentStorageRequested) {
    persistentStorageRequested = true;
    void requestPersistentStorage();
  }
}

function sortItems(items: TimelineItemRecord[] = state.items): TimelineItemRecord[] {
  return [...items].sort((a, b) => {
    const aStart = parseDate(a.start)?.sortKey ?? Number.POSITIVE_INFINITY;
    const bStart = parseDate(b.start)?.sortKey ?? Number.POSITIVE_INFINITY;
    const startDelta = aStart - bStart;
    if (startDelta) return startDelta;
    const aEnd = a.end ? (parseDate(a.end)?.sortKey ?? aStart) : aStart;
    const bEnd = b.end ? (parseDate(b.end)?.sortKey ?? bStart) : bStart;
    return aEnd - bEnd || a.title.localeCompare(b.title);
  });
}

function isTimelineItem(item: TimelineItemRecord | null): item is TimelineItemRecord {
  return item !== null;
}

function isEvidenceRecord(record: EvidenceRecord | undefined): record is EvidenceRecord {
  return record !== undefined;
}

function getCategory(id: string): CategoryRecord {
  const category = state.categories.find((candidate) => candidate.id === id) || state.categories[0];
  if (!category) throw new Error("Timeline state has no category.");
  return category;
}

function getStory(id: string | null): StoryRecord | null {
  return state.stories.find((story) => story.id === id) || null;
}

function selectedStructures() {
  if (!ui.activeStoryId || !ui.structureIds.has(ui.activeStoryId)) return [];
  // Keep left-to-right order stable regardless of the order the chips were selected.
  return state.stories.flatMap((story) => {
    if (!ui.structureIds.has(story.id)) return [];
    const graph = storyGraphConfig(story);
    return graph ? [{ story, graph }] : [];
  });
}

function getItem(id: string): TimelineItemRecord | null {
  return state.items.find((item) => item.id === id) || null;
}

function entityOrItemName(id: string): string {
  const entity = state.entities.find((candidate) => candidate.id === id);
  if (entity) return entity.name || entity.id;
  const item = getItem(id);
  if (item) return item.title || item.id;
  const story = getStory(id);
  return story?.title || id;
}

function structureRelationships(config: NonNullable<ReturnType<typeof storyGraphConfig>>) {
  const members = new Set(config.entityIds);
  const predicates = new Set([...config.descent, ...config.descentInverse, ...config.peer]);
  return state.relationships.filter(
    (relationship) =>
      members.has(relationship.subjectId) &&
      members.has(relationship.objectId) &&
      predicates.has(relationship.predicate),
  );
}

function storyTimelineItems(story: StoryRecord): TimelineItemRecord[] {
  const config = storyGraphConfig(story);
  if (!config) return story.itemIds.map(getItem).filter(isTimelineItem);
  const ids = new Set([
    ...story.itemIds,
    ...structureRelationships(config).flatMap((relationship) => relationship.itemIds || []),
  ]);
  return sortItems([...ids].map(getItem).filter(isTimelineItem));
}

function storySpanLabel(story: StoryRecord): string {
  const items = storyTimelineItems(story);
  if (!items.length) return "empty";
  const starts = items
    .map((item) => temporal.sortKey(item.time?.start || item.start))
    .filter(Number.isFinite);
  const ends = items
    .map((item) =>
      item.end
        ? temporal.sortKey(item.time?.end || item.end)
        : temporal.sortKey(item.time?.start || item.start),
    )
    .filter(Number.isFinite);
  if (!starts.length || !ends.length) return "unknown span";
  const spanMs = Math.max(...ends) - Math.min(...starts);
  const day = 86_400_000;
  if (spanMs < day) return "within one day";
  if (spanMs < day * 60) return `${Math.max(1, Math.round(spanMs / day))} days`;
  if (spanMs < day * 730) return `${Math.max(1, Math.round(spanMs / (day * 30.4375)))} months`;
  return `${(spanMs / (day * 365.2425)).toFixed(1)} years`;
}

function storyMembershipCount(itemId: string): number {
  return state.stories.reduce(
    (count, story) => count + (story.itemIds.includes(itemId) ? 1 : 0),
    0,
  );
}

function getVisibleItems() {
  const activeStory = getStory(ui.activeStoryId);
  const structures = selectedStructures();
  let items = activeStory ? storyTimelineItems(activeStory) : sortItems();
  if (structures.length > 1) {
    const byId = new Map<string, TimelineItemRecord>();
    for (const { story } of structures) {
      for (const item of storyTimelineItems(story)) byId.set(item.id, item);
    }
    items = sortItems([...byId.values()]);
  }

  if (ui.categoryFilter !== "all") {
    items = items.filter((item) => item.categoryId === ui.categoryFilter);
  }
  if (ui.tagFilter !== "all") {
    items = items.filter((item) => (item.tags || []).some((tag) => tag.label === ui.tagFilter));
  }
  if (!ui.showPeriods && !activeStory && !ui.search.trim()) {
    // Periods of a year or more would crowd out the events, so they wait behind the Periods toggle.
    items = items.filter((item) => {
      if (item.id === timelineView?.focusedItemId?.()) return true;
      if (item.kind !== "range") return true;
      return !isLongPeriod({
        start: temporal.sortKey(item.time?.start || item.start),
        end: temporal.sortKey(item.time?.end || item.end),
      });
    });
  }
  if (ui.search.trim()) {
    const needle = ui.search.trim().toLocaleLowerCase();
    items = items.filter((item) => {
      const tagText = (item.tags || []).map((tag) => tag.label).join(" ");
      const place = placeForItem(item.id);
      const locationText = place
        ? [place.name, place.geographicIdentifier, place.address].filter(Boolean).join(" ")
        : "";
      const evidenceText = (item.evidenceIds || [])
        .map((id) => state.evidence.find((record) => record.id === id))
        .filter(isEvidenceRecord)
        .map((record) => [record.title, record.sourceName, record.note].filter(Boolean).join(" "))
        .join(" ");
      return `${item.title}\n${item.description}\n${tagText}\n${locationText}\n${evidenceText}`
        .toLocaleLowerCase()
        .includes(needle);
    });
  }
  return items;
}

function setError(element, message = "") {
  element.textContent = message;
  element.hidden = !message;
}

function syncApplicationSurfaces() {
  if (ui.mode !== "edit") ui.editorOpen = false;
  const editing = ui.mode === "edit";
  els.occurrenceComposer.setEditing(editing);
  const composerActive = els.occurrenceComposer.active;
  if (els.appShell) {
    els.appShell.dataset.mode = ui.mode;
    els.appShell.dataset.composerOpen = String(composerActive);
    els.appShell.dataset.editorOpen = String(ui.editorOpen);
    els.appShell.dataset.browserOpen = String(ui.browserOpen);
    els.appShell.dataset.investigationOpen = String(ui.investigationOpen);
    els.appShell.dataset.importReviewOpen = String(ui.importReviewOpen);
    els.appShell.dataset.graphOpen = "true";
  }

  if (els.controlPanel) {
    els.controlPanel.hidden = !ui.editorOpen;
    els.controlPanel.setAttribute("aria-hidden", String(!ui.editorOpen));
  }
  if (els.browserSheet) {
    els.browserSheet.hidden = !ui.browserOpen;
    els.browserSheet.setAttribute("aria-hidden", String(!ui.browserOpen));
  }
  els.projectImportReviewSheet.hidden = !ui.importReviewOpen;
  els.projectImportReviewSheet.setAttribute("aria-hidden", String(!ui.importReviewOpen));
  if (els.presentationStage) {
    els.presentationStage.inert = Boolean(
      ui.browserOpen || ui.investigationOpen || ui.editorOpen || ui.importReviewOpen,
    );
  }
  els.occurrenceComposer.hidden = ui.importReviewOpen;
  els.occurrenceComposer.setEditing(editing);
  if (els.appToolDock) els.appToolDock.inert = ui.importReviewOpen;
  if (els.title) {
    const titleEditing = ui.editorOpen;
    els.title.readOnly = !titleEditing;
    els.title.tabIndex = titleEditing ? 0 : -1;
    els.title.setAttribute("aria-readonly", String(!titleEditing));
  }
  if (els.editorToggle) {
    els.editorToggle.setAttribute("aria-expanded", String(ui.editorOpen));
    els.editorToggle.setAttribute("aria-pressed", String(ui.editorOpen));
  }
  const viewControlsDisabled =
    ui.editorOpen || ui.browserOpen || ui.investigationOpen || ui.importReviewOpen;
  // World controls can mount after a sheet has already opened.
  els.worldControls.disabled = viewControlsDisabled;
  for (const control of els.appToolDock.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
    "[data-view-control]",
  )) {
    control.disabled = viewControlsDisabled;
  }
  for (const opener of els.panelOpeners) {
    opener.setAttribute("aria-expanded", String(ui.editorOpen));
  }
  if (els.browserToggle) {
    els.browserToggle.disabled = editing || ui.importReviewOpen;
    els.browserToggle.setAttribute("aria-expanded", String(ui.browserOpen));
    setSemanticControlIcon(
      els.browserToggle,
      ui.browserOpen ? "close" : "search",
      ui.browserOpen ? "Close timeline browser" : "Browse timeline",
    );
  }

  temporalGraphView?.setPresentationMode?.(presentationModeActive());
  syncContextualPresentationPanels();
  syncTimelineContextControls();
  schedulePresentationGeometryRefresh({ recenterGraph: true });
  surfaceHistory?.sync();
}

function closeLargeUtilitySurfaces(except = "") {
  if (except !== "editor") ui.editorOpen = false;
  if (except !== "browser") {
    ui.browserOpen = false;
    ui.resumeComposerAfterBrowse = false;
  }
  if (except !== "investigation") {
    ui.investigationOpen = false;
    investigationWorkspace?.setOpen(false);
  }
}

function closeFocusedEventForUtility() {
  if (timelineView?.hasFocusedItem?.()) timelineView.closeFocus();
}

function syncTimelineContextControls() {
  const focused = Boolean(timelineView?.hasFocusedItem?.());
  const navigation = focused ? timelineView?.focusNavigationState?.() : null;
  const slot = els.timelineViewRoot.querySelector<HTMLElement>("[data-focus-context-actions]");
  const source = document.querySelector<HTMLElement>("#timeline-focus-context-controls");
  const controls = [els.focusPrev, els.focusNext, els.relatedZoom, els.relatedFit];

  if (focused && slot) {
    slot.prepend(...controls);
  } else if (source) {
    source.append(...controls);
  }

  els.focusPrev.hidden = !focused;
  els.focusNext.hidden = !focused;
  els.focusPrev.disabled = !focused || navigation?.previous !== true;
  els.focusNext.disabled = !focused || navigation?.next !== true;
  els.relatedZoom.hidden = !focused || !els.storyChart.hidden;
  els.relatedFit.hidden = !focused || !els.storyChart.hidden;
  els.relatedZoom.disabled = !focused || !focusedGraphContextAvailable;
  els.relatedFit.disabled = !focused || !focusedGraphContextAvailable;

  if (els.editorToggle) {
    const label = ui.editorOpen ? "Done editing" : "Edit timeline";
    els.editorToggle.disabled = ui.importReviewOpen;
    setSemanticControlIcon(els.editorToggle, ui.editorOpen ? "check" : "edit", label);
    const accessibleLabel = els.editorToggle.querySelector(".app-tool-label");
    if (accessibleLabel) accessibleLabel.textContent = ui.editorOpen ? "Done" : "Edit";
  }
}

function composerItemIdForRelationship(
  relationship: RelationshipRecord,
  requestedItemId: string | null | undefined,
): string | null {
  return timelineItemIdForRelationshipSelection(relationship, state.items, requestedItemId);
}

function occurrenceCompositionForRelationship(
  relationship: RelationshipRecord,
  itemId: string | null,
): string {
  const linkedItem = itemId
    ? (state.items.find((item) => String(item.id) === itemId) ?? null)
    : null;
  const categoryIds = linkedItem
    ? linkedItem.categoryIds?.length
      ? linkedItem.categoryIds
      : [linkedItem.categoryId]
    : [];
  const categoryNames = categoryIds
    .map(
      (id) => state.categories.find((candidate) => String(candidate.id) === String(id))?.name ?? "",
    )
    .filter(Boolean);
  const extent = relationship.time ?? linkedItem?.time ?? null;
  return formatOccurrenceComposition({
    subjectId: String(relationship.subjectId),
    predicate: relationship.predicate,
    objectId: String(relationship.objectId),
    placeId: relationship.placeId ? String(relationship.placeId) : null,
    start: extent?.start?.value ?? linkedItem?.start ?? null,
    end: extent?.end?.value ?? linkedItem?.end ?? null,
    categories: categoryNames,
    tags: linkedItem?.tags?.map((tag) => tag.label) ?? [],
  });
}

let occurrenceComposerMediaHydrationVersion = 0;

function evidenceRecordMediaKind(
  record: EvidenceRecord,
): "image" | "audio" | "video" | "pdf" | null {
  const file = record.file;
  const mime = String(file?.mimeType || "").toLowerCase();
  const name = String(file?.name || (record.url ? new URL(record.url).pathname : "")).toLowerCase();
  if (record.type === "pdf" || mime === "application/pdf" || /\.pdf$/.test(name)) {
    return "pdf";
  }
  if (
    record.type === "video" ||
    mime.startsWith("video/") ||
    /\.(?:mp4|webm|ogv|mov|m4v)$/.test(name)
  ) {
    return "video";
  }
  if (
    record.type === "audio" ||
    mime.startsWith("audio/") ||
    /\.(?:mp3|m4a|aac|wav|ogg|oga|flac|opus)$/.test(name)
  ) {
    return "audio";
  }
  if (
    record.type === "image" ||
    mime.startsWith("image/") ||
    /\.(?:png|jpe?g|webp|gif|avif)$/.test(name)
  ) {
    return "image";
  }
  return null;
}

async function hydrateOccurrenceComposerEvidenceMedia(
  item: TimelineItemRecord,
  baseContext: OccurrenceComposerSelectionContext | null,
  version: number,
): Promise<void> {
  if (!baseContext) return;
  const records = (item.evidenceIds || [])
    .map((id) => state.evidence.find((record) => record.id === id))
    .filter(isEvidenceRecord);
  const frames = (
    await Promise.all(
      records.map(async (record) => {
        const kind = evidenceRecordMediaKind(record);
        if (!kind) return null;
        if (!record.file?.blobKey) {
          return record.url && (kind === "pdf" || kind === "image")
            ? { kind, src: record.url, alt: record.title, caption: record.title }
            : null;
        }
        try {
          const blob = await evidenceStore.getBlob(record.file.blobKey);
          if (!blob) return null;
          return {
            kind,
            blob,
            mimeType: record.file.mimeType || blob.type,
            sha256: record.file.sha256 || "",
            alt: record.title || record.file.name || `${kind} evidence`,
            caption: [record.title, record.sourceName || record.file.name]
              .filter(Boolean)
              .join(" · "),
          };
        } catch (error) {
          console.warn("Could not load composer evidence media:", error);
          return null;
        }
      }),
    )
  ).filter((frame) => frame !== null);
  if (!frames.length || version !== occurrenceComposerMediaHydrationVersion) return;
  els.occurrenceComposer.setSelectionMedia(baseContext, [...(baseContext.media || []), ...frames]);
}

function syncOccurrenceComposerSelection(selection = applicationSelection.current): void {
  const hydrationVersion = ++occurrenceComposerMediaHydrationVersion;
  if (!selection) {
    els.occurrenceComposer.setSelectionContext(null);
    return;
  }

  if (selection.kind === "entity") {
    const entity = state.entities.find((candidate) => String(candidate.id) === selection.id);
    els.occurrenceComposer.setSelectionContext(
      entity ? { selectedEntityId: String(entity.id) } : null,
    );
    return;
  }

  if (selection.kind === "place") {
    const place = state.places.find((candidate) => String(candidate.id) === selection.id);
    els.occurrenceComposer.setSelectionContext(
      place
        ? {
            place: {
              id: String(place.id),
              name: place.name || String(place.id),
            },
          }
        : null,
    );
    return;
  }

  const relationship = state.relationships.find(
    (candidate) => String(candidate.id) === selection.id,
  );
  if (!relationship) {
    els.occurrenceComposer.setSelectionContext(null);
    return;
  }
  const relationshipPlace = relationship.placeId
    ? state.places.find((candidate) => String(candidate.id) === String(relationship.placeId))
    : null;
  const selectedItemId = composerItemIdForRelationship(relationship, selection.itemId);
  const selectedItem = selectedItemId
    ? state.items.find((item) => String(item.id) === selectedItemId)
    : null;
  const selectedCategory = selectedItem
    ? state.categories.find((candidate) => String(candidate.id) === String(selectedItem.categoryId))
    : null;
  const selectedCategoryVisual: Readonly<{ color?: string; icon?: string }> = selectedCategory
    ? composerSemanticVisual(selectedCategory.extensions)
    : {};
  const selectedOccurrenceColor = selectedCategory?.color ?? selectedCategoryVisual.color ?? null;
  const selectedOccurrenceIcon = selectedCategoryVisual.icon ?? null;
  const selectionContext = {
    selectedOccurrenceId: String(relationship.id),
    ...(selectedItemId ? { selectedItemId } : {}),
    itemScope: itemScopeForRelationship(relationship, state.items, selection.itemId),
    title: selectedItem?.title ?? null,
    description: selectedItem?.description ?? relationship.role ?? null,
    media:
      selectedItem?.media
        ?.filter((entry) => Boolean(entry.src))
        .map((entry) => ({
          kind: "image" as const,
          src: entry.src,
          alt: entry.alt ?? "",
          caption: entry.caption ?? "",
        })) ?? [],
    composition: occurrenceCompositionForRelationship(relationship, selectedItemId),
    relationship: {
      subjectId: String(relationship.subjectId),
      objectId: String(relationship.objectId),
    },
    metadata: {
      role: relationship.role ?? null,
      initialState:
        relationship.initialState === "inactive" ? ("inactive" as const) : ("active" as const),
      sourceIds: relationship.sourceIds ?? [],
      confidence: relationship.confidence ?? null,
      attributes: relationship.attributes ?? {},
    },
    ...(selectedOccurrenceColor || selectedOccurrenceIcon
      ? {
          appearance: {
            color: selectedOccurrenceColor,
            icon: selectedOccurrenceIcon,
          },
        }
      : {}),
    ...(relationshipPlace
      ? {
          place: {
            id: String(relationshipPlace.id),
            name: relationshipPlace.name || String(relationshipPlace.id),
          },
        }
      : {}),
  };
  els.occurrenceComposer.setSelectionContext(selectionContext);
  if (selectedItem) {
    void hydrateOccurrenceComposerEvidenceMedia(selectedItem, selectionContext, hydrationVersion);
  }
}

let occurrenceComposerReturnFocus: HTMLElement | null = null;
let occurrenceComposerKeyboardInset = 0;

function composerInvoker(): HTMLElement | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  return active;
}

function restoreComposerFocus(target: HTMLElement | null): void {
  globalThis.requestAnimationFrame(() => {
    const visibleTarget =
      target?.isConnected && target.getClientRects().length > 0 ? target : els.editorToggle;
    if (!visibleTarget?.isConnected) return;
    visibleTarget.focus({ preventScroll: true });
  });
}

function syncComposerVisualViewport(): void {
  const visualViewport = window.visualViewport;
  const height = Math.max(1, visualViewport?.height || window.innerHeight || 1);
  const scale =
    typeof visualViewport?.scale === "number" && Number.isFinite(visualViewport.scale)
      ? visualViewport.scale
      : 1;
  const composerFocused = els.occurrenceComposer.inputHasFocus();
  const layoutHeight = Math.max(
    height,
    window.innerHeight || 0,
    document.documentElement.clientHeight || 0,
  );
  const measuredOcclusion = mobileKeyboardOcclusionPx({
    layoutHeight,
    visualHeight: height,
    scale,
  });
  occurrenceComposerKeyboardInset = composerKeyboardInsetPx(
    measuredOcclusion,
    composerFocused,
    occurrenceComposerKeyboardInset,
  );
  const heightPx = `${Math.round(height)}px`;
  document.documentElement.style.setProperty(
    "--app-visual-viewport-bottom",
    `${Math.round(occurrenceComposerKeyboardInset)}px`,
  );
  els.occurrenceComposer.style.setProperty("--composer-visual-viewport-height", heightPx);
  els.occurrenceComposer.style.setProperty(
    "--composer-completion-max-height",
    `${Math.max(112, Math.round(height * 0.65))}px`,
  );
  if (composerFocused) {
    requestAnimationFrame(() => els.occurrenceComposer.revealMobileInputLane());
  }
}

function composerSemanticVisual(attributes: unknown): Readonly<{ color?: string; icon?: string }> {
  const record =
    attributes && typeof attributes === "object" && !Array.isArray(attributes)
      ? (attributes as Readonly<Record<string, unknown>>)
      : {};
  const nestedStyle =
    record.style && typeof record.style === "object" && !Array.isArray(record.style)
      ? (record.style as Readonly<Record<string, unknown>>)
      : record;
  const marker =
    nestedStyle.marker &&
    typeof nestedStyle.marker === "object" &&
    !Array.isArray(nestedStyle.marker)
      ? (nestedStyle.marker as Readonly<Record<string, unknown>>)
      : null;
  const style = marker ?? nestedStyle;
  const rawColor =
    style.categoryColor ??
    style.color ??
    style.stroke ??
    style.lineColor ??
    style.fillColor ??
    style.fill ??
    style.borderColor;
  const normalizedColor = normalizeSemanticColorSource(rawColor);
  const color =
    normalizedColor === null
      ? undefined
      : typeof normalizedColor === "number"
        ? canonicalSemanticHueColor(normalizedColor)
        : normalizedColor;
  const icon = normalizeSemanticIconName(style.icon ?? record.icon) ?? undefined;
  return Object.freeze({
    ...(color ? { color } : {}),
    ...(icon ? { icon } : {}),
  });
}

function composerPredicateOptions() {
  const options = new Map<string, { name: string; color?: string; icon?: string }>();
  for (const relationship of state.relationships) {
    const name = relationship.predicate.trim();
    if (!name) continue;
    const visual = composerSemanticVisual(relationship.attributes);
    const current = options.get(name);
    options.set(name, {
      name,
      ...(current?.color || visual.color ? { color: current?.color ?? visual.color } : {}),
      ...(current?.icon || visual.icon ? { icon: current?.icon ?? visual.icon } : {}),
    });
  }
  return [...options.values()];
}

function composerTagOptions() {
  const options = new Map<string, { label: string; color?: string; icon?: string }>();
  for (const item of state.items) {
    for (const tag of item.tags ?? []) {
      const label = (typeof tag === "string" ? tag : tag.label)?.trim();
      if (!label) continue;
      const current = options.get(label);
      if (typeof tag === "string") {
        if (!current) options.set(label, { label });
        continue;
      }
      const icon = normalizeSemanticIconName(tag.icon) ?? current?.icon;
      const hue = presentation.normalizeHue(tag.hue);
      const color = canonicalSemanticHueColor(hue);
      options.set(label, {
        label,
        ...(current?.color || color ? { color: current?.color ?? color } : {}),
        ...(icon ? { icon } : {}),
      });
    }
  }
  return [...options.values()];
}

function syncOccurrenceComposerData(): void {
  els.occurrenceComposer.setData({
    entities: state.entities.map((entity) => ({
      id: entity.id,
      name: entity.name,
      type: entity.type,
      alternateNames: entity.alternateNames ?? [],
      attributes: entity.attributes ?? {},
      sourceIds: entity.sourceIds ?? [],
      icon: semanticIconStateForEntity(entity).icon ?? undefined,
    })),
    places: state.places.map((place) => {
      const visual = composerSemanticVisual(place.style);
      return {
        id: place.id,
        name: place.name,
        ...(place.geometry?.type === "Point"
          ? {
              longitude: place.geometry.coordinates[0],
              latitude: place.geometry.coordinates[1],
            }
          : {}),
        ...(visual.color ? { color: visual.color } : {}),
        icon:
          normalizeSemanticIconName(place.icon) ??
          visual.icon ??
          suggestSemanticIconForPlace({ name: place.name })?.icon ??
          "place",
      };
    }),
    categories: state.categories.map((category) => {
      const visual = composerSemanticVisual(
        "attributes" in category
          ? (category as { attributes?: unknown }).attributes
          : category.extensions,
      );
      return {
        id: category.id,
        name: category.name,
        color: category.color,
        ...(visual.icon ? { icon: visual.icon } : {}),
      };
    }),
    tags: composerTagOptions(),
    predicates: composerPredicateOptions(),
    identityEvidence: caseReasoning.identityCandidateEvidenceAssessments(state.reasoning),
  });
  syncOccurrenceComposerSelection(applicationSelection.current);
}

function setOccurrenceComposerOpen(open: boolean): void {
  if (ui.importReviewOpen || (open && readingMode)) return;
  let focusToRestore: HTMLElement | null = null;
  if (open) {
    if (!els.occurrenceComposer.active) {
      occurrenceComposerReturnFocus = composerInvoker();
    }
    closeLargeUtilitySurfaces("composer");
    ui.mode = "view";
    ui.editorOpen = false;
    closeProjectMenu();
    syncOccurrenceComposerData();
    syncOccurrenceComposerSelection(applicationSelection.current);

    const timelineViewport = timelineView?.getViewport?.();
    if (
      timelineViewport &&
      Number.isFinite(timelineViewport.start) &&
      Number.isFinite(timelineViewport.end)
    ) {
      els.occurrenceComposer.setTimelineViewport(
        Number(timelineViewport.start),
        Number(timelineViewport.end),
      );
    }

    const worldCamera = temporalGraphView?.getCamera?.();
    if (worldCamera) {
      els.occurrenceComposer.setWorldContext(
        Number(worldCamera.longitude),
        Number(worldCamera.latitude),
        Number(worldCamera.zoom),
      );
    }

    syncComposerVisualViewport();
    els.occurrenceComposer.beginSession();
    els.occurrenceComposer.show();
  } else {
    // Back or dismissal can arrive inside the timeline double-tap window.
    timelineView?.cancelPendingOccurrenceTap();
    els.occurrenceComposer.hide();
    focusToRestore = occurrenceComposerReturnFocus;
    occurrenceComposerReturnFocus = null;
  }
  syncApplicationSurfaces();
  if (!open && focusToRestore === els.occurrenceComposer) {
    // The launcher is recreated inside the shadow root when the input closes.
    els.occurrenceComposer.focusLauncher();
  } else if (!open && focusToRestore && !els.occurrenceComposer.contains(focusToRestore)) {
    restoreComposerFocus(focusToRestore);
  }
}

function composerTime(detail: OccurrenceCommitDetail): {
  readonly extent: TemporalExtent;
  readonly kind: "event" | "range";
  readonly startValue: string;
  readonly endValue: string | null;
} {
  const explicit = detail.draft.time;
  const kind = explicit?.kind === "range" ? "range" : "event";
  const fallback =
    detail.defaults.timeValue ||
    (detail.defaults.timeMs !== null && Number.isFinite(detail.defaults.timeMs)
      ? new Date(detail.defaults.timeMs).toISOString()
      : "");
  const start = explicit?.start || fallback;
  const end = explicit?.kind === "range" ? explicit.end || "" : null;
  const extent = temporal.normalizeExtent(null, start, end, kind);
  if (!extent?.start?.value || !Number.isFinite(temporal.sortKey(extent.start))) {
    throw new Error(
      "A valid time is required. Move the timeline to the intended time or add an “on …” clause.",
    );
  }
  if (kind === "range" && (!extent.end?.value || !Number.isFinite(temporal.sortKey(extent.end)))) {
    throw new Error("The occurrence range needs a valid end time.");
  }
  return Object.freeze({
    extent,
    kind,
    startValue: extent.start.value,
    endValue: kind === "range" ? (extent.end?.value ?? null) : null,
  });
}

function occurrenceAuthoringDependencies(): OccurrenceAuthoringDependencies<
  TemporalExtent,
  TimelineState
> {
  return {
    cloneState: (current) => clone(current) as TimelineState,
    newId,
    validatePredicate: (predicate) => graph.validateActionPredicate(predicate),
    validateEntity: (entity) => graph.validateEntityNode(entity),
    createPointPlace: ({ id, name, longitude, latitude, accuracyMeters }) =>
      spatial.placeFromForm({
        id,
        name,
        latitude,
        longitude,
        radiusMeters: accuracyMeters ?? undefined,
        icon: suggestSemanticIconForPlace({ name })?.icon ?? "place",
        markerShape: "pin",
      }),
    placeIdentity: (place) => spatial.placeIdentity(place as PlaceRecord),
    findDuplicateRelationship: (relationship, relationships, relationshipId) =>
      graph.findDuplicateRelationship(relationship, relationships, relationshipId),
    findMirroredRelationship: (relationship, relationships, relationshipId) =>
      graph.findMirroredRelationship(relationship, relationships, relationshipId),
    normalizeState: (draft) =>
      normalizeTimeline(draft as TimelineState, { strictGraph: true }) as TimelineState,
  };
}

function composerTimeIdentity(time: ComposerTimeReference | null): string {
  return time ? JSON.stringify([time.kind, time.start, time.end ?? null]) : "";
}

function composerTagsIdentity(tags: readonly string[]): string {
  return JSON.stringify(tags.map((tag) => tag.trim()).filter(Boolean));
}

function composerMetadataIdentity(metadata: OccurrenceCommitDetail["metadata"]): string {
  return JSON.stringify({
    role: metadata.role?.trim() || null,
    initialState: metadata.initialState === "inactive" ? "inactive" : "active",
    sourceIds: [...new Set(metadata.sourceIds.map((id) => id.trim()).filter(Boolean))],
    confidence: metadata.confidence ?? null,
    attributes: metadata.attributes ?? {},
  });
}

function relationshipMetadataIdentity(relationship: RelationshipRecord): string {
  return JSON.stringify({
    role: relationship.role?.trim() || null,
    initialState: relationship.initialState === "inactive" ? "inactive" : "active",
    sourceIds: [...new Set((relationship.sourceIds ?? []).map((id) => id.trim()).filter(Boolean))],
    confidence: relationship.confidence ?? null,
    attributes: relationship.attributes ?? {},
  });
}

function commitOccurrenceComposer(detail: OccurrenceCommitDetail): void {
  try {
    if (detail.editTarget) {
      const { relationshipId } = detail.editTarget;
      const existingRelationship = state.relationships.find(
        (relationship) => String(relationship.id) === relationshipId,
      );
      const sentenceUnchanged = detail.text.trim() === detail.editTarget.initialText.trim();
      const metadataUnchanged =
        existingRelationship !== undefined &&
        relationshipMetadataIdentity(existingRelationship) ===
          composerMetadataIdentity(detail.metadata);
      if (sentenceUnchanged && metadataUnchanged) {
        els.occurrenceComposer.markCommitted();
        showStatus("Occurrence unchanged.");
        return;
      }

      const initialDraft = parseOccurrenceSentence(detail.editTarget.initialText);
      const initialPlace = initialDraft.place?.name ?? null;
      const nextPlace = detail.draft.place?.name ?? null;
      const placeName = initialPlace === nextPlace ? undefined : nextPlace;
      const initialTime = composerTimeIdentity(initialDraft.time);
      const nextTime = composerTimeIdentity(detail.draft.time);
      const time =
        initialTime === nextTime ? undefined : detail.draft.time ? composerTime(detail) : null;
      const categoryNames =
        composerTagsIdentity(initialDraft.options.categories) ===
        composerTagsIdentity(detail.draft.options.categories)
          ? undefined
          : detail.draft.options.categories;
      const tags =
        composerTagsIdentity(initialDraft.options.tags) ===
        composerTagsIdentity(detail.draft.options.tags)
          ? undefined
          : detail.draft.options.tags;

      const result = updateOccurrence(
        state,
        {
          relationshipId: detail.editTarget.relationshipId,
          itemId: detail.editTarget.itemId,
          subject: detail.draft.subject,
          object: detail.draft.object,
          predicate: detail.draft.predicate,
          placeName,
          longitude: detail.defaults.longitude,
          latitude: detail.defaults.latitude,
          accuracyMeters: detail.defaults.accuracyMeters,
          time,
          categoryNames,
          tags,
          role: detail.metadata.role,
          initialState: detail.metadata.initialState,
          sourceIds: detail.metadata.sourceIds,
          confidence: detail.metadata.confidence,
          attributes: detail.metadata.attributes,
          editedAt: new Date().toISOString(),
        },
        occurrenceAuthoringDependencies(),
      );

      state = result.state;
      persist();
      // Reset the dirty draft before renderAll refreshes the selected occurrence
      // so the composer accepts and reseeds from the newly committed baseline.
      els.occurrenceComposer.markCommitted();
      renderAll();
      showStatus(
        result.semanticReviewRequired
          ? "Occurrence updated. Review its evidence, confidence, and semantic context."
          : "Occurrence updated.",
      );
      return;
    }

    const result = authorOccurrence(
      state,
      {
        subject: detail.draft.subject,
        object: detail.draft.object,
        predicate: detail.draft.predicate,
        placeName: detail.draft.place?.name ?? detail.defaults.placeReference,
        longitude: detail.defaults.longitude,
        latitude: detail.defaults.latitude,
        accuracyMeters: detail.defaults.accuracyMeters,
        time: composerTime(detail),
        categoryNames: detail.draft.options.categories,
        tags: detail.draft.options.tags,
        activeStoryId: ui.activeStoryId,
        role: detail.metadata.role,
        initialState: detail.metadata.initialState,
        sourceIds: detail.metadata.sourceIds,
        confidence: detail.metadata.confidence,
        attributes: detail.metadata.attributes,
      },
      occurrenceAuthoringDependencies(),
    );

    state = result.state;
    persist();
    renderAll();
    els.occurrenceComposer.markCommitted();
    showStatus("Occurrence added.");
  } catch (error) {
    els.occurrenceComposer.setError(
      error instanceof Error ? error.message : "The occurrence could not be committed.",
    );
  }
}

function setEditorSurfaceOpen(open) {
  if (ui.importReviewOpen) return;
  const editing = Boolean(open);
  ui.mode = editing ? "edit" : "view";
  ui.editorOpen = editing;
  if (editing) {
    els.occurrenceComposer.hide();
    closeLargeUtilitySurfaces("editor");
    closeProjectMenu();
    closeFocusedEventForUtility();
  }
  syncApplicationSurfaces();
}

function setBrowserSurfaceOpen(open: boolean, restoreContext = false) {
  if (ui.mode === "edit" || ui.importReviewOpen) return;
  const resumeComposer = !open && ui.browserOpen && restoreContext && ui.resumeComposerAfterBrowse;
  if (open && !ui.browserOpen) ui.resumeComposerAfterBrowse = els.occurrenceComposer.active;
  ui.browserOpen = open;
  if (ui.browserOpen) {
    renderViewerGraphSearch();
    els.occurrenceComposer.hide();
    closeLargeUtilitySurfaces("browser");
    closeProjectMenu();
  } else {
    ui.resumeComposerAfterBrowse = false;
    // Dismissal returns to the suspended composer, with its draft intact.
    // Choosing another browser record closes without restoring the old context.
    if (resumeComposer && !readingMode) els.occurrenceComposer.show();
  }
  syncApplicationSurfaces();
  if (ui.browserOpen) {
    requestAnimationFrame(() => {
      if (!ui.browserOpen) return;
      const target = matchMedia("(pointer: coarse)").matches
        ? els.browserClose
        : els.viewerSearchQuery;
      target.focus({ preventScroll: true });
    });
  } else if (restoreContext && !resumeComposer) {
    els.browserToggle.focus({ preventScroll: true });
  }
}

function setInvestigationSurfaceOpen(open) {
  if (ui.mode === "edit" || ui.importReviewOpen) return;
  ui.investigationOpen = Boolean(open);
  if (ui.investigationOpen) {
    els.occurrenceComposer.hide();
    closeLargeUtilitySurfaces("investigation");
    closeProjectMenu();
    closeFocusedEventForUtility();
  }
  investigationWorkspace?.setOpen(ui.investigationOpen);
  syncApplicationSurfaces();
}

function setActivePanel(name, { open = true } = {}) {
  ui.activePanel = name;
  const editorLabels = {
    items: "Edit events and ranges",
    stories: "Edit stories",
    categories: "Edit categories",
    graph: "Edit graph data",
  };
  if (els.editorSurfaceTitle) els.editorSurfaceTitle.textContent = editorLabels[name] || "Edit";
  for (const tab of els.tabs) {
    const active = tab.dataset.panel === name;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
  }
  for (const panel of els.panels) panel.hidden = panel.id !== `panel-${name}`;
  if (open) setEditorSurfaceOpen(true);
}

function renderProjectMeta() {
  if (document.activeElement !== els.title) els.title.value = state.title;
  els.projectMenuTitle.textContent = state.title.trim() || "Untitled project";
  els.itemCount.textContent = `${state.items.length} ${state.items.length === 1 ? "item" : "items"}`;
  els.storyCount.textContent = `${state.stories.length} ${state.stories.length === 1 ? "story" : "stories"}`;
  els.categoryCount.textContent = `${state.categories.length} ${state.categories.length === 1 ? "category" : "categories"}`;
}

function fillCategorySelect(
  select: HTMLSelectElement,
  includeAll: boolean,
  selected: string,
): void {
  const options: HTMLOptionElement[] = [];
  if (includeAll) {
    const option = document.createElement("option");
    option.value = "all";
    option.textContent = "All categories";
    options.push(option);
  }
  for (const category of state.categories) {
    const option = document.createElement("option");
    option.value = category.id;
    option.textContent = category.name;
    options.push(option);
  }
  select.replaceChildren(...options);
  const valid = [...select.options].some((option) => option.value === selected);
  select.value = valid ? selected : includeAll ? "all" : state.categories[0]?.id || "";
}

function renderCategoryOptions() {
  const itemSelected = els.itemCategory.value || state.categories[0]?.id || "";
  fillCategorySelect(els.itemCategory, false, itemSelected);
  fillCategorySelect(els.categoryFilter, true, ui.categoryFilter);
  fillTagFilter();
}

/** Lists every tag label used in the project, so a chronology can be narrowed by source basis. */
function fillTagFilter(): void {
  const labels = [
    ...new Set(state.items.flatMap((item) => (item.tags || []).map((tag) => tag.label))),
  ].sort((a, b) => a.localeCompare(b));
  const all = document.createElement("option");
  all.value = "all";
  all.textContent = "All tags";
  const options = labels.map((label) => {
    const option = document.createElement("option");
    option.value = label;
    option.textContent = label;
    return option;
  });
  els.tagFilter.replaceChildren(all, ...options);
  if (!labels.includes(ui.tagFilter)) ui.tagFilter = "all";
  els.tagFilter.value = ui.tagFilter;
  els.tagFilter.hidden = labels.length === 0;
}

function fillItemStoryContext(selectedStoryId = "") {
  const noneOption = document.createElement("option");
  noneOption.value = "";
  noneOption.textContent = "No story";
  const options = [noneOption];
  for (const story of state.stories) {
    const option = document.createElement("option");
    option.value = story.id;
    option.textContent = story.title;
    options.push(option);
  }
  els.itemStoryContext.replaceChildren(...options);
  const preferred =
    selectedStoryId ||
    (!els.itemId.value && state.stories.some((story) => story.id === ui.activeStoryId)
      ? ui.activeStoryId
      : "") ||
    "";
  els.itemStoryContext.value = state.stories.some((story) => story.id === preferred)
    ? preferred
    : "";
}

function renderItemStoryContext() {
  fillItemStoryContext(els.itemStoryContext.value);
}

function renderBrowserStories() {
  const renderGroup = (
    stories: StoryRecord[],
    list: HTMLElement,
    count: HTMLElement,
    structural: boolean,
  ) => {
    count.textContent = String(stories.length);
    const kind = structural ? "structure" : "story";
    const cards: HTMLElement[] = stories.map((story): HTMLElement => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "browser-story-card";
      card.dataset.action = "focus-story";
      card.dataset.id = story.id;
      card.setAttribute("aria-label", `Open ${kind} ${story.title}`);
      card.setAttribute("aria-current", String(story.id === ui.activeStoryId));
      const title = document.createElement("strong");
      title.textContent = story.title;
      const meta = document.createElement("span");
      meta.className = "browser-story-meta";
      meta.textContent = structural
        ? `${storyGraphConfig(story)?.entityIds.length ?? 0} entities · ${storySpanLabel(story)}`
        : `${story.itemIds.length} ${story.itemIds.length === 1 ? "step" : "steps"} · ${storySpanLabel(story)}`;
      card.append(title, meta);
      if (story.description) {
        const description = document.createElement("span");
        description.className = "browser-story-description";
        description.textContent = story.description;
        card.append(description);
      }
      return card;
    });
    if (!cards.length) {
      const empty = document.createElement("p");
      empty.className = "browser-story-empty";
      empty.textContent = structural ? "No structures yet." : "No stories yet.";
      cards.push(empty);
    }
    list.replaceChildren(...cards);
  };
  renderGroup(
    state.stories.filter(
      (story) => !storyGraphConfig(story) && !isWalkthroughGuideStory(story.extensions),
    ),
    els.browserStoryList,
    els.browserStoryCount,
    false,
  );
  renderGroup(
    state.stories.filter((story) => storyGraphConfig(story)),
    els.browserStructureList,
    els.browserStructureCount,
    true,
  );
}

function renderTimelineList(visible: TimelineItemRecord[], activeStory: StoryRecord | null): void {
  if (activeStory) {
    const ordered = document.createElement("ol");
    ordered.className = "timeline-category-items story-order";
    ordered.replaceChildren(...visible.map((item) => renderItem(item, activeStory)));
    els.list.replaceChildren(ordered);
    return;
  }

  const groups: HTMLElement[] = [];
  for (const category of state.categories) {
    const items = visible.filter((item) => item.categoryId === category.id);
    if (!items.length) continue;
    const shell = document.createElement("div");
    shell.className = "timeline-category-shell";
    shell.dataset.categoryId = category.id;
    shell.style.setProperty("--category-color", semanticColorCss(category.color, "ambient"));

    const details = document.createElement("details");
    details.className = "timeline-category-group";
    details.dataset.categoryId = category.id;
    details.open = !ui.collapsedCategoryIds.has(category.id);
    details.style.setProperty("--category-color", semanticColorCss(category.color, "ambient"));

    const summary = document.createElement("summary");
    summary.className = "timeline-category-summary";
    const identity = document.createElement("span");
    identity.className = "timeline-category-summary-identity";
    const dot = document.createElement("span");
    dot.className = "category-dot";
    const name = document.createElement("strong");
    name.textContent = category.name;
    identity.append(dot, name);
    const count = document.createElement("span");
    count.className = "timeline-category-summary-count";
    count.textContent = `${items.length} ${items.length === 1 ? "item" : "items"}`;
    summary.append(identity, count);

    const list = document.createElement("ol");
    list.className = "timeline-category-items";
    list.replaceChildren(...items.map((item) => renderItem(item, null)));
    details.append(summary, list);
    const focus = actionButton("Focus", "focus-category", `Focus category ${category.name}`);
    focus.classList.add("timeline-category-focus");
    shell.append(details, focus);
    groups.push(shell);
  }
  els.list.replaceChildren(...groups);
}

function renderStoryStrip(): void {
  const guide = guideChip();
  const stories: StoryRecord[] = [];
  const structures: StoryRecord[] = [];
  const journeys: StoryRecord[] = [];
  const routeIds = new Set(
    state.places
      .filter(
        ({ geometry }) => geometry?.type === "LineString" || geometry?.type === "MultiLineString",
      )
      .map(({ id }) => id),
  );
  for (const story of state.stories) {
    if (isWalkthroughGuideStory(story.extensions) || story.extensions?.comparisonPreset === true)
      continue;
    if (storyGraphConfig(story)) structures.push(story);
    else if (!story.itemIds.length) continue;
    else if (
      story.placeIds.some((id) => routeIds.has(id)) ||
      (Array.isArray(story.extensions?.playbackLegs) && story.extensions.playbackLegs.length > 0) ||
      /^journey\b/i.test(story.title)
    )
      journeys.push(story);
    else stories.push(story);
  }
  const selectedIds = new Set(selectedStructures().map(({ story }) => story.id));
  const groups = [
    { label: "Stories", icon: "note", prefix: /^story\s*:\s*/i, stories },
    {
      label: "Structures",
      icon: "relation",
      prefix: /^(?:structure|organi[sz]ation|family)\s*:\s*/i,
      stories: structures,
    },
    { label: "Journeys", icon: "place", prefix: /^journey\s*:\s*/i, stories: journeys },
  ];
  els.storyStrip.hidden =
    (!guide && !groups.some((group) => group.stories.length)) ||
    Boolean(ui.activeStoryId && !selectedIds.size);
  const signature = JSON.stringify([
    Boolean(guide),
    groups.map(({ stories }) =>
      stories.map(({ id, title, description }) => [id, title, description]),
    ),
  ]);
  if (els.storyStrip.dataset.content !== signature) {
    els.storyStrip.dataset.content = signature;
    const rows = groups
      .filter((group) => group.stories.length)
      .map((group) => {
        const row = document.createElement("div");
        row.className = "story-strip-group";
        row.setAttribute("role", "group");
        row.setAttribute("aria-label", group.label);
        const label = document.createElement("span");
        label.className = "story-strip-label";
        label.textContent = group.label;
        row.append(label);
        for (const story of group.stories) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "story-strip-chip";
          const title = story.title.replace(group.prefix, "") || story.title;
          button.append(createIcon(group.icon), title);
          button.title = story.description ? story.title + " · " + story.description : story.title;
          if (group.label === "Structures") {
            button.dataset.structureId = story.id;
            button.addEventListener("click", () => toggleStructure(story.id));
          } else button.addEventListener("click", () => focusStory(story.id));
          row.append(button);
        }
        return row;
      });
    if (guide) {
      const row = document.createElement("div");
      row.className = "story-strip-group";
      row.append(guide);
      rows.unshift(row);
    }
    els.storyStrip.replaceChildren(...rows);
  }
  els.storyStrip
    .querySelector("#guide-toggle")
    ?.setAttribute("aria-expanded", String(guideUi.open));
  for (const button of els.storyStrip.querySelectorAll<HTMLButtonElement>("[data-structure-id]")) {
    button.setAttribute("aria-pressed", String(selectedIds.has(button.dataset.structureId ?? "")));
  }
}

// Guided overview: a project-level tour. It reads stories as chapters (see
// src/application/guided-overview.ts) and drives the same focus the timeline already has.
if (!customElements.get("lum-guide"))
  customElements.define("lum-guide", class extends GuidedOverviewElement {});
const guideUi = {
  open: false,
  signature: "",
  plan: null as GuidedOverview | null,
  autoOffered: false,
  currentEventId: null as string | null,
  edition: "walkthrough" as "walkthrough" | "chronology",
  returnFromStory: false,
};

function guideInput() {
  return {
    occurrences: state.items.map((item) => ({
      id: item.id,
      title: item.title,
      time: item.time,
      sourceIds: item.evidenceIds,
      attributes: (item.extensions?.eventComposition as Record<string, unknown> | undefined) ?? {},
    })),
    stories: state.stories.map((story) => ({
      id: story.id,
      title: story.title,
      description: story.description,
      occurrenceIds: story.itemIds,
      attributes: story.extensions ?? {},
    })),
  };
}

function syncGuide(): void {
  const panel = document.querySelector<GuidedOverviewElement>("#guide-panel");
  if (!panel) return;
  const input = guideInput();
  const signature = guideUi.edition + guideInputSignature(input);
  if (signature !== guideUi.signature) {
    guideUi.signature = signature;
    guideUi.plan = planGuidedOverview(input, guideUi.edition);
    const hasWalkthrough = input.stories.some((story) => isWalkthroughGuideStory(story.attributes));
    panel.heading = guideUi.plan.chapters.some((chapter) => chapter.walkthrough)
      ? "Five-minute walkthrough"
      : "Overview";
    panel.editionLabel = hasWalkthrough
      ? guideUi.edition === "walkthrough"
        ? "Full chronology"
        : "Five-minute walkthrough"
      : "";
    panel.labels = Object.fromEntries(
      [
        ...new Set([
          ...guideUi.plan.path.map(({ eventId }) => eventId),
          ...guideUi.plan.chapters.flatMap(
            (chapter) => chapter.walkthrough?.records.map(({ eventId }) => eventId) ?? [],
          ),
        ]),
      ].map((eventId) => {
        const item = getItem(eventId);
        return [eventId, { title: item?.title ?? eventId, when: (item?.start ?? "").slice(0, 10) }];
      }),
    );
    // A changed plan keeps the reader's place only if that waypoint is still the same step.
    const kept = panel.currentIndex === null ? null : guideUi.plan.path[panel.currentIndex];
    if (!kept || kept.eventId !== guideUi.currentEventId) panel.currentIndex = null;
    panel.plan = guideUi.plan;
  }
  const available = (guideUi.plan?.chapters.length ?? 0) > 0;
  if (!available || ui.activeStoryId) guideUi.open = false;
  // A project that curates its own chapters opens on the guide once; others keep the chip.
  if (
    available &&
    !ui.activeStoryId &&
    !guideUi.autoOffered &&
    state.stories.some((s) => s.extensions?.guide)
  ) {
    guideUi.autoOffered = true;
    guideUi.open = true;
  }
  panel.hidden = !guideUi.open;
  timelineView?.setGuideContext(
    guideUi.open ? guideRailContext(guideUi.plan, panel.currentIndex) : null,
  );
  document.querySelector("#guide-toggle")?.setAttribute("aria-expanded", String(guideUi.open));
}

function currentWalkthroughStop() {
  const panel = document.querySelector<GuidedOverviewElement>("#guide-panel");
  if (!guideUi.open || panel?.currentIndex == null) return undefined;
  const waypoint = guideUi.plan?.path[panel.currentIndex];
  return guideUi.plan?.chapters.find((chapter) => chapter.id === waypoint?.chapterId)?.walkthrough;
}

function syncGuideRoutes(): void {
  const routeId = currentWalkthroughStop()?.routeStoryId;
  syncJourneyRoutes(getStory(routeId ?? ui.activeStoryId));
}

function clearNavigationFocus(): void {
  if (playback) {
    playback = null;
    navigationController?.auto.stop();
  }
  closeOccurrenceReader();
  timelineView?.clearSelection({ transition: false });
  applicationSelection.clear();
  applicationEmphasis.reset();
}

function fitTimelineOverview(): void {
  timelineView?.fitAll();
  temporalGraphView?.fitToContent?.();
}

function closeGuide(): void {
  guideUi.open = false;
  guideUi.currentEventId = null;
  guideUi.returnFromStory = false;
  const panel = document.querySelector<GuidedOverviewElement>("#guide-panel");
  if (panel) {
    panel.currentIndex = null;
    panel.chaptersOpen = true;
  }
  syncGuide();
  clearNavigationFocus();
  syncGuideRoutes();
  fitTimelineOverview();
  document.querySelector<HTMLElement>("#guide-toggle")?.focus({ preventScroll: true });
}

// The guide opens from the first chip of the story strip, so the crowded dock gains no button.
function guideChip(): HTMLButtonElement | null {
  if ((guideUi.plan?.chapters.length ?? 0) === 0) return null;
  const button = document.createElement("button");
  button.type = "button";
  button.id = "guide-toggle";
  button.className = "story-strip-chip story-strip-guide";
  button.append(createIcon("flag"), "Guide");
  button.title = "Guided overview";
  button.setAttribute("aria-controls", "guide-panel");
  button.setAttribute("aria-expanded", String(guideUi.open));
  button.addEventListener("click", () => {
    if (guideUi.open) closeGuide();
    else {
      guideUi.open = true;
      if (playback) {
        playback = null;
        navigationController?.auto.stop();
      }
      syncGuide();
    }
  });
  return button;
}

document.querySelector("#guide-panel")?.addEventListener("guide-close", closeGuide);
async function focusGuideWaypoint(
  panel: GuidedOverviewElement,
  eventId: string,
  index: number,
): Promise<void> {
  const waypoint = guideUi.plan?.path[index];
  if (!waypoint || waypoint.eventId !== eventId) return;
  const direction = panel.currentIndex !== null && index < panel.currentIndex ? -1 : 1;
  panel.currentIndex = index;
  guideUi.currentEventId = eventId;
  // The chapter list collapses through Lit. Fit the waypoint after that update
  // has given the map its compact guide layout, even with reduced motion.
  await panel.updateComplete;
  if (!guideUi.open || panel.currentIndex !== index || guideUi.plan?.path[index] !== waypoint)
    return;
  timelineView?.setGuideContext(guideRailContext(guideUi.plan, index));
  closeOccurrenceReader();
  syncGuideRoutes();
  focusGuideRecord({ eventId }, direction, waypoint.extent);
  const stop = currentWalkthroughStop();
  if (stop?.routeStoryId) temporalGraphView?.fitStoryRoutes?.();
  else if (stop?.fitComparison) temporalGraphView?.fitToContent?.();
}

function focusGuideRecord(
  record: GuideRecord,
  direction = 1,
  waypointExtent?: { from: number; to: number },
): void {
  const stop = currentWalkthroughStop();
  const compared = stop?.compareIds.includes(record.eventId) ? stop : undefined;
  const frame = compared?.frame ?? waypointExtent;
  // Use the reader's existing comparison scope. The focused record remains the single selection.
  if (stop) timelineView?.setPicked(new Set(compared?.compareIds ?? []));
  timelineView?.focusItem(record.eventId, {
    direction,
    momentId: record.momentId,
    extent: frame ? { start: frame.from, end: frame.to } : undefined,
  });
}

document.querySelector("#guide-panel")?.addEventListener("guide-focus", (event) => {
  const { eventId, index } = (event as CustomEvent<GuideFocusDetail>).detail;
  void focusGuideWaypoint(event.currentTarget as GuidedOverviewElement, eventId, index);
});

document.querySelector("#guide-panel")?.addEventListener("guide-record", (event) => {
  if (!currentWalkthroughStop()) return;
  closeOccurrenceReader();
  focusGuideRecord((event as CustomEvent<GuideRecord>).detail);
});

function restoreGuideStop(): void {
  const panel = document.querySelector<GuidedOverviewElement>("#guide-panel");
  if (panel?.currentIndex == null) return;
  const waypoint = guideUi.plan?.path[panel.currentIndex];
  if (waypoint) void focusGuideWaypoint(panel, waypoint.eventId, waypoint.index);
}

document.querySelector("#guide-panel")?.addEventListener("guide-return", restoreGuideStop);
document.querySelector("#guide-panel")?.addEventListener("guide-fit-route", () => {
  if (currentWalkthroughStop()?.routeStoryId) temporalGraphView?.fitStoryRoutes?.();
});
document.querySelector("#guide-panel")?.addEventListener("guide-read", (event) => {
  const { eventId } = (event as CustomEvent<GuideRecord>).detail;
  if (currentWalkthroughStop()) openOccurrenceReader(eventId);
});
document.querySelector("#guide-panel")?.addEventListener("guide-edition", (event) => {
  const panel = event.currentTarget as GuidedOverviewElement;
  guideUi.edition = guideUi.edition === "walkthrough" ? "chronology" : "walkthrough";
  guideUi.currentEventId = null;
  panel.currentIndex = null;
  clearNavigationFocus();
  syncGuide();
  syncGuideRoutes();
  fitTimelineOverview();
});

document.querySelector("#guide-panel")?.addEventListener("guide-explore", (event) => {
  const { storyIds } = (event as CustomEvent<GuideExploration>).detail;
  if (!currentWalkthroughStop() || !storyIds.length) return;
  guideUi.returnFromStory = true;
  clearNavigationFocus();
  focusStory(storyIds[0]);
  for (const id of storyIds.slice(1)) {
    const story = getStory(id);
    if (story && storyGraphConfig(story) && !ui.structureIds.has(id)) toggleStructure(id);
  }
});

els.timelineViewRoot.addEventListener("timelineguideactivate", (event) => {
  const { eventId, chapterId } = (event as CustomEvent<{ eventId: string; chapterId: string }>)
    .detail;
  const panel = document.querySelector<GuidedOverviewElement>("#guide-panel");
  if (!panel || !guideUi.open || !guideUi.plan) return;
  void focusGuideWaypoint(panel, eventId, guideWaypointIndex(guideUi.plan, eventId, chapterId));
});

function renderTimeline() {
  queueView();
  syncGuide();
  renderBrowserStories();
  renderStoryStrip();
  if (!els.readingHint.hidden && state.items.length === 0) els.readingHint.hidden = true;
  const activeStory = getStory(ui.activeStoryId);
  const structures = selectedStructures();
  const structure = structures.length > 0;
  if (els.presentationStage)
    els.presentationStage.dataset.displayMode = structure
      ? "structures"
      : activeStory
        ? "stories"
        : "explore";
  syncStoryChart();
  const visible = getVisibleItems();
  if (playback && (playback.scope !== playbackScope() || playback.items !== state.items)) {
    playback = null;
    navigationController?.auto.stop();
  }
  if (structure) syncJourneyRoutes(null);
  else syncGuideRoutes();
  els.visibleCount.textContent = `${visible.length} shown`;
  els.empty.hidden = state.items.length > 0;
  els.filteredEmpty.hidden = state.items.length === 0 || visible.length > 0;
  els.list.hidden = visible.length === 0;

  if (activeStory) {
    ui.storyCursor = Math.max(
      0,
      Math.min(ui.storyCursor, Math.max(activeStory.itemIds.length - 1, 0)),
    );
    els.storyFocus.hidden = false;
    els.storyFocus.toggleAttribute("data-structure", structure);
    els.storyFocusTitle.textContent = activeStory.title;
    els.storyFocusTitle.title = activeStory.title;
    els.storyFocusPosition.hidden = Boolean(structure);
    els.storyPrev.hidden = Boolean(structure);
    els.storyNext.hidden = Boolean(structure);
    setSemanticControlIcon(
      els.storyExit,
      "close",
      guideUi.returnFromStory ? "Back to Guide" : structure ? "Exit structures" : "Exit story",
    );
    els.storyFocusDescription.textContent =
      activeStory.description ||
      (structure
        ? "Navigate the timeline to explore how these relationships change."
        : "Only the items selected for this story are shown, in narrative order.");
    els.storyFocusPosition.textContent = activeStory.itemIds.length
      ? `${ui.storyCursor + 1} / ${activeStory.itemIds.length}`
      : "0 / 0";
    els.storyPrev.disabled = ui.storyCursor <= 0;
    els.storyNext.disabled = ui.storyCursor >= activeStory.itemIds.length - 1;
  } else {
    els.storyFocus.hidden = true;
  }

  renderTimelineList(visible, structure ? null : activeStory);

  const storyCurrentId = structure ? null : activeStory?.itemIds[ui.storyCursor] || null;
  const neighborhoodCache = new Map<string, unknown>();
  const graphInput = {
    entities: state.entities,
    relationships: state.relationships,
    occurrences: canonicalProjectionOccurrences(),
    items: state.items,
    stories: state.stories,
  };
  const relationshipById = new Map(
    state.relationships.map((relationship) => [relationship.id, relationship]),
  );
  const entityById = new Map(state.entities.map((entity) => [entity.id, entity]));
  const evidenceById = new Map(state.evidence.map((record) => [record.id, record.title]));
  const representedRelationshipIds = new Set(
    state.relationships
      .filter((relationship) =>
        (relationship.itemIds || []).some((itemId) =>
          state.items.some((item) => String(item.id) === String(itemId)),
        ),
      )
      .map((relationship) => String(relationship.id)),
  );
  const relationshipOccurrences = projectTimelineOccurrences({
    entities: state.entities,
    relationships: state.relationships,
  });
  const searchNeedle = ui.search.trim().toLocaleLowerCase();
  const structureRelationshipIds = structure
    ? new Set(structures.flatMap(({ graph }) => structureRelationships(graph).map(({ id }) => id)))
    : undefined;
  const chartRelationshipIds = new Set(
    state.stories.flatMap((story) => {
      const config = storyGraphConfig(story);
      return config ? structureRelationships(config).map((relationship) => relationship.id) : [];
    }),
  );
  // Scope rendered material only; the complete projection above still drives canonical activation.
  const scopedRelationshipOccurrences = projectTimelineOccurrences(
    {
      entities: state.entities,
      relationships: state.relationships,
    },
    {
      chartRelationshipIds,
      structureRelationshipIds,
      showPeriods: ui.showPeriods || Boolean(searchNeedle),
    },
  );
  const derivedTimelineOccurrences =
    (activeStory && !structure) || ui.categoryFilter !== "all"
      ? []
      : scopedRelationshipOccurrences.filter((occurrence) => {
          if (representedRelationshipIds.has(occurrence.relationshipId)) return false;
          if (!searchNeedle) return true;
          return [
            occurrence.title,
            occurrence.predicate,
            occurrence.subjectName,
            occurrence.objectName,
          ]
            .join(" ")
            .toLocaleLowerCase()
            .includes(searchNeedle);
        });

  const canonicalItemOccurrences = canonicalProjectionOccurrences();
  const groupedRelationshipIds = new Set(
    canonicalItemOccurrences.flatMap((occurrence) => occurrence.relationshipIds),
  );
  const canonicalActivationOccurrences = [
    ...canonicalItemOccurrences.map(({ id, start, end }) => ({ id, start, end })),
    ...relationshipOccurrences
      .filter((occurrence) => !groupedRelationshipIds.has(occurrence.relationshipId))
      .map((occurrence) => ({
        id: occurrence.occurrenceId,
        start: occurrence.start,
        end: occurrence.end ?? occurrence.start,
      })),
  ];

  const axisItems =
    structure && activeStory
      ? storyTimelineItems(activeStory)
      : state.items.filter(
          (item) =>
            activeStory ||
            ui.showPeriods ||
            searchNeedle ||
            item.kind !== "range" ||
            item.id === timelineView?.focusedItemId?.() ||
            !isLongPeriod({
              start: temporal.sortKey(item.time?.start || item.start),
              end: temporal.sortKey(item.time?.end || item.end),
            }),
        );
  const axisRelationshipOccurrences = structure
    ? scopedRelationshipOccurrences
    : scopedRelationshipOccurrences.filter(
        (occurrence) => !representedRelationshipIds.has(occurrence.relationshipId),
      );
  const allTimelineCoordinates = [
    ...axisItems.flatMap((item) => {
      const coordinates = [temporal.sortKey(item.time?.start || item.start)];
      if (item.end || item.time?.end)
        coordinates.push(temporal.sortKey(item.time?.end || item.end));
      return coordinates.filter(Number.isFinite);
    }),
    ...axisRelationshipOccurrences.flatMap((occurrence) =>
      occurrence.end === null ? [occurrence.start] : [occurrence.start, occurrence.end],
    ),
  ].filter(Number.isFinite);

  const visibleItemIds = new Set(visible.map((item) => item.id));
  const visibleRelationshipIds = new Set(
    derivedTimelineOccurrences.map((occurrence) => occurrence.relationshipId),
  );
  const scopedRelationshipIds = new Set(
    scopedRelationshipOccurrences.map((occurrence) => occurrence.relationshipId),
  );
  for (const relationship of state.relationships) {
    if (
      scopedRelationshipIds.has(relationship.id) &&
      (relationship.itemIds || []).some((id) => visibleItemIds.has(id)) &&
      (!structureRelationshipIds || structureRelationshipIds.has(relationship.id))
    ) {
      visibleRelationshipIds.add(relationship.id);
    }
  }
  const authoredParents = authoredParentIds(state.items);
  try {
    timelineView?.setItems(
      [
        ...visible.map((item) => {
          const category = getCategory(item.categoryId);
          const lumProject = item.extensions?.lumProject;
          const participantIds =
            lumProject && typeof lumProject === "object" && "participantEntityIds" in lumProject
              ? lumProject.participantEntityIds
              : undefined;
          const primaryRelationship = state.relationships.find((candidate) =>
            (candidate.itemIds || []).some((id) => String(id) === String(item.id)),
          );
          const itemTime = temporal.sortKey(item.time?.start || item.start);
          const eventViewport = Number.isFinite(itemTime)
            ? { start: itemTime, end: itemTime }
            : timelineView?.getViewport?.();
          return {
            id: item.id,
            relationshipId: primaryRelationship ? String(primaryRelationship.id) : undefined,
            composition: primaryRelationship
              ? occurrenceCompositionForRelationship(primaryRelationship, String(item.id))
              : undefined,
            precisionReasons: [
              ...(auditTimelinePrecision({ items: [item] }).flags[0]?.reasons ?? []),
            ],
            ...eventCompositionForItem(item, authoredParents),
            ...(Array.isArray(participantIds)
              ? { participantIds: participantIds.map(String) }
              : {}),
            kind: item.kind,
            title: item.title,
            description: item.description,
            categoryName: category.name,
            color: semanticColorCss(category.color, "active"),
            start: temporal.sortKey(item.time?.start || item.start),
            end: item.end ? temporal.sortKey(item.time?.end || item.end) : null,
            startLabel: formatDateInline(item.start),
            endLabel: item.end ? formatDateInline(item.end) : "",
            recordedStartLabel: recordedBoundary(item.time?.start, item.start),
            recordedEndLabel: item.time?.openEnd
              ? undefined
              : recordedBoundary(item.time?.end, item.end),
            locationName:
              placeForItem(item.id)?.name || placeForItem(item.id)?.geographicIdentifier || "",
            location: placeForItem(item.id) || null,
            media: item.media || [],
            tags: item.tags || [],
            layoutVariant: item.presentation?.variant || "hero-split",
            terminalShape: item.presentation?.terminalShape || "rounded",
            connectorStyle: item.presentation?.connectorStyle || "solid",
            connectorRouting: item.presentation?.connectorRouting || "straight",
            connectorWeight: item.presentation?.connectorWeight || "normal",
            connectorEndpoint: item.presentation?.connectorEndpoint || "none",
            lane: Number.isInteger(item.presentation?.lane) ? item.presentation.lane : null,
            evidence: (item.evidenceIds || [])
              .map((id) => state.evidence.find((record) => record.id === id))
              .filter(Boolean),
            relations: state.relationships
              .filter((relationship) =>
                (relationship.itemIds || []).some((id) => String(id) === String(item.id)),
              )
              .map((relationship) => ({
                id: relationship.id,
                predicate: relationship.predicate,
                role: relationship.role || "",
                subjectId: relationship.subjectId,
                objectId: relationship.objectId,
                subjectName: entityOrItemName(relationship.subjectId),
                objectName: entityOrItemName(relationship.objectId),
                time: relationship.time || null,
              })),
            relationChanges: (item.relationChanges || []).map((change) => {
              const relationship = relationshipById.get(change.relationshipId);
              return {
                ...change,
                predicate: change.predicate || relationship?.predicate || "",
                subjectName: relationship ? entityOrItemName(relationship.subjectId) : "",
                objectName: relationship ? entityOrItemName(relationship.objectId) : "",
              };
            }),
            graphContext: (() => {
              try {
                return graph.neighborhoodGraph(graphInput, item.id, eventViewport, {
                  depth: 1,
                  limit: 28,
                  cache: neighborhoodCache,
                });
              } catch (error) {
                console.error("Failed to generate neighborhood graph:", error);
                return { nodes: [], edges: [] };
              }
            })(),
          };
        }),
        ...derivedTimelineOccurrences.map((occurrence) => {
          const relationship = relationshipById.get(occurrence.relationshipId);
          const place = occurrence.placeId
            ? state.places.find((candidate) => String(candidate.id) === occurrence.placeId) || null
            : null;
          const eventViewport = {
            start: occurrence.start,
            end: occurrence.end ?? occurrence.start,
          };
          return {
            id: occurrence.occurrenceId,
            relationshipId: occurrence.relationshipId,
            composition: relationship
              ? occurrenceCompositionForRelationship(relationship, null)
              : undefined,
            kind: occurrence.end === null ? "event" : "range",
            title: occurrence.title,
            description: relationship?.role
              ? `${occurrence.subjectName} ${occurrence.predicate} ${occurrence.objectName} · ${relationship.role}`
              : `${occurrence.subjectName} ${occurrence.predicate} ${occurrence.objectName}`,
            categoryName: "Relation",
            color: "var(--accent)",
            start: occurrence.start,
            end: occurrence.end,
            startLabel: occurrence.startLabel,
            endLabel: occurrence.endLabel,
            recordedStartLabel: recordedBoundary(relationship?.time?.start, occurrence.startLabel),
            recordedEndLabel: relationship?.time?.openEnd
              ? undefined
              : recordedBoundary(relationship?.time?.end, occurrence.endLabel),
            locationName: place?.name || place?.geographicIdentifier || "",
            location: place,
            media: [],
            tags: [],
            layoutVariant: "hero-split",
            terminalShape: "rounded",
            connectorStyle: "solid",
            connectorRouting: "straight",
            connectorWeight: "normal",
            connectorEndpoint: "none",
            lane: null,
            editable: false,
            evidence: [],
            relations: relationship
              ? [
                  {
                    id: relationship.id,
                    predicate: relationship.predicate,
                    role: relationship.role || "",
                    subjectId: relationship.subjectId,
                    objectId: relationship.objectId,
                    subjectName: occurrence.subjectName,
                    objectName: occurrence.objectName,
                    time: relationship.time || null,
                  },
                ]
              : [],
            relationChanges: [],
            graphContext: (() => {
              try {
                return graph.neighborhoodGraph(
                  graphInput,
                  occurrence.relationshipId,
                  eventViewport,
                  { depth: 1, limit: 28 },
                );
              } catch (error) {
                console.error("Failed to generate relationship occurrence graph:", error);
                return { nodes: [], edges: [] };
              }
            })(),
          };
        }),
      ],
      {
        focusId: storyCurrentId,
        allCoordinates: allTimelineCoordinates,
        relationships: (() => {
          try {
            return graph
              .temporalRelationProjection(state.relationships, temporal)
              .filter((band) => visibleRelationshipIds.has(band.id))
              .flatMap((band) => {
                const relationship = relationshipById.get(band.id);
                if (!relationship) return [];
                const mark = relationshipRailMark(relationship.time, band.start, band.end);
                if (!mark) return [];
                const subject =
                  entityById.get(relationship.subjectId)?.name ?? relationship.subjectId;
                const object = entityById.get(relationship.objectId)?.name ?? relationship.objectId;
                const style = {
                  predicate: relationship.predicate,
                  attributes: relationship.attributes,
                };
                const light = worldEdgeStyle(style, WORLD_LIGHT_PALETTE).color;
                const dark = worldEdgeStyle(style, WORLD_DARK_PALETTE).color;
                return [
                  {
                    ...band,
                    mark,
                    title: [subject, relationship.predicate, object].join(" "),
                    context: [
                      relationship.attributes?.description,
                      relationship.attributes?.note,
                      relationship.role,
                    ].find(
                      (value): value is string =>
                        typeof value === "string" && Boolean(value.trim()),
                    ),
                    recordedStartLabel: recordedBoundary(relationship.time?.start),
                    recordedEndLabel: relationship.time?.openEnd
                      ? undefined
                      : recordedBoundary(relationship.time?.end),
                    sourceTitles: (relationship.sourceIds ?? []).flatMap((id) => {
                      const title = evidenceById.get(id);
                      return title ? [title] : [];
                    }),
                    color: `light-dark(${light}, ${dark})`,
                  },
                ];
              });
          } catch (error) {
            console.error("Failed to generate temporal relation projection:", error);
            return [];
          }
        })(),
        occurrences: canonicalActivationOccurrences,
      },
    );
  } catch (error) {
    console.error("Failed to set timeline items:", error);
  }
}

function renderItem(item, activeStory) {
  const category = getCategory(item.categoryId);
  const li = document.createElement("li");
  li.className = `timeline-item${item.kind === "range" ? " is-range" : ""}`;
  li.dataset.id = item.id;
  li.style.setProperty("--category-color", semanticColorCss(category.color, "ambient"));

  let storyIndex = -1;
  if (activeStory) {
    storyIndex = activeStory.itemIds.indexOf(item.id);
    const currentId = activeStory.itemIds[ui.storyCursor];
    li.classList.toggle("is-current", item.id === currentId);
    li.classList.toggle("story-dimmed", item.id !== currentId);
  }

  const dateWrap = document.createElement("div");
  dateWrap.className = "timeline-date";
  const start = formatDateParts(item.start);
  const startDate = document.createElement("strong");
  startDate.textContent = start.date;
  dateWrap.append(startDate);
  const detail = document.createElement("span");
  if (item.kind === "range") {
    detail.textContent = `${start.time ? `${start.time} · ` : ""}→ ${formatDateInline(item.end)}`;
    detail.className = "range-end";
  } else {
    detail.textContent = start.time;
  }
  if (detail.textContent) dateWrap.append(detail);

  const marker = document.createElement("div");
  marker.className = "timeline-marker";
  marker.setAttribute("aria-hidden", "true");

  const card = document.createElement("article");
  card.className = "timeline-card";

  const top = document.createElement("div");
  top.className = "timeline-card-top";
  const heading = document.createElement("h3");
  heading.textContent = item.title;
  const actions = document.createElement("div");
  actions.className = "card-actions";

  if (activeStory && storyIndex !== ui.storyCursor) {
    const focus = actionButton("Focus", "story-focus", `Focus ${item.title}`);
    focus.dataset.storyIndex = String(storyIndex);
    actions.append(focus);
  }
  actions.append(actionButton("Focus", "focus-item", `Focus ${item.title}`));
  top.append(heading, actions);

  const firstMedia = item.media?.[0];
  if (firstMedia) {
    const thumb = document.createElement("img");
    thumb.className = "timeline-card-media";
    thumb.src = firstMedia.src;
    thumb.alt = firstMedia.alt || "";
    thumb.loading = "lazy";
    card.append(thumb);
  }
  card.append(top);

  if (item.description) {
    const description = document.createElement("p");
    description.textContent = item.description;
    card.append(description);
  }

  const meta = document.createElement("div");
  meta.className = "card-meta";
  const categoryBadge = document.createElement("span");
  categoryBadge.className = "category";
  categoryBadge.style.setProperty("--category-color", semanticColorCss(category.color, "ambient"));
  categoryBadge.textContent = category.name;
  const kindBadge = document.createElement("span");
  kindBadge.className = "kind-badge";
  kindBadge.textContent = item.kind;
  meta.append(categoryBadge, kindBadge);

  const itemPlace = placeForItem(item.id);
  const locationLabel = itemPlace?.name || itemPlace?.geographicIdentifier;
  if (locationLabel) {
    const placeBadge = document.createElement("span");
    placeBadge.className = "location-badge";
    placeBadge.textContent = locationLabel;
    meta.append(placeBadge);
  }

  for (const tag of item.tags || []) {
    const tagElement = presentation.createTag(tag);
    if (tagElement) meta.append(tagElement);
  }

  const evidenceCount = item.evidenceIds?.length || 0;
  if (evidenceCount) {
    const evidenceBadge = document.createElement("span");
    evidenceBadge.className = "evidence-count-badge";
    evidenceBadge.textContent = `${evidenceCount} ${evidenceCount === 1 ? "source" : "sources"}`;
    meta.append(evidenceBadge);
  }

  if (activeStory && storyIndex >= 0) {
    const step = document.createElement("span");
    step.className = "story-step";
    step.textContent = `Story step ${storyIndex + 1}`;
    meta.append(step);
  } else {
    const memberships = storyMembershipCount(item.id);
    if (memberships) {
      const membership = document.createElement("span");
      membership.className = "story-membership";
      membership.textContent = `In ${memberships} ${memberships === 1 ? "story" : "stories"}`;
      meta.append(membership);
    }
  }
  card.append(meta);
  li.append(dateWrap, marker, card);
  return li;
}

function actionButton(label, action, ariaLabel, extraClass = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `icon-button ${extraClass}`.trim();
  button.dataset.action = action;
  button.textContent = label;
  button.setAttribute("aria-label", ariaLabel);
  return button;
}

function fillTimeZoneOptions() {
  const zones = temporal.supportedTimeZones();
  const options = zones.map((zone) => {
    const option = document.createElement("option");
    option.value = zone;
    return option;
  });
  els.timeZoneOptions.replaceChildren(...options);
}

function configureTemporalEndpoint(prefix) {
  const precision = els[`item${prefix}Precision`].value;
  const timeField = els[`item${prefix}TimeField`];
  const zoneField = els[`item${prefix}ZoneField`];
  const timeInput = els[`item${prefix}Time`];
  const hasClock = !["millennium", "century", "decade", "year", "month", "day"].includes(precision);

  timeField.hidden = !hasClock;
  zoneField.hidden = !hasClock;
  timeInput.required = hasClock;
  timeInput.step = precision === "millisecond" ? "0.001" : precision === "second" ? "1" : "60";

  if (!hasClock) {
    timeInput.value = "";
  } else if (!els[`item${prefix}Zone`].value && localTimeZone) {
    els[`item${prefix}Zone`].value = localTimeZone;
  }
}

function endpointFromForm(prefix) {
  return temporal.buildEndpoint({
    date: els[`item${prefix}Date`].value,
    time: els[`item${prefix}Time`].value,
    precision: els[`item${prefix}Precision`].value,
    certainty: els[`item${prefix}Certainty`].value,
    timeZone: els[`item${prefix}Zone`].value,
  });
}

function setEndpointForm(prefix, endpointOrValue) {
  const parts = temporal.formParts(endpointOrValue);
  els[`item${prefix}Date`].value = parts.date;
  els[`item${prefix}Time`].value = parts.time;
  els[`item${prefix}Precision`].value = parts.precision;
  els[`item${prefix}Certainty`].value = parts.certainty;
  els[`item${prefix}Zone`].value = parts.timeZone;
  configureTemporalEndpoint(prefix);
}

function mediaRowParts(row) {
  const inputs = [...row.querySelectorAll("input")];
  return {
    src: inputs.find((input) => input.type === "url"),
    alt: inputs.find((input) => input.id.endsWith("-alt")),
    caption: inputs.find((input) => input.id.endsWith("-caption")),
  };
}

function tagRowParts(row: HTMLElement) {
  return {
    label: requiredDescendant<HTMLInputElement>(row, 'input[id$="-label"]'),
    icon: requiredDescendant<HTMLInputElement>(row, 'input[id$="-icon"]'),
    hue: requiredDescendant<HTMLInputElement>(row, 'input[type="range"]'),
    hueNumber: requiredDescendant<HTMLInputElement>(row, 'input[id$="-hue-number"]'),
    output: requiredDescendant<HTMLOutputElement>(row, "output"),
  };
}

function collectMediaForm() {
  const media: MediaRecord[] = [];
  for (const row of els.itemMediaRows) {
    const parts = mediaRowParts(row);
    const src = parts.src.value.trim();
    const alt = parts.alt.value.trim();
    const caption = parts.caption.value.trim();
    if (!src) continue;
    if (!alt) throw new Error("Every event photo needs alt text.");
    media.push({
      src,
      alt,
      caption,
      ...(row.dataset.momentId ? { momentId: row.dataset.momentId } : {}),
    });
  }
  const normalized = presentation.normalizeMedia(media);
  if (normalized.length !== media.length) {
    throw new Error("One or more event photo URLs are not supported.");
  }
  return normalized;
}

function appendMediaRow() {
  const template = els.itemMediaRows[0];
  if (!template?.parentElement) throw new Error("Missing photo editor template.");
  const parent = template.parentElement;
  const row = template.cloneNode(true) as HTMLElement;
  const slot = els.itemMediaRows.length + 1;
  row.dataset.mediaSlot = String(slot);
  delete row.dataset.momentId;
  requiredDescendant<HTMLElement>(row, "p").textContent = `Photo ${slot}`;
  for (const input of row.querySelectorAll("input")) {
    input.id = input.id.replace(/item-media-\d+-/, `item-media-${slot}-`);
    input.value = "";
  }
  parent.append(row);
  els.itemMediaRows.push(row);
  return row;
}

function fillMediaForm(media) {
  const normalized = presentation.normalizeMedia(media);
  const slotCount = Math.max(3, normalized.length);
  while (els.itemMediaRows.length < slotCount) appendMediaRow();
  while (els.itemMediaRows.length > slotCount) els.itemMediaRows.pop()?.remove();
  els.itemMediaRows.forEach((row, index) => {
    const parts = mediaRowParts(row);
    const entry = normalized[index];
    parts.src.value = entry?.src || "";
    parts.alt.value = entry?.alt || "";
    parts.caption.value = entry?.caption || "";
    if (entry?.momentId) row.dataset.momentId = entry.momentId;
    else delete row.dataset.momentId;
  });
  els.itemMediaDetails.open = normalized.length > 0;
}

function collectTagForm() {
  const tags: TagRecord[] = [];
  for (const row of els.itemTagRows) {
    const parts = tagRowParts(row);
    const label = parts.label.value.trim();
    if (!label) continue;
    const rawIcon = parts.icon.value.trim();
    const icon = rawIcon ? normalizeSemanticIconName(rawIcon) : "note";
    if (rawIcon && !icon) {
      throw new Error(`Unsupported semantic icon “${rawIcon}”.`);
    }
    tags.push({
      label,
      icon: icon ?? "note",
      hue: Number(parts.hue.value),
    });
  }
  return presentation.normalizeTags(tags);
}

function updateTagHuePreview(
  row: HTMLElement,
  source: HTMLInputElement = tagRowParts(row).hue,
): void {
  const parts = tagRowParts(row);
  if (source === parts.hueNumber && !parts.hueNumber.value.trim()) return;
  const hue = presentation.normalizeHue(source.value);
  parts.hue.value = String(hue);
  parts.hueNumber.value = String(hue);
  parts.output.value = `${hue}°`;
  row.style.setProperty("--tag-hue", String(hue));
}

function fillTagForm(tags) {
  const normalized = presentation.normalizeTags(tags);
  els.itemTagRows.forEach((row, index) => {
    const parts = tagRowParts(row);
    const entry = normalized[index];
    parts.label.value = entry?.label || "";
    parts.icon.value = entry?.icon || "note";
    parts.hue.value = String(entry?.hue ?? Number(parts.hue.defaultValue || 30));
    parts.hueNumber.value = parts.hue.value;
    updateTagHuePreview(row);
  });
  els.itemTagsDetails.open = normalized.length > 0;
}

function relationChangeRowParts(row: HTMLElement) {
  return {
    relationship: requiredDescendant<HTMLSelectElement>(row, 'select[id$="-relation"]'),
    operation: requiredDescendant<HTMLSelectElement>(row, 'select[id$="-operation"]'),
    predicate: requiredDescendant<HTMLInputElement>(row, 'input[id$="-predicate"]'),
    role: requiredDescendant<HTMLInputElement>(row, 'input[id$="-role"]'),
    properties: requiredDescendant<HTMLTextAreaElement>(row, 'textarea[id$="-properties"]'),
  };
}

function fillRelationChangeOptions(select, selected = "") {
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "No relation change";
  const options = [placeholder];
  for (const relationship of state.relationships) {
    const option = document.createElement("option");
    option.value = relationship.id;
    option.textContent = `${entityOrItemName(relationship.subjectId)} —${relationship.predicate}→ ${entityOrItemName(relationship.objectId)}`;
    options.push(option);
  }
  select.replaceChildren(...options);
  select.value = options.some((option) => option.value === selected) ? selected : "";
}

function collectRelationChangeForm() {
  const changes: RelationChangeRecord[] = [];
  const seen = new Set();
  for (const row of els.itemRelationChangeRows) {
    const parts = relationChangeRowParts(row);
    const relationshipId = parts.relationship.value;
    if (!relationshipId) continue;
    if (seen.has(relationshipId))
      throw new Error("An event can define only one change per relation.");
    seen.add(relationshipId);
    const operation = ["activate", "deactivate", "update"].includes(parts.operation.value)
      ? parts.operation.value
      : "update";
    const change = {
      relationshipId,
      operation,
      predicate: "",
      role: "",
      properties: {},
    };
    if (operation === "update") {
      change.predicate = parts.predicate.value.trim().slice(0, 120);
      if (change.predicate) {
        const predicateValidation = graph.validateActionPredicate(change.predicate);
        if (!predicateValidation.valid) throw new Error(predicateValidation.message);
      }
      change.role = parts.role.value.trim().slice(0, 120);
      change.properties = parseJsonObject(parts.properties.value, "Relation property patch");
      const duplicateContextKey = Object.keys(change.properties).find(graph.contextPropertyKey);
      if (duplicateContextKey) {
        throw new Error(
          `Relation property “${duplicateContextKey}” duplicates structured context. Time and place must use the edge's canonical fields.`,
        );
      }
    }
    changes.push(change);
  }
  const existing = getItem(els.itemId.value)?.relationChanges || [];
  const overflow = existing.slice(els.itemRelationChangeRows.length);
  return graph.normalizeRelationChanges([...changes, ...overflow]);
}

function fillRelationChangeForm(item) {
  const changes = graph.normalizeRelationChanges(item?.relationChanges);
  els.itemRelationChangeRows.forEach((row, index) => {
    const parts = relationChangeRowParts(row);
    const change = changes[index];
    fillRelationChangeOptions(parts.relationship, change?.relationshipId || "");
    parts.operation.value = change?.operation || "activate";
    parts.predicate.value = change?.predicate || "";
    parts.role.value = change?.role || "";
    parts.properties.value = JSON.stringify(change?.properties || {}, null, 2);
  });
  els.itemRelationChangesDetails.open = changes.length > 0;
}

function evidenceRowParts(row) {
  return {
    id: row.querySelector('input[type="hidden"]'),
    type: row.querySelector("select"),
    title: row.querySelector('input[id$="-title"]'),
    sourceName: row.querySelector('input[id$="-source"]'),
    publishedAt: row.querySelector('input[id$="-published"]'),
    url: row.querySelector('input[type="url"]'),
    note: row.querySelector("textarea"),
    file: row.querySelector('input[type="file"]'),
    fileStatus: row.querySelector(".evidence-file-status"),
    extractText: row.querySelector(".evidence-extract-text"),
    extractionStatus: row.querySelector(".evidence-extraction-status"),
    extractionPreview: row.querySelector(".evidence-extraction-preview"),
    extractionText: row.querySelector(".evidence-extraction-preview pre"),
  };
}

function evidenceFileKind(file) {
  if (!file) return null;
  const mime = String(file.type || "").toLowerCase();
  const name = "name" in file ? String(file.name || "").toLowerCase() : "";
  if (mime === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  if (mime.startsWith("image/") || /\.(?:png|jpe?g|webp|gif|avif)$/i.test(name)) return "image";
  if (mime.startsWith("audio/") || /\.(?:mp3|m4a|aac|wav|ogg|oga|flac|opus)$/i.test(name))
    return "audio";
  if (mime.startsWith("video/") || /\.(?:mp4|webm|ogv|mov|m4v)$/i.test(name)) return "video";
  return null;
}

function extractableEvidenceFile(file) {
  const kind = evidenceFileKind(file);
  return kind === "pdf" || kind === "image";
}

function evidenceExtractionLabel(extraction) {
  if (!extraction) return "No extracted text";
  const segments = extraction.segments || [];
  const native = segments.filter((segment) => segment.method === "pdf-text").length;
  const ocr = segments.length - native;
  const parts = [
    `${segments.length} ${segments.length === 1 ? "segment" : "segments"}`,
    native ? `${native} embedded-text` : "",
    ocr ? `${ocr} OCR` : "",
  ].filter(Boolean);
  if (extraction.unresolved?.length) {
    parts.push(`${extraction.unresolved.length} unresolved`);
  }
  return parts.join(" · ");
}

function renderEvidenceExtraction(parts, extraction) {
  if (!parts.extractionStatus || !parts.extractionPreview || !parts.extractionText) return;
  parts.extractionStatus.textContent = extraction ? evidenceExtractionLabel(extraction) : "";
  const lines: string[] = [];
  for (const segment of extraction?.segments || []) {
    const locator =
      segment.locator?.kind === "page"
        ? `Page ${segment.locator.page}`
        : `Image ${segment.locator?.index || 1}`;
    lines.push(`[${locator} · ${segment.method}]\n${segment.text}`);
  }
  for (const unresolved of extraction?.unresolved || []) {
    const locator =
      unresolved.locator?.kind === "page"
        ? `Page ${unresolved.locator.page}`
        : `Image ${unresolved.locator?.index || 1}`;
    lines.push(`[${locator} · unresolved]\n${unresolved.reason}`);
  }
  parts.extractionText.textContent = lines.join("\n\n");
  parts.extractionPreview.hidden = !lines.length;
}

async function evidenceBlobForRow(row) {
  const parts = evidenceRowParts(row);
  const selected = parts.file.files?.[0] || null;
  if (selected) {
    return { blob: selected, fileName: selected.name, mimeType: selected.type };
  }
  const id = parts.id.value.trim();
  const existing = state.evidence.find((record) => record.id === id);
  if (!existing?.file?.blobKey) return null;
  const blob = await evidenceStore.getBlob(existing.file.blobKey);
  return blob
    ? {
        blob,
        fileName: existing.file.name || "",
        mimeType: existing.file.mimeType || blob.type || "",
      }
    : null;
}

async function extractEvidenceRow(row, { quiet = false } = {}) {
  const parts = evidenceRowParts(row);
  const title = parts.title.value.trim();
  if (!title) {
    if (!quiet) setError(els.itemFormError, "Add an evidence title before extracting text.");
    return null;
  }
  if (!parts.id.value) parts.id.value = newId("evidence");
  const id = parts.id.value;
  const source = await evidenceBlobForRow(row);
  if (!source) {
    if (!quiet) setError(els.itemFormError, "Attach a PDF or image before extracting text.");
    return null;
  }
  if (!extractableEvidenceFile(source.blob)) {
    if (!quiet) setError(els.itemFormError, "Text extraction supports PDF and image evidence.");
    return null;
  }
  if (parts.extractText) parts.extractText.disabled = true;
  if (parts.extractionStatus) parts.extractionStatus.textContent = "Preparing extraction…";
  try {
    const evidenceExtraction = await loadEvidenceExtraction();
    const extraction = await evidenceExtraction.extract(source.blob, {
      mimeType: source.mimeType || source.blob.type,
      fileName: source.fileName,
      onProgress(progress) {
        if (!parts.extractionStatus) return;
        if (progress.phase === "pdf-page") {
          parts.extractionStatus.textContent = `Reading page ${progress.page} of ${progress.total}…`;
        } else if (progress.phase === "model-download") {
          parts.extractionStatus.textContent = `Preparing local vision model… ${Math.round((progress.loaded || 0) * 100)}%`;
        } else if (progress.phase === "ocr") {
          parts.extractionStatus.textContent =
            progress.method === "text-detector"
              ? "Running native OCR…"
              : "Running built-in AI OCR…";
        } else {
          parts.extractionStatus.textContent = "Extracting text…";
        }
      },
    });
    if (extraction) {
      evidenceExtractionDrafts.set(id, extraction);
      renderEvidenceExtraction(parts, extraction);
      markInferenceStale();
    } else {
      evidenceExtractionDrafts.delete(id);
      renderEvidenceExtraction(parts, null);
    }
    return extraction;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Evidence text extraction failed.";
    if (parts.extractionStatus) parts.extractionStatus.textContent = message;
    if (!quiet) setError(els.itemFormError, message);
    return null;
  } finally {
    if (parts.extractText) parts.extractText.disabled = false;
  }
}

async function ensureEvidenceExtractionForInference() {
  for (const row of els.itemEvidenceRows) {
    const parts = evidenceRowParts(row);
    if (!parts.title.value.trim()) continue;
    if (!parts.id.value && parts.file.files?.[0]) parts.id.value = newId("evidence");
    const id = parts.id.value.trim();
    if (!id) continue;
    const existing = state.evidence.find((record) => record.id === id);
    const selectedFile = parts.file.files?.[0] || null;
    const hasNewFile = Boolean(selectedFile);
    const extraction = hasNewFile
      ? evidenceExtractionDrafts.get(id)
      : evidenceExtractionDrafts.get(id) || existing?.extraction || null;
    const hasFile = hasNewFile || Boolean(existing?.file?.blobKey);
    const existingFileKind = existing?.file
      ? evidenceFileKind({ type: existing.file.mimeType, name: existing.file.name })
      : null;
    const supportsExtraction = selectedFile
      ? extractableEvidenceFile(selectedFile)
      : existingFileKind === "pdf" || existingFileKind === "image";
    if (hasFile && supportsExtraction && !extraction) {
      await extractEvidenceRow(row, { quiet: true });
    }
  }
}

async function collectEvidenceForm() {
  const records: EvidenceRecord[] = [];
  for (const row of els.itemEvidenceRows) {
    const parts = evidenceRowParts(row);
    const title = parts.title.value.trim();
    if (!title) continue;
    const id = parts.id.value || newId("evidence");
    parts.id.value = id;
    const existing = state.evidence.find((record) => record.id === id);
    const file = parts.file.files?.[0] || null;
    let fileMetadata = existing?.file || null;
    if (file) {
      const fileKind = evidenceFileKind(file);
      if (!fileKind) {
        throw new Error("Evidence uploads must be PDF, image, audio, or video files.");
      }
      const sizeLimit =
        fileKind === "video"
          ? 250_000_000
          : fileKind === "audio"
            ? 100_000_000
            : fileKind === "pdf"
              ? 25_000_000
              : 15_000_000;
      if (file.size > sizeLimit) {
        throw new Error(
          `Evidence files are limited to ${Math.round(sizeLimit / 1_000_000)} MB for this format.`,
        );
      }
      const blobKey = `evidence:${id}`;
      const sha256 = await evidenceStore.sha256Blob(file);
      await evidenceStore.putBlob(blobKey, file);
      if (parts.type.value === "article" || parts.type.value === "document") {
        parts.type.value = fileKind;
      }
      fileMetadata = {
        blobKey,
        name: file.name.slice(0, 260),
        mimeType:
          file.type ||
          (fileKind === "image"
            ? "image/*"
            : fileKind === "audio"
              ? "audio/*"
              : fileKind === "video"
                ? "video/*"
                : "application/pdf"),
        size: file.size,
        sha256,
      };
    }
    const extraction =
      evidenceExtractionDrafts.get(id) || (file ? null : existing?.extraction || null);
    const record = evidenceStore.normalizeRecord({
      id,
      type: parts.type.value,
      title,
      sourceName: parts.sourceName.value,
      publishedAt: parts.publishedAt.value,
      url: parts.url.value,
      note: parts.note.value,
      file: fileMetadata,
      forensic: existing?.forensic || null,
      extraction,
    });
    if (record) records.push(record);
  }
  return records;
}

function fillEvidenceForm(item) {
  evidenceExtractionDrafts.clear();
  const attached = (item?.evidenceIds || [])
    .map((id) => state.evidence.find((record) => record.id === id))
    .filter(Boolean)
    .slice(0, els.itemEvidenceRows.length);
  els.itemEvidenceRows.forEach((row, index) => {
    const parts = evidenceRowParts(row);
    const record = attached[index];
    parts.id.value = record?.id || "";
    parts.type.value = record?.type || "article";
    parts.title.value = record?.title || "";
    parts.sourceName.value = record?.sourceName || "";
    parts.publishedAt.value = record?.publishedAt || "";
    parts.url.value = record?.url || "";
    parts.note.value = record?.note || "";
    parts.file.value = "";
    parts.fileStatus.textContent = record?.file?.name
      ? `Stored locally: ${record.file.name}${record.file.sha256 ? ` · SHA-256 ${record.file.sha256}` : ""}`
      : "";
    if (record?.extraction) evidenceExtractionDrafts.set(record.id, record.extraction);
    renderEvidenceExtraction(parts, record?.extraction || null);
  });
  els.itemEvidenceDetails.open = attached.length > 0;
}

function inferenceStoryIds(itemId) {
  const storyIds = storyIdsForItem(state.stories, itemId);
  const selectedStoryId = els.itemStoryContext.value;
  if (
    selectedStoryId &&
    state.stories.some((story) => story.id === selectedStoryId) &&
    !storyIds.includes(selectedStoryId)
  ) {
    storyIds.push(selectedStoryId);
  }
  return storyIds;
}

function inferenceEventTime() {
  if (!els.itemStartDate.value) return null;
  try {
    const start = endpointFromForm("Start");
    const isRange = els.itemKind.value === "range" && Boolean(els.itemEndDate.value);
    const end = isRange ? endpointFromForm("End") : null;
    return {
      type: isRange ? "interval" : "instant",
      start,
      end,
    };
  } catch {
    return null;
  }
}

function ensureInferenceEvidenceIds() {
  for (const row of els.itemEvidenceRows) {
    const parts = evidenceRowParts(row);
    const title = parts.title.value.trim();
    const existing = parts.id.value
      ? state.evidence.find((record) => record.id === parts.id.value)
      : null;
    const hasSemanticContent =
      Boolean(parts.note.value.trim()) ||
      Boolean(parts.file.files?.[0]) ||
      Boolean(existing?.file?.blobKey) ||
      Boolean(parts.id.value && evidenceExtractionDrafts.get(parts.id.value));
    if (!title || !hasSemanticContent) continue;
    if (!parts.id.value) parts.id.value = newId("evidence");
  }
}

function inferenceInputFromForm({ ensureIds = true } = {}) {
  if (ensureIds && !els.itemId.value) els.itemId.value = newId("item");
  if (ensureIds) ensureInferenceEvidenceIds();

  const fragments: Array<{ ref: string; kind: string; text: string }> = [];
  const addFragment = (ref, kind, value) => {
    const content = String(value || "").trim();
    if (content) fragments.push({ ref, kind, text: content });
  };

  addFragment("event:title", "event-title", els.itemTitle.value);
  addFragment("event:description", "event-description", els.itemDescription.value);

  els.itemMediaRows.forEach((row, index) => {
    const parts = mediaRowParts(row);
    addFragment(`media:${index + 1}:alt`, "media-alt", parts.alt.value);
  });

  els.itemEvidenceRows.forEach((row) => {
    const parts = evidenceRowParts(row);
    const id = parts.id.value.trim();
    const title = parts.title.value.trim();
    if (!id || !title) return;
    addFragment(`evidence:${id}:note`, "evidence-note", parts.note.value);
    const existing = state.evidence.find((record) => record.id === id);
    const extraction = evidenceExtractionDrafts.get(id) || existing?.extraction || null;
    for (const segment of extraction?.segments || []) {
      const locator =
        segment.locator?.kind === "page"
          ? `page:${segment.locator.page}`
          : `image:${segment.locator?.index || 1}`;
      addFragment(
        `evidence:${id}:${locator}`,
        segment.method === "pdf-text" ? "evidence-pdf-text" : "evidence-ocr",
        segment.text,
      );
    }
  });

  const locationParts = [
    els.itemLocationName.value.trim() ? `Name: ${els.itemLocationName.value.trim()}` : "",
    els.itemLocationIdentifier.value.trim()
      ? `Geographic identifier: ${els.itemLocationIdentifier.value.trim()}`
      : "",
    els.itemLocationAddress.value.trim() ? `Address: ${els.itemLocationAddress.value.trim()}` : "",
  ];
  const latitude = els.itemLocationLatitude.value.trim();
  const longitude = els.itemLocationLongitude.value.trim();
  if (latitude && longitude) locationParts.push(`Coordinates: ${latitude}, ${longitude}`);
  addFragment("location:form", "explicit-location", locationParts.filter(Boolean).join("\n"));

  const itemId = els.itemId.value.trim();
  const time = inferenceEventTime();
  return {
    graphContractVersion:
      graph.GRAPH_CONTRACT_VERSION || graph.getGraphContract?.().version || "unknown",
    event: {
      id: itemId,
      start: time?.start?.value || els.itemStartDate.value || "",
      end: time?.end?.value || els.itemEndDate.value || "",
      time,
      storyIds: inferenceStoryIds(itemId),
    },
    fragments,
    existingEntities: state.entities,
    existingPlaces: state.places,
    existingRelationships: state.relationships,
  };
}

function inferenceStatus(message, kind = "") {
  if (!els.itemInferenceStatus) return;
  els.itemInferenceStatus.textContent = message;
  els.itemInferenceStatus.dataset.kind = kind;
}

function clearInferenceDraft({ keepAvailability = false } = {}) {
  inferenceAbortController?.abort();
  inferenceAbortController = null;
  itemInferenceDraft = null;
  els.itemInferenceResults?.replaceChildren();
  if (els.itemInferenceClear) els.itemInferenceClear.hidden = true;
  if (els.itemInferenceDetails) delete els.itemInferenceDetails.dataset.stale;
  if (!keepAvailability && !privateReader) void syncInferenceAvailability();
}

function inferenceMeta(parts) {
  const meta = document.createElement("span");
  meta.className = "inference-candidate-meta";
  meta.textContent = parts.filter(Boolean).join(" · ");
  return meta;
}

function inferenceSources(sourceRefs) {
  const refs = Array.isArray(sourceRefs) ? sourceRefs : [];
  return refs.length ? `Sources: ${refs.join(", ")}` : "No source reference returned";
}

function renderInferenceDraft() {
  const proposal = itemInferenceDraft?.proposal;
  if (!proposal || !els.itemInferenceResults) return;
  const elements: HTMLElement[] = [];

  const summary = document.createElement("p");
  summary.className = "inference-summary";
  summary.textContent = `${proposal.entities.length} entities · ${proposal.places.length} places · ${proposal.relationships.length} actions`;
  elements.push(summary);

  if (proposal.entities.length) {
    const heading = document.createElement("h4");
    heading.textContent = "Entities";
    elements.push(heading);
    for (const candidate of proposal.entities) {
      const row = document.createElement("div");
      row.className = "inference-candidate";
      const title = document.createElement("strong");
      title.textContent = candidate.name;
      row.append(
        title,
        inferenceMeta([
          candidate.status === "existing" ? "Existing node" : "New node",
          candidate.type,
          `${Math.round(candidate.confidence * 100)}% confidence`,
        ]),
      );
      if (candidate.semanticIconSuggestion) {
        const semanticIcon = document.createElement("span");
        semanticIcon.className = "inference-semantic-icon-suggestion";
        semanticIcon.append(
          presentation.createIcon(candidate.semanticIconSuggestion.icon, { size: 16 }),
          document.createTextNode(
            `Suggested semantic icon: ${candidate.semanticIconSuggestion.icon} · inferred · high confidence`,
          ),
        );
        semanticIcon.title = `Advisory presentation suggestion (${candidate.semanticIconSuggestion.reason}); it is not committed automatically.`;
        row.append(semanticIcon);
      }
      const support = document.createElement("small");
      support.textContent = `${inferenceSources(candidate.sourceRefs)}${candidate.rationale ? ` · ${candidate.rationale}` : ""}`;
      row.append(support);
      elements.push(row);
    }
  }

  if (proposal.places.length) {
    const heading = document.createElement("h4");
    heading.textContent = "Places";
    elements.push(heading);
    for (const candidate of proposal.places) {
      const row = document.createElement("div");
      row.className = "inference-candidate";
      const title = document.createElement("strong");
      title.textContent = candidate.name;
      const status =
        candidate.status === "existing"
          ? "Existing place"
          : candidate.status === "new"
            ? "New place with explicit coordinates"
            : "Needs coordinates before it can become a canonical place";
      row.append(
        title,
        inferenceMeta([status, `${Math.round(candidate.confidence * 100)}% confidence`]),
      );
      const support = document.createElement("small");
      support.textContent = `${[candidate.geographicIdentifier, candidate.address].filter(Boolean).join(" · ")}${candidate.rationale ? ` · ${candidate.rationale}` : ""}`;
      row.append(support);
      elements.push(row);
    }
  }

  if (proposal.relationships.length) {
    const heading = document.createElement("h4");
    heading.textContent = "Actions to apply on save";
    elements.push(heading);
    const entityByKey = new Map<string, (typeof proposal.entities)[number]>(
      proposal.entities.map((candidate): [string, (typeof proposal.entities)[number]] => [
        String(candidate.key),
        candidate,
      ]),
    );
    for (const candidate of proposal.relationships) {
      const label = document.createElement("label");
      label.className = "inference-action-candidate";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.dataset.inferenceRelationship = candidate.key;
      checkbox.checked = Boolean(candidate.selectedByDefault);
      checkbox.disabled = candidate.status === "mirrored";
      const copy = document.createElement("span");
      const title = document.createElement("strong");
      const subject = entityByKey.get(candidate.subjectKey)?.name || candidate.subjectKey;
      const object = entityByKey.get(candidate.objectKey)?.name || candidate.objectKey;
      title.textContent = `${subject} —${candidate.predicate}→ ${object}`;
      const status =
        candidate.status === "merge"
          ? "Merge context into existing action"
          : candidate.status === "mirrored"
            ? "Rejected mirrored action"
            : "New action";
      copy.append(
        title,
        inferenceMeta([status, `${Math.round(candidate.confidence * 100)}% confidence`]),
      );
      const support = document.createElement("small");
      support.textContent = `${inferenceSources(candidate.sourceRefs)}${candidate.rationale ? ` · ${candidate.rationale}` : ""}`;
      copy.append(support);
      label.append(checkbox, copy);
      elements.push(label);
    }
  }

  if (proposal.unresolved.length) {
    const heading = document.createElement("h4");
    heading.textContent = "Needs review";
    elements.push(heading);
    const list = document.createElement("ul");
    list.className = "inference-unresolved";
    for (const entry of proposal.unresolved) {
      const item = document.createElement("li");
      item.textContent = `${entry.label || entry.kind}: ${entry.reason}`;
      list.append(item);
    }
    elements.push(list);
  }

  els.itemInferenceResults.replaceChildren(...elements);
  if (els.itemInferenceDetails) els.itemInferenceDetails.open = true;
  if (els.itemInferenceClear) els.itemInferenceClear.hidden = false;
}

function selectedInferenceRelationshipKeys() {
  return [
    ...(els.itemInferenceResults?.querySelectorAll<HTMLInputElement>(
      "input[data-inference-relationship]:checked",
    ) || []),
  ]
    .map((input) => input.dataset.inferenceRelationship)
    .filter((key): key is string => Boolean(key));
}

async function syncInferenceAvailability() {
  if (!els.itemInferenceRun) return;
  if (!graphInference?.availability) {
    els.itemInferenceRun.disabled = true;
    inferenceStatus("Built-in AI inference is unavailable in this build.", "unavailable");
    return;
  }
  const result = await graphInference.availability();
  els.itemInferenceRun.disabled = !result.available;
  if (!result.available) {
    inferenceStatus(result.reason || "Built-in AI is unavailable in this browser.", "unavailable");
    return;
  }
  const message =
    result.state === "available"
      ? "Built-in AI is ready. Inference stays on-device."
      : result.state === "downloading"
        ? "Built-in AI model is downloading."
        : "Built-in AI is available; the browser may download its local model on first use.";
  inferenceStatus(message, result.state);
}

async function runItemInference() {
  setError(els.itemFormError);
  ensureInferenceEvidenceIds();
  await ensureEvidenceExtractionForInference();
  const input = inferenceInputFromForm({ ensureIds: true });
  if (!input.fragments.length) {
    setError(
      els.itemFormError,
      "Add a title, description, image description, evidence note/file, or explicit location before inference.",
    );
    return;
  }
  const availability = await graphInference.availability();
  if (!availability.available) {
    inferenceStatus(availability.reason || "Built-in AI is unavailable.", "unavailable");
    return;
  }

  inferenceAbortController?.abort();
  inferenceAbortController = new AbortController();
  els.itemInferenceRun.disabled = true;
  inferenceStatus(
    availability.state === "available"
      ? "Extracting graph candidates with the built-in model…"
      : "Preparing the browser's built-in model…",
    "running",
  );

  try {
    const raw = await graphInference.infer(input, {
      signal: inferenceAbortController.signal,
      onDownloadProgress(progress) {
        inferenceStatus(
          `Downloading built-in model… ${Math.round(progress * 100)}%`,
          "downloading",
        );
      },
    });
    const proposal = graphInference.reconcileProposal(raw, input, {
      graph,
      spatial,
      idFactory: newId,
    });
    itemInferenceDraft = {
      fingerprint: graphInference.fingerprint(input),
      graphContractVersion: input.graphContractVersion,
      proposal,
    };
    renderInferenceDraft();
    inferenceStatus(
      `Inference ready: ${proposal.relationships.length} action ${proposal.relationships.length === 1 ? "candidate" : "candidates"}. Review selections, then save the item.`,
      "ready",
    );
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return;
    console.warn("Built-in graph inference failed:", error);
    inferenceStatus(
      error instanceof Error ? error.message : "Built-in graph inference failed.",
      "error",
    );
  } finally {
    inferenceAbortController = null;
    await syncInferenceAvailability();
  }
}

function markInferenceStale(event: Event | null = null) {
  if (
    event?.target instanceof HTMLInputElement &&
    event.target.dataset.inferenceRelationship !== undefined
  ) {
    return;
  }
  if (!itemInferenceDraft || !els.itemInferenceDetails) return;
  els.itemInferenceDetails.dataset.stale = "true";
  inferenceStatus(
    "Event context changed after inference. Rerun or clear inference before saving inferred graph facts.",
    "stale",
  );
}

function resetLocationForm() {
  els.itemLocationName.value = "";
  els.itemLocationIdentifier.value = "";
  els.itemLocationAddress.value = "";
  els.itemLocationLatitude.value = "";
  els.itemLocationLongitude.value = "";
  els.itemLocationSource.value = "manual";
  els.itemLocationAccuracy.value = "";
  els.itemLocationDetails.open = false;
  locationMap?.clear?.();
}

function fillLocationForm(location) {
  const parts = spatial.formParts(location);
  els.itemLocationName.value = String(parts.name ?? "");
  els.itemLocationIdentifier.value = String(parts.geographicIdentifier ?? "");
  els.itemLocationAddress.value = String(parts.address ?? "");
  els.itemLocationLatitude.value = String(parts.latitude ?? "");
  els.itemLocationLongitude.value = String(parts.longitude ?? "");
  els.itemLocationSource.value = String(parts.source ?? "");
  els.itemLocationAccuracy.value = String(parts.accuracyMeters ?? "");
  els.itemLocationDetails.open = Boolean(location);
  if (location) locationMap?.refresh();
}

function syncItemCategoryHuePreview(source: HTMLInputElement = els.itemCategoryHue): void {
  if (source === els.itemCategoryHueNumber && !els.itemCategoryHueNumber.value.trim()) return;
  const category = getCategory(els.itemCategory.value);
  const fallbackHue = category ? semanticHue(category.color, 220) : 220;
  const hue = Math.round(semanticHue(Number(source.value), fallbackHue));
  els.itemCategoryHue.value = String(hue);
  els.itemCategoryHueNumber.value = String(hue);
  els.itemCategoryHue.style.setProperty("--category-hue", String(hue));
  els.itemCategoryHueOutput.value = `${hue}°`;
}

function fillItemCategoryHue(categoryId = els.itemCategory.value): void {
  const category = getCategory(categoryId);
  const hue = Math.round(semanticHue(category?.color, 220));
  els.itemCategoryHue.value = String(hue);
  els.itemCategoryHueNumber.value = String(hue);
  syncItemCategoryHuePreview();
}

function itemSecondaryCategoryIds(item: TimelineItemRecord | undefined): string[] {
  if (!item) return [];
  const primaryId = els.itemCategory.value;
  return [
    ...new Set(
      (item.categoryIds ?? []).filter(
        (categoryId) =>
          categoryId !== item.categoryId &&
          categoryId !== primaryId &&
          state.categories.some((category) => category.id === categoryId),
      ),
    ),
  ];
}

function syncSecondaryItemCategoryHueRow(row: HTMLElement, source: HTMLInputElement): void {
  const range = requiredDescendant<HTMLInputElement>(row, 'input[type="range"]');
  const number = requiredDescendant<HTMLInputElement>(row, 'input[type="number"]');
  const output = requiredDescendant<HTMLOutputElement>(row, "output");
  if (source === number && !number.value.trim()) return;
  const categoryId = row.dataset.categoryHueId ?? "";
  const category = getCategory(categoryId);
  const fallbackHue = category ? semanticHue(category.color, 220) : 220;
  const hue = Math.round(semanticHue(Number(source.value), fallbackHue));
  range.value = String(hue);
  number.value = String(hue);
  range.style.setProperty("--category-hue", String(hue));
  output.value = `${hue}°`;
}

function fillSecondaryItemCategoryHues(item: TimelineItemRecord | undefined): void {
  const rows = itemSecondaryCategoryIds(item).flatMap((categoryId) => {
    const category = getCategory(categoryId);
    if (!category) return [];
    const hue = Math.round(semanticHue(category.color, 220));
    const row = document.createElement("div");
    row.className = "item-category-hue-row hue-field";
    row.dataset.categoryHueId = category.id;

    const name = document.createElement("strong");
    name.textContent = category.name;

    const controls = document.createElement("span");
    controls.className = "hue-control-row";

    const range = document.createElement("input");
    range.type = "range";
    range.min = "0";
    range.max = "359";
    range.step = "1";
    range.value = String(hue);
    range.setAttribute("aria-label", `${category.name} hue`);

    const number = document.createElement("input");
    number.type = "number";
    number.min = "0";
    number.max = "359";
    number.step = "1";
    number.inputMode = "numeric";
    number.className = "hue-number";
    number.value = String(hue);
    number.setAttribute("aria-label", `${category.name} hue in degrees`);

    const output = document.createElement("output");
    output.value = `${hue}°`;

    range.addEventListener("input", () => syncSecondaryItemCategoryHueRow(row, range));
    number.addEventListener("input", () => syncSecondaryItemCategoryHueRow(row, number));
    controls.append(range, number, output);
    row.append(name, controls);
    syncSecondaryItemCategoryHueRow(row, range);
    return [row];
  });

  els.itemSecondaryCategoryHues.replaceChildren(...rows);
  els.itemSecondaryCategoryHues.hidden = rows.length === 0;
}

function applyItemCategoryHuesToDraft(draft: TimelineState, item: TimelineItemRecord): void {
  const primary = draft.categories.find((category) => category.id === item.categoryId);
  if (primary) {
    primary.color = canonicalSemanticHueColor(Number(els.itemCategoryHue.value), 220);
  }
  for (const row of els.itemSecondaryCategoryHues.querySelectorAll<HTMLElement>(
    "[data-category-hue-id]",
  )) {
    const categoryId = row.dataset.categoryHueId ?? "";
    const category = draft.categories.find((candidate) => candidate.id === categoryId);
    const range = row.querySelector<HTMLInputElement>('input[type="range"]');
    if (!category || !range) continue;
    category.color = canonicalSemanticHueColor(
      Number(range.value),
      semanticHue(category.color, 220),
    );
  }
}

function editableItemIdFromSelection(): string | null {
  const selection = applicationSelection.current;
  if (selection?.kind === "relationship") {
    if (selection.itemId && getItem(selection.itemId)) return selection.itemId;
    const relationship = state.relationships.find(
      (candidate) => String(candidate.id) === selection.id,
    );
    if (relationship) {
      const resolved = timelineItemIdForRelationshipSelection(
        relationship,
        state.items,
        selection.itemId ?? null,
      );
      if (resolved && getItem(resolved)) return resolved;
    }
  }

  const focusedId = timelineView?.focusedItemId?.() || null;
  const navigation = focusedId ? timelineView?.focusNavigationState?.() : null;
  return focusedId && navigation?.editable === true && getItem(focusedId) ? focusedId : null;
}

function resetItemForm() {
  clearInferenceDraft();
  els.itemForm.reset();
  els.itemId.value = "";
  els.itemKind.value = "event";
  dateRangePicker.setMode("event");
  dateRangePicker.clear();
  els.endField.hidden = true;
  els.itemStartPrecision.value = "day";
  els.itemEndPrecision.value = "day";
  els.itemStartCertainty.value = "exact";
  els.itemEndCertainty.value = "exact";
  els.itemStartZone.value = localTimeZone;
  els.itemEndZone.value = localTimeZone;
  configureTemporalEndpoint("Start");
  configureTemporalEndpoint("End");
  fillMediaForm([]);
  fillTagForm([]);
  fillRelationChangeForm(null);
  fillEvidenceForm(null);
  els.itemLayoutVariant.value = "hero-split";
  els.itemTerminalShape.value = "rounded";
  els.itemConnectorStyle.value = "solid";
  els.itemConnectorRouting.value = "straight";
  els.itemConnectorWeight.value = "normal";
  els.itemConnectorEndpoint.value = "none";
  els.itemLane.value = "";
  resetLocationForm();
  fillCategorySelect(els.itemCategory, false, state.categories[0]?.id || "");
  fillItemCategoryHue();
  fillSecondaryItemCategoryHues(undefined);
  fillItemStoryContext(ui.activeStoryId || "");
  els.saveItem.textContent = "Add item";
  els.cancelItemEdit.hidden = true;
  els.deleteItemEdit.hidden = true;
  setError(els.itemFormError);
}

function beginItemEdit(id) {
  const item = getItem(id);
  if (!item) return;
  clearInferenceDraft();
  setActivePanel("items");
  els.itemId.value = item.id;
  els.itemKind.value = item.kind;
  dateRangePicker.setMode(item.kind);
  setEndpointForm("Start", item.time?.start || item.start);
  setEndpointForm("End", item.time?.end || item.end || "");
  const startParts = temporal.formParts(item.time?.start || item.start);
  const endParts = temporal.formParts(item.time?.end || item.end || "");
  dateRangePicker.setRange(startParts.date, item.kind === "range" ? endParts.date : "");
  els.endField.hidden = item.kind !== "range";
  fillCategorySelect(els.itemCategory, false, item.categoryId);
  fillItemCategoryHue(item.categoryId);
  fillSecondaryItemCategoryHues(item);
  const storyIds = storyIdsForItem(state.stories, item.id);
  const preferredStoryId =
    ui.activeStoryId && storyIds.includes(ui.activeStoryId)
      ? ui.activeStoryId
      : storyIds.length === 1
        ? storyIds[0]
        : "";
  fillItemStoryContext(preferredStoryId);
  els.itemTitle.value = item.title;
  els.itemDescription.value = item.description;
  fillMediaForm(item.media || []);
  fillTagForm(item.tags || []);
  fillRelationChangeForm(item);
  fillEvidenceForm(item);
  els.itemLayoutVariant.value = item.presentation?.variant || "hero-split";
  els.itemTerminalShape.value = item.presentation?.terminalShape || "rounded";
  els.itemConnectorStyle.value = item.presentation?.connectorStyle || "solid";
  els.itemConnectorRouting.value = item.presentation?.connectorRouting || "straight";
  els.itemConnectorWeight.value = item.presentation?.connectorWeight || "normal";
  els.itemConnectorEndpoint.value = item.presentation?.connectorEndpoint || "none";
  els.itemLane.value = Number.isInteger(item.presentation?.lane)
    ? String(item.presentation.lane)
    : "";
  fillLocationForm(null);
  els.saveItem.textContent = "Save changes";
  els.cancelItemEdit.hidden = false;
  els.deleteItemEdit.hidden = false;
  setError(els.itemFormError);
  els.itemTitle.focus();
  els.itemForm.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function removeItem(id) {
  const item = getItem(id);
  if (!item) return;
  const affectedStories = state.stories.filter((story) => story.itemIds.includes(id)).length;
  const suffix = affectedStories
    ? ` It will also be removed from ${affectedStories} ${affectedStories === 1 ? "story" : "stories"}.`
    : "";
  if (!window.confirm(`Delete “${item.title}”?${suffix}`)) return;
  state = applyProjectTransaction(state, [{ op: "delete", collection: "items", id }]);
  if (els.itemId.value === id) resetItemForm();
  if (storyDraftIds.includes(id)) storyDraftIds = storyDraftIds.filter((itemId) => itemId !== id);
  const activeStory = getStory(ui.activeStoryId);
  if (activeStory && !activeStory.itemIds.length) exitStoryFocus();
  persist();
  renderAll();
  showStatus("Timeline item deleted.");
}

function renderStoryBuilder() {
  els.storyPickerCount.textContent = `${state.items.length}`;
  els.storySequenceCount.textContent = `${storyDraftIds.length}`;
  if (els.storyPlacePickerCount) {
    els.storyPlacePickerCount.textContent = `${storyDraftPlaceIds.length}/${state.places.length}`;
  }

  if (els.storyPlacePicker) {
    const placeRows: HTMLElement[] = state.places.map((place) => {
      const label = document.createElement("label");
      label.className = "picker-row";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = place.id;
      checkbox.checked = storyDraftPlaceIds.includes(place.id);
      const copy = document.createElement("span");
      copy.className = "picker-copy";
      const title = document.createElement("strong");
      title.textContent = place.name;
      const meta = document.createElement("span");
      meta.textContent = `${place.icon || "place"} · ${place.markerShape || "pin"} · map marker`;
      copy.append(title, meta);
      label.append(checkbox, copy);
      return label;
    });
    if (!placeRows.length) {
      const empty = document.createElement("p");
      empty.className = "privacy-note";
      empty.textContent =
        "Create reusable places in the graph editor, then add them to this story.";
      placeRows.push(empty);
    }
    els.storyPlacePicker.replaceChildren(...placeRows);
  }

  const pickerRows = sortItems().map((item) => {
    const label = document.createElement("label");
    label.className = "picker-row";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = item.id;
    checkbox.checked = storyDraftIds.includes(item.id);
    const copy = document.createElement("span");
    copy.className = "picker-copy";
    const title = document.createElement("strong");
    title.textContent = item.title;
    const meta = document.createElement("span");
    meta.textContent = `${formatDateInline(item.start)} · ${getCategory(item.categoryId)?.name ?? item.categoryId}`;
    copy.append(title, meta);
    label.append(checkbox, copy);
    return label;
  });
  els.storyPicker.replaceChildren(...pickerRows);

  const sequenceRows = storyDraftIds
    .map((id, index) => {
      const item = getItem(id);
      if (!item) return null;
      const row = document.createElement("li");
      row.className = "sequence-row";
      row.dataset.id = id;
      const number = document.createElement("span");
      number.className = "sequence-number";
      number.textContent = String(index + 1).padStart(2, "0");
      const title = document.createElement("span");
      title.className = "sequence-title";
      title.textContent = item.title;
      const actions = document.createElement("div");
      actions.className = "sequence-actions";
      const up = actionButton("↑", "story-up", `Move ${item.title} earlier`);
      const down = actionButton("↓", "story-down", `Move ${item.title} later`);
      const remove = actionButton("×", "story-remove", `Remove ${item.title} from story`, "delete");
      up.disabled = index === 0;
      down.disabled = index === storyDraftIds.length - 1;
      actions.append(up, down, remove);
      row.append(number, title, actions);
      return row;
    })
    .filter((row): row is HTMLLIElement => row !== null);
  els.storySequence.replaceChildren(...sequenceRows);
}

function resetStoryForm() {
  els.storyForm.reset();
  els.storyId.value = "";
  storyDraftIds = [];
  storyDraftPlaceIds = [];
  els.saveStory.textContent = "Create story";
  els.cancelStoryEdit.hidden = true;
  setError(els.storyFormError);
  renderStoryBuilder();
}

function beginStoryEdit(id) {
  const story = getStory(id);
  if (!story) return;
  setActivePanel("stories");
  els.storyId.value = story.id;
  els.storyTitle.value = story.title;
  els.storyDescription.value = story.description;
  storyDraftIds = [...story.itemIds];
  storyDraftPlaceIds = [...(story.placeIds || [])];
  els.saveStory.textContent = "Save story";
  els.cancelStoryEdit.hidden = false;
  setError(els.storyFormError);
  renderStoryBuilder();
  els.storyTitle.focus();
}

function removeStory(id) {
  const story = getStory(id);
  if (
    !story ||
    !window.confirm(`Delete story “${story.title}”? Timeline items will not be deleted.`)
  )
    return;
  state = applyProjectTransaction(state, [{ op: "delete", collection: "stories", id }]);
  if (els.storyId.value === id) resetStoryForm();
  const removedStructure = ui.structureIds.delete(id);
  if (ui.activeStoryId === id) {
    const remaining = removedStructure ? ui.structureIds.values().next().value : undefined;
    if (remaining) ui.activeStoryId = remaining;
    else exitStoryFocus(false);
  }
  persist();
  renderAll();
  showStatus("Story deleted. Timeline items were preserved.");
}

function renderStories() {
  els.savedStoryCount.textContent = `${state.stories.length}`;
  const cards: HTMLElement[] = state.stories.map((story): HTMLElement => {
    const card = document.createElement("article");
    card.className = "story-card";
    card.dataset.id = story.id;
    const top = document.createElement("div");
    top.className = "story-card-top";
    const copy = document.createElement("div");
    const title = document.createElement("h4");
    title.textContent = story.title;
    copy.append(title);
    if (story.description) {
      const description = document.createElement("p");
      description.textContent = story.description;
      copy.append(description);
    }
    const actions = document.createElement("div");
    actions.className = "story-actions";
    actions.append(
      actionButton("Focus", "focus-story", `Focus story ${story.title}`),
      actionButton("Edit", "edit-story", `Edit story ${story.title}`),
      actionButton("Delete", "delete-story", `Delete story ${story.title}`, "delete"),
    );
    top.append(copy, actions);
    const meta = document.createElement("div");
    meta.className = "story-meta";
    const placeCount = story.placeIds?.length || 0;
    const health = auditStoryAuthoring(story, state.relationships, state.places);
    const healthLabel = health.healthy
      ? "context valid"
      : `${health.issueCount} context ${health.issueCount === 1 ? "gap" : "gaps"}`;
    meta.textContent = `${story.itemIds.length} ${story.itemIds.length === 1 ? "step" : "steps"} · ${placeCount} ${placeCount === 1 ? "place" : "places"} · ${storySpanLabel(story)} · ${healthLabel}`;
    card.append(top, meta);

    if (!health.healthy) {
      const inspector = document.createElement("details");
      inspector.className = "story-health-inspector";
      const summary = document.createElement("summary");
      summary.textContent = `Review ${health.issueCount} context ${health.issueCount === 1 ? "gap" : "gaps"}`;
      const list = document.createElement("ul");
      list.className = "story-health-list";
      for (const issue of health.issues) {
        const row = document.createElement("li");
        row.className = "story-health-row";
        const message = document.createElement("span");
        message.className = "story-health-message";
        message.textContent = issue.message;
        const action = actionButton(
          issue.relationshipId ? "Edit relation" : "Edit story",
          issue.relationshipId ? "edit-story-health-edge" : "edit-story-health-story",
          issue.relationshipId
            ? `Edit relation ${issue.relationshipId} for story ${story.title}`
            : `Edit story ${story.title} to repair its place registry`,
        );
        action.classList.add("story-health-action");
        if (issue.relationshipId) action.dataset.relationshipId = issue.relationshipId;
        row.append(message, action);
        list.append(row);
      }
      inspector.append(summary, list);
      card.append(inspector);
    }
    return card;
  });
  if (!cards.length) {
    const empty = document.createElement("p");
    empty.className = "privacy-note";
    empty.textContent =
      "No stories yet. Select timeline items above to create a focused narrative path.";
    cards.push(empty);
  }
  els.storyList.replaceChildren(...cards);
}

function focusCategory(id) {
  const category = getCategory(id);
  if (!category) return;
  const items = sortItems().filter((item) => item.categoryId === id);
  if (!items.length) {
    showStatus(`“${category.name}” has no timeline items yet.`);
    return;
  }

  ui.activeStoryId = null;
  ui.storyCursor = 0;
  ui.search = "";
  ui.categoryFilter = id;
  els.search.value = "";
  els.categoryFilter.value = id;
  setBrowserSurfaceOpen(false);
  renderTimeline();
  requestAnimationFrame(() => timelineView?.fitVisible?.());
  showStatus(`Focused category “${category.name}”.`);
}

function focusStory(id) {
  const story = getStory(id);
  if (!story) return;
  const structure = storyGraphConfig(story);
  if (!story.itemIds.length && !structure) {
    showStatus("This story has no timeline items yet.");
    return;
  }
  ui.activeStoryId = id;
  ui.structureIds = new Set(structure ? [story.id] : []);
  ui.storyCursor = 0;
  ui.search = "";
  ui.categoryFilter = "all";
  ui.tagFilter = "all";
  els.search.value = "";
  els.categoryFilter.value = "all";
  els.tagFilter.value = "all";
  closeLargeUtilitySurfaces();
  syncApplicationSurfaces();
  if (structure) {
    timelineView?.closeFocus();
    storyChartViewport = null;
  }
  renderTimeline();
  if (structure) timelineView?.fitVisible();
  else focusCurrentStoryItem();
}

function toggleStructure(id: string): void {
  if (!selectedStructures().length) {
    focusStory(id);
    return;
  }
  if (!ui.structureIds.delete(id)) ui.structureIds.add(id);
  if (!ui.structureIds.size) {
    exitStoryFocus();
    return;
  }
  ui.activeStoryId = ui.structureIds.values().next().value ?? null;
  renderTimeline();
  timelineView?.fitVisible();
}

function focusCurrentStoryItem(openFocus = false, options: { direction?: number } = {}): void {
  const story = getStory(ui.activeStoryId);
  if (!story?.itemIds.length || storyGraphConfig(story)) return;
  const currentId = story.itemIds[ui.storyCursor];
  if (!currentId) return;
  if (openFocus) {
    timelineView?.focusItem(currentId, {
      direction: Number(options.direction ?? 1) < 0 ? -1 : 1,
    });
    return;
  }
  requestAnimationFrame(() => {
    const element = els.list.querySelector(`[data-id="${CSS.escape(currentId)}"]`);
    element?.scrollIntoView({ behavior: "smooth", block: "center" });
  });
}

function stepStory(delta: number, options: { focusEvent?: boolean } = {}): boolean {
  const story = getStory(ui.activeStoryId);
  if (!story || storyGraphConfig(story)) return false;
  const next = ui.storyCursor + (delta < 0 ? -1 : 1);
  if (next < 0 || next >= story.itemIds.length) return false;
  ui.storyCursor = next;
  renderTimeline();
  focusCurrentStoryItem(Boolean(options.focusEvent), {
    direction: delta < 0 ? -1 : 1,
  });
  // A discrete step must survive refresh even before the camera debounce fires.
  void saveView();
  return true;
}

function exitStoryFocus(render = true) {
  const resumeGuide = guideUi.returnFromStory && render;
  guideUi.returnFromStory = false;
  ui.activeStoryId = null;
  ui.structureIds.clear();
  ui.storyCursor = 0;
  clearNavigationFocus();
  if (render) {
    if (resumeGuide) guideUi.open = true;
    renderTimeline();
    if (resumeGuide) restoreGuideStop();
    else fitTimelineOverview();
  }
}

function syncCategoryHuePreview(source: HTMLInputElement = els.categoryHue): void {
  if (source === els.categoryHueNumber && !els.categoryHueNumber.value.trim()) return;
  const hue = Math.round(semanticHue(Number(source.value), 220));
  els.categoryHue.value = String(hue);
  els.categoryHueNumber.value = String(hue);
  els.categoryHue.style.setProperty("--category-hue", String(hue));
  els.categoryHueOutput.value = `${hue}°`;
}

function resetCategoryForm() {
  els.categoryForm.reset();
  els.categoryId.value = "";
  els.categoryHue.value = "220";
  syncCategoryHuePreview();
  els.saveCategory.textContent = "Add category";
  els.cancelCategoryEdit.hidden = true;
  setError(els.categoryFormError);
}

function beginCategoryEdit(id) {
  const category = getCategory(id);
  if (!category) return;
  setActivePanel("categories");
  els.categoryId.value = category.id;
  els.categoryName.value = category.name;
  els.categoryHue.value = String(Math.round(semanticHue(category.color, 220)));
  syncCategoryHuePreview();
  els.saveCategory.textContent = "Save category";
  els.cancelCategoryEdit.hidden = false;
  setError(els.categoryFormError);
  els.categoryName.focus();
}

function removeCategory(id) {
  const category = state.categories.find((candidate) => candidate.id === id);
  if (!category) return;
  if (state.categories.length <= 1) {
    showStatus("A timeline must keep at least one category.");
    return;
  }
  const usage = state.items.filter((item) => item.categoryId === id).length;
  const replacement = state.categories.find((candidate) => candidate.id !== id);
  if (!replacement) return;
  const detail = usage
    ? ` ${usage} ${usage === 1 ? "item" : "items"} will be reassigned to “${replacement.name}”.`
    : "";
  if (!window.confirm(`Delete category “${category.name}”?${detail}`)) return;
  state = applyProjectTransaction(state, [{ op: "delete", collection: "categories", id }]);
  ui.collapsedCategoryIds.delete(id);
  if (ui.categoryFilter === id) ui.categoryFilter = "all";
  if (els.categoryId.value === id) resetCategoryForm();
  persist();
  renderAll();
  showStatus("Category deleted.");
}

function renderCategories() {
  const rows = state.categories.map((category) => {
    const usage = state.items.filter((item) => item.categoryId === category.id).length;
    const row = document.createElement("div");
    row.className = "category-row";
    row.dataset.id = category.id;
    row.style.setProperty("--category-color", semanticColorCss(category.color, "ambient"));
    const identity = document.createElement("div");
    identity.className = "category-identity";
    const dot = document.createElement("span");
    dot.className = "category-dot";
    const copy = document.createElement("span");
    copy.className = "category-copy";
    const name = document.createElement("strong");
    name.textContent = category.name;
    const meta = document.createElement("span");
    meta.textContent = `${usage} ${usage === 1 ? "item" : "items"}`;
    copy.append(name, meta);
    identity.append(dot, copy);
    const actions = document.createElement("div");
    actions.className = "category-actions-inline";
    actions.append(
      actionButton("Edit", "edit-category", `Edit category ${category.name}`),
      actionButton("Delete", "delete-category", `Delete category ${category.name}`, "delete"),
    );
    row.append(identity, actions);
    return row;
  });
  els.categoryList.replaceChildren(...rows);
}

function graphEndpointOptions(select, selected = "") {
  const groups: Array<[string, Array<{ id: string; label: string; type: string }>]> = [
    [
      "Entity nodes",
      state.entities.map((entity) => ({
        id: entity.id,
        label: entity.name,
        type: entity.type || "entity",
      })),
    ],
  ];
  const nodes: HTMLOptGroupElement[] = [];
  for (const [label, records] of groups) {
    if (!records.length) continue;
    const group = document.createElement("optgroup");
    group.label = label;
    for (const record of records) {
      const option = document.createElement("option");
      option.value = record.id;
      option.textContent = `${record.label} · ${record.type}`;
      group.append(option);
    }
    nodes.push(group);
  }
  select.replaceChildren(...nodes);
  const available = [...select.querySelectorAll("option")];
  select.value = available.some((option) => option.value === selected)
    ? selected
    : available[0]?.value || "";
}

function graphContextItemOptions(
  select: HTMLSelectElement | null,
  selected: readonly string[] = [],
): void {
  if (!select) return;
  const selectedIds = new Set(Array.from(selected || [], String));
  const options = sortItems().map((item) => {
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = `${item.title} · ${temporal.intervalRepresentation(item.time)}`;
    option.selected = selectedIds.has(String(item.id));
    return option;
  });
  select.replaceChildren(...options);
}

function graphNodeAttributesForEditor(value: unknown): Record<string, unknown> {
  const attributes: Record<string, unknown> =
    value && typeof value === "object" && !Array.isArray(value)
      ? { ...(value as Record<string, unknown>) }
      : {};
  const rawStyle = attributes.style;
  const style: Record<string, unknown> =
    rawStyle && typeof rawStyle === "object" && !Array.isArray(rawStyle)
      ? { ...(rawStyle as Record<string, unknown>) }
      : {};
  delete attributes.icon;
  delete style.icon;
  if (Object.keys(style).length > 0) attributes.style = style;
  else delete attributes.style;
  return attributes;
}

function semanticIconStateForEntity(entity: { type?: unknown; attributes?: unknown }): {
  icon: string | null;
  origin: "explicit" | "type-fallback" | "none";
} {
  const normalized = normalizeEntityPresentationAttributes(entity.attributes || {});
  const style =
    normalized.style && typeof normalized.style === "object" && !Array.isArray(normalized.style)
      ? (normalized.style as Record<string, unknown>)
      : {};
  const explicit = normalizeSemanticIconName(style.icon);
  if (explicit) return { icon: explicit, origin: "explicit" };
  const fallback = defaultSemanticIconForEntityType(entity.type);
  return fallback ? { icon: fallback, origin: "type-fallback" } : { icon: null, origin: "none" };
}

function syncGraphNodeIconPreview(): void {
  const raw = els.graphNodeIcon.value.trim();
  const explicit = raw ? normalizeSemanticIconName(raw) : null;
  const fallback = raw ? null : defaultSemanticIconForEntityType(els.graphNodeType.value);
  const icon = explicit ?? fallback;
  const origin = explicit ? "explicit" : raw ? "invalid" : fallback ? "type-fallback" : "none";

  els.graphNodeIconPreview.dataset.iconOrigin = origin;
  els.graphNodeIcon.setAttribute("aria-invalid", String(origin === "invalid"));
  els.graphNodeIcon.setCustomValidity(
    origin === "invalid" ? "Choose a supported semantic icon or clear the field." : "",
  );
  els.graphNodeIconPreview.replaceChildren(
    ...(icon ? [presentation.createIcon(icon, { size: 22 })] : []),
  );

  if (origin === "explicit") {
    els.graphNodeIconStatus.textContent = `Explicit semantic icon: ${icon}.`;
    els.graphNodeIconPreview.setAttribute(
      "aria-label",
      `Semantic icon ${icon}, explicitly selected`,
    );
  } else if (origin === "type-fallback") {
    els.graphNodeIconStatus.textContent = `Automatic from type: ${icon}.`;
    els.graphNodeIconPreview.setAttribute(
      "aria-label",
      `Semantic icon ${icon}, automatic from entity type`,
    );
  } else if (origin === "invalid") {
    els.graphNodeIconStatus.textContent = `Unsupported icon “${raw}”. Choose a listed semantic icon or clear the field.`;
    els.graphNodeIconPreview.setAttribute("aria-label", "Unsupported semantic icon");
  } else {
    els.graphNodeIconStatus.textContent =
      "No explicit icon and no automatic icon for this entity type.";
    els.graphNodeIconPreview.setAttribute("aria-label", "No semantic icon");
  }
}

function graphNodeAttributesWithIcon(value: unknown, rawIcon: unknown): Record<string, unknown> {
  const attributes = graphNodeAttributesForEditor(value);
  const iconText = String(rawIcon || "").trim();
  const icon = iconText ? normalizeSemanticIconName(iconText) : null;
  if (iconText && !icon) {
    throw new Error(`Unsupported semantic icon “${iconText}”.`);
  }
  const rawStyle = attributes.style;
  const style: Record<string, unknown> =
    rawStyle && typeof rawStyle === "object" && !Array.isArray(rawStyle)
      ? { ...(rawStyle as Record<string, unknown>) }
      : {};
  if (icon) style.icon = icon;
  if (Object.keys(style).length > 0) attributes.style = style;
  else delete attributes.style;
  return normalizeEntityPresentationAttributes(attributes);
}

function resetGraphNodeForm() {
  els.graphNodeForm.reset();
  els.graphNodeId.value = "";
  els.graphNodeType.value = "entity";
  els.graphNodeIcon.value = "";
  syncGraphNodeIconPreview();
  els.graphNodeAlternateNames.value = "";
  els.graphNodeIdentifiers.value = "[]";
  els.graphNodeSourceIds.value = "";
  els.graphNodeProperties.value = "{}";
  els.saveGraphNode.textContent = "Add node";
  els.cancelGraphNodeEdit.hidden = true;
  setError(els.graphNodeError);
}

function beginGraphNodeEdit(id) {
  const entity = state.entities.find((candidate) => candidate.id === id);
  if (!entity) return;
  setActivePanel("graph");
  els.graphNodeId.value = entity.id;
  els.graphNodeName.value = entity.name || entity.id;
  els.graphNodeType.value = entity.type || "entity";
  const presentationAttributes = normalizeEntityPresentationAttributes(entity.attributes || {});
  const presentationStyle =
    presentationAttributes.style &&
    typeof presentationAttributes.style === "object" &&
    !Array.isArray(presentationAttributes.style)
      ? (presentationAttributes.style as Record<string, unknown>)
      : {};
  els.graphNodeIcon.value = normalizeSemanticIconName(presentationStyle.icon) ?? "";
  syncGraphNodeIconPreview();
  els.graphNodeAlternateNames.value = (entity.alternateNames || []).join("\n");
  els.graphNodeIdentifiers.value = JSON.stringify(entity.identifiers || [], null, 2);
  els.graphNodeSourceIds.value = (entity.sourceIds || []).join("\n");
  els.graphNodeProperties.value = JSON.stringify(
    graphNodeAttributesForEditor(entity.attributes || {}),
    null,
    2,
  );
  els.saveGraphNode.textContent = "Save node";
  els.cancelGraphNodeEdit.hidden = false;
  setError(els.graphNodeError);
  els.graphNodeName.focus();
}

function removeGraphNode(id) {
  const entity = state.entities.find((candidate) => candidate.id === id);
  if (!entity) return;
  const edgeCount = state.relationships.filter(
    (relationship) => relationship.subjectId === id || relationship.objectId === id,
  ).length;
  const suffix = edgeCount
    ? ` ${edgeCount} connected ${edgeCount === 1 ? "edge" : "edges"} will also be removed.`
    : "";
  if (!window.confirm(`Delete node “${entity.name}”?${suffix}`)) return;
  state = applyProjectTransaction(state, [{ op: "delete", collection: "entities", id }]);
  if (els.graphNodeId.value === id) resetGraphNodeForm();
  persist();
  renderAll();
  showStatus("Graph node deleted.");
}

function renderGraphNodes() {
  els.graphNodeCount.textContent = String(state.entities.length);
  const rows: HTMLElement[] = state.entities.map((entity) => {
    const row = document.createElement("article");
    row.className = "graph-record";
    row.dataset.id = entity.id;
    const copy = document.createElement("div");
    const title = document.createElement("strong");
    title.className = "graph-record-title";
    const iconState = semanticIconStateForEntity(entity);
    row.dataset.iconOrigin = iconState.origin;
    if (iconState.icon) title.append(presentation.createIcon(iconState.icon, { size: 18 }));
    title.append(document.createTextNode(entity.name));
    const meta = document.createElement("span");
    const propertyCount = Object.keys(entity.attributes || {}).length;
    meta.textContent = `${entity.type || "entity"} · ${propertyCount} ${propertyCount === 1 ? "property" : "properties"}`;
    copy.append(title, meta);
    const actions = document.createElement("div");
    actions.className = "graph-record-actions";
    actions.append(
      actionButton("Edit", "edit-graph-node", `Edit node ${entity.name}`),
      actionButton("Delete", "delete-graph-node", `Delete node ${entity.name}`, "delete"),
    );
    row.append(copy, actions);
    return row;
  });
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "privacy-note";
    empty.textContent =
      "No graph nodes yet. Each node represents one entity such as a person, organization, device, account, document, or object. Places and time are edge context, not nodes.";
    rows.push(empty);
  }
  els.graphNodeList.replaceChildren(...rows);
}

function graphPlaceOptions(select, selected = "") {
  if (!select) return;
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "No place";
  const options = [placeholder];
  for (const place of state.places) {
    const option = document.createElement("option");
    option.value = place.id;
    option.textContent = place.name;
    options.push(option);
  }
  select.replaceChildren(...options);
  select.value = options.some((option) => option.value === selected) ? selected : "";
}

function getPlace(id) {
  return state.places.find((place) => String(place.id) === String(id)) || null;
}

function relationshipsForItem(itemId) {
  return state.relationships.filter((relationship) =>
    (relationship.itemIds || []).some((id) => String(id) === String(itemId)),
  );
}

function placeForItem(itemId) {
  for (const relationship of relationshipsForItem(itemId)) {
    const place = getPlace(relationship.placeId);
    if (place) return place;
  }
  return null;
}

function resetGraphPlaceForm() {
  els.graphPlaceForm?.reset();
  if (!els.graphPlaceForm) return;
  els.graphPlaceId.value = "";
  els.graphPlaceIcon.value = "place";
  els.graphPlaceMarkerShape.value = "pin";
  els.graphPlaceMarkerColor.value = "";
  els.graphPlaceMarkerFillColor.value = "";
  els.graphPlaceMarkerOpacity.value = "";
  els.graphPlaceMarkerSize.value = "";
  els.graphPlaceMarkerWeight.value = "";
  els.graphPlacePathStroke.value = "";
  els.graphPlacePathColor.value = "";
  els.graphPlacePathWeight.value = "";
  els.graphPlacePathOpacity.value = "";
  els.graphPlacePathDashArray.value = "";
  els.graphPlacePathDashOffset.value = "";
  els.graphPlacePathLineCap.value = "";
  els.graphPlacePathLineJoin.value = "";
  els.graphPlaceAreaFill.value = "";
  els.graphPlaceAreaFillColor.value = "";
  els.graphPlaceAreaFillOpacity.value = "";
  els.graphPlaceAreaFillRule.value = "";
  els.graphPlaceArea.value = "";
  els.saveGraphPlace.textContent = "Add place";
  els.cancelGraphPlaceEdit.hidden = true;
  setError(els.graphPlaceError);
}

function beginGraphPlaceEdit(id) {
  const place = getPlace(id);
  if (!place) return;
  setActivePanel("graph");
  const parts = spatial.placeFormParts(place);
  els.graphPlaceId.value = place.id;
  els.graphPlaceName.value = String(parts.name ?? "");
  els.graphPlaceIdentifier.value = String(parts.geographicIdentifier ?? "");
  els.graphPlaceAddress.value = String(parts.address ?? "");
  els.graphPlaceLatitude.value = String(parts.latitude ?? "");
  els.graphPlaceLongitude.value = String(parts.longitude ?? "");
  els.graphPlaceRadius.value = String(parts.radiusMeters ?? "");
  els.graphPlaceIcon.value = normalizeSemanticIconName(parts.icon) ?? "place";
  els.graphPlaceMarkerShape.value = String(parts.markerShape ?? "");
  els.graphPlaceMarkerColor.value = String(parts.markerColor ?? "");
  els.graphPlaceMarkerFillColor.value = String(parts.markerFillColor ?? "");
  els.graphPlaceMarkerOpacity.value = String(parts.markerOpacity ?? "");
  els.graphPlaceMarkerSize.value = String(parts.markerSize ?? "");
  els.graphPlaceMarkerWeight.value = String(parts.markerWeight ?? "");
  els.graphPlacePathStroke.value = String(parts.pathStroke ?? "");
  els.graphPlacePathColor.value = String(parts.pathColor ?? "");
  els.graphPlacePathWeight.value = String(parts.pathWeight ?? "");
  els.graphPlacePathOpacity.value = String(parts.pathOpacity ?? "");
  els.graphPlacePathDashArray.value = String(parts.pathDashArray ?? "");
  els.graphPlacePathDashOffset.value = String(parts.pathDashOffset ?? "");
  els.graphPlacePathLineCap.value = String(parts.pathLineCap ?? "");
  els.graphPlacePathLineJoin.value = String(parts.pathLineJoin ?? "");
  els.graphPlaceAreaFill.value = String(parts.areaFill ?? "");
  els.graphPlaceAreaFillColor.value = String(parts.areaFillColor ?? "");
  els.graphPlaceAreaFillOpacity.value = String(parts.areaFillOpacity ?? "");
  els.graphPlaceAreaFillRule.value = String(parts.areaFillRule ?? "");
  els.graphPlaceArea.value = String(parts.areaGeometry ?? "");
  els.saveGraphPlace.textContent = "Save place";
  els.cancelGraphPlaceEdit.hidden = false;
  setError(els.graphPlaceError);
  els.graphPlaceName.focus();
}

function removeGraphPlace(id) {
  const place = getPlace(id);
  if (!place) return;
  const usage = state.relationships.filter((relationship) => relationship.placeId === id).length;
  const suffix = usage
    ? ` ${usage} ${usage === 1 ? "edge" : "edges"} will lose this spatial reference.`
    : "";
  if (!window.confirm(`Delete place “${place.name}”?${suffix}`)) return;
  state = applyProjectTransaction(state, [{ op: "delete", collection: "places", id }]);
  storyDraftPlaceIds = storyDraftPlaceIds.filter((placeId) => placeId !== id);
  if (els.graphPlaceId.value === id) resetGraphPlaceForm();
  persist();
  renderAll();
  showStatus("Place deleted.");
}

function renderGraphPlaces() {
  els.graphPlaceCount.textContent = String(state.places.length);
  const rows = state.places.map((place) => {
    const row = document.createElement("article");
    row.className = "graph-record graph-place-record";
    row.dataset.id = place.id;
    const copy = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = place.name;
    const meta = document.createElement("span");
    const geometry = place.geometry?.type || "no geometry";
    const radius = Number.isFinite(place.radiusMeters) ? ` · ${place.radiusMeters} m radius` : "";
    const customStyle = place.style && Object.keys(place.style).length ? " · custom map style" : "";
    meta.textContent = `${geometry}${radius} · ${place.icon || "place"} · ${place.markerShape || "pin"}${customStyle}`;
    copy.append(title, meta);
    const actions = document.createElement("div");
    actions.className = "graph-record-actions";
    actions.append(
      actionButton("Edit", "edit-graph-place", `Edit place ${place.name}`),
      actionButton("Delete", "delete-graph-place", `Delete place ${place.name}`, "delete"),
    );
    row.append(copy, actions);
    return row;
  });
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "privacy-note";
    empty.textContent =
      "No places yet. Create reusable point, radius, or area records here, then select them from edges.";
    rows.push(empty);
  }
  els.graphPlaceList.replaceChildren(...rows);
}

function configureGraphEdgeTime() {
  const kind = els.graphEdgeTimeKind.value;
  const timed = kind !== "timeless";
  els.graphEdgeDateField.hidden = !timed;
  graphEdgeDatePicker.setMode(kind === "range" ? "range" : "event");
  if (!timed) graphEdgeDatePicker.clear();
}

function resetGraphEdgeForm() {
  els.graphEdgeForm.reset();
  els.graphEdgeId.value = "";
  els.graphEdgeRole.value = "";
  els.graphEdgeInitialState.value = "active";
  els.graphEdgeSourceIds.value = "";
  els.graphEdgeConfidence.value = "";
  els.graphEdgeProperties.value = "{}";
  els.graphEdgeTimeKind.value = "event";
  graphEdgeDatePicker.setMode("event");
  graphEdgeDatePicker.clear();
  els.graphEdgeDateField.hidden = false;
  graphEndpointOptions(els.graphEdgeSubject);
  graphEndpointOptions(els.graphEdgeObject);
  graphPlaceOptions(els.graphEdgePlace);
  graphContextItemOptions(els.graphEdgeItemIds);
  els.saveGraphEdge.textContent = "Add edge";
  els.cancelGraphEdgeEdit.hidden = true;
  setError(els.graphEdgeError);
}

function buildGraphEdgeTime(): TemporalExtent | null {
  const kind = els.graphEdgeTimeKind.value;
  if (kind === "timeless") return null;
  const startDate = els.graphEdgeStartDate.value;
  const endDate = els.graphEdgeEndDate.value;
  if (!startDate) throw new Error("Choose an active date for this edge.");
  if (kind === "range" && !endDate) throw new Error("Choose both dates for the edge range.");
  const start = temporal.buildEndpoint({
    date: startDate,
    time: "",
    precision: "day",
    certainty: "exact",
    timeZone: "",
  });
  const end =
    kind === "range"
      ? temporal.buildEndpoint({
          date: endDate,
          time: "",
          precision: "day",
          certainty: "exact",
          timeZone: "",
        })
      : null;
  if (end && temporal.sortKey(end) < temporal.sortKey(start)) {
    throw new Error("The edge end cannot be earlier than its start.");
  }
  return {
    type: kind === "range" ? "interval" : "instant",
    start,
    end,
  };
}

function beginGraphEdgeEdit(id) {
  const relationship = state.relationships.find((candidate) => candidate.id === id);
  if (!relationship) return;
  setActivePanel("graph");
  els.graphEdgeId.value = relationship.id;
  graphEndpointOptions(els.graphEdgeSubject, relationship.subjectId);
  graphEndpointOptions(els.graphEdgeObject, relationship.objectId);
  graphPlaceOptions(els.graphEdgePlace, relationship.placeId || "");
  graphContextItemOptions(els.graphEdgeItemIds, relationship.itemIds || []);
  els.graphEdgePredicate.value = relationship.predicate || "";
  els.graphEdgeRole.value = relationship.role || "";
  els.graphEdgeInitialState.value =
    relationship.initialState === "inactive" ? "inactive" : "active";
  els.graphEdgeSourceIds.value = (relationship.sourceIds || []).join("\n");
  els.graphEdgeConfidence.value =
    relationship.confidence === null || relationship.confidence === undefined
      ? ""
      : String(relationship.confidence);
  els.graphEdgeProperties.value = JSON.stringify(relationship.attributes || {}, null, 2);
  const timeKind = relationship.time?.end
    ? "range"
    : relationship.time?.start
      ? "event"
      : "timeless";
  els.graphEdgeTimeKind.value = timeKind;
  configureGraphEdgeTime();
  if (relationship.time?.start) {
    const start = temporal.formParts(relationship.time.start);
    const end = temporal.formParts(relationship.time.end);
    graphEdgeDatePicker.setRange(start.date, timeKind === "range" ? end.date : "");
  }
  els.saveGraphEdge.textContent = "Save edge";
  els.cancelGraphEdgeEdit.hidden = false;
  setError(els.graphEdgeError);
  els.graphEdgePredicate.focus();
}

function removeGraphEdge(id) {
  const relationship = state.relationships.find((candidate) => candidate.id === id);
  if (!relationship) return;
  if (!window.confirm(`Delete edge “${relationship.predicate}”?`)) return;
  state = applyProjectTransaction(state, [{ op: "delete", collection: "relationships", id }]);
  if (els.graphEdgeId.value === id) resetGraphEdgeForm();
  persist();
  renderAll();
  showStatus("Graph edge deleted.");
}

function renderGraphEdges() {
  els.graphEdgeCount.textContent = String(state.relationships.length);
  const rows = state.relationships.map((relationship) => {
    const row = document.createElement("article");
    row.className = "graph-record graph-edge-record";
    row.dataset.id = relationship.id;
    const copy = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = `${entityOrItemName(relationship.subjectId)} —${relationship.predicate}→ ${entityOrItemName(relationship.objectId)}`;
    const meta = document.createElement("span");
    const when = relationship.time
      ? temporal.intervalRepresentation(relationship.time)
      : "event-driven / timeless";
    const propertyCount = Object.keys(relationship.attributes || {}).length;
    const contextCount = (relationship.itemIds || []).length;
    const place = getPlace(relationship.placeId);
    const where = place ? ` · @ ${place.name}` : "";
    meta.textContent = `${relationship.initialState === "inactive" ? "initially inactive" : "initially active"} · ${when}${where} · ${contextCount} timeline ${contextCount === 1 ? "context" : "contexts"} · ${propertyCount} ${propertyCount === 1 ? "property" : "properties"}`;
    copy.append(title, meta);
    const actions = document.createElement("div");
    actions.className = "graph-record-actions";
    actions.append(
      actionButton("Edit", "edit-graph-edge", `Edit edge ${relationship.predicate}`),
      actionButton(
        "Delete",
        "delete-graph-edge",
        `Delete edge ${relationship.predicate}`,
        "delete",
      ),
    );
    row.append(copy, actions);
    return row;
  });
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "privacy-note";
    empty.textContent =
      "No graph edges yet. Edges connect two different entity nodes, use an action-only label, and carry structured time plus an optional reusable place reference.";
    rows.push(empty);
  }
  els.graphEdgeList.replaceChildren(...rows);
}

function canonicalProjectionOccurrences(): ProjectionOccurrenceRecord[] {
  const relationshipsByItem = new Map<string, RelationshipRecord[]>();
  for (const relationship of state.relationships) {
    for (const itemId of relationship.itemIds ?? []) {
      const current = relationshipsByItem.get(String(itemId)) ?? [];
      current.push(relationship);
      relationshipsByItem.set(String(itemId), current);
    }
  }

  const knownEntityIds = new Set(state.entities.map((entity) => String(entity.id)));
  const knownPlaceIds = new Set(state.places.map((place) => String(place.id)));
  return state.items.flatMap((item) => {
    const composition = item.extensions?.eventComposition;
    const attributes =
      composition && typeof composition === "object" && "significance" in composition
        ? { significance: composition.significance }
        : {};
    const linked = relationshipsByItem.get(String(item.id)) ?? [];
    if (linked.length === 0) {
      // Events with a recorded place retain map context without relationship edges.
      const placement = standaloneOccurrencePlacement(item, {
        entityIds: knownEntityIds,
        placeIds: knownPlaceIds,
      });
      const standaloneStart = temporal.sortKey(item.time?.start || item.start);
      if (!placement || !Number.isFinite(standaloneStart)) return [];
      const standaloneEndCandidate =
        item.kind === "range" ? temporal.sortKey(item.time?.end || item.end) : standaloneStart;
      const standaloneEnd = Number.isFinite(standaloneEndCandidate)
        ? standaloneEndCandidate
        : standaloneStart;
      return [
        {
          id: item.id,
          title: item.title,
          time: item.time,
          ...(placement.placeId ? { placeId: placement.placeId } : {}),
          participantContexts: placement.participantEntityIds.map((entityId) => ({ entityId })),
          relationshipIds: [],
          confidence: null,
          attributes,
          start: Math.min(standaloneStart, standaloneEnd),
          end: Math.max(standaloneStart, standaloneEnd),
        },
      ];
    }

    const participantIds = [
      ...new Set(linked.flatMap((relationship) => [relationship.subjectId, relationship.objectId])),
    ];
    const start = temporal.sortKey(item.time?.start || item.start);
    const endCandidate =
      item.kind === "range" ? temporal.sortKey(item.time?.end || item.end) : start;
    if (!Number.isFinite(start)) return [];
    const end = Number.isFinite(endCandidate) ? endCandidate : start;
    const linkedPlaceIds = [
      ...new Set(
        linked
          .map((relationship) => relationship.placeId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const directPlace = placeForItem(item.id);

    return [
      {
        id: item.id,
        title: item.title,
        time: item.time,
        ...(directPlace?.id
          ? { placeId: String(directPlace.id) }
          : linkedPlaceIds.length === 1
            ? { placeId: linkedPlaceIds[0] }
            : {}),
        participantContexts: participantIds.map((entityId) => ({ entityId })),
        relationshipIds: linked.map((relationship) => relationship.id),
        confidence: null,
        attributes,
        start: Math.min(start, end),
        end: Math.max(start, end),
      },
    ];
  });
}

function renderGraphEditor() {
  const subject = els.graphEdgeSubject.value;
  const object = els.graphEdgeObject.value;
  graphEndpointOptions(els.graphEdgeSubject, subject);
  graphEndpointOptions(els.graphEdgeObject, object);
  const placeId = els.graphEdgePlace.value;
  graphPlaceOptions(els.graphEdgePlace, placeId);
  const contextItemIds = [...els.graphEdgeItemIds.selectedOptions].map((option) => option.value);
  graphContextItemOptions(els.graphEdgeItemIds, contextItemIds);
  renderGraphNodes();
  renderGraphPlaces();
  renderGraphEdges();
  for (const row of els.itemRelationChangeRows) {
    const parts = relationChangeRowParts(row);
    const selected = parts.relationship.value;
    fillRelationChangeOptions(parts.relationship, selected);
  }
  const spatialModel = {
    entities: state.entities,
    // Places carry the canonical geography the WorldSurface anchors
    // occurrences to; without them nothing can be placed on the globe.
    places: state.places,
    relationships: state.relationships,
    occurrences: canonicalProjectionOccurrences(),
    items: state.items,
    categories: state.categories,
  };
  temporalGraphView?.setModel(spatialModel);
  storyChartModel = spatialModel;
  syncStoryChart();
}

if (els.presentationStage && "ResizeObserver" in globalThis) {
  presentationResizeObserver = new ResizeObserver(() => {
    const changed = updatePresentationStageLayout();
    timelineView?.refreshLayout?.();
    if (changed) {
      schedulePresentationGeometryRefresh({ recenterGraph: true });
    }
  });
  presentationResizeObserver.observe(els.presentationStage);
} else {
  window.addEventListener("resize", () => schedulePresentationGeometryRefresh());
}
updatePresentationStageLayout();

function collapseAllCategories() {
  ui.collapsedCategoryIds.clear();
  for (const category of state.categories) ui.collapsedCategoryIds.add(category.id);
}

function retainCurrentApplicationSelection(): void {
  applicationSelection.retain({
    entity: new Set(state.entities.map((entity) => String(entity.id))),
    relationship: new Set(state.relationships.map((relationship) => String(relationship.id))),
    place: new Set(state.places.map((place) => String(place.id))),
  });
}

function renderAll() {
  applicationEmphasis.reset();
  retainCurrentApplicationSelection();
  viewerGraphSearch = undefined;
  els.viewerSearchQuery.value = "";
  renderViewerGraphSearch();
  renderProjectMeta();
  syncOccurrenceComposerData();
  renderCategoryOptions();
  renderItemStoryContext();
  renderStoryBuilder();
  renderStories();
  renderCategories();
  renderGraphEditor();
  renderTimeline();
}

function slug(value) {
  const result = String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return result || "timeline";
}

function download(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function toMarkdown() {
  const title = state.title.trim() || "Untitled project";
  const lines = [`# ${title}`, "", "## Chronology", ""];
  for (const item of sortItems()) {
    const category = getCategory(item.categoryId);
    const when =
      item.kind === "range"
        ? `${formatDateInline(item.start)} → ${formatDateInline(item.end)}`
        : formatDateInline(item.start);
    lines.push(
      `### ${when} — ${item.title}`,
      "",
      `Type: ${item.kind}  `,
      `Category: ${category.name}`,
    );
    const place = placeForItem(item.id);
    if (place) {
      const label = place.name || place.geographicIdentifier || place.address || "Coordinates";
      const coordinates = place.geometry?.type === "Point" ? place.geometry.coordinates : null;
      lines.push(
        `Location: ${label}${coordinates ? ` (${coordinates[1]}, ${coordinates[0]})` : ""}  `,
      );
    }
    if (item.tags?.length) lines.push(`Tags: ${item.tags.map((tag) => tag.label).join(", ")}  `);
    if (item.media?.length) {
      for (const media of item.media) {
        lines.push(`Media: ${media.src}${media.caption ? ` — ${media.caption}` : ""}  `);
      }
    }
    if (item.description) lines.push("", item.description);
    lines.push("");
  }

  if (state.stories.length) {
    lines.push("## Stories", "");
    for (const story of state.stories) {
      lines.push(`### ${story.title}`, "");
      if (story.description) lines.push(story.description, "");
      story.itemIds.forEach((itemId, index) => {
        const item = getItem(itemId);
        if (!item) return;
        const when =
          item.kind === "range"
            ? `${formatDateInline(item.start)} → ${formatDateInline(item.end)}`
            : formatDateInline(item.start);
        lines.push(`${index + 1}. **${item.title}** — ${when}`);
      });
      lines.push("");
    }
  }

  if (state.evidence.length) {
    lines.push("## Evidence", "");
    for (const record of state.evidence) {
      lines.push(`### ${record.title}`, "");
      lines.push(`Type: ${record.type}  `);
      if (record.sourceName) lines.push(`Source: ${record.sourceName}  `);
      if (record.publishedAt) lines.push(`Published / recorded: ${record.publishedAt}  `);
      if (record.url) lines.push(`URL: ${record.url}  `);
      if (record.file?.name) {
        lines.push(`Local file: ${record.file.name} (${record.file.size || 0} bytes)  `);
        if (record.file.sha256) lines.push(`SHA-256: ${record.file.sha256}  `);
      }
      if (record.note) lines.push("", record.note);
      const supported = state.items.filter((item) => item.evidenceIds?.includes(record.id));
      if (supported.length)
        lines.push("", `Supports: ${supported.map((item) => item.title).join("; ")}`);
      lines.push("");
    }
  }

  if (state.relationships.length) {
    lines.push("## Temporal relationships", "");
    for (const relationship of state.relationships) {
      const when = relationship.time
        ? temporal.intervalRepresentation(relationship.time)
        : "untimed";
      const place = getPlace(relationship.placeId);
      const spatialContext = place ? `; place: ${place.name}` : "";
      lines.push(
        `- ${relationship.subjectId} —${relationship.predicate}→ ${relationship.objectId} (time: ${when}${spatialContext})`,
      );
    }
    lines.push("");
  }

  lines.push("## Categories", "");
  for (const category of state.categories) {
    const usage = state.items.filter((item) => item.categoryId === category.id).length;
    lines.push(`- ${category.name} (${usage})`);
  }
  return `${lines.join("\n").trim()}\n`;
}

function showStatus(message) {
  window.clearTimeout(statusTimer);
  if (snapshot.saving) pendingStatus = message;
  els.status.textContent = snapshot.saving ? "Saving changes…" : snapshot.warning || message;
  els.status.classList.add("visible");
  if (snapshot.saving || snapshot.warning) return;
  statusTimer = window.setTimeout(() => els.status.classList.remove("visible"), 2800);
}

function syncJourneyRoutes(story: StoryRecord | null): void {
  if (storyRouteContext?.story === story && storyRouteContext.places === state.places) return;
  storyRouteContext = { story, places: state.places };
  const routes = storyRoutes(state.places, story?.placeIds ?? []);
  temporalGraphView?.setStoryRoutes?.(routes);
  els.journeyRoutes.hidden = routes.length === 0;
  els.journeyRoutes.open = false;
  const labels = {
    route: "Route reference",
    estimated: "Estimated route",
    schematic: "Airport endpoints",
    missed: "Scheduled, missed",
    observed: "Recorded aircraft positions",
  };
  const routeLabels = routes.map((route) => `${route.name} · ${labels[route.status]}`);
  const panel = document.querySelector<GuidedOverviewElement>("#guide-panel");
  if (panel) panel.routeLabels = routeLabels;
  els.journeyRouteList.replaceChildren(
    ...routes.map((route) => {
      const row = document.createElement("li");
      row.dataset.routeStatus = route.status;
      row.textContent = `${route.name} · ${labels[route.status]}`;
      return row;
    }),
  );
}

function playbackScope(): string {
  return JSON.stringify([
    ui.activeStoryId,
    [...ui.structureIds],
    guideUi.open,
    ui.search,
    ui.categoryFilter,
    ui.tagFilter,
    ui.showPeriods,
  ]);
}

function playbackPoint(value: unknown): PlaybackPoint | null {
  if (!value || typeof value !== "object" || !("value" in value) || typeof value.value !== "string")
    return null;
  const point = value as PlaybackPoint;
  return { ...point, sortKey: temporal.sortKey(value) };
}

function authoredPlaybackMoments(item: TimelineItemRecord): unknown[] {
  const composition = item.extensions?.eventComposition;
  if (!composition || typeof composition !== "object" || !("moments" in composition)) return [];
  return Array.isArray(composition.moments) ? composition.moments : [];
}

function prepareTimelinePlayback(): boolean {
  const activeStory = getStory(ui.activeStoryId);
  const selectedId = timelineView?.focusedItemId();
  const waypoints = guideUi.open ? guideUi.plan?.path : undefined;
  const guidePanel = document.querySelector<GuidedOverviewElement>("#guide-panel");
  const waypointIndex = waypoints?.length ? guidePanel?.currentIndex : undefined;
  const pausedStep = playback?.steps[playback.index];
  if (
    navigationController?.auto.paused &&
    playback?.scope === playbackScope() &&
    pausedStep?.occurrenceId === selectedId &&
    pausedStep?.waypointIndex === (waypointIndex ?? undefined)
  )
    return true;

  let items = getVisibleItems();
  if (waypoints?.length) {
    const waypointIds = new Set(waypoints.map((waypoint) => waypoint.eventId));
    items = items.filter((item) => waypointIds.has(item.id));
  }
  const selected = items.find((item) => item.id === selectedId);
  if (!activeStory && !waypoints?.length && selected && authoredPlaybackMoments(selected).length)
    items = [selected];

  const occurrences = items.flatMap((item) => {
    const point = playbackPoint(item.time?.start);
    if (!point) return [];
    const moments = authoredPlaybackMoments(item).flatMap((moment) => {
      if (
        !moment ||
        typeof moment !== "object" ||
        !("time" in moment) ||
        !("id" in moment) ||
        !("name" in moment)
      )
        return [];
      const start =
        moment.time && typeof moment.time === "object" && "start" in moment.time
          ? playbackPoint(moment.time.start)
          : null;
      return start && typeof moment.id === "string" && typeof moment.name === "string"
        ? [{ id: moment.id, name: moment.name, point: start }]
        : [];
    });
    return [{ id: item.id, title: item.title, point, moments }];
  });
  const steps = waypoints?.length
    ? guidedTimelinePlayback(occurrences, waypoints)
    : timelinePlayback(occurrences);
  if (!steps.length) return false;

  const selectedMoment = timelineView?.focusedMomentId;
  const lastStep = playback?.steps[playback.index];
  const replaying =
    activeStory &&
    playback?.scope === playbackScope() &&
    lastStep?.occurrenceId === selectedId &&
    playback.index === playback.steps.length - 1;
  // A freshly opened story previews its first authored item, which can differ
  // from its first timed step. Explicit navigation can start farther in.
  const storyPreview =
    activeStory &&
    ui.storyCursor === 0 &&
    activeStory.itemIds[0] === selectedId &&
    !selectedMoment &&
    readerItemId !== selectedId;
  let start = 0;
  if (waypoints?.length) {
    start = steps.findIndex((step) => (step.waypointIndex ?? -1) >= (waypointIndex ?? 0));
    if (start < 0) return false;
  } else if (!replaying && !storyPreview) {
    const selectedStep = steps.findIndex(
      (step) => step.occurrenceId === selectedId && step.momentId === selectedMoment,
    );
    start =
      selectedStep >= 0
        ? selectedStep
        : Math.max(
            0,
            steps.findIndex((step) => step.occurrenceId === selectedId),
          );
  }
  const intervals = playbackIntervals(steps, activeStory?.extensions?.playbackIntervals);
  const placeByOccurrence = new Map(
    canonicalProjectionOccurrences().map(({ id, placeId }) => [id, placeId]),
  );
  const stopsByPlace = new Map(
    state.places.map((place) => [place.id, storyPlaybackStop(place)?.coordinate]),
  );
  playback = {
    steps,
    intervals,
    stops: steps.map(({ occurrenceId }) =>
      stopsByPlace.get(placeByOccurrence.get(occurrenceId) ?? ""),
    ),
    map: storyPlaybackMap(
      steps,
      storyRoutes(state.places, activeStory?.placeIds ?? []),
      state.places,
      activeStory?.extensions?.playbackLegs,
      intervals,
    ),
    index: start,
    scope: playbackScope(),
    items: state.items,
  };
  return focusPlaybackStep(start);
}

function focusPlaybackStep(index: number): boolean {
  const step = playback?.steps[index];
  if (!step || !playback) return false;
  const story = getStory(ui.activeStoryId);
  const storyIndex = story?.itemIds.indexOf(step.occurrenceId) ?? -1;
  if (story && storyIndex >= 0) {
    ui.storyCursor = storyIndex;
    els.storyFocusPosition.textContent = `${storyIndex + 1} / ${story.itemIds.length}`;
    els.storyPrev.disabled = storyIndex <= 0;
    els.storyNext.disabled = storyIndex === story.itemIds.length - 1;
  }
  const guidePanel = document.querySelector<GuidedOverviewElement>("#guide-panel");
  if (guideUi.open && guidePanel && step.waypointIndex !== undefined) {
    guidePanel.currentIndex = step.waypointIndex;
    guideUi.currentEventId = step.occurrenceId;
    timelineView?.setGuideContext(guideRailContext(guideUi.plan, step.waypointIndex));
  }
  if (
    !timelineView?.focusItem(step.occurrenceId, {
      momentId: step.momentId,
      transition: false,
      extent: step.momentId ? { start: step.instant, end: step.instant } : undefined,
      direction: index >= playback.index ? 1 : -1,
    })
  )
    return false;
  playback.index = index;
  playback.viewportTransition = undefined;
  return true;
}

function renderPlaybackInterval(interval: PlaybackInterval | undefined): void {
  const panel = els.playbackInterval;
  if (!interval) {
    panel.hidden = true;
    panel.replaceChildren();
    return;
  }
  const heading = `${interval.label} · ${interval.duration}`;
  if (
    !panel.hidden &&
    panel.dataset.startUtc === interval.startUtc &&
    panel.dataset.endUtc === interval.endUtc &&
    panel.firstElementChild?.textContent === heading
  )
    return;

  const label = document.createElement("strong");
  label.textContent = heading;
  const dates = document.createElement("span");
  const start = formatDateParts(interval.startUtc);
  const end = formatDateParts(interval.endUtc);
  dates.textContent =
    start.date === end.date
      ? `${start.date} · ${start.time}–${end.time} UTC`
      : `${start.date}, ${start.time} → ${end.date}, ${end.time} UTC`;
  panel.dataset.startUtc = interval.startUtc;
  panel.dataset.endUtc = interval.endUtc;
  panel.replaceChildren(label, dates);
  panel.hidden = false;
}

function renderPlaybackProgress(autoState: AutoAdvanceState): void {
  const step = playback?.steps[playback.index];
  els.playbackProgress.hidden = !step;
  if (!step || !playback) {
    els.playbackStep.replaceChildren();
    renderPlaybackInterval(undefined);
    return;
  }
  const index = playback.index;
  const interval = playback.intervals.find(
    ({ firstStep, lastStep }) => index >= firstStep && index <= lastStep,
  );
  const value = step.point.value;
  const utc = playbackReferenceClock(step.point, step.instant);
  const offset = /[+-]\d{2}:\d{2}$/.exec(value)?.[0];
  const zone = offset ? ` UTC${offset}` : value.endsWith("Z") ? " UTC" : "";
  const timeState = step.point.certainty === "approximate" ? "About " : "";
  const stateLabel = !autoState.running ? "Complete" : autoState.paused ? "Paused" : "";
  const title = document.createElement("strong");
  title.textContent = step.title;
  const detail = document.createElement("span");
  detail.textContent = [`${index + 1} / ${playback.steps.length}`, stateLabel]
    .filter(Boolean)
    .join(" · ");
  els.playbackSourceClock.textContent = `Source · ${timeState}${formatDateInline(value)}${zone}`;
  els.playbackClock.hidden = !utc;
  const accessibleClocks = document.createElement("span");
  accessibleClocks.className = "sr-only";
  accessibleClocks.textContent = [
    utc ? `UTC · ${timeState}${formatDateInline(utc)}` : "",
    els.playbackSourceClock.textContent,
  ]
    .filter(Boolean)
    .join(" · ");
  renderPlaybackInterval(interval);
  els.playbackStep.replaceChildren(title, detail, accessibleClocks);
}

function renderPlaybackMotion(autoState: AutoAdvanceState): void {
  cancelAnimationFrame(playbackFrame);
  playbackFrame = 0;
  const session = playback;
  const current = session?.steps[session.index];
  if (!session || !current) {
    temporalGraphView?.setStoryPlaybackPosition?.(null);
    timelineView?.finishPlaybackPreview();
    return;
  }
  const next = session.steps[session.index + 1];
  if (next && autoState.running && !autoState.paused && !session.viewportTransition) {
    const extent = next.momentId ? { start: next.instant, end: next.instant } : undefined;
    const target = timelineView?.focusViewport(next.occurrenceId, extent);
    if (timelineView && target) {
      session.viewportTransition = { from: timelineView.getViewport(), to: target };
    }
  }

  const stepIndex = session.index;
  const exactUtc = playbackReferenceClock(current.point, current.instant);
  const clockLength = next && next.instant - current.instant < 60_000 ? 19 : 16;
  const exactClock = exactUtc
    ? `UTC · ${current.point.certainty === "approximate" ? "About " : ""}${formatDateInline(exactUtc)}`
    : "";
  const interval = session.intervals.find(({ lastStep }) => lastStep === stepIndex);
  const firstLeg = session.map.legs[0];
  const openingAtOrigin =
    stepIndex === 0 &&
    firstLeg &&
    current.instant <= firstLeg.start &&
    !session.map.holds.some(({ start, end }) => current.instant >= start && current.instant <= end);
  const paint = (state: AutoAdvanceState) => {
    const progress = state.progress;
    const transition = next ? playbackTransition(current, next, progress) : null;
    const candidateTime = transition?.instant;
    const interpolated =
      candidateTime !== null && candidateTime !== undefined && candidateTime !== current.instant;
    const text = interpolated
      ? `Playback UTC · ${new Date(candidateTime).toISOString().slice(0, clockLength).replace("T", " ")}`
      : exactClock;
    if (els.playbackClock.textContent !== text) els.playbackClock.textContent = text;
    if (els.playbackClock.dataset.interpolating !== String(interpolated)) {
      els.playbackClock.dataset.interpolating = String(interpolated);
    }
    if (interval && interpolated && !els.playbackInterval.hidden) {
      renderPlaybackInterval(undefined);
    }

    const reducedMotion = playbackReducedMotion.matches;
    const mapInstant = reducedMotion ? current.instant : (candidateTime ?? current.instant);
    const authoredPosition = storyPlaybackPosition(session.map, mapInstant);
    const position =
      authoredPosition ??
      previewPlaybackStops(
        session.stops[stepIndex],
        session.stops[stepIndex + 1],
        reducedMotion ? 0 : (transition?.ratio ?? 0),
      );
    if (state.running && !state.paused) {
      if (position && openingAtOrigin && !reducedMotion && progress < PLAYBACK_DWELL_FRACTION) {
        session.initialMapZoom ??= temporalGraphView?.getCamera?.()?.zoom;
        const progressFraction = playbackEase(progress / PLAYBACK_DWELL_FRACTION);
        temporalGraphView?.setStoryPlaybackPosition?.(
          session.initialMapZoom === undefined
            ? position
            : {
                ...position,
                opening: { zoom: session.initialMapZoom, progress: progressFraction },
              },
        );
      } else {
        temporalGraphView?.setStoryPlaybackPosition?.(position);
      }
    }
    const mapStatus = authoredPosition?.mode === "gap" ? "Track coverage gap" : "";
    if (els.playbackMapStatus.textContent !== mapStatus)
      els.playbackMapStatus.textContent = mapStatus;
    els.playbackMapStatus.hidden = !mapStatus;

    if (state.running && !state.paused && transition && session.viewportTransition) {
      const { from, to } = session.viewportTransition;
      timelineView?.previewPlaybackViewport(from, to, transition.ratio);
    }
  };

  paint(autoState);
  if (!autoState.running || autoState.paused) {
    timelineView?.finishPlaybackPreview();
    temporalGraphView?.setStoryPlaybackPosition?.(null);
    return;
  }
  if (!next) return;
  const animate = () => {
    if (playback !== session || session.index !== stepIndex) return;
    const state = navigationController?.auto.state();
    if (!state?.running || state.paused) return;
    paint(state);
    playbackFrame = requestAnimationFrame(animate);
  };
  playbackFrame = requestAnimationFrame(animate);
}

function renderAutoAdvanceState(autoState: AutoAdvanceState): void {
  renderPlaybackProgress(autoState);
  renderPlaybackMotion(autoState);
  const seconds = Math.round(autoState.intervalMs / 1000);
  const playing = autoState.running && !autoState.paused;
  slideshowPlaying = playing;
  setPresentationWakeLock(playing || presentationIsFullscreen());
  els.autoToggle.setAttribute("aria-pressed", String(playing));
  setSemanticControlIcon(
    els.autoToggle,
    playing ? "pause" : "play",
    playing ? "Pause slideshow" : "Play slideshow",
  );
  if (!autoState.running) {
    els.autoStatus.textContent = "Slideshow stopped";
    return;
  }
  if (autoState.paused) {
    els.autoStatus.textContent =
      autoState.pauseReason === "interaction"
        ? "Slideshow paused after interaction"
        : "Slideshow paused";
    return;
  }
  els.autoStatus.textContent = `Slideshow playing · ${seconds}s interval`;
}

function advancePresentation(delta: number, options: { focusEvent?: boolean } = {}): boolean {
  const story = getStory(ui.activeStoryId);
  if (story && !storyGraphConfig(story))
    return stepStory(delta, { focusEvent: options.focusEvent !== false });
  return timelineView?.focusAdjacent(delta) || false;
}

function handlePresentationCommand(command: string, meta: PresentationCommandMeta = {}): boolean {
  if (!navigationController) return false;
  if (command === "toggle-auto") {
    if (!navigationController.auto.running || navigationController.auto.paused) {
      if (!prepareTimelinePlayback()) {
        showStatus("No visible timeline items to present.");
        return true;
      }
    }
    navigationController.auto.toggle();
    return true;
  }
  if (command === "resume-auto") {
    if (!prepareTimelinePlayback()) {
      showStatus("No visible timeline items to present.");
      return true;
    }
    navigationController.auto.resume();
    return true;
  }
  if (command === "pause-auto") {
    navigationController.auto.pause("manual");
    return true;
  }
  if (command === "next") {
    advancePresentation(1);
    return true;
  }
  if (command === "previous") {
    advancePresentation(-1);
    return true;
  }
  if (command === "next-media") {
    timelineView?.stepFocusMedia(1);
    return true;
  }
  if (command === "previous-media") {
    timelineView?.stepFocusMedia(-1);
    return true;
  }
  if (command === "back") {
    if (timelineView?.dismissClusterMembers()) {
      meta.event?.stopPropagation();
      return true;
    }
    if (presentationIsFullscreen() && meta.source === "keyboard" && meta.event?.key === "Escape") {
      return false;
    }
    if (guideUi.open) {
      closeGuide();
      return true;
    }
    if (timelineView?.hasFocusedItem()) {
      timelineView.closeFocus();
      return true;
    }
    if (getStory(ui.activeStoryId)) {
      exitStoryFocus();
      return true;
    }
    return false;
  }
  if (command === "activate") {
    const active = document.activeElement;
    if (active instanceof HTMLButtonElement || active instanceof HTMLAnchorElement) {
      if (meta.source === "gamepad") {
        active.click();
        return true;
      }
      return false;
    }
    return handlePresentationCommand("toggle-auto", meta);
  }
  return false;
}

navigationController = navigationFactory.create({
  root: document.body,
  isNavigationActive: () => Boolean(getStory(ui.activeStoryId) || timelineView?.hasFocusedItem()),
  onCommand: (command, meta) => handlePresentationCommand(command, meta),
  auto: {
    intervalMs: Number(els.autoSeconds.value) * 1000,
    advance: () => (playback ? focusPlaybackStep(playback.index + 1) : false),
    onStateChange: renderAutoAdvanceState,
  },
});

els.journeyRouteFit.addEventListener("click", () => {
  temporalGraphView?.fitStoryRoutes?.();
  els.journeyRoutes.open = false;
  els.journeyRoutes.querySelector("summary")?.focus({ preventScroll: true });
});
els.autoToggle.addEventListener("click", () => handlePresentationCommand("toggle-auto"));
els.autoSeconds.addEventListener("change", () => {
  const seconds = Math.max(2, Math.min(3600, Number(els.autoSeconds.value) || 10));
  els.autoSeconds.value = String(seconds);
  navigationController?.auto.setIntervalMs(seconds * 1000);
});

function closeProjectMenu() {
  if (els.projectMenu?.matches?.(":popover-open")) els.projectMenu.hidePopover();
}

if (!privateReader && window.top === window) {
  wireHostedAccount(
    closeProjectMenu,
    () => els.projectMenuToggle.focus({ preventScroll: true }),
    safeLocalStorage,
  );
}

els.importJsonTrigger?.addEventListener("click", async () => {
  if (!supportsNativeProjectOpen()) {
    els.importJson?.click();
    return;
  }

  try {
    const file = await openNativeProjectFile();
    if (file) await importProjectFile(file, "Opened");
  } catch (error) {
    showStatus(error instanceof Error ? error.message : "Could not open that project file.");
  }
});
els.importInterchangeTrigger?.addEventListener("click", () => {
  if (ui.mode !== "edit") return;
  els.importInterchange?.click();
});
function projectMenuViewport() {
  const visualViewport = window.visualViewport;
  const width = Math.max(
    1,
    visualViewport?.width || document.documentElement.clientWidth || window.innerWidth || 1,
  );
  const height = Math.max(
    1,
    visualViewport?.height || document.documentElement.clientHeight || window.innerHeight || 1,
  );
  return {
    width,
    height,
    left: Math.max(0, visualViewport?.offsetLeft || 0),
    top: Math.max(0, visualViewport?.offsetTop || 0),
  };
}

function positionProjectMenu() {
  if (!els.projectMenu || !els.projectMenuToggle) return;
  const rect = els.projectMenuToggle.getBoundingClientRect();
  const viewport = projectMenuViewport();
  const gap = 8;
  const edge = 8;
  const minLeft = viewport.left + edge;
  const minTop = viewport.top + edge;
  const maxRight = viewport.left + viewport.width - edge;
  const maxBottom = viewport.top + viewport.height - edge;
  const availableWidth = Math.max(1, maxRight - minLeft);
  const availableHeight = Math.max(1, maxBottom - minTop);

  const menuWidth = Math.min(340, availableWidth);
  let menuHeight = Math.min(620, availableHeight);
  let left = minLeft;
  let top = minTop;
  let placement = "";

  const roomAbove = Math.max(0, rect.top - gap - minTop);
  const roomBelow = Math.max(0, maxBottom - rect.bottom - gap);
  const opensUpward = roomAbove >= roomBelow;
  const verticalRoom = Math.max(1, opensUpward ? roomAbove : roomBelow);
  menuHeight = Math.min(menuHeight, verticalRoom);
  const preferredLeft = rect.left + rect.width / 2 - menuWidth / 2;
  left = Math.min(Math.max(minLeft, preferredLeft), Math.max(minLeft, maxRight - menuWidth));
  const preferredTop = opensUpward ? rect.top - gap - menuHeight : rect.bottom + gap;
  top = Math.min(Math.max(minTop, preferredTop), Math.max(minTop, maxBottom - menuHeight));
  placement = opensUpward ? "above" : "below";

  els.projectMenu.style.setProperty("--project-menu-max-width", `${Math.floor(availableWidth)}px`);
  els.projectMenu.style.setProperty("--project-menu-max-height", `${Math.floor(verticalRoom)}px`);

  els.projectMenu.style.setProperty("--project-menu-left", `${Math.round(left)}px`);
  els.projectMenu.style.setProperty("--project-menu-top", `${Math.round(top)}px`);
  els.projectMenu.dataset.anchorPlacement = placement;

  if (els.projectMenu.matches(":popover-open")) {
    const menuRect = els.projectMenu.getBoundingClientRect();
    const clampedLeft = Math.min(
      Math.max(minLeft, menuRect.left),
      Math.max(minLeft, maxRight - menuRect.width),
    );
    const clampedTop = Math.min(
      Math.max(minTop, menuRect.top),
      Math.max(minTop, maxBottom - menuRect.height),
    );
    els.projectMenu.style.setProperty("--project-menu-left", `${Math.round(clampedLeft)}px`);
    els.projectMenu.style.setProperty("--project-menu-top", `${Math.round(clampedTop)}px`);
  }
}

function repositionOpenProjectMenu() {
  if (!els.projectMenu?.matches(":popover-open")) return;
  positionProjectMenu();
}

els.projectMenu?.addEventListener("beforetoggle", (event) => {
  if (event.newState === "open") positionProjectMenu();
});
function projectMenuItems(): HTMLElement[] {
  if (!els.projectMenu) return [];
  return [...els.projectMenu.querySelectorAll<HTMLElement>('[role="menuitem"]')].filter(
    (item) => !item.hidden && item.getClientRects().length > 0 && !item.matches(":disabled"),
  );
}

/** Roving tabindex: exactly one menu item is a tab stop and it is the one that has focus. */
function focusProjectMenuItem(target: HTMLElement | undefined) {
  if (!target) return;
  for (const item of els.projectMenu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []) {
    item.tabIndex = item === target ? 0 : -1;
  }
  target.focus({ preventScroll: true });
}

els.projectMenu?.addEventListener("toggle", (event) => {
  const open = event.newState === "open";
  // The accessible name stays stable; aria-expanded carries the open state.
  els.projectMenuToggle?.setAttribute("aria-expanded", String(open));
  if (els.projectMenuToggle) {
    els.projectMenuToggle.title = open ? "Close project actions" : "Project actions";
  }
  if (!open) return;
  // Focus must not wait for a frame: hidden or throttled pages never run requestAnimationFrame,
  // and the popover is already rendered when "toggle" fires.
  focusProjectMenuItem(projectMenuItems()[0]);
  requestAnimationFrame(positionProjectMenu);
});
els.projectMenu?.addEventListener("keydown", (event) => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === "Tab") {
    // A menu is one composite widget: Tab leaves it, and focus returns to its trigger.
    event.preventDefault();
    closeProjectMenu();
    els.projectMenuToggle?.focus({ preventScroll: true });
    return;
  }
  const items = projectMenuItems();
  if (!items.length) return;
  const current = items.indexOf(document.activeElement as HTMLElement);
  const last = items.length - 1;
  const next =
    event.key === "ArrowDown"
      ? current >= last
        ? 0
        : current + 1
      : event.key === "ArrowUp"
        ? current <= 0
          ? last
          : current - 1
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? last
            : -1;
  if (next < 0) return;
  event.preventDefault();
  focusProjectMenuItem(items[next]);
});
window.addEventListener("resize", repositionOpenProjectMenu);
window.visualViewport?.addEventListener("resize", repositionOpenProjectMenu);
window.visualViewport?.addEventListener("scroll", repositionOpenProjectMenu);

els.projectMenu?.addEventListener("click", (event) => {
  const action = eventTargetElement(event)?.closest("[data-project-menu-close]");
  if (!action) return;
  queueMicrotask(closeProjectMenu);
});

els.editorToggle?.addEventListener("click", () => {
  if (ui.editorOpen) {
    setEditorSurfaceOpen(false);
    return;
  }
  const editableItemId = editableItemIdFromSelection();
  setEditorSurfaceOpen(true);
  if (editableItemId) beginItemEdit(editableItemId);
});
els.panelOpeners.forEach((button) => {
  button.addEventListener("click", () => setActivePanel(button.dataset.openPanel));
});
els.controlPanelClose?.addEventListener("click", () => setEditorSurfaceOpen(false));
els.browserToggle?.addEventListener("click", () => setBrowserSurfaceOpen(!ui.browserOpen, true));
els.browserClose?.addEventListener("click", () => setBrowserSurfaceOpen(false, true));
els.browserSheet.addEventListener("click", (event) => {
  if (event.target === els.browserSheet) setBrowserSurfaceOpen(false, true);
});
els.projectImportReviewApprove.addEventListener("click", () => {
  const review = pendingProjectImportReview;
  if (!review) return;
  try {
    const verified = verifyStagedProjectImport(review, projectImportReviewDependencies());
    ui.importReviewOpen = false;
    syncApplicationSurfaces();
    timelineView?.closeFocus();
    applyImportedTimeline(verified, "Verified import");
  } catch (error) {
    showStatus(
      error instanceof Error ? error.message : "The staged project could not be verified.",
    );
  }
});
els.projectImportReviewCancel.addEventListener("click", () => {
  pendingProjectImportReview = null;
  setProjectImportReviewOpen(false);
  showStatus("Generated project proposal discarded · current project unchanged.");
});
els.projectImportReviewClose.addEventListener("click", () => {
  pendingProjectImportReview = null;
  setProjectImportReviewOpen(false);
  showStatus("Generated project proposal discarded · current project unchanged.");
});
els.focusPrev.addEventListener("click", () => {
  timelineView?.focusAdjacent(-1, { reference: "viewport" });
  syncTimelineContextControls();
});
els.focusNext.addEventListener("click", () => {
  timelineView?.focusAdjacent(1, { reference: "viewport" });
  syncTimelineContextControls();
});
els.relatedZoom.addEventListener("click", () => {
  if (!temporalGraphView?.zoomContext?.()) {
    showStatus("This occurrence has no related nodes to zoom to.");
  }
});
els.relatedFit.addEventListener("click", () => {
  if (!temporalGraphView?.fitContext?.()) {
    showStatus("This occurrence has no related nodes to fit.");
  }
});

let surfaceParentUrl = "";
let consumedSurfaceUrl = "";
surfaceHistory = createSurfaceHistory({
  history: {
    pushState(data, unused) {
      surfaceParentUrl = location.href;
      history.pushState(data, unused);
    },
    back: () => history.back(),
  },
  isAnySurfaceOpen: () =>
    !ui.importReviewOpen &&
    Boolean(
      ui.browserOpen ||
        ui.editorOpen ||
        ui.investigationOpen ||
        els.occurrenceComposer.active ||
        !els.occurrenceReader.hidden ||
        timelineView?.hasFocusedItem?.(),
    ),
  closeTopSurface: () => {
    if (!els.occurrenceReader.hidden) closeOccurrenceReader();
    else if (ui.browserOpen) setBrowserSurfaceOpen(false, true);
    else if (ui.editorOpen) setEditorSurfaceOpen(false);
    else if (ui.investigationOpen) setInvestigationSurfaceOpen(false);
    else if (els.occurrenceComposer.active) setOccurrenceComposerOpen(false);
    else if (timelineView?.hasFocusedItem?.()) timelineView.closeFocus();
  },
});
window.addEventListener("popstate", () => {
  // A surface pushes a duplicate URL. Its bookmark can change while open.
  // Popping that entry must not replay the older view underneath it.
  const returning = location.href === surfaceParentUrl;
  consumedSurfaceUrl = "";
  if (surfaceHistory?.handlePopState() && returning) {
    consumedSurfaceUrl = location.href;
    lastView = "";
    queueView();
  }
});

document.addEventListener("keydown", (event) => {
  if (
    event.key !== "Escape" ||
    event.isComposing ||
    document.querySelector(".media-explorer[open]")
  )
    return;
  if (!els.occurrenceReader.hidden) {
    event.preventDefault();
    closeOccurrenceReader();
    return;
  }
  if (ui.importReviewOpen) {
    event.preventDefault();
    pendingProjectImportReview = null;
    setProjectImportReviewOpen(false);
    showStatus("Generated project proposal discarded · current project unchanged.");
    return;
  }
  if (ui.editorOpen) {
    event.preventDefault();
    setEditorSurfaceOpen(false);
    return;
  }
  if (ui.browserOpen) {
    event.preventDefault();
    setBrowserSurfaceOpen(false, true);
    return;
  }
});

els.tabs.forEach((tab) => {
  tab.addEventListener("click", () => setActivePanel(tab.dataset.panel));
  tab.addEventListener("keydown", (event) => {
    if (![/ArrowLeft/, /ArrowRight/].some((pattern) => pattern.test(event.key))) return;
    event.preventDefault();
    const current = els.tabs.indexOf(tab);
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const next = els.tabs[(current + delta + els.tabs.length) % els.tabs.length];
    if (!next) return;
    setActivePanel(next.dataset.panel);
    next.focus();
  });
});

els.graphNodeIcon.addEventListener("input", syncGraphNodeIconPreview);
els.graphNodeType.addEventListener("input", syncGraphNodeIconPreview);
syncGraphNodeIconPreview();

els.graphNodeForm.addEventListener("submit", (event) => {
  event.preventDefault();
  setError(els.graphNodeError);
  const name = els.graphNodeName.value.trim();
  const type = els.graphNodeType.value.trim() || "entity";
  if (!name) {
    setError(els.graphNodeError, "A node name is required.");
    els.graphNodeName.focus();
    return;
  }
  const nodeValidation = graph.validateEntityNode({ name, type });
  if (!nodeValidation.valid) {
    setError(els.graphNodeError, nodeValidation.message);
    els.graphNodeType.focus();
    return;
  }
  const alternateNames = parseLineList(els.graphNodeAlternateNames.value, {
    maxItems: 48,
    maxLength: 180,
  });
  const sourceIds = parseLineList(els.graphNodeSourceIds.value, { maxItems: 96, maxLength: 120 });
  let identifiers: ReturnType<typeof parseJsonArray>;
  let attributes: ReturnType<typeof parseJsonObject>;
  try {
    identifiers = parseJsonArray(els.graphNodeIdentifiers.value, "Node identifiers");
    attributes = graphNodeAttributesWithIcon(
      parseJsonObject(els.graphNodeProperties.value, "Node properties"),
      els.graphNodeIcon.value,
    );
  } catch (error) {
    setError(
      els.graphNodeError,
      error instanceof Error ? error.message : "Check the node identifiers and properties.",
    );
    return;
  }
  const entity = {
    id: els.graphNodeId.value || newId("entity"),
    type: type.slice(0, 60),
    name: name.slice(0, 180),
    alternateNames,
    identifiers,
    sourceIds,
    attributes,
  };
  const fullNodeValidation = graph.validateEntityNode(entity);
  if (!fullNodeValidation.valid) {
    setError(els.graphNodeError, fullNodeValidation.message);
    return;
  }
  const index = state.entities.findIndex((candidate) => candidate.id === entity.id);
  state = applyProjectTransaction(state, [
    { op: "upsert", collection: "entities", id: entity.id, value: entity },
  ]);
  showStatus(index >= 0 ? "Graph node updated." : "Graph node added.");
  persist();
  resetGraphNodeForm();
  renderAll();
});

els.cancelGraphNodeEdit.addEventListener("click", resetGraphNodeForm);

els.graphNodeList.addEventListener("click", (event) => {
  const button = closestEventTarget<HTMLButtonElement>(event, "button[data-action]");
  const row = closestEventTarget<HTMLElement>(event, ".graph-record");
  if (!button || !row) return;
  if (button.dataset.action === "edit-graph-node") beginGraphNodeEdit(row.dataset.id);
  if (button.dataset.action === "delete-graph-node") removeGraphNode(row.dataset.id);
});

els.graphPlaceName.addEventListener("input", () => {
  const current = normalizeSemanticIconName(els.graphPlaceIcon.value);
  if (current && current !== "place") return;
  const suggestion = suggestSemanticIconForPlace({ name: els.graphPlaceName.value });
  if (suggestion) els.graphPlaceIcon.value = suggestion.icon;
});

els.graphPlaceForm.addEventListener("submit", (event) => {
  event.preventDefault();
  setError(els.graphPlaceError);
  if (!els.graphPlaceForm.checkValidity()) {
    els.graphPlaceForm.reportValidity();
    return;
  }
  try {
    const place = spatial.placeFromForm({
      id: els.graphPlaceId.value || newId("place"),
      name: els.graphPlaceName.value,
      geographicIdentifier: els.graphPlaceIdentifier.value,
      address: els.graphPlaceAddress.value,
      latitude: els.graphPlaceLatitude.value,
      longitude: els.graphPlaceLongitude.value,
      radiusMeters: els.graphPlaceRadius.value,
      icon: els.graphPlaceIcon.value,
      markerShape: els.graphPlaceMarkerShape.value,
      markerColor: els.graphPlaceMarkerColor.value,
      markerFillColor: els.graphPlaceMarkerFillColor.value,
      markerOpacity: els.graphPlaceMarkerOpacity.value,
      markerSize: els.graphPlaceMarkerSize.value,
      markerWeight: els.graphPlaceMarkerWeight.value,
      pathStroke: els.graphPlacePathStroke.value,
      pathColor: els.graphPlacePathColor.value,
      pathWeight: els.graphPlacePathWeight.value,
      pathOpacity: els.graphPlacePathOpacity.value,
      pathDashArray: els.graphPlacePathDashArray.value,
      pathDashOffset: els.graphPlacePathDashOffset.value,
      pathLineCap: els.graphPlacePathLineCap.value,
      pathLineJoin: els.graphPlacePathLineJoin.value,
      areaFill: els.graphPlaceAreaFill.value,
      areaFillColor: els.graphPlaceAreaFillColor.value,
      areaFillOpacity: els.graphPlaceAreaFillOpacity.value,
      areaFillRule: els.graphPlaceAreaFillRule.value,
      areaGeometry: els.graphPlaceArea.value.trim(),
    });
    if (!place) throw new Error("A place name is required.");
    if (!place.geometry) throw new Error("A place needs point coordinates or an area geometry.");
    const duplicate = state.places.find(
      (candidate) =>
        candidate.id !== place.id &&
        spatial.placeIdentity(candidate) === spatial.placeIdentity(place),
    );
    if (duplicate)
      throw new Error(
        `This location already exists as “${duplicate.name}”. Reuse it from the edge Place selector instead of creating a duplicate.`,
      );
    const index = state.places.findIndex((candidate) => candidate.id === place.id);
    state = applyProjectTransaction(state, [
      { op: "upsert", collection: "places", id: place.id, value: place },
    ]);
    showStatus(index >= 0 ? "Place updated." : "Place added.");
    persist();
    resetGraphPlaceForm();
    renderAll();
  } catch (error) {
    setError(
      els.graphPlaceError,
      error instanceof Error ? error.message : "Check the place geometry.",
    );
  }
});

els.cancelGraphPlaceEdit.addEventListener("click", resetGraphPlaceForm);

els.graphPlaceList.addEventListener("click", (event) => {
  const button = closestEventTarget<HTMLButtonElement>(event, "button[data-action]");
  const row = closestEventTarget<HTMLElement>(event, ".graph-record");
  if (!button || !row) return;
  if (button.dataset.action === "edit-graph-place") beginGraphPlaceEdit(row.dataset.id);
  if (button.dataset.action === "delete-graph-place") removeGraphPlace(row.dataset.id);
});

els.graphEdgeTimeKind.addEventListener("change", () => {
  const start = els.graphEdgeStartDate.value;
  const end = els.graphEdgeEndDate.value;
  configureGraphEdgeTime();
  if (els.graphEdgeTimeKind.value !== "timeless") {
    graphEdgeDatePicker.setRange(start, els.graphEdgeTimeKind.value === "range" ? end : "");
  }
});

els.graphEdgeForm.addEventListener("submit", (event) => {
  event.preventDefault();
  setError(els.graphEdgeError);
  const subjectId = els.graphEdgeSubject.value;
  const objectId = els.graphEdgeObject.value;
  const predicate = els.graphEdgePredicate.value.trim();
  if (!subjectId || !objectId) {
    setError(els.graphEdgeError, "Choose both a subject and an object.");
    return;
  }
  if (subjectId === objectId) {
    setError(
      els.graphEdgeError,
      "Choose two different entities. An edge cannot originate from and target the same node.",
    );
    els.graphEdgeObject.focus();
    return;
  }
  const predicateValidation = graph.validateActionPredicate(predicate);
  if (!predicateValidation.valid) {
    setError(els.graphEdgeError, predicateValidation.message);
    els.graphEdgePredicate.focus();
    return;
  }
  const itemIds = [...els.graphEdgeItemIds.selectedOptions].map((option) => option.value);
  const sourceIds = parseLineList(els.graphEdgeSourceIds.value, { maxItems: 96, maxLength: 120 });
  const confidenceText = els.graphEdgeConfidence.value.trim();
  const confidence = confidenceText === "" ? null : Number(confidenceText);
  if (confidence !== null && (!Number.isFinite(confidence) || confidence < 0 || confidence > 1)) {
    setError(els.graphEdgeError, "Confidence must be between 0 and 1.");
    els.graphEdgeConfidence.focus();
    return;
  }
  let attributes: ReturnType<typeof parseJsonObject>;
  let time: ReturnType<typeof buildGraphEdgeTime>;
  try {
    attributes = parseJsonObject(els.graphEdgeProperties.value, "Edge properties");
    const duplicateContextKey = Object.keys(attributes).find(graph.contextPropertyKey);
    if (duplicateContextKey) {
      throw new Error(
        `Edge property “${duplicateContextKey}” duplicates structured context. Use the Time and Place fields instead.`,
      );
    }
    time = buildGraphEdgeTime();
  } catch (error) {
    setError(
      els.graphEdgeError,
      error instanceof Error ? error.message : "Check the edge properties and time.",
    );
    return;
  }

  const relationship: RelationshipRecord = {
    id: els.graphEdgeId.value || newId("relationship"),
    subjectId,
    objectId,
    predicate: predicate.slice(0, 120),
    role: els.graphEdgeRole.value.trim().slice(0, 120),
    placeId: els.graphEdgePlace.value,
    itemIds,
    initialState: els.graphEdgeInitialState.value === "inactive" ? "inactive" : "active",
    time,
    sourceIds,
    confidence,
    attributes,
  };
  const duplicateFact = graph.findDuplicateRelationship(
    relationship,
    state.relationships,
    relationship.id,
  );
  if (duplicateFact) {
    setError(
      els.graphEdgeError,
      `This action fact already exists as “${duplicateFact.id}”. Keep one canonical edge and add chronology, provenance, place, confidence, or other context to that edge instead of duplicating it.`,
    );
    return;
  }
  const mirroredFact = graph.findMirroredRelationship(
    relationship,
    state.relationships,
    relationship.id,
  );
  if (mirroredFact) {
    setError(
      els.graphEdgeError,
      `A reverse copy of this same action fact already exists as “${mirroredFact.id}”. Direction is part of the fact; create a reverse edge only when it describes a genuinely different reverse action.`,
    );
    return;
  }

  const index = state.relationships.findIndex((candidate) => candidate.id === relationship.id);
  state = applyProjectTransaction(state, [
    {
      op: "upsert",
      collection: "relationships",
      id: relationship.id,
      value: relationship,
    },
  ]);
  showStatus(index >= 0 ? "Graph edge updated." : "Graph edge added.");
  persist();
  resetGraphEdgeForm();
  renderAll();
});

els.cancelGraphEdgeEdit.addEventListener("click", resetGraphEdgeForm);

els.graphEdgeList.addEventListener("click", (event) => {
  const button = closestEventTarget<HTMLButtonElement>(event, "button[data-action]");
  const row = closestEventTarget<HTMLElement>(event, ".graph-record");
  if (!button || !row) return;
  if (button.dataset.action === "edit-graph-edge") beginGraphEdgeEdit(row.dataset.id);
  if (button.dataset.action === "delete-graph-edge") removeGraphEdge(row.dataset.id);
});

if (els.presentationFullscreenToggle) {
  if (!presentationFullscreenAvailable()) {
    els.presentationFullscreenToggle.disabled = true;
    setSemanticControlIcon(
      els.presentationFullscreenToggle,
      "fullscreen",
      "Full-screen presentation unavailable",
    );
  } else {
    els.presentationFullscreenToggle.addEventListener("click", () => {
      togglePresentationFullscreen();
    });
  }
}

document.addEventListener("fullscreenchange", syncPresentationFullscreenState);

document.addEventListener("keydown", (event) => {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    surfaceKeyboardTargetIsEditable(event)
  ) {
    return;
  }
  if (event.key.toLowerCase() !== "f") return;
  const active = document.activeElement;
  const stageHasFocus = Boolean(
    presentationIsFullscreen() ||
      (active instanceof Element && els.presentationStage?.contains(active)),
  );
  if (!stageHasFocus) return;
  event.preventDefault();
  togglePresentationFullscreen();
});

els.itemStartPrecision.addEventListener("change", () => configureTemporalEndpoint("Start"));
els.itemEndPrecision.addEventListener("change", () => configureTemporalEndpoint("End"));

els.itemKind.addEventListener("change", () => {
  const isRange = els.itemKind.value === "range";
  const startDate = els.itemStartDate.value;
  const endDate = els.itemEndDate.value;
  dateRangePicker.setMode(isRange ? "range" : "event");
  dateRangePicker.setRange(startDate, isRange ? endDate : "");
  els.endField.hidden = !isRange;
  if (isRange && !els.itemEndDate.value && els.itemStartDate.value) {
    els.itemEndPrecision.value = els.itemStartPrecision.value;
    els.itemEndCertainty.value = els.itemStartCertainty.value;
    els.itemEndZone.value = els.itemStartZone.value;
    if (els.itemStartTime.value) els.itemEndTime.value = els.itemStartTime.value;
    configureTemporalEndpoint("End");
  }
});

for (const row of els.itemTagRows) {
  const parts = tagRowParts(row);
  parts.hue.addEventListener("input", () => updateTagHuePreview(row, parts.hue));
  parts.hueNumber.addEventListener("input", () => updateTagHuePreview(row, parts.hueNumber));
  updateTagHuePreview(row);
}

els.itemCategory.addEventListener("change", () => {
  fillItemCategoryHue();
  fillSecondaryItemCategoryHues(getItem(els.itemId.value) ?? undefined);
});
els.itemCategoryHue.addEventListener("input", () =>
  syncItemCategoryHuePreview(els.itemCategoryHue),
);
els.itemCategoryHueNumber.addEventListener("input", () =>
  syncItemCategoryHuePreview(els.itemCategoryHueNumber),
);

for (const row of els.itemEvidenceRows) {
  const parts = evidenceRowParts(row);
  parts.extractText?.addEventListener("click", () => {
    void extractEvidenceRow(row);
  });
  parts.file?.addEventListener("change", () => {
    const id = parts.id.value.trim();
    if (id) evidenceExtractionDrafts.delete(id);
    renderEvidenceExtraction(parts, null);
    markInferenceStale();
  });
}

els.itemInferenceRun?.addEventListener("click", () => {
  void runItemInference();
});
els.itemInferenceClear?.addEventListener("click", () => {
  clearInferenceDraft();
});
els.itemMediaAdd.addEventListener("click", () => {
  mediaRowParts(appendMediaRow()).src.focus();
});
els.itemForm.addEventListener("input", markInferenceStale);
els.itemForm.addEventListener("change", markInferenceStale);

els.itemForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setError(els.itemFormError);
  const kind = els.itemKind.value === "range" ? "range" : "event";
  const title = els.itemTitle.value.trim();

  let startEndpoint: ReturnType<typeof endpointFromForm>;
  let endEndpoint: ReturnType<typeof endpointFromForm> | null = null;
  let media: ReturnType<typeof collectMediaForm>;
  let tags: ReturnType<typeof collectTagForm>;
  let relationChanges: ReturnType<typeof collectRelationChangeForm>;
  let evidenceRecords: Awaited<ReturnType<typeof collectEvidenceForm>>;
  try {
    if (!els.itemStartDate.value) throw new Error("Choose a calendar date.");
    if (kind === "range" && !els.itemEndDate.value)
      throw new Error("Choose both dates for the range.");
    startEndpoint = endpointFromForm("Start");
    if (kind === "range") endEndpoint = endpointFromForm("End");
    if (endEndpoint && temporal.sortKey(endEndpoint) < temporal.sortKey(startEndpoint)) {
      throw new Error("The range end cannot be earlier than its start.");
    }
    media = collectMediaForm();
    tags = collectTagForm();
    relationChanges = collectRelationChangeForm();
    evidenceRecords = await collectEvidenceForm();
  } catch (error) {
    setError(
      els.itemFormError,
      error instanceof Error
        ? error.message
        : "Check the temporal, media, tag, or evidence values.",
    );
    els.itemDateRange.focus();
    return;
  }

  if (!title) {
    setError(els.itemFormError, "A title is required.");
    els.itemTitle.focus();
    return;
  }

  const laneText = els.itemLane.value.trim();
  const manualLane = laneText === "" ? null : Number(laneText);
  if (manualLane !== null && (!Number.isInteger(manualLane) || manualLane < 0 || manualLane > 31)) {
    setError(
      els.itemFormError,
      "Lane must be a whole number from 0 through 31, or left blank for automatic placement.",
    );
    els.itemLane.focus();
    return;
  }

  const startValue = startEndpoint.value;
  if (!startValue) {
    setError(els.itemFormError, "A timeline item requires a canonical start value.");
    return;
  }
  const endValue = kind === "range" ? (endEndpoint?.value ?? null) : null;
  if (kind === "range" && !endValue) {
    setError(els.itemFormError, "A range requires a canonical end value.");
    return;
  }

  const selectedStoryId = state.stories.some((story) => story.id === els.itemStoryContext.value)
    ? els.itemStoryContext.value
    : "";

  const item: TimelineItemRecord = {
    id: els.itemId.value || newId("item"),
    kind,
    start: startValue,
    end: endValue,
    time: {
      type: kind === "range" ? "interval" : "instant",
      start: startEndpoint,
      end: kind === "range" ? endEndpoint : null,
    },
    title: title.slice(0, 160),
    description: els.itemDescription.value.trim().slice(0, 2000),
    categoryId: state.categories.some((category) => category.id === els.itemCategory.value)
      ? els.itemCategory.value
      : (state.categories[0]?.id ?? "incident"),
    presentation: {
      variant: els.itemLayoutVariant.value,
      terminalShape: els.itemTerminalShape.value,
      connectorStyle: els.itemConnectorStyle.value,
      connectorRouting: els.itemConnectorRouting.value,
      connectorWeight: els.itemConnectorWeight.value,
      connectorEndpoint: els.itemConnectorEndpoint.value,
      lane: manualLane,
    },
    relationChanges,
    evidenceIds: evidenceRecords.map((record) => record.id),
  };
  if (media.length) item.media = media;
  if (tags.length) item.tags = tags;
  const existingItem = state.items.find((candidate) => candidate.id === item.id);
  const retainedSecondaryCategoryIds = (existingItem?.categoryIds ?? []).filter(
    (categoryId) =>
      categoryId !== existingItem?.categoryId &&
      categoryId !== item.categoryId &&
      state.categories.some((category) => category.id === categoryId),
  );
  item.categoryIds = [item.categoryId, ...retainedSecondaryCategoryIds];
  if (existingItem?.extensions) item.extensions = clone(existingItem.extensions);

  let draft = clone(state);
  applyItemCategoryHuesToDraft(draft, item);
  const evidenceMap = new Map(draft.evidence.map((record) => [record.id, record]));
  for (const record of evidenceRecords) evidenceMap.set(record.id, record);
  draft.evidence = [...evidenceMap.values()];

  const draftItemIndex = draft.items.findIndex((candidate) => candidate.id === item.id);
  if (draftItemIndex >= 0) draft.items[draftItemIndex] = item;
  else draft.items.push(item);

  let inferredRelationshipCount = 0;
  try {
    if (itemInferenceDraft) {
      const currentInput = inferenceInputFromForm({ ensureIds: false });
      const currentFingerprint = graphInference.fingerprint(currentInput);
      if (
        itemInferenceDraft.graphContractVersion !==
        (graph.GRAPH_CONTRACT_VERSION || currentInput.graphContractVersion)
      ) {
        throw new Error(
          "The graph contract changed after inference. Rerun inference before saving.",
        );
      }
      if (itemInferenceDraft.fingerprint !== currentFingerprint) {
        throw new Error(
          "Event context changed after inference. Rerun or clear inference before saving inferred graph facts.",
        );
      }
      const selected = selectedInferenceRelationshipKeys();
      inferredRelationshipCount = selected.length;
      draft = normalizeTimeline(
        graphInference.applyProposal(draft, item, itemInferenceDraft.proposal, selected, {
          graph,
          spatial,
        }) as TimelineInputRecord,
        { strictGraph: true },
      );
    }
    state = normalizeTimeline(draft, { strictGraph: true });
    if (selectedStoryId) {
      state = normalizeTimeline(
        {
          ...state,
          stories: addItemToStory(
            state.stories,
            selectedStoryId,
            item.id,
            state.relationships,
            state.places,
          ),
        },
        { strictGraph: true },
      );
    }
  } catch (error) {
    setError(
      els.itemFormError,
      error instanceof Error
        ? error.message
        : "The event or inferred graph facts violate the graph contract.",
    );
    return;
  }

  showStatus(
    existingItem
      ? `Timeline item updated${inferredRelationshipCount ? ` with ${inferredRelationshipCount} inferred action ${inferredRelationshipCount === 1 ? "fact" : "facts"}` : ""}.`
      : `${kind === "range" ? "Range" : "Event"} added${inferredRelationshipCount ? ` with ${inferredRelationshipCount} inferred action ${inferredRelationshipCount === 1 ? "fact" : "facts"}` : ""}.`,
  );
  persist();
  resetItemForm();
  renderAll();
  els.itemDateRange.focus();
});

els.cancelItemEdit.addEventListener("click", resetItemForm);
els.deleteItemEdit.addEventListener("click", () => {
  if (ui.mode !== "edit" || !els.itemId.value) return;
  removeItem(els.itemId.value);
});

els.list.addEventListener(
  "toggle",
  (event) => {
    const details = closestEventTarget<HTMLDetailsElement>(event, ".timeline-category-group");
    if (!details) return;
    const categoryId = details.dataset.categoryId;
    if (!categoryId) return;
    if (details.open) ui.collapsedCategoryIds.delete(categoryId);
    else ui.collapsedCategoryIds.add(categoryId);
  },
  true,
);

els.list.addEventListener("click", (event) => {
  const button = closestEventTarget<HTMLButtonElement>(event, "button[data-action]");
  if (!button) return;

  if (button.dataset.action === "focus-category") {
    const group = closestEventTarget<HTMLElement>(event, ".timeline-category-shell");
    const categoryId = group?.dataset.categoryId;
    if (categoryId) focusCategory(categoryId);
    return;
  }

  const itemElement = closestEventTarget<HTMLElement>(event, ".timeline-item");
  if (!itemElement) return;
  if (button.dataset.action === "focus-item") {
    setBrowserSurfaceOpen(false);
    const itemId = itemElement.dataset.id;
    if (itemId) timelineView?.focusItem(itemId);
  }
  if (button.dataset.action === "story-focus") {
    ui.storyCursor = Number(button.dataset.storyIndex);
    renderTimeline();
    focusCurrentStoryItem();
  }
});

els.storyPicker.addEventListener("change", (event) => {
  const checkbox = closestEventTarget<HTMLInputElement>(event, 'input[type="checkbox"]');
  if (!checkbox) return;
  if (checkbox.checked && !storyDraftIds.includes(checkbox.value))
    storyDraftIds.push(checkbox.value);
  if (!checkbox.checked) storyDraftIds = storyDraftIds.filter((id) => id !== checkbox.value);
  renderStoryBuilder();
});

els.storyPlacePicker?.addEventListener("change", (event) => {
  const checkbox = closestEventTarget<HTMLInputElement>(event, 'input[type="checkbox"]');
  if (!checkbox) return;
  if (checkbox.checked && !storyDraftPlaceIds.includes(checkbox.value)) {
    storyDraftPlaceIds.push(checkbox.value);
  }
  if (!checkbox.checked) {
    storyDraftPlaceIds = storyDraftPlaceIds.filter((id) => id !== checkbox.value);
  }
  renderStoryBuilder();
});

els.storySequence.addEventListener("click", (event) => {
  const button = closestEventTarget<HTMLButtonElement>(event, "button[data-action]");
  const row = closestEventTarget<HTMLElement>(event, ".sequence-row");
  if (!button || !row) return;
  const rowId = row.dataset.id;
  if (!rowId) return;
  const index = storyDraftIds.indexOf(rowId);
  if (index < 0) return;
  if (button.dataset.action === "story-up" && index > 0) {
    const current = storyDraftIds[index];
    const previous = storyDraftIds[index - 1];
    if (current && previous) {
      storyDraftIds[index - 1] = current;
      storyDraftIds[index] = previous;
    }
  }
  if (button.dataset.action === "story-down" && index < storyDraftIds.length - 1) {
    const current = storyDraftIds[index];
    const next = storyDraftIds[index + 1];
    if (current && next) {
      storyDraftIds[index + 1] = current;
      storyDraftIds[index] = next;
    }
  }
  if (button.dataset.action === "story-remove") storyDraftIds.splice(index, 1);
  renderStoryBuilder();
});

els.storyForm.addEventListener("submit", (event) => {
  event.preventDefault();
  setError(els.storyFormError);
  const title = els.storyTitle.value.trim();
  if (!title) {
    setError(els.storyFormError, "A story title is required.");
    els.storyTitle.focus();
    return;
  }
  if (!storyDraftIds.length) {
    setError(els.storyFormError, "Select at least one timeline item for this story.");
    return;
  }
  const story = reconcileStoryContext(
    {
      id: els.storyId.value || newId("story"),
      title: title.slice(0, 160),
      description: els.storyDescription.value.trim().slice(0, 1500),
      itemIds: [...storyDraftIds],
      placeIds: [...storyDraftPlaceIds],
    },
    state.relationships,
    state.places,
  );
  const index = state.stories.findIndex((candidate) => candidate.id === story.id);
  state = applyProjectTransaction(state, [
    { op: "upsert", collection: "stories", id: story.id, value: story },
  ]);
  showStatus(index >= 0 ? "Story updated." : "Story created.");
  persist();
  resetStoryForm();
  renderAll();
});

els.cancelStoryEdit.addEventListener("click", resetStoryForm);

els.storyList.addEventListener("click", (event) => {
  const button = closestEventTarget<HTMLButtonElement>(event, "button[data-action]");
  const card = closestEventTarget<HTMLElement>(event, ".story-card");
  if (!button || !card) return;
  const storyId = card.dataset.id;
  if (!storyId) return;
  if (button.dataset.action === "focus-story") focusStory(storyId);
  if (button.dataset.action === "edit-story") beginStoryEdit(storyId);
  if (button.dataset.action === "delete-story") removeStory(storyId);
  if (button.dataset.action === "edit-story-health-story") beginStoryEdit(storyId);
  if (button.dataset.action === "edit-story-health-edge") {
    const relationshipId = button.dataset.relationshipId;
    if (!relationshipId) return;
    setActivePanel("graph");
    beginGraphEdgeEdit(relationshipId);
  }
});

function onBrowserViewClick(event: Event): void {
  const card = closestEventTarget<HTMLElement>(event, ".browser-story-card[data-id]");
  if (!card) return;
  const storyId = card.dataset.id;
  if (storyId) focusStory(storyId);
}
els.browserStoryList.addEventListener("click", onBrowserViewClick);
els.browserStructureList.addEventListener("click", onBrowserViewClick);

els.categoryForm.addEventListener("submit", (event) => {
  event.preventDefault();
  setError(els.categoryFormError);
  const name = els.categoryName.value.trim();
  if (!name) {
    setError(els.categoryFormError, "A category name is required.");
    els.categoryName.focus();
    return;
  }
  const editingId = els.categoryId.value;
  const duplicate = state.categories.some(
    (category) =>
      category.id !== editingId && category.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
  );
  if (duplicate) {
    setError(els.categoryFormError, "Category names must be unique.");
    els.categoryName.focus();
    return;
  }
  const category = {
    id: editingId || newId("category"),
    name: name.slice(0, 60),
    color: canonicalSemanticHueColor(Number(els.categoryHue.value), 220),
  };
  const index = state.categories.findIndex((candidate) => candidate.id === category.id);
  state = applyProjectTransaction(state, [
    { op: "upsert", collection: "categories", id: category.id, value: category },
  ]);
  if (index < 0) ui.collapsedCategoryIds.add(category.id);
  showStatus(index >= 0 ? "Category updated." : "Category added.");
  persist();
  resetCategoryForm();
  renderAll();
});

els.categoryHue.addEventListener("input", () => syncCategoryHuePreview(els.categoryHue));
els.categoryHueNumber.addEventListener("input", () =>
  syncCategoryHuePreview(els.categoryHueNumber),
);
els.cancelCategoryEdit.addEventListener("click", resetCategoryForm);

els.categoryList.addEventListener("click", (event) => {
  const button = closestEventTarget<HTMLButtonElement>(event, "button[data-action]");
  const row = closestEventTarget<HTMLElement>(event, ".category-row");
  if (!button || !row) return;
  if (button.dataset.action === "edit-category") beginCategoryEdit(row.dataset.id);
  if (button.dataset.action === "delete-category") removeCategory(row.dataset.id);
});

function renderViewerGraphSearch(): void {
  const query = els.viewerSearchQuery.value.trim();
  const results = els.viewerSearchResults;
  const status = els.viewerSearchStatus;
  const openEvent = els.viewerSearchOpenEvent;
  results.replaceChildren();
  results.hidden = true;
  status.hidden = !query;
  openEvent.hidden = true;
  openEvent.onclick = null;
  openEvent.textContent = "";
  if (!query) {
    status.textContent = "";
    return;
  }
  if (query.length < 2) {
    status.textContent = "Type at least two characters.";
    return;
  }
  viewerGraphSearch ??= createViewerGraphSearch(state);
  const hits = viewerGraphSearch(query);
  results.hidden = !hits.length;
  status.textContent = hits.length
    ? `Top matches · ${hits.length} shown`
    : "No matching nodes or edges in this project.";

  function select(hit: ViewerGraphHit, control: HTMLButtonElement): void {
    const relationship =
      hit.kind === "relationship" ? state.relationships.find(({ id }) => id === hit.id) : undefined;
    const itemId = relationship
      ? timelineItemIdForRelationshipSelection(relationship, state.items)
      : null;
    applicationSelection.select(
      { kind: hit.kind, id: hit.id, ...(itemId ? { itemId } : {}) },
      "app",
    );
    results.querySelector('[aria-current="true"]')?.removeAttribute("aria-current");
    control.setAttribute("aria-current", "true");
    const item = itemId ? getItem(itemId) : null;
    openEvent.hidden = !item;
    openEvent.onclick = null;
    if (item) {
      openEvent.textContent = `View ${item.title}`;
      openEvent.onclick = () => {
        // Keep one overlay in history throughout the handoff so closing the reader
        // does not traverse past this workspace.
        openOccurrenceReader(item.id, { readOnly: true });
        setBrowserSurfaceOpen(false);
        els.occurrenceReaderClose.focus({ preventScroll: true });
      };
    }
  }

  for (const hit of hits) {
    const row = document.createElement("li");
    const control = document.createElement("button");
    control.type = "button";
    control.className = "browser-story-card viewer-graph-hit";
    const text = document.createElement("span");
    const label = document.createElement("strong");
    label.textContent = hit.label;
    text.append(label);
    if (hit.caption) {
      const caption = document.createElement("span");
      caption.className = "browser-story-meta";
      caption.textContent = hit.caption;
      text.append(caption);
    }
    const kind = document.createElement("small");
    kind.textContent = hit.kind === "entity" ? "Node" : "Edge";
    control.append(text, kind);
    control.addEventListener("click", () => select(hit, control));
    row.append(control);
    results.append(row);
  }
}

els.viewerSearchQuery.addEventListener("input", (event) => {
  if (!(event instanceof InputEvent && event.isComposing)) renderViewerGraphSearch();
});
els.viewerSearchQuery.addEventListener("compositionend", renderViewerGraphSearch);
els.viewerSearchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const first = els.viewerSearchResults.querySelector<HTMLButtonElement>("button");
  first?.focus({ preventScroll: true });
  first?.click();
});

els.search.addEventListener("input", () => {
  ui.search = els.search.value;
  renderTimeline();
});

els.categoryFilter.addEventListener("change", () => {
  ui.categoryFilter = els.categoryFilter.value;
  renderTimeline();
});

els.tagFilter.addEventListener("change", () => {
  ui.tagFilter = els.tagFilter.value;
  renderTimeline();
});

els.togglePeriods.addEventListener("click", () => {
  ui.showPeriods = !ui.showPeriods;
  els.togglePeriods.setAttribute("aria-pressed", String(ui.showPeriods));
  renderTimeline();
});

els.clearFilters.addEventListener("click", () => {
  ui.showPeriods = false;
  els.togglePeriods.setAttribute("aria-pressed", "false");
  ui.search = "";
  ui.categoryFilter = "all";
  ui.tagFilter = "all";
  els.search.value = "";
  els.categoryFilter.value = "all";
  els.tagFilter.value = "all";
  renderTimeline();
});

els.storyPrev.addEventListener("click", () => stepStory(-1, { focusEvent: true }));
els.storyNext.addEventListener("click", () => stepStory(1, { focusEvent: true }));
els.storyExit.addEventListener("click", () => exitStoryFocus());
requiredElement<HTMLButtonElement>("#structure-zoom-in").addEventListener("click", () =>
  storyChartView?.zoomIn(),
);
requiredElement<HTMLButtonElement>("#structure-zoom-out").addEventListener("click", () =>
  storyChartView?.zoomOut(),
);
requiredElement<HTMLButtonElement>("#structure-fit").addEventListener("click", () =>
  storyChartView?.resetView(),
);

const settledSpatialWindow = createSettledTemporalWindowSink<unknown>(
  (viewport) => {
    temporalGraphView?.setWindow(viewport);
    storyChartViewport = viewport;
    storyChartView?.setWindow(viewport);
    if (pendingContextFit && storyChartView) {
      pendingContextFit = false;
      storyChartView.resetView();
    }
  },
  (viewport) => {
    temporalGraphView?.previewWindow?.(viewport);
  },
);

els.timelineViewRoot.addEventListener("timelineviewportchange", (event) => {
  const viewport = event.detail?.viewport || null;
  if (viewport && Number.isFinite(viewport.start) && Number.isFinite(viewport.end)) {
    els.occurrenceComposer.setTimelineViewport(Number(viewport.start), Number(viewport.end));
  }
  settledSpatialWindow.push(viewport, Boolean(event.detail?.committed));
});

els.timelineViewRoot.addEventListener("timelineoverview", () => {
  clearNavigationFocus();
  temporalGraphView?.fitToContent?.();
});

els.timelineViewRoot.addEventListener("timelinefocusmissing", (event) => {
  const id = (event as CustomEvent<{ id: string }>).detail?.id;
  const item = id ? getItem(id) : null;
  if (!item || ui.showPeriods) return;
  // Only a multi-year period that the Periods filter itself is hiding may switch it on; an item
  // removed by a category, tag, search or story filter leaves every other filter alone.
  const hiddenOnlyByPeriods =
    item.kind === "range" &&
    isLongPeriod({
      start: temporal.sortKey(item.time?.start || item.start),
      end: temporal.sortKey(item.time?.end || item.end),
    }) &&
    !getStory(ui.activeStoryId) &&
    !ui.search.trim() &&
    (ui.categoryFilter === "all" || item.categoryId === ui.categoryFilter) &&
    (ui.tagFilter === "all" || (item.tags || []).some((tag) => tag.label === ui.tagFilter));
  if (!hiddenOnlyByPeriods) return;
  ui.showPeriods = true;
  els.togglePeriods.setAttribute("aria-pressed", "true");
  renderTimeline();
  event.preventDefault();
});

els.timelineViewRoot.addEventListener("timelinepickchange", (event) => {
  // Events picked with a long press decide what the map shows, wherever they sit in time.
  const ids = (event as CustomEvent<{ ids: readonly string[] }>).detail?.ids;
  temporalGraphView?.setPicked?.(Array.isArray(ids) ? ids : []);
});

els.timelineViewRoot.addEventListener("timelineorientationchange", (event) => {
  if (els.presentationStage) {
    els.presentationStage.dataset.timelineOrientation =
      event.detail?.orientation === "vertical" ? "vertical" : "horizontal";
  }
  schedulePresentationGeometryRefresh({ recenterGraph: presentationIsFullscreen() });
});

els.timelineViewRoot.addEventListener("timelinefocuschange", (event) => {
  const focused = Boolean(event.detail?.focused);
  const cardFocused = focused && event.detail?.presentationSurface === "card";
  const storyFocus = event.detail?.source === "app";
  const stop = currentWalkthroughStop();
  const panel = document.querySelector<GuidedOverviewElement>("#guide-panel");
  if (stop && panel) {
    const eventId = event.detail?.id;
    panel.activeRecord = focused && eventId ? { eventId, momentId: event.detail?.momentId } : null;
    if (focused && stop.compareIds.includes(eventId)) {
      timelineView?.setPicked(new Set(stop.compareIds));
    }
  }
  let focusSelection: ReturnType<typeof selectionForTimelineFocus> | null = null;
  if (focused) {
    focusSelection =
      selectionForTimelineFocus(
        event.detail?.id,
        state.relationships,
        event.detail?.relationshipId,
      ) ??
      event.detail?.selection ??
      null;
    applicationSelection.select(focusSelection, storyFocus ? "app" : "timeline");
  }
  if (focused && ui.mode === "edit") {
    requestAnimationFrame(() => timelineView?.closeFocus());
    return;
  }
  if (
    !storyFocus &&
    focusSelection?.kind === "relationship" &&
    ui.mode !== "edit" &&
    !readingMode
  ) {
    setOccurrenceComposerOpen(true);
  }
  if (focused) {
    closeLargeUtilitySurfaces("focus");
    closeProjectMenu();
  }
  els.appShell.classList.toggle("is-event-focused", focused && !cardFocused);
  surfaceHistory?.sync();
  els.appShell.classList.toggle("is-event-card-focused", cardFocused);
  temporalGraphView?.setFocus(focused ? event.detail?.id : null, focused ? "regional" : undefined);
  syncStoryChart();
  focusedGraphContextAvailable = focused && Boolean(temporalGraphView?.hasContext?.());
  temporalGraphView?.setPresentationMode?.(presentationModeActive());
  syncContextualPresentationPanels();
  syncTimelineContextControls();
  schedulePresentationGeometryRefresh({ recenterGraph: !cardFocused });
});

let readerItemId: string | null = null;
let readerReadOnly = false;

function safeLocalStorage(): Storage | null {
  if (privateReader) return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function applyReadingMode(): void {
  els.appShell.dataset.reading = String(readingMode);
  const label = readingMode ? "Turn editing on" : "Turn editing off";
  els.editingModeToggle.setAttribute("aria-label", label);
  els.editingModeToggle.title = label;
  const text = els.editingModeToggle.querySelector("span");
  if (text) text.textContent = label;
  if (typeof syncReadingHint === "function") syncReadingHint();
  if (readingMode) {
    if (els.occurrenceComposer.active) setOccurrenceComposerOpen(false);
    if (ui.editorOpen) setEditorSurfaceOpen(false);
  }
}

function setReadingMode(next: boolean): void {
  if (privateReader) return;
  readingMode = next;
  setEditingEnabled(safeLocalStorage(), !next);
  applyReadingMode();
}

function readerSequence(): TimelineItemRecord[] {
  return getVisibleItems();
}

function openOccurrenceReader(id: string, options: { readOnly?: boolean } = {}): void {
  const item = getItem(id);
  if (!item) return;
  readerItemId = id;
  readerReadOnly = privateReader || Boolean(options.readOnly);
  els.occurrenceReaderEdit.hidden = readerReadOnly;
  const recordedRange =
    item.kind === "range"
      ? [
          recordedBoundary(item.time?.start, item.start),
          item.time?.openEnd ? "End not established" : recordedBoundary(item.time?.end, item.end),
        ]
          .filter(Boolean)
          .join(" → ")
      : undefined;
  const model = occurrenceReaderModel(
    {
      ...item,
      placeId: placeForItem(item.id)?.id ?? null,
      recordedRange,
      moments: eventCompositionForItem(item).moments,
    },
    state,
  );
  els.occurrenceReaderTitle.textContent = model.title;
  renderOccurrenceReader(els.occurrenceReaderBody, model, {
    sourceTitle: (sourceId) => state.evidence.find((record) => record.id === sourceId)?.title,
    openSource: (sourceId, page) => {
      void openEvidenceRecord(sourceId, page);
    },
  });
  els.occurrenceReaderBody.scrollTop = 0;
  const sequence = readerSequence();
  const index = sequence.findIndex((candidate) => candidate.id === id);
  els.occurrenceReaderPrev.disabled = index <= 0;
  els.occurrenceReaderNext.disabled = index < 0 || index >= sequence.length - 1;
  els.occurrenceReaderPosition.textContent = index >= 0 ? `${index + 1} of ${sequence.length}` : "";
  els.occurrenceReader.hidden = false;
  syncTimelineContextControls();
  surfaceHistory?.sync();
}

els.timelineViewRoot.addEventListener("timelinemomentactivate", (event) => {
  const { selection, eventId, momentId } = (
    event as CustomEvent<{
      selection: ApplicationSelection | null;
      eventId?: string;
      momentId?: string;
    }>
  ).detail;
  if (eventId && momentId && currentWalkthroughStop()) focusGuideRecord({ eventId, momentId });
  if (selection) applicationSelection.select(selection, "app");
});

function closeOccurrenceReader(): void {
  if (els.occurrenceReader.hidden) return;
  els.occurrenceReader.hidden = true;
  readerItemId = null;
  syncTimelineContextControls();
  surfaceHistory?.sync();
}

function stepOccurrenceReader(delta: number): void {
  const sequence = readerSequence();
  const index = sequence.findIndex((candidate) => candidate.id === readerItemId);
  const next = sequence[index + delta];
  if (!next) return;
  timelineView?.focusItem?.(next.id, { direction: delta < 0 ? -1 : 1 });
  openOccurrenceReader(next.id, { readOnly: readerReadOnly });
}

els.occurrenceReaderClose.addEventListener("click", () => closeOccurrenceReader());
els.occurrenceReaderPrev.addEventListener("click", () => stepOccurrenceReader(-1));
els.occurrenceReaderNext.addEventListener("click", () => stepOccurrenceReader(1));
els.occurrenceReaderBody.addEventListener("click", (event) => {
  const toggle = (event.target as Element | null)?.closest?.(".occurrence-reader-media-toggle");
  if (!toggle) return;
  const image = toggle.querySelector("img");
  if (!(image instanceof HTMLImageElement)) return;
  openMediaExplorer({ kind: "image", src: image.src, title: image.alt || "Image" });
});
// Resource links (docs/RESOURCE-LINKS.md): copy a stable link, and open one from the address bar.
function resourceProjectKey(): string | null {
  return projectKeyOf(state);
}

const NO_IDENTITY_MESSAGE =
  "This project has no saved identity yet, so it cannot make or open links. Save it as a Lūm project first.";

/** Explicit migration: a project made before stable identities gets one the first time a link is made. */
function ensureProjectIdentity(): string {
  const existing = resourceProjectKey();
  if (existing !== null) return existing;
  const key = `project-${crypto.randomUUID()}`;
  const extensions = { ...(state.extensions ?? {}) } as Record<string, unknown>;
  extensions["lumProject"] = {
    ...((extensions["lumProject"] as object | undefined) ?? {}),
    projectKey: key,
  };
  state.extensions = extensions;
  persist();
  return key;
}

function copyResourceLink(kind: ResourceKind, id: string): void {
  const project = ensureProjectIdentity();
  const link = formatResourceLink({ project, kind, id }, "https", window.location.href);
  const clipboard = navigator.clipboard;
  if (!clipboard) {
    showStatus(link);
    return;
  }
  void clipboard.writeText(link).then(
    () => showStatus("Link copied"),
    () => showStatus(link),
  );
}

els.occurrenceReaderLink.addEventListener("click", () => {
  if (readerItemId) copyResourceLink("occurrence", readerItemId);
});

/** Returns a message when the link cannot be opened here; null when it was opened. */
function openResourceLink(text: string): string | null {
  const ref = parseResourceLink(text);
  if (!ref) return "That is not a Lūm link.";
  const resolution = resolveResourceLink(ref, resourceProjectKey(), state);
  if (resolution.status === "project-mismatch") {
    return `This link is for the project "${ref.project}". Open that project first (this one is "${resolution.openProject}").`;
  }
  if (resolution.status === "no-project-identity") return NO_IDENTITY_MESSAGE;
  if (resolution.status === "missing-resource")
    return `This project has no ${ref.kind} "${ref.id}". It may have been removed or renamed.`;
  if (ref.kind === "story") {
    focusStory(ref.id);
    return null;
  }
  if (ref.kind === "source") {
    return `This project has the ${ref.kind} "${resolution.label}", but opening a ${ref.kind} from a link is not supported yet.`;
  }
  if (ref.kind === "occurrence") {
    applicationSelection.select(selectionForTimelineFocus(ref.id, state.relationships), "app");
    openOccurrenceReader(ref.id);
  } else if (ref.kind === "entity" || ref.kind === "place" || ref.kind === "relationship") {
    applicationSelection.select({ kind: ref.kind, id: ref.id } as never, "app");
  }
  return null;
}

// Keep navigation outside the canonical document and its undo history.
let viewGeneration = 0;
let viewTimer = 0;
let viewWrite = 0;
let restoringView = false;
let waitingForProject = false;
let lastView = "";
let bookmarkState: TimelineState | null = null;
let bookmarkKey: Promise<CryptoKey> | undefined;
function currentViewKey() {
  if (!bookmarkKey || bookmarkState !== state) {
    bookmarkState = state;
    bookmarkKey = viewKey([
      resourceProjectKey(),
      state.title,
      state.items.map((item) => [item.id, item.start, item.title]),
      state.stories.map((story) => [story.id, story.itemIds]),
    ]);
  }
  return bookmarkKey;
}
function captureView(): ReaderView {
  if (!timelineView) throw new Error("Timeline unavailable");
  const panel = document.querySelector<GuidedOverviewElement>("#guide-panel");
  const structures = selectedStructures().map(({ story }) => story.id);
  const camera = structures.length ? undefined : temporalGraphView?.getCamera?.();
  return {
    stories: structures.length ? structures : ui.activeStoryId ? [ui.activeStoryId] : [],
    cursor: ui.storyCursor,
    focus: timelineView.focusedItemId() ?? null,
    moment: timelineView.focusedMomentId ?? null,
    periods: ui.showPeriods,
    guide:
      guideUi.open && panel
        ? { edition: guideUi.edition, index: panel.currentIndex, expanded: panel.chaptersOpen }
        : null,
    window: timelineView.getViewport(),
    ...(camera
      ? { camera: { longitude: camera.longitude, latitude: camera.latitude, zoom: camera.zoom } }
      : {}),
  };
}
async function saveView(copy = false) {
  if (
    restoringView ||
    (!copy && (waitingForProject || (location.hash && !location.hash.startsWith(viewPrefix))))
  )
    return;
  const generation = viewGeneration;
  const view = captureView();
  const write = ++viewWrite;
  const signature = JSON.stringify(view);
  if (!copy && signature === lastView) return;
  try {
    const key = currentViewKey();
    const hash = await viewFragment(await key, view);
    if (generation !== viewGeneration || restoringView || key !== bookmarkKey) return;
    if (write !== viewWrite && !copy) return;
    history.replaceState(history.state, "", hash);
    hostedPort?.postMessage(hash);
    lastView = signature;
    waitingForProject = false;
    if (copy) {
      // Share only the app path and bookmark, never login or relay query parameters.
      const link = privateReader
        ? location.origin +
          "/hosted/#/interactive/1/" +
          hostedDigest +
          "/" +
          hash.slice(viewPrefix.length)
        : location.origin + location.pathname + hash;
      try {
        await navigator.clipboard.writeText(link);
        showStatus("View link copied. The recipient needs the same project.");
      } catch {
        window.prompt("Copy view link. The recipient needs the same project.", link);
      }
    }
  } catch {
    if (copy)
      showStatus(
        "Could not create a view link. Use a secure browser context and a smaller selection.",
      );
  }
}
function queueView() {
  if (restoringView || waitingForProject || (!state.items.length && !state.stories.length)) return;
  clearTimeout(viewTimer);
  viewTimer = window.setTimeout(() => void saveView(), 180);
}
async function restoreView() {
  if (!timelineView) return;
  const generation = ++viewGeneration;
  clearTimeout(viewTimer);
  restoringView = false;
  lastView = "";
  const hash = location.hash;
  waitingForProject = hash.startsWith(viewPrefix);
  if (!waitingForProject) return;
  restoringView = true;
  try {
    const view = await readView(await currentViewKey(), hash);
    if (generation !== viewGeneration) return;
    if (
      !view ||
      view.stories.some(
        (id) => !getStory(id) || (view.stories.length > 1 && !storyGraphConfig(getStory(id))),
      ) ||
      (view.focus && !getItem(view.focus))
    )
      throw new Error("Missing view target");
    const story = getStory(view.stories[0] ?? null);
    const panel = document.querySelector<GuidedOverviewElement>("#guide-panel");
    const guide = view.guide;
    const plan = guide ? planGuidedOverview(guideInput(), guide.edition) : null;
    if (guide?.index != null && !plan?.path[guide.index]) throw new Error("Missing waypoint");
    waitingForProject = false;
    clearNavigationFocus();
    ui.activeStoryId = story?.id ?? null;
    ui.structureIds = new Set(story && storyGraphConfig(story) ? view.stories : []);
    ui.storyCursor = story ? view.cursor : 0;
    ui.showPeriods = view.periods;
    els.togglePeriods.setAttribute("aria-pressed", String(view.periods));
    ui.search = els.search.value = "";
    ui.categoryFilter = els.categoryFilter.value = "all";
    ui.tagFilter = els.tagFilter.value = "all";
    guideUi.autoOffered = true;
    guideUi.open = Boolean(guide);
    guideUi.returnFromStory = false;
    guideUi.edition = guide?.edition ?? "walkthrough";
    guideUi.currentEventId =
      guide?.index != null ? (plan?.path[guide.index]?.eventId ?? null) : null;
    if (panel) {
      panel.currentIndex = guide?.index ?? null;
      panel.chaptersOpen = guide?.expanded ?? true;
    }
    renderTimeline();
    syncGuideRoutes();
    await panel?.updateComplete;
    if (generation !== viewGeneration) return;
    const stop = currentWalkthroughStop();
    if (stop) timelineView.setPicked(new Set(stop.compareIds));
    if (view.focus)
      timelineView.focusItem(view.focus, {
        transition: false,
        moveViewport: false,
        momentId: view.moment ?? undefined,
      });
    timelineView.restoreViewport(view.window);
    if (ui.structureIds.size) {
      const chips = els.storyStrip.querySelectorAll<HTMLElement>(
        '[data-structure-id][aria-pressed="true"]',
      );
      const first = chips[0],
        last = chips[chips.length - 1];
      if (first && last) {
        const width = last.getBoundingClientRect().right - first.getBoundingClientRect().left;
        const padding = Math.max(0, (els.storyStrip.clientWidth - width) / 2);
        els.storyStrip.scrollLeft +=
          first.getBoundingClientRect().left -
          els.storyStrip.getBoundingClientRect().left -
          padding;
      }
    }
    if (view.camera) temporalGraphView?.restoreCamera?.(view.camera);
    lastView = JSON.stringify(captureView());
  } catch {
    if (generation === viewGeneration)
      showStatus(
        "This view needs its matching project. Open the original file or request a fresh link.",
      );
  } finally {
    if (generation === viewGeneration) restoringView = false;
  }
}
document.querySelector("#copy-view-link")?.addEventListener("click", () => void saveView(true));
window.addEventListener("hashchange", (event) => {
  if (event.newURL !== consumedSurfaceUrl) void restoreView();
  consumedSurfaceUrl = "";
});
els.timelineViewRoot.addEventListener("timelineviewportchange", queueView);
els.timelineViewRoot.addEventListener("timelinefocuschange", queueView);
els.graphViewRoot.addEventListener("worldviewportchange", queueView);
document.querySelector("#guide-panel")?.addEventListener("click", queueView);

function openResourceLinkFromAddress(): void {
  if (!window.location.hash.startsWith("#/r/")) return;
  const problem = openResourceLink(window.location.href);
  if (problem) showStatus(problem);
}
window.addEventListener("hashchange", openResourceLinkFromAddress);

els.occurrenceReaderEdit.addEventListener("click", () => {
  if (readerReadOnly || privateReader) return;
  const id = readerItemId;
  if (!id || !getItem(id)) return;
  closeOccurrenceReader();
  setReadingMode(false);
  const selection = selectionForTimelineFocus(id, state.relationships);
  applicationSelection.select(selection, "timeline");
  if (selection?.kind === "relationship") setOccurrenceComposerOpen(true);
  // Multi-relationship and standalone occurrences have no unique canonical
  // relationship to compose. Edit the exact chronology record instead.
  else beginItemEdit(id);
});
// Edits are made by agents. A viewer's or editor's change becomes a prompt, with evidence,
// instead of a direct edit (docs/EDIT-REQUESTS.md).
let editRequestTargets: readonly EditTarget[] = [];
const MAX_BUNDLE_BYTES = 15 * 1024 * 1024;

function toBase64(buffer: ArrayBuffer): string {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

async function hashFile(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function editTargetLabel(target: EditTarget): string {
  const ref = target.kind === "moment" ? `${target.id}#${target.momentId ?? ""}` : target.id;
  const scope = target.kind === "relationship" && target.itemId ? ` @${target.itemId}` : "";
  const name =
    target.kind === "entity"
      ? state.entities.find((entity) => String(entity.id) === target.id)?.name
      : target.kind === "occurrence"
        ? getItem(target.id)?.title
        : "";
  return name ? `${target.kind} ${ref} · ${name}` : `${target.kind} ${ref}${scope}`;
}

function editRequestProjectKey(): string {
  // The stable project identity (#1272) when there is one, so the request names the same project
  // as a resource link; the title slug is only a fallback for a project without an identity.
  const slug =
    String(state.title || "project")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "project";
  return resourceProjectKey() ?? slug;
}

function editRequestProjectView() {
  return {
    occurrences: state.items,
    entities: state.entities,
    relationships: state.relationships,
    places: state.places,
    sources: state.evidence,
    stories: state.stories,
  };
}

// Targets belong to the project they were picked in. A different project, or a record that
// is gone, never leaves a stale target in the next request.
let editRequestBasketProject = "";

function openEditRequestSheet(extra: EditTarget | null = null): void {
  const projectKey = resourceProjectKey() ?? editRequestProjectKey();
  if (projectKey !== editRequestBasketProject) {
    editRequestTargets = [];
    editRequestBasketProject = projectKey;
  }
  // Targets collect across selections (timeline, map nodes and edges), so an editor can
  // pick events that are not neighbours and send one request about all of them.
  // Events picked with a long press (#1265) join through the same helper as every other target.
  editRequestTargets = editTargetsFromPicks(timelineView?.pickedIds ?? []).reduce(
    addEditTarget,
    editRequestTargets,
  );
  editRequestTargets = addEditTarget(
    addEditTarget(editRequestTargets, extra),
    editTargetFromSelection(applicationSelection.current),
  );
  const pruned = pruneEditTargets(editRequestTargets, editRequestProjectView());
  editRequestTargets = pruned.kept;
  const sheet = els.editRequestSheet;
  sheet.targets = editRequestTargets.map(editTargetLabel);
  sheet.result = "";
  sheet.bundleJson = "";
  sheet.errors = [];
  sheet.warnings = pruned.dropped
    ? [
        `${pruned.dropped} selected item${pruned.dropped === 1 ? " is" : "s are"} no longer in the project and was removed.`,
      ]
    : [];
  sheet.open = true;
}

// A prepared request is finished: the next one starts with nothing selected.
els.editRequestSheet.addEventListener("sheet-close", () => {
  if (els.editRequestSheet.result) editRequestTargets = [];
});

els.occurrenceReaderSuggest.addEventListener("click", () => {
  if (!readerItemId) return;
  openEditRequestSheet({ kind: "occurrence", id: readerItemId });
});
els.suggestChangeToggle.addEventListener("click", () => openEditRequestSheet());
els.editRequestSheet.addEventListener("target-remove", (event) => {
  editRequestTargets = removeEditTarget(
    editRequestTargets,
    (event as CustomEvent<{ index: number }>).detail.index,
  );
  els.editRequestSheet.targets = editRequestTargets.map(editTargetLabel);
});

els.editRequestSheet.addEventListener("bundle-download", (event) => {
  const { name, json } = (event as CustomEvent<{ name: string; json: string }>).detail;
  download(json, name, "application/json");
});

els.editRequestSheet.addEventListener("request-build", async (event) => {
  const draft = (event as CustomEvent<EditRequestDraft>).detail;
  const sheet = els.editRequestSheet;
  const attachments = await Promise.all(
    draft.files.map(async (file) => {
      const buffer = await file.arrayBuffer();
      return {
        buffer,
        evidence: {
          name: file.name,
          mime: file.type || "application/octet-stream",
          bytes: file.size,
          sha256: await hashFile(buffer),
        },
      };
    }),
  );
  const evidence = attachments.map((attachment) => attachment.evidence);
  const built = buildEditRequest({
    projectKey: editRequestProjectKey(),
    intent: draft.intent,
    targets: editRequestTargets,
    note: draft.note,
    suggestions: draft.suggestions,
    evidence,
    project: editRequestProjectView(),
  });
  if (!built.ok) {
    sheet.errors = built.errors;
    sheet.warnings = [];
    sheet.result = "";
    return;
  }
  const total = evidence.reduce((sum, item) => sum + item.bytes, 0);
  const warnings = [...built.warnings];
  let files: unknown[] = [];
  if (total > MAX_BUNDLE_BYTES) {
    warnings.push(
      "Evidence is over 15 MB, so the download lists it by hash. Send the files with it.",
    );
  } else {
    files = attachments.map(({ buffer, evidence }, index) => ({
      label: `E${index + 1}`,
      name: evidence.name,
      base64: toBase64(buffer),
    }));
  }
  sheet.errors = [];
  sheet.warnings = warnings;
  sheet.result = built.text;
  sheet.bundleName = `${built.bundle.projectKey}.lum-edit-request.json`;
  sheet.bundleJson = JSON.stringify({ ...built.bundle, prompt: built.text, files }, null, 2);
});

els.editingModeToggle.addEventListener("click", () => setReadingMode(!readingMode));

// While the details panel is open, left/right arrows move between events
// (taking precedence over timeline panning); form fields keep their arrows.
window.addEventListener(
  "keydown",
  (event) => {
    if (els.occurrenceReader.hidden || document.querySelector(".media-explorer[open]")) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.defaultPrevented || event.isComposing || surfaceKeyboardTargetIsEditable(event))
      return;
    event.preventDefault();
    event.stopPropagation();
    stepOccurrenceReader(event.key === "ArrowRight" ? 1 : -1);
  },
  true,
);

// A horizontal swipe on the details panel moves to the next or previous event.
let readerSwipe: { id: number; x: number; y: number } | null = null;
els.occurrenceReaderBody.addEventListener("pointerdown", (event) => {
  readerSwipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
});
els.occurrenceReaderBody.addEventListener("pointercancel", () => {
  readerSwipe = null;
});
els.occurrenceReaderBody.addEventListener("pointerup", (event) => {
  const start = readerSwipe;
  readerSwipe = null;
  if (!start || start.id !== event.pointerId) return;
  const dx = event.clientX - start.x;
  const dy = event.clientY - start.y;
  if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
  stepOccurrenceReader(dx < 0 ? 1 : -1);
});

const READING_HINT_KEY = "lum:reading-hint";
const shortLandscape = window.matchMedia("(orientation: landscape) and (max-height: 420px)");
function updateReadingHintText(): void {
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  if (shortLandscape.matches) {
    els.readingHintText.textContent = coarse
      ? "Tap an event to read. Swipe details to move."
      : "Click an event to read. Use arrows to move.";
    return;
  }
  els.readingHintText.textContent = coarse
    ? "Tap any event to read it. Swipe the details left or right to move between events. Choose a story in the title bar."
    : "Click any event to read it. Use the arrow keys to move between events. Choose a story in the title bar.";
}
shortLandscape.addEventListener("change", updateReadingHintText);

function syncReadingHint(): void {
  let dismissed = false;
  try {
    dismissed = safeLocalStorage()?.getItem(READING_HINT_KEY) === "dismissed";
  } catch {
    dismissed = false;
  }
  updateReadingHintText();
  els.readingHint.hidden = !readingMode || dismissed || state.items.length === 0;
}
els.readingHintDismiss.addEventListener("click", () => {
  try {
    safeLocalStorage()?.setItem(READING_HINT_KEY, "dismissed");
  } catch {
    // In-memory dismissal still applies.
  }
  els.readingHint.hidden = true;
});
applyReadingMode();

els.timelineViewRoot.addEventListener("timelineoccurrenceeditrequest", (event) => {
  const {
    id,
    relationshipId,
    field,
    selection: itemSelection,
  } = (
    event as CustomEvent<{
      id?: string;
      selection?: ApplicationSelection | null;
      relationshipId?: string;
      field?: "subject" | "predicate" | "object" | "place" | "time" | "category" | "tag";
    }>
  ).detail ?? {};
  if (!id) return;
  const selection =
    selectionForTimelineFocus(id, state.relationships, relationshipId) ?? itemSelection ?? null;
  applicationSelection.select(selection, "timeline");
  if (readingMode) {
    openOccurrenceReader(id);
    return;
  }
  // A tap on an occurrence with no single editable fact (unary or multi-fact)
  // stays a read-only inspection; never fall through to a blank "New occurrence".
  if (selection?.kind !== "relationship") return;
  setOccurrenceComposerOpen(true);
  if (field) els.occurrenceComposer.focusSection(field);
});

els.timelineViewRoot.addEventListener("timelinefocusrender", (event) => {
  const cardFocused = event.detail?.presentationSurface === "card";
  syncContextualPresentationPanels();
  syncTimelineContextControls();
  schedulePresentationGeometryRefresh({ recenterGraph: !cardFocused });
});

els.graphViewRoot.addEventListener("graphcontextchange", (event) => {
  focusedGraphContextAvailable = Boolean(event.detail?.hasContext);
  syncContextualPresentationPanels();
  syncTimelineContextControls();
  schedulePresentationGeometryRefresh({ recenterGraph: true });
});

function handleWorldSelectionChange(event: Event): void {
  const detail = (
    event as CustomEvent<{
      selection?: { kind?: unknown; id?: unknown } | null;
    }>
  ).detail;
  const selection = detail?.selection;
  if (
    selection &&
    (selection.kind === "entity" ||
      selection.kind === "relationship" ||
      selection.kind === "place") &&
    (typeof selection.id === "string" || typeof selection.id === "number")
  ) {
    const id = String(selection.id);
    if (selection.kind === "relationship") {
      const relationship = state.relationships.find((candidate) => String(candidate.id) === id);
      const retainedItemId =
        applicationSelection.current?.kind === "relationship" &&
        applicationSelection.current.id === id
          ? applicationSelection.current.itemId
          : null;
      let selectedItemId = relationship
        ? composerItemIdForRelationship(relationship, retainedItemId)
        : null;
      if (!selectedItemId && relationship) {
        selectedItemId = composerItemIdForRelationship(
          relationship,
          timelineView?.focusedItemId?.() ?? null,
        );
      }
      const worldSelection = {
        kind: "relationship" as const,
        id,
        ...(selectedItemId ? { itemId: selectedItemId } : {}),
      };
      if (readingMode && selectedItemId && currentWalkthroughStop()) {
        focusGuideRecord({ eventId: selectedItemId });
      }
      const changed = applicationSelection.select(worldSelection, "world");
      if (!changed) {
        timelineView?.setSelection(worldSelection);
        syncOccurrenceComposerSelection(worldSelection);
        if (!readingMode) setOccurrenceComposerOpen(true);
      }
      return;
    }

    const stop = currentWalkthroughStop();
    if (readingMode && stop && selection.kind === "place") {
      const eventIds = new Set(stop.compareIds);
      const hits = canonicalProjectionOccurrences().filter(
        (occurrence) => eventIds.has(String(occurrence.id)) && String(occurrence.placeId) === id,
      );
      const [hit] = hits;
      if (hit && hits.length === 1) {
        focusGuideRecord({ eventId: String(hit.id) });
        return;
      }
    }
    applicationSelection.select({ kind: selection.kind, id }, "world");
    return;
  }
  applicationSelection.clear("world");
}
els.graphViewRoot.addEventListener("worldselectionchange", handleWorldSelectionChange);
els.storyChart.addEventListener("worldselectionchange", handleWorldSelectionChange);

els.graphViewRoot.addEventListener("worldviewportchange", (event) => {
  const detail = (
    event as CustomEvent<{
      camera?: { longitude?: unknown; latitude?: unknown; zoom?: unknown };
      center?: { longitude?: unknown; latitude?: unknown };
    }>
  ).detail;
  const longitude = Number(detail?.camera?.longitude ?? detail?.center?.longitude);
  const latitude = Number(detail?.camera?.latitude ?? detail?.center?.latitude);
  const zoom = Number(detail?.camera?.zoom);
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude) || !Number.isFinite(zoom)) return;
  els.occurrenceComposer.setWorldContext(longitude, latitude, zoom);
});

els.graphViewRoot.addEventListener("worldcontextrequest", (event) => {
  // Reading mode has no authoring surface: leave the request unconsumed.
  if (readingMode || ui.importReviewOpen) return;
  const request = event as CustomEvent<{
    position?: { longitude?: unknown; latitude?: unknown } | null;
  }>;
  const longitude = Number(request.detail?.position?.longitude);
  const latitude = Number(request.detail?.position?.latitude);
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return;

  setOccurrenceComposerOpen(true);
  const zoom = Number(temporalGraphView?.getCamera?.()?.zoom);
  els.occurrenceComposer.setWorldContext(longitude, latitude, Number.isFinite(zoom) ? zoom : null);
  els.occurrenceComposer.beginSession();
  request.preventDefault();
});

els.occurrenceComposer.addEventListener("occurrencecomposeropenrequest", () => {
  setOccurrenceComposerOpen(true);
});
els.occurrenceComposer.addEventListener("occurrencecomposercloserequest", () => {
  setOccurrenceComposerOpen(false);
});
els.occurrenceComposer.addEventListener("occurrenceinvestigationactionrequest", (event) => {
  const {
    text = "",
    action = "",
    unknownEntityId = null,
    candidates = [],
    qualifier = null,
    provenance = null,
  } = (
    event as CustomEvent<{
      text?: string;
      action?: string;
      unknownEntityId?: string | null;
      candidates?: readonly { entityId: string; label: string }[];
      qualifier?: {
        kind?: string;
        text?: string;
        normalizedText?: string;
        scope?: "section" | "sentence" | "ambiguous";
      } | null;
      provenance?: {
        sourceIds?: readonly string[];
        relationshipId?: string | null;
        itemId?: string | null;
        entityId?: string | null;
        placeId?: string | null;
      } | null;
    }>
  ).detail ?? {};
  const current = caseReasoning.normalizeReasoning(state.reasoning);
  if (action === "promote-observation" || action === "promote-assertion") {
    const knownEvidenceIds = new Set(state.evidence.map((record) => record.id));
    const sourceIds = [
      ...new Set((provenance?.sourceIds ?? []).filter((id) => knownEvidenceIds.has(id))),
    ];
    const relationshipId = provenance?.relationshipId ?? null;
    const qualifierText = String(qualifier?.normalizedText ?? qualifier?.text ?? "")
      .replace(/\?$/, "")
      .trim();
    const qualifierKind = String(qualifier?.kind ?? "clue").trim() || "clue";
    if (!relationshipId || !qualifierText || !sourceIds.length) {
      els.occurrenceComposer.setError(
        "Source observation/assertion promotion requires a selected source-backed occurrence and an active unresolved clue.",
      );
      return;
    }
    const observationId = `observation-${crypto.randomUUID()}`;
    const observation = buildObservationDraft({
      id: observationId,
      text: `Source-backed occurrence records ${qualifierKind} clue “${qualifierText}”.`,
      sourceIds,
      evidenceIds: sourceIds,
      itemIds: provenance?.itemId ? [provenance.itemId] : [],
      relationshipIds: [relationshipId],
      entityIds: provenance?.entityId ? [provenance.entityId] : [],
      placeIds: provenance?.placeId ? [provenance.placeId] : [],
    });
    const assertion =
      action === "promote-assertion"
        ? buildAssertionDraft({
            id: `assertion-${crypto.randomUUID()}`,
            text: `The selected source describes the ${qualifierKind} as “${qualifierText}”.`,
            sourceIds,
            inputIds: [observationId],
            itemIds: provenance?.itemId ? [provenance.itemId] : [],
          })
        : null;
    const next = caseReasoning.normalizeReasoning({
      ...current,
      observations: [...current.observations, observation],
      assertions: assertion ? [...current.assertions, assertion] : current.assertions,
    });
    const errors = caseReasoning
      .validateReasoning(next, {
        entityIds: state.entities.map((entity) => entity.id),
        externalIds: investigationExternalIds(),
      })
      .filter((finding) => finding.severity === "error");
    if (errors.length) {
      els.occurrenceComposer.setError(
        errors[0]?.message ?? "Cannot promote the source-backed clue.",
      );
      return;
    }
    applyInvestigationReasoning(
      next,
      assertion
        ? "Source-backed observation and assertion recorded."
        : "Source-backed observation recorded.",
    );
    return;
  }
  if (action === "compare-candidates") {
    if (!unknownEntityId || !state.entities.some((entity) => entity.id === unknownEntityId)) {
      els.occurrenceComposer.setError(
        "Compare candidates requires a canonical unresolved entity in the active clue.",
      );
      return;
    }
    const candidateIds = new Set(state.entities.map((entity) => entity.id));
    const boundedCandidates = candidates
      .filter(
        (candidate) =>
          candidateIds.has(candidate.entityId) && candidate.entityId !== unknownEntityId,
      )
      .slice(0, 50);
    if (!boundedCandidates.length) {
      els.occurrenceComposer.setError("No canonical identity candidates are available to compare.");
      return;
    }
    const drafts = buildIdentityHypothesisDrafts({
      unknownEntityId,
      candidates: boundedCandidates,
      alternativeGroupId: `${unknownEntityId}-identity`,
    });
    const draftIds = new Set(drafts.map((draft) => draft.id));
    const next = caseReasoning.normalizeReasoning({
      ...current,
      hypotheses: [
        ...current.hypotheses.filter((hypothesis) => !draftIds.has(hypothesis.id)),
        ...drafts,
      ],
    });
    const errors = caseReasoning
      .validateReasoning(next, {
        entityIds: state.entities.map((entity) => entity.id),
        externalIds: investigationExternalIds(),
      })
      .filter((finding) => finding.severity === "error");
    if (errors.length) {
      els.occurrenceComposer.setError(errors[0]?.message ?? "Cannot create identity hypotheses.");
      return;
    }
    applyInvestigationReasoning(next, "Identity alternatives recorded in case reasoning.");
    return;
  }
  const proposal = proposeInvestigationAction(text, action);
  if (!proposal) return;
  const next = caseReasoning.normalizeReasoning({
    ...current,
    [proposal.collection]: [
      ...current[proposal.collection],
      { id: `${action}-${crypto.randomUUID()}`, ...proposal.record },
    ],
  });
  const errors = caseReasoning
    .validateReasoning(next, {
      entityIds: state.entities.map((entity) => entity.id),
      externalIds: investigationExternalIds(),
    })
    .filter((finding) => finding.severity === "error");
  if (errors.length) {
    els.occurrenceComposer.setError(errors[0]?.message ?? "Cannot create the question.");
    return;
  }
  applyInvestigationReasoning(next, `${action} recorded in case reasoning.`);
});
els.occurrenceComposer.addEventListener("occurrencecomposeradvancededitrequest", (event) => {
  const relationshipId = (event as CustomEvent<{ relationshipId?: string }>).detail?.relationshipId;
  if (!relationshipId) return;
  beginGraphEdgeEdit(relationshipId);
});
els.occurrenceComposer.addEventListener("occurrencecommit", (event) => {
  commitOccurrenceComposer((event as CustomEvent<OccurrenceCommitDetail>).detail);
});
window.addEventListener("resize", syncComposerVisualViewport);
window.visualViewport?.addEventListener("resize", syncComposerVisualViewport);
window.visualViewport?.addEventListener("scroll", syncComposerVisualViewport);
els.occurrenceComposer.addEventListener("focusin", syncComposerVisualViewport);
els.occurrenceComposer.addEventListener("focusout", () => {
  requestAnimationFrame(syncComposerVisualViewport);
});

async function openEvidenceRecord(id: string, page?: number) {
  const record = state.evidence.find((candidate) => candidate.id === id);
  if (!record) {
    showStatus(`Evidence ${id} is not available in this project.`);
    return;
  }
  if (record.file?.blobKey) {
    try {
      const blob = await evidenceStore.getBlob(record.file.blobKey);
      if (!blob) {
        showStatus("The local evidence file is not available in this browser.");
        return;
      }
      const kind = evidenceFileKind({
        type: record.file.mimeType || blob.type,
        name: record.file.name,
      });
      if (kind === "pdf" || kind === "image") {
        openMediaExplorer({
          kind,
          blob,
          title: record.title,
          fileName: record.file.name,
          ...(page ? { initialPage: page } : {}),
        });
        return;
      }
      const url = URL.createObjectURL(blob);
      const locator = page && record.file.mimeType === "application/pdf" ? `#page=${page}` : "";
      window.open(url + locator, "_blank", "noopener,noreferrer");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return;
    } catch (error) {
      console.warn("Could not open local evidence:", error);
      showStatus("Could not open the local evidence file.");
      return;
    }
  }
  if (record.url) {
    const kind =
      record.type === "pdf" || record.type === "image"
        ? record.type
        : evidenceFileKind({ name: new URL(record.url).pathname });
    if (kind === "pdf" || kind === "image") {
      openMediaExplorer({ kind, src: record.url, title: record.title });
      return;
    }
    window.open(record.url, "_blank", "noopener,noreferrer");
    return;
  }
  const linkedItem = state.items.find((item) => item.evidenceIds?.includes(id));
  if (linkedItem) {
    setInvestigationSurfaceOpen(false);
    timelineView?.focusItem(linkedItem.id);
    showStatus(`Focused ${linkedItem.title || linkedItem.id} for source ${record.title}.`);
    return;
  }
  showStatus(`Source ${record.title} has metadata only; no local file or URL is available.`);
}

els.timelineViewRoot.addEventListener("timelineevidenceopen", async (event) => {
  const id = event.detail?.id;
  if (typeof id === "string" && id) await openEvidenceRecord(id);
});

els.title.addEventListener("input", () => {
  if (ui.mode !== "edit") return;
  state.title = els.title.value.slice(0, 120);
  els.projectMenuTitle.textContent = state.title.trim() || "Untitled project";
  persist("title");
});

els.loadSample.addEventListener("click", () => {
  if (
    (state.items.length || state.stories.length) &&
    !window.confirm("Replace the current timeline with the example dataset?")
  )
    return;
  timelineView?.closeFocus();
  const sample = getSample();
  if (!sample) {
    alert("Sample data is not available");
    return;
  }
  state = normalizeTimeline(clone(sample), { strictGraph: true });
  collapseAllCategories();
  ui.search = "";
  ui.categoryFilter = "all";
  ui.tagFilter = "all";
  ui.activeStoryId = null;
  ui.storyCursor = 0;
  els.search.value = "";
  resetItemForm();
  resetStoryForm();
  resetCategoryForm();
  resetGraphNodeForm();
  resetGraphEdgeForm();
  persist();
  renderAll();
  timelineView?.resetViewport?.();
  showStatus("Example timeline loaded.");
});

function projectImportReviewDependencies() {
  return {
    normalize: (project: unknown) =>
      normalizeTimeline(project as TimelineInputRecord, { strictGraph: true }),
    validate: (project: TimelineState) => validateAgentProject(project),
  };
}

function stageVerificationRequiredProjectImport(
  input: unknown,
): StagedProjectImport<TimelineState> | null {
  return stageProjectImportReview<TimelineState>(input, projectImportReviewDependencies());
}

function reviewListItem(text: string, className = ""): HTMLLIElement {
  const item = document.createElement("li");
  item.textContent = text;
  if (className) item.className = className;
  return item;
}

function renderProjectImportReview(review: StagedProjectImport<TimelineState>): void {
  const summary = review.summary;
  els.projectImportReviewStatus.textContent =
    review.status === "ready-for-user-verification"
      ? "This generated project has passed structural checks but still requires your verification."
      : "This generated project cannot be approved until the reported errors are repaired.";
  els.projectImportReviewSummary.textContent = `${summary.items} items · ${summary.stories} stories · ${summary.entities} entities · ${summary.relationships} relationships · ${summary.places} places · ${summary.evidence} evidence records · ${summary.sources} sources`;
  els.projectImportReviewFingerprint.textContent = review.fingerprint;

  const sourceItems = review.sources.map((source) => {
    const id = String(source.id ?? "source");
    const title = String(source.title ?? id);
    const locator = String(source.locator ?? "").trim();
    return reviewListItem(locator ? `${title} · ${locator}` : title);
  });
  els.projectImportReviewSources.replaceChildren(
    ...(sourceItems.length ? sourceItems : [reviewListItem("No source manifest supplied.")]),
  );

  els.projectImportReviewUnresolved.replaceChildren(
    ...(review.unresolved.length
      ? review.unresolved.map((entry) => reviewListItem(entry))
      : [reviewListItem("No unresolved facts were reported.")]),
  );

  const findings = [
    ...review.errors.map((entry) =>
      reviewListItem(`Error: ${entry}`, "project-import-review-findings-error"),
    ),
    ...review.warnings.map((entry) => reviewListItem(`Warning: ${entry}`)),
  ];
  els.projectImportReviewFindings.replaceChildren(
    ...(findings.length ? findings : [reviewListItem("No validation findings.")]),
  );

  els.projectImportReviewNotes.textContent =
    review.generationNotes || "No generation notes were supplied.";
  els.projectImportReviewInstructions.replaceChildren(
    ...(review.verificationInstructions.length
      ? review.verificationInstructions.map((entry) => reviewListItem(entry))
      : [
          reviewListItem(
            "Inspect the sources, evidence, chronology, entities, relationships, dates, and places before approval.",
          ),
        ]),
  );

  els.projectImportReviewApprove.disabled =
    review.status !== "ready-for-user-verification" || review.errors.length > 0;
}

function setProjectImportReviewOpen(open: boolean): void {
  ui.importReviewOpen = Boolean(open);
  if (ui.importReviewOpen) {
    ui.mode = "view";
    ui.editorOpen = false;
    ui.browserOpen = false;
    ui.investigationOpen = false;
    investigationWorkspace?.setOpen(false);
    els.occurrenceComposer.hide();
    closeProjectMenu();
  }
  syncApplicationSurfaces();
  if (ui.importReviewOpen) {
    requestAnimationFrame(() => els.projectImportReviewClose.focus({ preventScroll: true }));
  } else {
    requestAnimationFrame(() => els.projectMenuToggle.focus({ preventScroll: true }));
  }
}

function applyImportedTimeline(imported, statusPrefix = "Imported", warningCount = 0) {
  pendingProjectImportReview = null;
  state = normalizeTimeline(imported, { strictGraph: true });
  // Retain a pending inbound bookmark until its project is supplied. Never
  // apply a previous document's auto-saved view to a new import.
  if (!waitingForProject && location.hash.startsWith(viewPrefix)) {
    history.replaceState(history.state, "", location.pathname + location.search);
  }
  guideUi.autoOffered = false;
  guideUi.currentEventId = null;
  guideUi.returnFromStory = false;
  guideUi.open = false;
  guideUi.edition = "walkthrough";
  ui.structureIds.clear();
  collapseAllCategories();
  ui.search = "";
  ui.categoryFilter = "all";
  ui.tagFilter = "all";
  ui.activeStoryId = null;
  ui.storyCursor = 0;
  els.search.value = "";
  resetItemForm();
  resetStoryForm();
  resetCategoryForm();
  resetGraphNodeForm();
  resetGraphEdgeForm();
  persist();
  renderAll();
  timelineView?.resetViewport?.();
  if (!privateReader) void restoreView();
  const warningText = warningCount
    ? ` · ${warningCount} conversion ${warningCount === 1 ? "warning" : "warnings"}`
    : "";
  showStatus(
    `${statusPrefix} ${state.items.length} ${state.items.length === 1 ? "item" : "items"} and ${state.stories.length} ${state.stories.length === 1 ? "story" : "stories"}${warningText}.`,
  );
}

function graphContract() {
  return (
    graph.getGraphContract?.() || {
      version: graph.GRAPH_CONTRACT_VERSION || "unknown",
      rules: clone(graph.GRAPH_MODEL_RULES || {}),
    }
  );
}

function auditAgentGraph(project) {
  const candidate = clone(project ?? state);
  const errors = graph.validateGraphInput(candidate);
  return {
    valid: errors.length === 0,
    graphContractVersion: graph.GRAPH_CONTRACT_VERSION || graphContract().version,
    errors,
    structure: graph.auditGraphStructure(candidate),
  };
}

function assertAgentGraphValid(project) {
  const audit = auditAgentGraph(project);
  if (audit.valid) return audit;
  throw new Error(
    `Graph contract ${audit.graphContractVersion} rejected the mutation:\n- ${audit.errors.join("\n- ")}`,
  );
}

function validateAgentProject(project) {
  try {
    const candidate = clone(project ?? state);
    const graphAudit = auditAgentGraph(candidate);
    if (!graphAudit.valid) {
      return {
        valid: false,
        graphContractVersion: graphAudit.graphContractVersion,
        errors: graphAudit.errors,
        graph: graphAudit.structure,
      };
    }
    const normalized = normalizeTimeline(candidate, { strictGraph: true });
    return {
      valid: true,
      graphContractVersion: graphAudit.graphContractVersion,
      errors: [],
      graph: graphAudit.structure,
      summary: {
        items: normalized.items.length,
        stories: normalized.stories.length,
        entities: normalized.entities.length,
        places: normalized.places.length,
        relationships: normalized.relationships.length,
      },
    };
  } catch (error) {
    return {
      valid: false,
      graphContractVersion: graph.GRAPH_CONTRACT_VERSION || graphContract().version,
      errors: [error instanceof Error ? error.message : "Timeline validation failed."],
    };
  }
}

function replaceProjectFromAgent(project, statusPrefix = "AI replaced") {
  const candidate = clone(project);
  assertAgentGraphValid(candidate);
  timelineView?.closeFocus();
  applyImportedTimeline(candidate, statusPrefix);
  return clone(state);
}

function applyAgentTransaction(operations) {
  const draft = applyProjectTransaction(clone(state), operations);
  assertAgentGraphValid(draft);
  const normalized = normalizeTimeline(draft, { strictGraph: true });
  timelineView?.closeFocus();
  applyImportedTimeline(normalized, "AI updated");
  return {
    project: clone(state),
    appliedOperations: operations.length,
    validation: validateAgentProject(state),
  };
}

type WebMcpRegistration = {
  registered: boolean;
  reason?: string;
  toolNames?: string[];
  dispose?: () => void;
};

let webMcpRegistration: WebMcpRegistration | null = null;

const agentApi = Object.freeze({
  // Mutations remain synchronous. Await this before navigating away or reporting durability.
  whenSaved: () => lastSave,
  getProject: () => clone(state),
  getGraphContract: graphContract,
  auditGraph: auditAgentGraph,
  auditPrecision: () => auditTimelinePrecision(state),
  validateProject: validateAgentProject,
  applyOperations: applyAgentTransaction,
  replaceProject: (project) => ({
    project: replaceProjectFromAgent(project),
    validation: validateAgentProject(state),
  }),
  exportMemgraph: (options = {}) => memgraphInterchange.exportBundle(state, options),
  importMemgraph: (snapshot) => {
    const draft = memgraphInterchange.importSnapshot(snapshot, state);
    return {
      project: replaceProjectFromAgent(draft, "Imported from Memgraph"),
      validation: validateAgentProject(state),
    };
  },
});

if (!privateReader) globalThis.TimelineAgentAPI = agentApi;
if (!privateReader) Object.assign(globalThis, { TimelineLocalLLM: createLocalLlmAgent(agentApi) });

const mcpRelayBridge = createMcpRelayBridge();

async function registerWebMcpTools(): Promise<WebMcpRegistration> {
  const registration = await webMcp.register(agentApi);
  webMcpRegistration?.dispose?.();
  webMcpRegistration = registration;
  if (!registration.registered) {
    console.info("Timeline WebMCP tools are unavailable in this browser:", registration.reason);
  }
  return registration;
}

const timelineMcpRelay = Object.freeze({
  version: mcpRelayBridge.version,
  status: mcpRelayBridge.status,
  async connect(options: McpRelayConnectOptions = {}) {
    await mcpRelayBridge.connect(options);
    const registration = webMcpRegistration?.registered
      ? webMcpRegistration
      : await registerWebMcpTools();
    if (!registration.registered) {
      throw new Error(registration.reason || "Lūm WebMCP tool registration failed.");
    }
    return {
      ...mcpRelayBridge.status(),
      toolNames: registration.toolNames || [],
    };
  },
});

if (!privateReader) Object.assign(globalThis, { TimelineMCPRelay: timelineMcpRelay });

function investigationExternalIds(): string[] {
  return [
    ...state.items.map((record) => record.id),
    ...state.evidence.map((record) => record.id),
    ...state.relationships.map((record) => record.id),
    ...state.places.map((record) => record.id),
    ...state.stories.map((record) => record.id),
    ...state.categories.map((record) => record.id),
  ];
}

function reasoningRecordStringList(record: Record<string, unknown> | undefined, key: string) {
  const value = record?.[key];
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string" && Boolean(entry.trim()))
    : [];
}

function reasoningTemporalWindow(record: Record<string, unknown> | undefined) {
  const scope =
    record?.temporalScope &&
    typeof record.temporalScope === "object" &&
    !Array.isArray(record.temporalScope)
      ? (record.temporalScope as Record<string, unknown>)
      : null;
  if (!scope) return null;
  const endpoint = (raw: unknown) => {
    const value =
      typeof raw === "string"
        ? raw
        : raw && typeof raw === "object" && !Array.isArray(raw)
          ? String((raw as Record<string, unknown>).value || "")
          : "";
    const key = temporal.sortKey(value);
    return Number.isFinite(key) ? key : null;
  };
  const start = endpoint(scope.start);
  const end = endpoint(scope.end);
  if (start === null && end === null) return null;
  const resolvedStart = start ?? end ?? 0;
  const resolvedEnd = end ?? start ?? resolvedStart;
  return resolvedStart === resolvedEnd
    ? { start: resolvedStart - 60_000, end: resolvedEnd + 60_000 }
    : { start: Math.min(resolvedStart, resolvedEnd), end: Math.max(resolvedStart, resolvedEnd) };
}

function focusInvestigationTarget(target: InvestigationFocusTarget) {
  if (target.kind === "entity") {
    setInvestigationSurfaceOpen(false);
    temporalGraphView?.focusEntity?.(target.id);
    showStatus(`Focused entity ${target.id}.`);
    return;
  }

  const record = target.record;
  const itemIds = reasoningRecordStringList(record, "itemIds");
  const evidenceIds = reasoningRecordStringList(record, "evidenceIds");
  const relationshipIds = reasoningRecordStringList(record, "relationshipIds");
  const placeIds = reasoningRecordStringList(record, "placeIds");
  const entityIds = reasoningRecordStringList(record, "entityIds");
  const trajectoryIds = reasoningRecordStringList(record, "trajectoryIds");
  const temporalWindow = reasoningTemporalWindow(record);
  interface TemporalGraphViewLike {
    setWindow?: (window: { start: number; end: number }) => void;
    focusTrajectory?: (id: string) => void;
    focusOccurrence?: (id: string) => void;
    focusPlace?: (id: string) => void;
    focusEntity?: (id: string) => void;
  }
  const worldView = temporalGraphView as TemporalGraphViewLike | null;

  if (temporalWindow) worldView?.setWindow?.(temporalWindow);

  const trajectoryId = trajectoryIds[0];
  if (trajectoryId && worldView?.focusTrajectory) {
    setInvestigationSurfaceOpen(false);
    worldView.focusTrajectory(trajectoryId);
    showStatus(`Focused trajectory ${trajectoryId} and its investigation time window.`);
    return;
  }
  const relationshipId = relationshipIds[0];
  if (relationshipId) {
    setInvestigationSurfaceOpen(false);
    worldView?.focusOccurrence?.(relationshipId);
    showStatus(
      trajectoryIds.length
        ? `Focused trajectory context ${trajectoryIds.join(", ")} via occurrence/relation ${relationshipId}.`
        : `Focused occurrence/relation ${relationshipId}.`,
    );
    return;
  }
  const placeId = placeIds[0];
  if (placeId) {
    setInvestigationSurfaceOpen(false);
    worldView?.focusPlace?.(placeId);
    showStatus(
      trajectoryIds.length
        ? `Focused trajectory context ${trajectoryIds.join(", ")} at place ${placeId}.`
        : `Focused place ${placeId}.`,
    );
    return;
  }
  const entityId = entityIds[0];
  if (entityId) {
    setInvestigationSurfaceOpen(false);
    worldView?.focusEntity?.(entityId);
    showStatus(`Focused entity ${entityId} from the reasoning record.`);
    return;
  }

  const item =
    itemIds.map(getItem).find(isTimelineItem) ||
    state.items.find((candidate) =>
      evidenceIds.some((evidenceId) => candidate.evidenceIds?.includes(evidenceId)),
    );
  if (item) {
    setInvestigationSurfaceOpen(false);
    timelineView?.focusItem(item.id);
    showStatus(
      trajectoryIds.length
        ? `Focused timeline context for trajectory ${trajectoryIds.join(", ")}: ${item.title || item.id}.`
        : `Focused ${item.title || item.id} from the investigation workspace.`,
    );
    return;
  }
  showStatus(
    trajectoryIds.length
      ? `Trajectory reference ${trajectoryIds.join(", ")} is preserved, but this app projection has no linked world/timeline geometry yet.`
      : `Reasoning record ${target.id} has no direct timeline/world target yet.`,
  );
}

function applyInvestigationReasoning(nextReasoning: Record<string, unknown>, status: string) {
  state.reasoning = caseReasoning.normalizeReasoning(nextReasoning);
  persist();
  renderAll();
  investigationWorkspace?.render();
  showStatus(status);
}

investigationWorkspace = createInvestigationWorkspace({
  shell: els.appShell,
  footerActions: requiredElement<HTMLElement>(".app-view-utility-actions"),
  reasoningApi: caseReasoning,
  createIcon: (name, options) => presentation.createIcon(name, options),
  getReasoning: () => state.reasoning,
  getEntityIds: () => state.entities.map((record) => record.id),
  getExternalIds: investigationExternalIds,
  getEvidenceRecords: () => state.evidence,
  onRequestOpen: setInvestigationSurfaceOpen,
  onCommit: applyInvestigationReasoning,
  onFocus: focusInvestigationTarget,
  onOpenEvidence: (evidenceId) => {
    void openEvidenceRecord(evidenceId);
  },
});

function hasTimelineRecords(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return ["items", "events", "stories"].some(
    (key) => Array.isArray(candidate[key]) && (candidate[key] as unknown[]).length > 0,
  );
}

async function importProjectFile(file: File, statusPrefix = "Imported"): Promise<boolean> {
  try {
    const portable = await readPortableProjectFile(file);
    if (!portable && file.size > 5_000_000) throw new Error("JSON import is limited to 5 MB.");
    const raw = portable?.project ?? JSON.parse(await file.text());
    const staged = stageVerificationRequiredProjectImport(raw);
    if (staged) {
      if (portable) throw new Error("Review the proposed project before packaging its evidence.");
      pendingProjectImportReview = staged;
      const review = pendingProjectImportReview;
      renderProjectImportReview(review);
      setProjectImportReviewOpen(true);
      const issueCount = review.errors.length + review.warnings.length + review.unresolved.length;
      showStatus(
        review.status === "ready-for-user-verification"
          ? `Staged ${review.summary.items} items and ${review.summary.stories} stories for verification · ${issueCount} review ${issueCount === 1 ? "item" : "items"} · current project unchanged.`
          : `Generated proposal needs repair before verification · ${review.errors.length} ${review.errors.length === 1 ? "error" : "errors"} · current project unchanged.`,
      );
      return true;
    }
    const adapter = interchangeAdapter;
    const canonical = adapter?.isLumProjectInterchange?.(raw)
      ? adapter.lumInterchangeToTimeline(raw)
      : null;
    const converted =
      canonical ?? (adapter?.isLikelyInterchange(raw) ? adapter.importData(raw) : null);
    const imported = converted?.timeline || raw;
    if (!hasTimelineRecords(imported)) {
      throw new Error(
        "That file has no occurrences or stories Lūm can open, so the current project was left unchanged.",
      );
    }
    if (
      (state.items.length || state.stories.length) &&
      !window.confirm("Replace the current timeline with the imported file?")
    ) {
      return false;
    }
    if (portable) {
      const records = new Map(
        evidenceStore.normalizeRecords(imported.evidence).map((record) => [record.id, record]),
      );
      const blobs = new Map<string, Blob>();
      for (const asset of portable.assets) {
        const blobKey = `evidence:sha256:${asset.sha256}`;
        blobs.set(blobKey, asset.blob);
        const file = {
          blobKey,
          name: asset.name,
          size: asset.blob.size,
          mimeType: asset.blob.type,
          sha256: asset.sha256,
        };
        if (!asset.sourceIds.length) {
          const id = `portable-${asset.sha256}`;
          if (records.has(id))
            throw new Error("A portable evidence file conflicts with a project source ID.");
          const type = file.mimeType.startsWith("image/")
            ? "image"
            : file.mimeType === "application/pdf"
              ? "pdf"
              : "document";
          const record = evidenceStore.normalizeRecord({
            id,
            title: asset.name || asset.sha256,
            type,
            file,
          });
          if (record) records.set(id, record);
        }
        for (const id of asset.sourceIds) {
          const record = records.get(id);
          if (!record)
            throw new Error(`The portable project references an unknown evidence source (${id}).`);
          assertPortableSourceChecksum(record, asset.sha256);
          records.set(id, { ...record, file });
        }
      }
      // Validate the graph before writing any package files, then commit the files together.
      const candidate = normalizeTimeline(
        { ...imported, evidence: [...records.values()] },
        { strictGraph: true },
      );
      await evidenceStore.putBlobs(blobs);
      timelineView?.closeFocus();
      applyImportedTimeline(
        candidate,
        `${statusPrefix} portable project`,
        converted?.warnings?.length ?? 0,
      );
      return true;
    }
    timelineView?.closeFocus();
    applyImportedTimeline(
      imported,
      converted ? `${statusPrefix} interchange` : statusPrefix,
      converted?.warnings?.length || 0,
    );
    return true;
  } catch (error) {
    showStatus(error instanceof Error ? error.message : "Could not import that file.");
    return false;
  }
}

async function importSelectedProjectFiles(files: readonly File[], statusPrefix: string) {
  try {
    await importProjectFile(await combineSelectedProjectFiles(files), statusPrefix);
  } catch (error) {
    showStatus(error instanceof Error ? error.message : "Could not import those files.");
  }
}

els.importJson.addEventListener("change", async () => {
  const files = [...(els.importJson.files ?? [])];
  if (!files.length) return;
  try {
    await importSelectedProjectFiles(files, "Imported");
  } finally {
    els.importJson.value = "";
  }
});

els.importInterchange.addEventListener("change", async () => {
  if (ui.mode !== "edit") return;
  const file = els.importInterchange.files?.[0];
  if (!file) return;
  try {
    if (file.size > 5_000_000) throw new Error("Import is limited to 5 MB.");
    const adapter = interchangeAdapter;
    if (!adapter) throw new Error("Interchange adapter is unavailable.");
    const converted = adapter.importData(await file.text());
    if (
      (state.items.length || state.stories.length) &&
      !window.confirm("Replace the current timeline with the interchange file?")
    )
      return;
    timelineView?.closeFocus();
    applyImportedTimeline(converted.timeline, "Imported interchange", converted.warnings.length);
    if (converted.warnings.length) console.warn("Interchange import warnings:", converted.warnings);
  } catch (error) {
    showStatus(error instanceof Error ? error.message : "Could not import that interchange file.");
  } finally {
    els.importInterchange.value = "";
  }
});

function canonicalProjectJson(): string {
  return `${JSON.stringify(state, null, 2)}\n`;
}

function canonicalProjectFilename(): string {
  return `${slug(state.title)}.lum.json`;
}

async function portableProjectDownload(): Promise<File | null> {
  const project = state;
  const entries = new Map<string, { blob: Blob; name: string; sourceIds: string[] }>();
  for (const { id, file } of project.evidence) {
    if (!file?.blobKey) continue;
    const existing = entries.get(file.blobKey);
    if (existing) {
      existing.sourceIds.push(id);
      continue;
    }
    const blob = await evidenceStore.getBlob(file.blobKey);
    if (!blob) throw new Error(`The evidence file for ${id} is missing from this browser.`);
    entries.set(file.blobKey, { blob, name: file.name || id, sourceIds: [id] });
  }
  if (!entries.size) return null;
  const bytes = await createPortableProjectFile(project, [...entries.values()]);
  return new File([bytes], `${slug(project.title)}.lum`, { type: PORTABLE_PROJECT_MIME });
}

els.exportJson.addEventListener("click", async () => {
  const content = canonicalProjectJson();
  const filename = canonicalProjectFilename();
  try {
    if (
      state.evidence.some(({ file }) => file?.blobKey) &&
      !window.confirm(
        "Save a portable project containing original evidence files? Cancel to save nothing.",
      )
    ) {
      showStatus("Portable save cancelled.");
      return;
    }
    const portable = await portableProjectDownload();
    if (portable) {
      download(portable, portable.name, portable.type);
      showStatus("Portable project with evidence downloaded.");
      return;
    }
    const result = await saveNativeProjectFile(content, filename);
    if (result === "unsupported") {
      download(content, filename, "application/json;charset=utf-8");
      showStatus("Project downloaded.");
      return;
    }
    if (result === "saved") showStatus("Project saved.");
  } catch (error) {
    showStatus(error instanceof Error ? error.message : "Could not save the project.");
  }
});

els.shareProject.hidden = !canShareProjectFile();
els.shareProject.addEventListener("click", async () => {
  try {
    const result = await shareProjectFile(
      canonicalProjectJson(),
      canonicalProjectFilename(),
      state.title.trim() || "Lūm project",
    );
    if (result === "shared") showStatus("Project shared.");
    if (result === "unsupported") showStatus("File sharing is unavailable on this device.");
  } catch (error) {
    showStatus(error instanceof Error ? error.message : "Could not share the project.");
  }
});

observeInstallAvailability((available) => {
  els.installApp.hidden = !available;
});
els.installApp.addEventListener("click", async () => {
  const result = await promptInstall();
  if (result === "accepted") showStatus("Lūm installed.");
});

els.exportInterchange.addEventListener("click", () => {
  const adapter = interchangeAdapter;
  if (!adapter) {
    showStatus("Interchange adapter is unavailable.");
    return;
  }
  const exported = adapter.exportData({ ...state });
  download(
    `${JSON.stringify(exported, null, 2)}\n`,
    `${slug(state.title)}.interchange.json`,
    "application/json;charset=utf-8",
  );
  showStatus("Interchange JSON exported.");
});

els.exportMarkdown.addEventListener("click", () => {
  download(toMarkdown(), `${slug(state.title)}.md`, "text/markdown;charset=utf-8");
  showStatus("Markdown exported.");
});

els.clear.addEventListener("click", () => {
  if (
    (state.items.length || state.stories.length || state.title) &&
    !window.confirm("Clear this timeline? This removes its locally stored items and stories.")
  )
    return;
  timelineView?.closeFocus();
  state = blankTimeline();
  collapseAllCategories();
  ui.search = "";
  ui.categoryFilter = "all";
  ui.tagFilter = "all";
  ui.activeStoryId = null;
  ui.storyCursor = 0;
  els.search.value = "";
  resetItemForm();
  resetStoryForm();
  resetCategoryForm();
  resetGraphNodeForm();
  resetGraphEdgeForm();
  persist();
  renderAll();
  showStatus("Timeline cleared.");
});

if (!privateReader)
  registerProjectLaunchConsumer(async (files) => {
    if (files.length) await importSelectedProjectFiles(files, "Opened");
  });

async function openSharedProjectFiles(): Promise<void> {
  const url = new URL(window.location.href);
  if (!url.searchParams.get("shared")) return;
  url.searchParams.delete("shared");
  window.history.replaceState(null, "", url);
  const [file] = await drainSharedProjectFiles();
  if (file) await importProjectFile(file, "Opened");
}

if (!privateReader) void openSharedProjectFiles().catch(() => undefined);

function applyInstalledAppShortcut(): void {
  const url = new URL(window.location.href);
  const shortcut = url.searchParams.get("shortcut");
  if (!shortcut) return;

  url.searchParams.delete("shortcut");
  window.history.replaceState(null, "", url);

  if (shortcut === "new-event") {
    resetItemForm();
    setActivePanel("items");
    return;
  }
  if (shortcut === "browse") {
    setBrowserSurfaceOpen(true);
  }
}

fillTimeZoneOptions();
resetItemForm();
resetStoryForm();
resetCategoryForm();
resetGraphNodeForm();
resetGraphEdgeForm();
setActivePanel("items", { open: false });
syncApplicationSurfaces();
renderAll();
applyInstalledAppShortcut();
openResourceLinkFromAddress();
void restoreView();
if (!privateReader) void syncInferenceAvailability();

const mcpRelayRequested = new URL(window.location.href).searchParams.get("mcp-relay") === "1";
const initialMcpRegistration = privateReader
  ? Promise.resolve()
  : mcpRelayRequested
    ? timelineMcpRelay.connect()
    : registerWebMcpTools();

void initialMcpRegistration.catch((error) => {
  console.warn(
    mcpRelayRequested
      ? "Timeline MCP relay connection failed:"
      : "Timeline WebMCP registration failed:",
    error,
  );
});

const disposeWebMcpRegistration = (): void => {
  webMcpRegistration?.dispose?.();
  webMcpRegistration = null;
};
window.addEventListener("pagehide", disposeWebMcpRegistration, { once: true });

// Set global API for backward compatibility
if (!privateReader) globalThis.TimelineAgentAPI = agentApi;

// Only the authenticated same-origin shell can deliver a verified document.
// The dedicated route neither starts from nor updates the local editor snapshot.
if (privateReader) {
  for (const action of document.querySelectorAll<HTMLElement>("#project-menu [role=menuitem]")) {
    if (action.id !== "copy-view-link") action.hidden = true;
  }
  window.addEventListener("message", async (event) => {
    if (
      hostedPort ||
      parent === window ||
      event.source !== parent ||
      event.origin !== location.origin ||
      event.data?.type !== "lum.verified" ||
      !event.ports[0]
    )
      return;
    hostedPort = event.ports[0];
    try {
      const { document: project, digest, token } = event.data;
      if (
        !/^[a-f0-9]{64}$/.test(digest) ||
        (token !== undefined && !/^[A-Za-z0-9_-]{1,8100}$/.test(token))
      )
        throw new Error("Invalid bookmark");
      const converted = interchangeAdapter.lumInterchangeToTimeline(project);
      hostedDigest = digest;
      applyImportedTimeline(converted.timeline, "Opened");
      if (token) history.replaceState(null, "", viewPrefix + token);
      await restoreView();
      if (waitingForProject) throw new Error("Wrong project");
      queueView();
    } catch {
      hostedPort.postMessage("failed");
    }
  });
}
