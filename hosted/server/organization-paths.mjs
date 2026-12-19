const MAX_PAGES = 8;
const MAX_ROWS = 500;
const MAX_HOPS = 4;
const MAX_RESULTS = 10;
const MAX_EDGE_INSPECTIONS = 2048;
const MAX_SOURCES = 32;
const validKey = (key) => typeof key === "string" && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(key);
const validDigest = (digest) => typeof digest === "string" && /^[a-f0-9]{64}$/.test(digest);
const validId = (id) =>
  typeof id === "string" && id.length > 0 && id.length <= 512 &&
  Buffer.byteLength(id) <= 512 && !/[\x00-\x1f\x7f]/.test(id);

function exactIsoDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? value
    : null;
}

function exactPointDay(point) {
  if (point?.precision !== "day" || (point.certainty != null && point.certainty !== "exact")) {
    return null;
  }
  return exactIsoDay(point.value);
}

function exactDateRange(time) {
  if (!time || time.openStart === true || time.openEnd === true) return null;
  const from = exactPointDay(time.start);
  const through = time.type === "interval"
    ? exactPointDay(time.end)
    : time.type === "instant" && time.end == null ? from : null;
  return from && through && from <= through ? { from, through } : null;
}

function projectedRows(pages, scope) {
  if (!Array.isArray(pages) || pages.length < 1 || pages.length > MAX_PAGES) {
    throw new Error("Organization path page budget exceeded.");
  }
  const organizations = new Map();
  const relationships = new Map();
  let totalRows = 0;
  for (const page of pages) {
    if (
      page?.projectKey !== scope.projectKey || page.revision !== scope.revision ||
      page.digest !== scope.digest
    ) {
      throw new Error("Organization path scope mismatch.");
    }
    if (!Array.isArray(page.items) || (totalRows += page.items.length) > MAX_ROWS) {
      throw new Error("Organization path row budget exceeded.");
    }
    for (const row of page.items) {
      if (!validId(row?.id) || !row.fields || typeof row.fields !== "object" || Array.isArray(row.fields)) {
        throw new Error("Invalid graph row.");
      }
      if (row.collection === "entities") {
        const { type } = row.fields;
        if (!validId(type)) throw new Error("Graph entity type is missing.");
        if (organizations.has(row.id) && organizations.get(row.id) !== type) {
          throw new Error("Conflicting graph row.");
        }
        organizations.set(row.id, type);
      } else if (row.collection === "relationships") {
        const { subjectId, objectId, predicate, time, sourceIds } = row.fields;
        if (![subjectId, objectId, predicate].every(validId)) {
          throw new Error("Graph relationship fields are missing.");
        }
        const usableSources = Array.isArray(sourceIds) && sourceIds.length <= MAX_SOURCES &&
          sourceIds.every(validId);
        const projected = {
          edgeId: row.id, subjectId, objectId, predicate,
          dateRange: exactDateRange(time),
          sourceIds: usableSources ? [...new Set(sourceIds)].sort() : [],
        };
        if (relationships.has(row.id) &&
          JSON.stringify(relationships.get(row.id)) !== JSON.stringify(projected)) {
          throw new Error("Conflicting graph row.");
        }
        relationships.set(row.id, projected);
      } else {
        throw new Error("Unexpected neighborhood collection.");
      }
    }
  }
  return { organizations, relationships };
}

/**
 * Finds strictly date-ordered, typed candidates in already-authorized neighborhood
 * responses. It performs no queries and cannot confer authorization or disclosure scope.
 */
export function findOrganizationPaths(request, pages) {
  const {
    projectKey, revision, digest, fromEntityId, toEntityId,
    fromDate, throughDate, steps, limit,
  } = request ?? {};
  if (!validKey(projectKey) || !Number.isSafeInteger(revision) || revision < 1 || !validDigest(digest)) {
    throw new Error("Organization path scope is invalid.");
  }
  if (![fromEntityId, toEntityId].every(validId) || fromEntityId === toEntityId) {
    throw new Error("Distinct organization endpoints are required.");
  }
  if (!exactIsoDay(fromDate) || !exactIsoDay(throughDate) || fromDate > throughDate) {
    throw new Error("Organization path date window is invalid.");
  }
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > MAX_HOPS ||
      steps.some((step) => !Array.isArray(step) || step.length < 1 || step.length > 8 || !step.every(validId))) {
    throw new Error("Organization path predicate steps are invalid.");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RESULTS) {
    throw new Error("Organization path result limit is invalid.");
  }

  const scope = { projectKey, revision, digest };
  const { organizations, relationships } = projectedRows(pages, scope);
  if (organizations.get(fromEntityId) !== "organization" || organizations.get(toEntityId) !== "organization") {
    throw new Error("Both organization endpoints must be present in approved graph rows.");
  }
  const isOrg = (id) => organizations.get(id) === "organization";
  const allowedSteps = steps.map((step) => new Set(step));
  const adjacency = new Map();
  for (const edge of [...relationships.values()].sort((a, b) => a.edgeId < b.edgeId ? -1 : a.edgeId > b.edgeId ? 1 : 0)) {
    if (!isOrg(edge.subjectId) || !isOrg(edge.objectId) || !edge.sourceIds.length ||
        !edge.dateRange || edge.dateRange.from < fromDate || edge.dateRange.through > throughDate) {
      continue;
    }
    if (!adjacency.has(edge.subjectId)) adjacency.set(edge.subjectId, []);
    adjacency.get(edge.subjectId).push(edge);
  }

  const paths = [];
  let inspections = 0;
  let searchLimited = false;
  function visit(entityIds, edges, minimumDate) {
    const current = entityIds.at(-1);
    const step = edges.length;
    const final = step + 1 === allowedSteps.length;
    for (const edge of adjacency.get(current) ?? []) {
      inspections += 1;
      if (inspections > MAX_EDGE_INSPECTIONS) {
        searchLimited = true;
        return;
      }
      if ((minimumDate && edge.dateRange.from <= minimumDate) ||
          !allowedSteps[step].has(edge.predicate) || entityIds.includes(edge.objectId) ||
          (edge.objectId === toEntityId) !== final) {
        continue;
      }
      const nextEntities = [...entityIds, edge.objectId];
      const nextEdges = [...edges, edge];
      if (final) {
        if (paths.length === limit) {
          searchLimited = true;
          return;
        }
        paths.push({ entityIds: nextEntities, edges: nextEdges });
      } else {
        visit(nextEntities, nextEdges, edge.dateRange.through);
        if (searchLimited) return;
      }
    }
  }
  visit([fromEntityId], [], null);
  return { scope, coverage: "provided-neighborhood-only", searchLimited, paths };
}
