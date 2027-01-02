import {
  type CanonicalSpatialGeometry,
  type GeoPosition,
  validateSpatialGeometry,
} from "../domain/geotemporal.ts";

export interface GeographicReplayLayer {
  readonly id: string;
  readonly label: string;
}
export type GeographicMarkerKind = "place" | "bus" | "bike-station" | "rail-station" | "airport";
export type GeographicExtent = "nearby" | "regional";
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
const isTime = (time: unknown): time is number =>
  typeof time === "number" &&
  Number.isSafeInteger(time) &&
  time >= 0 &&
  time <= 8_640_000_000_000_000;
const validRange = (range: GeographicReplayRange): boolean =>
  isTime(range.start) && isTime(range.end) && range.start <= range.end;
const isId = (id: string): boolean => typeof id === "string" && id.length > 0;
const uniqueIds = <T extends { readonly id: string }>(rows: readonly T[]): readonly T[] => {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.id, (counts.get(row.id) ?? 0) + 1);
  // Ambiguous host IDs are never arbitrarily selected.
  return rows.filter((row) => isId(row.id) && counts.get(row.id) === 1);
};
const validGeometry = (geometry: unknown): geometry is CanonicalSpatialGeometry =>
  validateSpatialGeometry(geometry).length === 0;
const knownFeatures = (model: GeographicReplayModel): readonly GeographicReplayFeature[] => {
  const layers = new Set(uniqueIds(model.layers).map((layer) => layer.id));
  return uniqueIds(model.features).filter(
    (feature) =>
      layers.has(feature.layerId) &&
      (feature.geometry === null || validGeometry(feature.geometry)) &&
      (feature.observationKind === undefined ||
        (typeof feature.maxAgeMs === "number" &&
          Number.isSafeInteger(feature.maxAgeMs) &&
          feature.maxAgeMs > 0 &&
          (feature.observationKind === "position"
            ? feature.geometry === null
            : feature.observationKind === "count" && feature.geometry?.type === "Point"))),
  );
};
const validObservations = (
  model: GeographicReplayModel,
  features: readonly GeographicReplayFeature[],
): readonly GeographicReplayObservation[] => {
  const byId = new Map(features.map((feature) => [feature.id, feature]));
  return uniqueIds(model.observations).filter(
    (observation) =>
      byId.get(observation.featureId)?.observationKind === observation.kind &&
      isTime(observation.observedAt) &&
      isTime(observation.receivedAt) &&
      observation.receivedAt >= observation.observedAt &&
      (observation.kind === "position"
        ? observation.position === null ||
          validGeometry({ type: "Point", coordinates: observation.position })
        : observation.count === null ||
          (Number.isSafeInteger(observation.count) && observation.count >= 0)),
  );
};
function newer(a: GeographicReplayObservation, b: GeographicReplayObservation): boolean {
  return (
    a.observedAt > b.observedAt ||
    (a.observedAt === b.observedAt &&
      (a.receivedAt > b.receivedAt || (a.receivedAt === b.receivedAt && a.id > b.id)))
  );
}

/** Observation projection only. Never extrapolate, interpolate or modify host geometry. */
export function projectGeographicReplay(
  model: GeographicReplayModel,
  view: GeographicReplayView,
): readonly GeographicReplayRow[] {
  if (
    !(validRange(view.range) && isTime(view.at)) ||
    view.at < view.range.start ||
    view.at > view.range.end ||
    (view.mode !== "live" && view.mode !== "history")
  )
    return [];
  const visible = new Set(view.visibleLayerIds);
  const features = knownFeatures(model).filter(
    (feature) =>
      visible.has(feature.layerId) && (view.extent === "regional" || feature.extent !== "regional"),
  );
  const latest = new Map<string, GeographicReplayObservation>();
  for (const observation of validObservations(model, features)) {
    if (observation.receivedAt > view.at || observation.observedAt > view.at) continue;
    const previous = latest.get(observation.featureId);
    if (!previous || newer(observation, previous)) latest.set(observation.featureId, observation);
  }
  return features.map((feature) => {
    const observation = latest.get(feature.id);
    const ageMs = observation ? view.at - observation.observedAt : null;
    const available =
      observation &&
      (observation.kind === "position"
        ? observation.position !== null
        : observation.count !== null);
    const state = feature.observationKind
      ? !observation || ageMs === null
        ? "unknown"
        : ageMs > (feature.maxAgeMs ?? 0)
          ? "stale"
          : available
            ? "fresh"
            : "unknown"
      : "fixed";
    const geometry =
      feature.observationKind === "position"
        ? state === "fresh" && observation?.kind === "position" && observation.position
          ? { type: "Point" as const, coordinates: observation.position }
          : null
        : feature.geometry;
    return Object.freeze({
      ...feature,
      state,
      geometry,
      observationId: observation?.id ?? null,
      observedAt: observation?.observedAt ?? null,
      receivedAt: observation?.receivedAt ?? null,
      ageMs,
      count: state === "fresh" && observation?.kind === "count" ? observation.count : null,
    });
  });
}

/** Timeline rows carry stable receipt IDs and explicit planned/predicted kinds. */
export function geographicReplayTimeline(
  model: GeographicReplayModel,
  range: GeographicReplayRange,
): readonly GeographicReplayMoment[] {
  if (!validRange(range)) return [];
  const features = knownFeatures(model);
  const byId = new Map(features.map((feature) => [feature.id, feature]));
  const observations: GeographicReplayMoment[] = validObservations(model, features).map(
    (observation) => ({
      id: observation.id,
      featureId: observation.featureId,
      kind: observation.kind,
      at: observation.receivedAt,
      observedAt: observation.observedAt,
      receivedAt: observation.receivedAt,
      label: byId.get(observation.featureId)?.label ?? observation.featureId,
    }),
  );
  const events: GeographicReplayMoment[] = uniqueIds(model.events ?? [])
    .filter(
      (event) =>
        byId.has(event.featureId) &&
        isTime(event.at) &&
        (event.kind === "scheduled" || event.kind === "predicted") &&
        (event.kind !== "predicted" || isTime(event.receivedAt)) &&
        (event.receivedAt === undefined || isTime(event.receivedAt)),
    )
    .map((event) => ({
      id: event.id,
      featureId: event.featureId,
      kind: event.kind,
      at: event.at,
      observedAt: null,
      receivedAt: event.receivedAt ?? null,
      label: event.label,
    }));
  return uniqueIds([...observations, ...events])
    .filter((moment) => moment.at >= range.start && moment.at <= range.end)
    .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Decorative host context is not a feature, observation or timeline row. */
export interface GeographicBasemapShape {
  readonly extents: readonly GeographicExtent[];
  readonly geometry: Exclude<CanonicalSpatialGeometry, { readonly type: "Point" }>;
  readonly kind?: "road" | "land" | "water" | "boundary";
}
const BASEMAP_SHAPE_LIMIT = 4096;
const BASEMAP_POSITION_LIMIT = 100_000;
const BASEMAP_SHAPE_POSITION_LIMIT = 10_000;

/** Reject malformed geometry and fail closed for excessive input; never flatten arbitrary nesting. */
export function projectGeographicBasemap(
  input: unknown,
  extent: GeographicExtent,
): readonly GeographicBasemapShape[] {
  if (!Array.isArray(input) || input.length > BASEMAP_SHAPE_LIMIT) return [];
  let total = 0;
  let totalNodes = 0;
  const visible: GeographicBasemapShape[] = [];
  for (const shape of input) {
    if (
      !shape ||
      typeof shape !== "object" ||
      !Array.isArray(shape.extents) ||
      shape.extents.length < 1 ||
      shape.extents.length > 2 ||
      !shape.extents.every((value: unknown) => value === "nearby" || value === "regional") ||
      new Set(shape.extents).size !== shape.extents.length
    )
      continue;
    if (shape.kind !== undefined && !["road", "land", "water", "boundary"].includes(shape.kind))
      continue;
    const geometry = shape.geometry;
    if (!geometry || typeof geometry !== "object") continue;
    const depth =
      geometry.type === "LineString"
        ? 1
        : geometry.type === "Polygon" || geometry.type === "MultiLineString"
          ? 2
          : geometry.type === "MultiPolygon"
            ? 3
            : 0;
    if (!depth) continue;
    let positions = 0;
    let nodes = 0;
    function bounded(value: unknown, level: number): boolean {
      if (
        !Array.isArray(value) ||
        ++nodes > BASEMAP_SHAPE_POSITION_LIMIT * 4 ||
        ++totalNodes > BASEMAP_POSITION_LIMIT * 4 ||
        value.length > BASEMAP_SHAPE_POSITION_LIMIT
      )
        return false;
      if (level === 0) {
        return (
          ++positions <= BASEMAP_SHAPE_POSITION_LIMIT &&
          ++total <= BASEMAP_POSITION_LIMIT &&
          value.length >= 2 &&
          value.length <= 3 &&
          Array.from(value).every(
            (coordinate: unknown) => typeof coordinate === "number" && Number.isFinite(coordinate),
          )
        );
      }
      return (
        value.length > 0 && Array.from(value).every((child: unknown) => bounded(child, level - 1))
      );
    }
    const withinBudget = bounded(geometry.coordinates, depth);
    if (total > BASEMAP_POSITION_LIMIT || totalNodes > BASEMAP_POSITION_LIMIT * 4) return [];
    if (!(withinBudget && validGeometry(geometry))) continue;

    if (shape.extents.includes(extent)) visible.push(shape);
  }
  return Object.freeze(visible);
}
