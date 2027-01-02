export type GeoPosition = readonly [number, number, ...number[]];
export type CanonicalSpatialGeometry =
  | { readonly type: "Point"; readonly coordinates: GeoPosition }
  | { readonly type: "LineString"; readonly coordinates: readonly GeoPosition[] }
  | {
      readonly type: "MultiLineString" | "Polygon";
      readonly coordinates: readonly (readonly GeoPosition[])[];
    }
  | {
      readonly type: "MultiPolygon";
      readonly coordinates: readonly (readonly (readonly GeoPosition[])[])[];
    };
export interface GeographicReplayLayer {
  readonly id: string;
  readonly label: string;
}
export type GeographicMarkerKind = "place" | "bus" | "bike-station" | "rail-station" | "airport";
export type GeographicExtent = "nearby" | "regional";
export interface GeographicBasemapShape {
  readonly extents: readonly GeographicExtent[];
  readonly geometry: Exclude<CanonicalSpatialGeometry, { readonly type: "Point" }>;
  readonly kind?: "road" | "land" | "water" | "boundary";
}
export declare function projectGeographicBasemap(
  input: unknown,
  extent: GeographicExtent,
): readonly GeographicBasemapShape[];
export interface GeographicReplayFeature {
  readonly id: string;
  readonly layerId: string;
  readonly label: string;
  readonly kind?: GeographicMarkerKind;
  readonly extent?: GeographicExtent;
  /** Fixed source geometry only. Moving subjects use null here. */
  readonly geometry: CanonicalSpatialGeometry | null;
  readonly observationKind?: "position" | "count";
  readonly maxAgeMs?: number;
}
interface ObservationBase {
  readonly id: string;
  readonly featureId: string;
  readonly observedAt: number;
  readonly receivedAt: number;
}
export type GeographicReplayObservation = ObservationBase &
  (
    | { readonly kind: "position"; readonly position: GeoPosition | null }
    | { readonly kind: "count"; readonly count: number | null }
  );
export interface GeographicReplayEvent {
  readonly id: string;
  readonly featureId: string;
  readonly kind: "scheduled" | "predicted";
  readonly at: number;
  readonly label: string;
  readonly receivedAt?: number;
}
export interface GeographicReplayModel {
  readonly layers: readonly GeographicReplayLayer[];
  readonly features: readonly GeographicReplayFeature[];
  readonly observations: readonly GeographicReplayObservation[];
  readonly events?: readonly GeographicReplayEvent[];
}
export interface GeographicReplayRange {
  readonly start: number;
  readonly end: number;
}
export interface GeographicReplayView {
  readonly mode: "live" | "history";
  readonly extent?: GeographicExtent;
  /** Host-owned timestamp, epoch milliseconds, never browser wall clock. */
  readonly at: number;
  readonly range: GeographicReplayRange;
  readonly visibleLayerIds: readonly string[];
}
export interface GeographicReplayRow extends GeographicReplayFeature {
  readonly state: "fixed" | "fresh" | "stale" | "unknown";
  readonly observationId: string | null;
  readonly count: number | null;
  readonly ageMs: number | null;
  readonly observedAt: number | null;
  readonly receivedAt: number | null;
}
export interface GeographicReplayMoment {
  readonly id: string;
  readonly featureId: string;
  readonly kind: "position" | "count" | "scheduled" | "predicted";
  /** Receipt time for observations; intended time for planned events. */
  readonly at: number;
  readonly observedAt: number | null;
  readonly receivedAt: number | null;
  readonly label: string;
}
export declare const LUUM_GEOGRAPHIC_EMBED_VERSION: "0.6.7";
export declare function projectGeographicReplay(
  model: GeographicReplayModel,
  view: GeographicReplayView,
): readonly GeographicReplayRow[];
export declare function geographicReplayTimeline(
  model: GeographicReplayModel,
  range: GeographicReplayRange,
): readonly GeographicReplayMoment[];
export interface GeographicSelectDetail {
  readonly kind: "geographic";
  readonly id: string;
}
export interface GeographicCursorDetail {
  readonly at: number;
  readonly mode: GeographicReplayView["mode"];
}
export interface GeographicLayerDetail {
  readonly id: string;
  readonly visible: boolean;
}
export interface GeographicExtentDetail {
  readonly extent: GeographicExtent;
}
export declare class LuumEmbedGeographicElement extends HTMLElement {
  model: GeographicReplayModel;
  basemap: readonly GeographicBasemapShape[];
  basemapAttribution: string;
  view: GeographicReplayView;
  selectedId: string;
  ariaLabel: string;
}
declare global {
  interface HTMLElementTagNameMap {
    "luum-embed-geographic": LuumEmbedGeographicElement;
  }
}
