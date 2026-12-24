/**
 * Workspace timeline record types shared by the application and its normalizers.
 */

export type TemporalExtent = NonNullable<ReturnType<typeof TimelineTemporal.normalizeExtent>>;
export type EvidenceRecord = ReturnType<typeof TimelineEvidence.normalizeRecords>[number];
export type CustodyAction = ReturnType<typeof TimelineEvidence.normalizeCustodyActions>[number];

export interface CategoryRecord {
  id: string;
  name: string;
  color: string;
  extensions?: Record<string, unknown>;
}

export interface MediaRecord {
  src: string;
  alt?: string;
  caption?: string;
  momentId?: string;
}

export interface TagRecord {
  label: string;
  icon?: string;
  hue?: number;
}

export interface ItemPresentationRecord {
  variant: string;
  terminalShape: string;
  connectorStyle: string;
  connectorRouting: string;
  connectorWeight: string;
  connectorEndpoint: string;
  lane: number | null;
}

export interface RelationChangeRecord {
  relationshipId: string;
  operation: string;
  predicate?: string;
  role?: string;
  properties?: Record<string, unknown>;
}

export interface TimelineItemRecord {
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
  /** Why the date is what it is, from the project file; shown in the event reader. */
  dateNote?: string;
  /** Hypotheses, investigations, findings and outcomes; never facts (docs/EVENT-ASSESSMENTS.md). */
  assessments?: Record<string, unknown>[];
  presentation: ItemPresentationRecord;
  relationChanges: RelationChangeRecord[];
  evidenceIds: string[];
  extensions?: Record<string, unknown>;
  location?: Record<string, unknown>;
}

export interface StoryRecord {
  id: string;
  title: string;
  description: string;
  itemIds: string[];
  placeIds: string[];
  extensions?: Record<string, unknown>;
}

export interface EntityRecord {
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

export type PlaceRecord = NonNullable<ReturnType<typeof TimelineSpatial.placeFromForm>>;

export interface RelationshipRecord {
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

export interface ProjectionOccurrenceRecord {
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

export interface PresentationMapController {
  refresh?(): void;
  destroy?(): void;
}

export interface AutoAdvanceState {
  running: boolean;
  paused: boolean;
  intervalMs: number;
  pauseReason: string;
  progress: number;
}

export interface AutoAdvanceController {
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

export interface NavigationControllerBundle {
  auto: AutoAdvanceController;
}

export interface PresentationCommandMeta {
  source?: string;
  event?: KeyboardEvent;
}

export interface TimelineState {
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

export interface CategoryInputRecord {
  id?: unknown;
  name?: unknown;
  color?: unknown;
  extensions?: unknown;
  [key: string]: unknown;
}

export interface TimelineItemInputRecord {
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

export interface LegacyEventInputRecord {
  id?: unknown;
  date?: unknown;
  title?: unknown;
  description?: unknown;
  category?: unknown;
}

export interface StoryInputRecord {
  id?: unknown;
  title?: unknown;
  description?: unknown;
  itemIds?: unknown;
  placeIds?: unknown;
  extensions?: unknown;
  [key: string]: unknown;
}

export interface TimelineInputRecord {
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
