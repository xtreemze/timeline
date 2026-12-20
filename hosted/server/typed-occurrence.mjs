import { validateProjectInterchange } from "../../src/application/project-interchange.ts";
import { temporalLowerBound, temporalUpperBound } from "../../src/application/temporal-notation.ts";
import { documentDigest } from "./service.mjs";

const MAX_ROWS = 2000;
const MAX_IDS = 64;
const MAX_PAGE = 50;
const STRICT_TIME = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/;
const PRECISION = new Map([
  ["year", 4],
  ["month", 7],
  ["day", 10],
  ["hour", 13],
  ["minute", 16],
  ["second", 19],
  ["millisecond", 23],
]);
const DATE = /^(\d{4})(?:-\d{2})?(?:-\d{2})?$/;
const CLOCK = /^(\d{4}-\d{2}-\d{2}T\d{2}(?::\d{2})?(?::\d{2})?(?:\.\d{3})?)(Z|[+-]\d{2}:\d{2})$/;
const STAGE_SCOPE = ["projectKey", "revision", "digest"];
const LOCATION = ["longitude", "latitude", "meters"];
const RANGE = ["start", "end"];
const fail = (code) => {
  throw new Error("typed_occurrence_" + code);
};
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const frames = (value, fields) =>
  isObject(value) &&
  Object.keys(value).length === fields.length &&
  fields.every((f) => Object.hasOwn(value, f));
const idOk = (value) =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  Buffer.byteLength(value) <= 512 &&
  !/[\x00-\x1f\x7f]/.test(value);

export const TYPED_OCCURRENCE_SCHEMA = `
DEFINE TABLE IF NOT EXISTS lum_typed_occurrence_manifest TYPE NORMAL SCHEMAFULL PERMISSIONS NONE;
DEFINE FIELD IF NOT EXISTS project_key ON lum_typed_occurrence_manifest TYPE string;
DEFINE FIELD IF NOT EXISTS revision ON lum_typed_occurrence_manifest TYPE int;
DEFINE FIELD IF NOT EXISTS digest ON lum_typed_occurrence_manifest TYPE string;
DEFINE FIELD IF NOT EXISTS occurrence_count ON lum_typed_occurrence_manifest TYPE int;
DEFINE FIELD IF NOT EXISTS place_count ON lum_typed_occurrence_manifest TYPE int;
DEFINE INDEX IF NOT EXISTS typed_occurrence_manifest_scope ON lum_typed_occurrence_manifest FIELDS project_key,revision,digest UNIQUE;

DEFINE TABLE IF NOT EXISTS lum_typed_place TYPE NORMAL SCHEMAFULL PERMISSIONS NONE;
DEFINE FIELD IF NOT EXISTS project_key ON lum_typed_place TYPE string;
DEFINE FIELD IF NOT EXISTS revision ON lum_typed_place TYPE int;
DEFINE FIELD IF NOT EXISTS digest ON lum_typed_place TYPE string;
DEFINE FIELD IF NOT EXISTS place_id ON lum_typed_place TYPE string;
DEFINE FIELD IF NOT EXISTS geometry_type ON lum_typed_place TYPE string;
DEFINE FIELD IF NOT EXISTS source_ids ON lum_typed_place TYPE array<string>;
DEFINE FIELD IF NOT EXISTS point ON lum_typed_place TYPE option<geometry<point>>;
DEFINE INDEX IF NOT EXISTS typed_place_identity ON lum_typed_place FIELDS project_key,revision,digest,place_id UNIQUE;

DEFINE TABLE IF NOT EXISTS lum_typed_occurrence TYPE NORMAL SCHEMAFULL PERMISSIONS NONE;
DEFINE FIELD IF NOT EXISTS project_key ON lum_typed_occurrence TYPE string;
DEFINE FIELD IF NOT EXISTS revision ON lum_typed_occurrence TYPE int;
DEFINE FIELD IF NOT EXISTS digest ON lum_typed_occurrence TYPE string;
DEFINE FIELD IF NOT EXISTS occurrence_id ON lum_typed_occurrence TYPE string;
DEFINE FIELD IF NOT EXISTS place_id ON lum_typed_occurrence TYPE option<string>;
DEFINE FIELD IF NOT EXISTS source_ids ON lum_typed_occurrence TYPE array<string>;
DEFINE FIELD IF NOT EXISTS time_state ON lum_typed_occurrence TYPE string;
DEFINE FIELD IF NOT EXISTS location_state ON lum_typed_occurrence TYPE string;
DEFINE FIELD IF NOT EXISTS starts_at ON lum_typed_occurrence TYPE option<datetime>;
DEFINE FIELD IF NOT EXISTS ends_before ON lum_typed_occurrence TYPE option<datetime>;
DEFINE FIELD IF NOT EXISTS start_precision ON lum_typed_occurrence TYPE option<string>;
DEFINE FIELD IF NOT EXISTS end_precision ON lum_typed_occurrence TYPE option<string>;
DEFINE FIELD IF NOT EXISTS start_certainty ON lum_typed_occurrence TYPE option<string>;
DEFINE FIELD IF NOT EXISTS end_certainty ON lum_typed_occurrence TYPE option<string>;
DEFINE FIELD IF NOT EXISTS point ON lum_typed_occurrence TYPE option<geometry<point>>;
DEFINE INDEX IF NOT EXISTS typed_occurrence_identity ON lum_typed_occurrence FIELDS project_key,revision,digest,occurrence_id UNIQUE;
DEFINE INDEX IF NOT EXISTS typed_occurrence_time ON lum_typed_occurrence FIELDS project_key,revision,digest,starts_at;
DEFINE INDEX IF NOT EXISTS typed_occurrence_geo ON lum_typed_occurrence FIELDS project_key,revision,digest,point SPATIAL;
`;

function scope(value) {
  if (
    !isObject(value) ||
    typeof value.projectKey !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(value.projectKey) ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1 ||
    typeof value.digest !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.digest)
  )
    fail("request_invalid");
  const { projectKey, revision, digest } = value;
  return { projectKey, revision, digest };
}

function exactDate(value) {
  const ms = typeof value === "string" && STRICT_TIME.test(value) ? Date.parse(value) : NaN;
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== value) fail("request_invalid");
  return ms;
}

function precision(point) {
  return PRECISION.has(point?.precision) ||
    ["decade", "century", "millennium"].includes(point?.precision)
    ? point.precision
    : null;
}

function certainty(point) {
  return ["exact", "approximate", "uncertain", "inferred", "unknown"].includes(point?.certainty)
    ? point.certainty
    : null;
}

function endpoint(point) {
  const size = PRECISION.get(precision(point));
  if (!size || typeof point?.value !== "string" || (point.certainty && point.certainty !== "exact"))
    return null;

  // Preserve floating/local instants as unresolved instead of pretending they
  // are UTC. Date-only values use calendar buckets, as the canonical viewport does.
  const value = point.value;
  const parsed = size <= 10 ? DATE.exec(value) : CLOCK.exec(value);
  if (!parsed) return null;
  const wall = size <= 10 ? value : parsed[1];
  if (wall.length !== size) return null;
  const lower = temporalLowerBound(wall);
  if (
    lower === null ||
    new Date(lower).toISOString().slice(0, Math.min(size, 19)) !== wall.slice(0, Math.min(size, 19))
  )
    return null;

  if (size <= 10) return [lower, temporalUpperBound(wall) + 1];
  const suffix = size === 13 ? ":00:00.000" : size === 16 ? ":00.000" : size === 19 ? ".000" : "";
  const zoned = Date.parse(wall + suffix + parsed[2]);
  if (!Number.isFinite(zoned)) return null;
  const duration = size === 13 ? 3600000 : size === 16 ? 60000 : size === 19 ? 1000 : 1;
  return [zoned, zoned + duration];
}

function projectTime(time) {
  const metadata = {
    startPrecision: precision(time?.start),
    endPrecision: precision(time?.end),
    startCertainty: certainty(time?.start),
    endCertainty: certainty(time?.end),
  };
  const blank = (timeState) => ({ ...metadata, timeState, startsAt: null, endsBefore: null });
  if (!time) return blank("unknown");
  if (time.openStart || time.openEnd) return blank("open");
  const start = endpoint(time.start);
  const end = time.type === "instant" && !time.end ? start : endpoint(time.end);
  const endPoint = time.type === "instant" && !time.end ? time.start : time.end;
  const mixed =
    PRECISION.get(metadata.startPrecision) <= 10 !== PRECISION.get(precision(endPoint)) <= 10;
  if (!start || !end || mixed || start[0] >= end[1]) return blank("unresolved");
  return {
    ...metadata,
    timeState: "bounded",
    startsAt: new Date(start[0]).toISOString(),
    endsBefore: new Date(end[1]).toISOString(),
  };
}

function refs(sourceIds) {
  if (!Array.isArray(sourceIds) || sourceIds.length > MAX_IDS || !sourceIds.every(idOk))
    fail("projection_invalid");
  return [...sourceIds];
}

function spatialPoint(geometry) {
  if (geometry.type !== "Point" || geometry.coordinates.length < 2) return null;
  const [lon, lat] = geometry.coordinates;
  return Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90
    ? [lon, lat]
    : null;
}

export function projectTypedOccurrences(document) {
  const valid = validateProjectInterchange(JSON.stringify(document));
  if (!valid.valid) fail("projection_invalid");
  const { occurrences = [], places } = document.project;
  if (occurrences.length + places.length > MAX_ROWS) fail("projection_too_large");
  const typedPlaces = places.map(({ id, geometry, sourceIds }) => {
    if (!idOk(id)) fail("projection_invalid");
    return {
      id,
      geometryType: geometry.type,
      point: spatialPoint(geometry),
      sourceIds: refs(sourceIds),
    };
  });
  const byId = new Map(typedPlaces.map((p) => [p.id, p]));
  const typedOccurrences = occurrences.map(({ id, time, placeId, sourceIds }) => {
    const place = byId.get(placeId);
    if (!idOk(id) || (placeId !== undefined && !place)) fail("projection_invalid");
    const locationState = place?.point
      ? "point"
      : place?.geometryType && place.geometryType !== "Point"
        ? "nonpoint"
        : "unknown";
    return {
      id,
      placeId: placeId ?? null,
      point: place?.point ?? null,
      locationState,
      sourceIds: refs(sourceIds),
      ...projectTime(time),
    };
  });
  return { occurrences: typedOccurrences, places: typedPlaces };
}

const SAME_SCOPE = "project_key = $key AND revision = $revision AND digest = $digest";
const HEAD_QUERY = `SELECT VALUE id FROM lum_project_head WHERE ${SAME_SCOPE}`;

export function createTypedOccurrenceReadModel({ rpc, repository }) {
  return {
    async stage(request) {
      if (!frames(request, STAGE_SCOPE)) fail("request_invalid");
      const s = scope(request);
      const head = await repository.loadHead(s.projectKey);
      if (
        !head ||
        head.projectKey !== s.projectKey ||
        head.revision !== s.revision ||
        head.digest !== s.digest
      )
        fail("revision_conflict");
      const snapshot = await repository.loadSnapshot(s.projectKey, s.revision);
      if (
        !snapshot ||
        snapshot.projectKey !== s.projectKey ||
        snapshot.revision !== s.revision ||
        snapshot.digest !== s.digest ||
        snapshot.document?.projectKey !== s.projectKey ||
        documentDigest(snapshot.document) !== s.digest
      )
        fail("revision_conflict");
      const data = projectTypedOccurrences(snapshot.document);
      await rpc.query(
        `
BEGIN TRANSACTION ISOLATION LEVEL SNAPSHOT;
IF array::len((${HEAD_QUERY})) != 1 { THROW "LUM_TYPED_OCCURRENCE_STALE"; };
DELETE lum_typed_occurrence WHERE ${SAME_SCOPE} RETURN NONE;
DELETE lum_typed_place WHERE ${SAME_SCOPE} RETURN NONE;
FOR $p IN $places {
  CREATE lum_typed_place SET project_key=$key, revision=$revision, digest=$digest,
    place_id=$p.id, geometry_type=$p.geometryType, source_ids=$p.sourceIds,
    point=IF $p.point = NULL { NONE } ELSE { type::point($p.point) } RETURN NONE;
};
FOR $o IN $occurrences {
  CREATE lum_typed_occurrence SET project_key=$key, revision=$revision, digest=$digest,
    occurrence_id=$o.id, source_ids=$o.sourceIds, time_state=$o.timeState, location_state=$o.locationState,
    place_id=$o.placeId ?? NONE, start_precision=$o.startPrecision ?? NONE,
    end_precision=$o.endPrecision ?? NONE, start_certainty=$o.startCertainty ?? NONE,
    end_certainty=$o.endCertainty ?? NONE,
    starts_at=IF $o.startsAt = NULL { NONE } ELSE { <datetime>$o.startsAt },
    ends_before=IF $o.endsBefore = NULL { NONE } ELSE { <datetime>$o.endsBefore },
    point=IF $o.point = NULL { NONE } ELSE { type::point($o.point) } RETURN NONE;
};
UPSERT type::record("lum_typed_occurrence_manifest", $manifestKey)
  SET project_key=$key, revision=$revision, digest=$digest,
  occurrence_count=array::len($occurrences), place_count=array::len($places) RETURN NONE;
COMMIT TRANSACTION;
`,
        {
          ...s,
          key: JSON.stringify(s.projectKey),
          manifestKey: documentDigest([s.projectKey, s.revision, s.digest]),
          ...data,
        },
      );
      return { ...s, occurrenceCount: data.occurrences.length, placeCount: data.places.length };
    },

    async query(request) {
      const s = scope(request);
      const { range, radius, limit } = request;
      if (
        Object.keys(request).some(
          (key) => ![...STAGE_SCOPE, "range", "radius", "limit"].includes(key),
        ) ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > MAX_PAGE ||
        (range === undefined && radius === undefined)
      )
        fail("request_invalid");
      const filters = [SAME_SCOPE];
      const params = { ...s, key: JSON.stringify(s.projectKey), fetchLimit: limit + 1 };
      if (range !== undefined) {
        if (!frames(range, RANGE)) fail("request_invalid");
        const from = exactDate(range.start),
          to = exactDate(range.end);
        if (from >= to || to - from > 3660 * 24 * 60 * 60 * 1000) fail("request_invalid");
        Object.assign(params, range);
        filters.push(
          "time_state = 'bounded'",
          "starts_at < <datetime>$end",
          "ends_before > <datetime>$start",
        );
      }
      if (radius !== undefined) {
        if (!frames(radius, LOCATION)) fail("request_invalid");
        const { longitude, latitude, meters } = radius;
        if (
          ![longitude, latitude, meters].every(Number.isFinite) ||
          Math.abs(longitude) > 180 ||
          Math.abs(latitude) > 90 ||
          meters <= 0 ||
          meters > 1000000
        )
          fail("request_invalid");
        Object.assign(params, { center: [longitude, latitude], meters });
        filters.push(
          "location_state = 'point'",
          "geo::distance(point, type::point($center)) <= $meters",
        );
      }

      const [result] = await rpc.query(
        `
RETURN IF array::len((${HEAD_QUERY})) != 1 { { state: "stale" } }
ELSE IF array::len((SELECT VALUE id FROM lum_typed_occurrence_manifest WHERE ${SAME_SCOPE})) != 1 {
  { state: "not_staged" }
} ELSE { { state: "ready", rows: (SELECT occurrence_id AS id, starts_at, place_id ?? NULL AS placeId, source_ids AS sourceIds,
  time_state AS timeState, location_state AS locationState, start_precision ?? NULL AS startPrecision,
  end_precision ?? NULL AS endPrecision, start_certainty ?? NULL AS startCertainty,
  end_certainty ?? NULL AS endCertainty FROM lum_typed_occurrence
  WHERE ${filters.join(" AND ")} ORDER BY starts_at ASC, id ASC LIMIT $fetchLimit) } };
`,
        params,
      );
      if (result?.state === "stale") fail("revision_conflict");
      if (result?.state === "not_staged") fail("not_staged");
      if (
        result?.state !== "ready" ||
        !Array.isArray(result.rows) ||
        result.rows.length > limit + 1
      )
        fail("integrity");
      return {
        ...s,
        items: result.rows.slice(0, limit).map((row) => ({
          id: row.id,
          placeId: row.placeId,
          sourceIds: row.sourceIds,
          timeState: row.timeState,
          locationState: row.locationState,
          startPrecision: row.startPrecision,
          endPrecision: row.endPrecision,
          startCertainty: row.startCertainty,
          endCertainty: row.endCertainty,
        })),
        truncated: result.rows.length > limit,
      };
    },
  };
}
