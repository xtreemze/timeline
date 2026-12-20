/** Isolated synthetic prototype. Do not mount as a hosted route or deploy this DDL. */

const MAX_LIMIT = 50;
const MAX_SPAN_MS = 3660 * 24 * 60 * 60 * 1000;
const MAX_RADIUS_METERS = 1000000;
const utcPattern = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/;

export const OCCURRENCE_WINDOW_LAB_SCHEMA = `
DEFINE TABLE occurrence_window_head TYPE NORMAL SCHEMAFULL PERMISSIONS NONE;
DEFINE FIELD project_key ON occurrence_window_head TYPE string;
DEFINE FIELD revision ON occurrence_window_head TYPE int;
DEFINE FIELD digest ON occurrence_window_head TYPE string;
DEFINE INDEX window_lab_head ON occurrence_window_head FIELDS project_key UNIQUE;

DEFINE TABLE occurrence_window_row TYPE NORMAL SCHEMAFULL PERMISSIONS NONE;
DEFINE FIELD project_key ON occurrence_window_row TYPE string;
DEFINE FIELD revision ON occurrence_window_row TYPE int;
DEFINE FIELD digest ON occurrence_window_row TYPE string;
DEFINE FIELD occurrence_id ON occurrence_window_row TYPE string;
DEFINE FIELD starts_at ON occurrence_window_row TYPE option<datetime>;
DEFINE FIELD ends_before ON occurrence_window_row TYPE option<datetime>;
DEFINE FIELD time_precision ON occurrence_window_row TYPE option<string>;
DEFINE FIELD point ON occurrence_window_row TYPE option<geometry<point>>;
DEFINE INDEX window_lab_identity ON occurrence_window_row FIELDS project_key,revision,digest,occurrence_id UNIQUE;
DEFINE INDEX window_lab_time ON occurrence_window_row FIELDS project_key,revision,digest,starts_at;
`;

function invalid() {
  throw new Error("invalid_window");
}

function exactKeys(value, keys) {
  return (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function utcTime(value) {
  if (typeof value !== "string" || !utcPattern.test(value)) invalid();
  const result = Date.parse(value);
  if (!Number.isFinite(result) || new Date(result).toISOString() !== value) invalid();
  return result;
}

/** Query parameterization is deliberate: no caller-supplied SQL, table or projection. */
export async function occurrenceWindow(query, request) {
  if (!request || typeof request !== "object" || Array.isArray(request)) invalid();
  if (
    Object.keys(request).some(
      (key) => !["projectKey", "revision", "digest", "limit", "range", "radius"].includes(key),
    )
  )
    invalid();
  const { projectKey, revision, digest, limit, range, radius } = request;
  if (
    typeof projectKey !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(projectKey) ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    typeof digest !== "string" ||
    !/^[a-f0-9]{64}$/.test(digest) ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_LIMIT ||
    (range === undefined && radius === undefined)
  )
    invalid();

  const filters = ["project_key = $projectKey", "revision = $revision", "digest = $digest"];
  const params = { projectKey, revision, digest, fetchLimit: limit + 1 };
  if (range !== undefined) {
    if (!exactKeys(range, ["start", "end"])) invalid();
    const start = utcTime(range.start),
      end = utcTime(range.end);
    if (start >= end || end - start > MAX_SPAN_MS) invalid();
    Object.assign(params, range);
    filters.push(
      "starts_at != NONE",
      "ends_before != NONE",
      "starts_at < ends_before",
      "starts_at < <datetime>$end",
      "ends_before > <datetime>$start",
    );
  }
  if (radius !== undefined) {
    if (!exactKeys(radius, ["longitude", "latitude", "meters"])) invalid();
    const { longitude, latitude, meters } = radius;
    if (
      ![longitude, latitude, meters].every(Number.isFinite) ||
      Math.abs(longitude) > 180 ||
      Math.abs(latitude) > 90 ||
      meters <= 0 ||
      meters > MAX_RADIUS_METERS
    )
      invalid();
    Object.assign(params, { center: [longitude, latitude], meters });
    filters.push("point != NONE", "geo::distance(point, type::point($center)) <= $meters");
  }

  // Head and results are read within one database statement. A stale caller does
  // not learn whether its old projection still exists.
  const [result] = await query(
    `RETURN IF array::len((SELECT VALUE id FROM occurrence_window_head
      WHERE project_key = $projectKey AND revision = $revision AND digest = $digest)) = 1 {
      { current: true, rows: (SELECT occurrence_id AS id,
        IF starts_at != NONE AND ends_before != NONE AND starts_at < ends_before {
          "bounded"
        } ELSE { "unknown" } AS timeState,
        IF starts_at != NONE AND ends_before != NONE AND starts_at < ends_before {
          time_precision ?? NULL
        } ELSE { NULL } AS timePrecision,
        IF point != NONE { "point" } ELSE { "unknown" } AS locationState,
        starts_at FROM occurrence_window_row
        WHERE ${filters.join(" AND ")}
        ORDER BY starts_at ASC, id ASC LIMIT $fetchLimit) }
    } ELSE { { current: false, rows: [] } };`,
    params,
  );
  if (result?.current === false) throw new Error("stale_window");
  if (result?.current !== true || !Array.isArray(result.rows) || result.rows.length > limit + 1)
    throw new Error("window_integrity");
  return {
    projectKey,
    revision,
    digest,
    items: result.rows.slice(0, limit).map(({ id, timeState, timePrecision, locationState }) => ({
      id,
      timeState,
      timePrecision,
      locationState,
    })),
    truncated: result.rows.length > limit,
  };
}
