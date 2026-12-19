import { COLLECTIONS, recordKey } from "./service.mjs";

const MAX_ROWS = 2000;
const MAX_FIELD_BYTES = 128 * 1024;
const MAX_REFERENCES = 128;
const CLASSES = new Set(["material-event", "structural", "unclassified"]);
const validKey = (key) => typeof key === "string" && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(key);
const validDigest = (digest) => typeof digest === "string" && /^[a-f0-9]{64}$/.test(digest);
const validId = (id) =>
  typeof id === "string" &&
  id.length > 0 &&
  id.length <= 512 &&
  Buffer.byteLength(id) <= 512 &&
  !/[\x00-\x1f\x7f]/.test(id);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const orderIds = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function isoCalendarDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? parsed
    : null;
}

function calendarPoint({ value, precision }) {
  const lower =
    precision === "year" && /^\d{4}$/.test(value)
      ? value + "-01-01"
      : precision === "month" && /^\d{4}-\d{2}$/.test(value)
        ? value + "-01"
        : precision === "day"
          ? value
          : null;
  const next = isoCalendarDay(lower);
  if (!next) return null;
  if (precision === "year") next.setUTCFullYear(next.getUTCFullYear() + 1);
  else if (precision === "month") next.setUTCMonth(next.getUTCMonth() + 1);
  else next.setUTCDate(next.getUTCDate() + 1);
  return {
    axis: "calendar",
    lower,
    upper: new Date(next.getTime() - 1).toISOString().slice(0, 10),
  };
}

const CLOCKS = {
  hour: { units: 3_600_000, match: /^(\d{2})$/ },
  minute: { units: 60_000, match: /^(\d{2}):(\d{2})$/ },
  second: { units: 1000, match: /^(\d{2}):(\d{2}):(\d{2})$/ },
  millisecond: { units: 1, match: /^(\d{2}):(\d{2}):(\d{2})\.(\d{3})$/ },
};

function anchoredPoint({ value, precision, utcOffset }) {
  if (!Object.hasOwn(CLOCKS, precision)) return null;
  const { match, units } = CLOCKS[precision];
  const parts = /^(\d{4}-\d{2}-\d{2})T(\d{2}[:.\d]*)(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!parts) return null;
  const [, date, clock, offset] = parts;
  const clockParts = match.exec(clock);
  if (!clockParts || !isoCalendarDay(date) || offset === "-00:00") return null;
  const normalizedOffset = (o) => (o === "Z" ? "+00:00" : o);
  if (utcOffset != null && normalizedOffset(utcOffset) !== normalizedOffset(offset)) return null;
  const [, h, m = "00", s = "00", fraction = "000"] = clockParts;
  if (Number(h) > 23 || Number(m) > 59 || Number(s) > 59) return null;
  const valueMs = Date.parse(`${date}T${h}:${m}:${s}.${fraction}${offset}`);
  if (!Number.isFinite(valueMs)) return null;
  const lower = new Date(valueMs).toISOString();
  const upper = new Date(valueMs + units - 1).toISOString();
  if (lower.length !== 24 || upper.length !== 24) return null;
  return { axis: "utc-instant", lower, upper };
}

function pointBounds(point) {
  if (
    !point ||
    typeof point.value !== "string" ||
    point.value.length > 40 ||
    (point.calendar != null && point.calendar !== "gregorian") ||
    (point.certainty != null && point.certainty !== "exact")
  )
    return null;
  if (["year", "month", "day"].includes(point.precision)) {
    if (point.timeZone != null || point.utcOffset != null) return null;
    return calendarPoint(point);
  }
  return anchoredPoint(point);
}

function temporalBounds(time) {
  if (!time) return null;
  if (time.type === "instant") {
    return time.end == null && !time.openStart && !time.openEnd ? pointBounds(time.start) : null;
  }
  if (
    time.type !== "interval" ||
    (time.openStart && time.start != null) ||
    (time.openEnd && time.end != null)
  )
    return null;
  const start = time.openStart === true ? null : pointBounds(time.start);
  const end = time.openEnd === true ? null : pointBounds(time.end);
  if (
    (!time.openStart && !start) ||
    (!time.openEnd && !end) ||
    (!start && !end) ||
    (start && end && (start.axis !== end.axis || start.lower > end.upper))
  )
    return null;
  return { axis: (start ?? end).axis, lower: start?.lower ?? null, upper: end?.upper ?? null };
}

function idList(value, label) {
  if (
    !Array.isArray(value) ||
    value.length > MAX_REFERENCES ||
    !value.every(validId) ||
    new Set(value).size !== value.length
  ) {
    throw new Error("Invalid " + label + " references.");
  }
  return value;
}

function optionalId(value, label) {
  if (value == null) return null;
  if (!validId(value)) throw new Error("Invalid " + label + " reference.");
  return value;
}

function parseFields(row) {
  if (typeof row.field_json !== "string" || Buffer.byteLength(row.field_json) > MAX_FIELD_BYTES) {
    throw new Error("Relationship stage field budget exceeded.");
  }
  const fields = JSON.parse(row.field_json);
  if (!isObject(fields)) throw new Error("Invalid projected relationship fields.");
  return fields;
}

/**
 * Stage an approved scoped view of the existing canonical projection. It performs no
 * database writes and does not attest supplied snapshot authorization or evidence.
 */
export function stageTypedRelationships({ scope, projection, classifications = [] }) {
  if (
    !validKey(scope?.projectKey) ||
    !Number.isSafeInteger(scope.revision) ||
    scope.revision < 1 ||
    !validDigest(scope.digest)
  )
    throw new Error("Invalid relationship stage scope.");
  if (
    projection?.projectKey !== scope.projectKey ||
    projection.revision !== scope.revision ||
    projection.digest !== scope.digest
  )
    throw new Error("Relationship stage scope mismatch.");
  if (!Array.isArray(projection.rows) || projection.rows.length > MAX_ROWS) {
    throw new Error("Relationship stage row budget exceeded.");
  }

  const classes = new Map();
  if (!Array.isArray(classifications) || classifications.length > projection.rows.length) {
    throw new Error("Invalid relationship classification.");
  }
  for (const entry of classifications) {
    if (!validId(entry?.id) || !CLASSES.has(entry.kind) || classes.has(entry.id)) {
      throw new Error("Invalid relationship classification.");
    }
    classes.set(entry.id, entry.kind);
  }

  const rows = new Map(COLLECTIONS.map((collection) => [collection, new Map()]));
  for (const { key, data } of projection.rows) {
    if (data?.project_key !== scope.projectKey || data.revision !== scope.revision) {
      throw new Error("Relationship stage row scope mismatch.");
    }
    const collectionRows = rows.get(data.collection);
    if (
      !collectionRows ||
      !validId(data.record_id) ||
      collectionRows.has(data.record_id) ||
      key !== recordKey(scope.projectKey, scope.revision, data.collection, data.record_id)
    ) {
      throw new Error("Invalid relationship stage record identity.");
    }
    collectionRows.set(data.record_id, data);
  }

  const entities = [...rows.get("entities")]
    .map(([id, row]) => {
      const { type } = parseFields(row);
      if (!validId(type)) throw new Error("Missing canonical entity type.");
      return { id, type };
    })
    .sort((a, b) => orderIds(a.id, b.id));

  const relationships = [...rows.get("relationships")]
    .map(([relationshipId, row]) => {
      const fields = parseFields(row);
      const { subjectId, objectId, predicate, time = null } = fields;
      if (
        ![subjectId, objectId, predicate].every(validId) ||
        subjectId === objectId ||
        !rows.get("entities").has(subjectId) ||
        !rows.get("entities").has(objectId)
      ) {
        throw new Error("Missing or invalid canonical relationship endpoint or predicate.");
      }
      if (time !== null && !isObject(time)) throw new Error("Invalid canonical relationship time.");
      const sourceIds = idList(fields.sourceIds ?? [], "source");
      if (sourceIds.some((id) => !rows.get("sources").has(id))) {
        throw new Error("Unresolved same-scope source reference.");
      }
      const placeId = optionalId(fields.placeId, "place");
      if (placeId && !rows.get("places").has(placeId)) {
        throw new Error("Unresolved same-scope place reference.");
      }
      return {
        relationshipId,
        subjectId,
        objectId,
        predicate,
        role: optionalId(fields.role, "role"),
        occurrenceType: optionalId(fields.occurrenceType, "occurrence type"),
        classification: classes.get(relationshipId) ?? "unclassified",
        placeId,
        itemIds: idList(fields.itemIds ?? [], "context item"),
        sourceIds,
        time,
        bounds: temporalBounds(time),
      };
    })
    .sort((a, b) => orderIds(a.relationshipId, b.relationshipId));

  if ([...classes.keys()].some((id) => !rows.get("relationships").has(id))) {
    throw new Error("Relationship classification has no scoped record.");
  }
  const { projectKey, revision, digest } = scope;
  return { scope: { projectKey, revision, digest }, entities, relationships };
}

/** Internal adapter for the existing path prototype: never treat a structural label as action proof. */
export function materialRelationshipPage(staged) {
  return {
    ...staged.scope,
    nextCursor: null,
    items: [
      ...staged.entities.map(({ id, type }) => ({ id, collection: "entities", fields: { type } })),
      ...staged.relationships
        .filter(({ classification }) => classification === "material-event")
        .map(({ relationshipId: id, subjectId, objectId, predicate, time, sourceIds }) => ({
          id,
          collection: "relationships",
          fields: { subjectId, objectId, predicate, time, sourceIds },
        })),
    ],
  };
}
