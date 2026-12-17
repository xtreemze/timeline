/**
 * Canonical Timeline graph model with strict validation
 * Enforces one-entity-per-node, one-action-per-edge semantics with spatiotemporal properties
 */

import {
  normalizeEntityPresentationAttributes,
  normalizeSemanticIconName,
} from "../src/presentation/semantic-icons.ts";
import { relationshipOccurrenceExtent } from "../src/projection/spatiotemporal-projection.ts";

const GRAPH_CONTRACT_VERSION = "2026-09-28.1";
const GRAPH_MODEL_RULES = Object.freeze({
  nodeIdentity: "one-durable-entity",
  relationshipIdentity: "one-directed-action-fact",
  stableExplicitIds: true,
  selfLoops: "forbidden",
  predicateSemantics: "one-action-verb-plus-optional-particle-no-entities",
  duplicateFacts: "merge-context-on-one-edge",
  mirroredDuplicates: "forbidden",
  cycles: "allowed-when-each-directed-edge-is-a-distinct-fact",
  orphanCanonicalEntities: "forbidden",
  eventActionPlaceTimeNodes: "forbidden",
  spatiotemporalContext: "relationship.time-and-relationship.placeId",
  occurrenceType: "relationship.occurrenceType-is-semantic-classification-not-predicate",
  actorCapacity: "relationship.subjectContext-and-objectContext",
  representation: "actor-and-represented-entity-remain-distinct-canonical-nodes",
  semanticIcons: "canonical-shared-vocabulary-with-entity-type-fallback",
  categories: "chronology-items-only",
  stories: "narrative-membership-not-graph-topology",
  namedNarrativeEntities: "known-canonical-mentions-must-be-endpoints-of-contextual-action-edges",
  uncataloguedNarrativeEntities:
    "authors-and-agents-must-create-or-reuse-an-entity-before-writing-the-named-entity-into-context",
});

const GRAPH_CONTRACT = Object.freeze({
  version: GRAPH_CONTRACT_VERSION,
  rules: GRAPH_MODEL_RULES,
  narrativeContext: Object.freeze({
    included: Object.freeze(["item.title", "item.description", "media.alt", "evidence.note"]),
    excludedProvenance: Object.freeze([
      "media.caption",
      "evidence.title",
      "evidence.sourceName",
      "evidence.url",
      "evidence.file",
      "evidence.forensic",
    ]),
    matching:
      "canonical entity name or alternateNames/aliases, resolved within item.extensions.narrative.storyId when present",
  }),
  requiredAuthoringWorkflow: Object.freeze([
    "Extract every durable named entity from event narrative context before mutation.",
    "Create or reuse one canonical entity node for each durable entity.",
    "Represent each relation as one directed subject-action-object edge between two different entity nodes.",
    "Use one action verb, optionally followed by one grammatical particle, as the predicate; never encode entity, place, time, role, instrument, or cause in the predicate.",
    "Store time on relationship.time and place on relationship.placeId.",
    "Link every named contextual entity to the event through at least one meaningful action edge referenced by relationship.itemIds or relationChanges.",
    "Keep categories on chronology items only and stories outside graph topology.",
    "Run strict graph audit/validation before committing the mutation.",
  ]),
  examples: Object.freeze({
    valid: Object.freeze([
      "wolf --attacks--> brick-house",
      "queen --poisons--> apple",
      "prince --dancesWith--> cinderella",
    ]),
    invalid: Object.freeze([
      "wolf --attacksBrickHouse--> wolf",
      "queen --poisonsApple--> queen",
      "prince --dancesWithCinderella--> prince",
      "entity --relatedTo--> entity",
    ]),
  }),
});

interface ValidationResult {
  valid: boolean;
  message: string;
}

interface GraphAudit {
  orphanEntityIds: string[];
  duplicateFactGroups: string[][];
  mirroredFactPairs: string[][];
  reciprocalActionPairs: Array<{ entityIds: [string, string]; relationshipIds: string[] }>;
  nearDuplicateEntityGroups: NearDuplicateEntityGroup[];
}

interface NearDuplicateEntityGroup {
  entityIds: string[];
  reason: "same-name" | "contained-name" | "similar-spelling";
}

interface RelationChangeRecord {
  relationshipId: string;
  operation: "activate" | "deactivate" | "update";
  predicate?: string;
  role?: string;
  properties?: Record<string, any>;
}

interface RelationshipState {
  active: boolean;
  changedInWindow: boolean;
  predicate: string;
  role: string;
  attributes: Record<string, any>;
  lastChange: any;
  changes: any[];
}

interface EntityNode {
  id: string;
  type: string;
  name: string;
  alternateNames: string[];
  identityResolution?: "identified" | "unresolved" | "disputed";
  identifiers: any[];
  appellations: any[];
  semanticMappings: any[];
  sourceIds: string[];
  attributes: Record<string, any>;
}

interface Relationship {
  id: string;
  subjectId: string;
  objectId: string;
  predicate: string;
  role?: string;
  occurrenceType?: string;
  subjectContext?: Record<string, any>;
  objectContext?: Record<string, any>;
  semanticMappings?: any[];
  placeId?: string;
  itemIds?: string[];
  initialState?: "active" | "inactive";
  time?: any;
  sourceIds?: string[];
  confidence?: number | null;
  attributes?: Record<string, any>;
}

interface TemporalGraphNode {
  id: string;
  label: string;
  properties: Record<string, any>;
}

interface TemporalGraphEdge {
  id: string;
  start: string;
  end: string;
  label: string;
  temporalState?: string;
  properties: Record<string, any>;
}

interface TemporalGraphData {
  nodes: TemporalGraphNode[];
  edges: TemporalGraphEdge[];
}

interface TemporalViewport {
  start: number;
  end: number;
}

interface TemporalBounds {
  locatable?: boolean;
  start: number;
  end: number;
}

interface TemporalAdapter {
  sortKey(value: unknown): number;
  extentBounds?(value: unknown): TemporalBounds | null | undefined;
}

function defaultTemporalAdapter(): TemporalAdapter | undefined {
  return globalThis.TimelineTemporal;
}

interface NeighborhoodOptions {
  depth?: number;
  limit?: number;
  /**
   * Optional memo shared by calls over the same, unchanged input (for example one render pass).
   * Create a fresh Map per input snapshot; never reuse it after the model changes.
   */
  cache?: Map<string, unknown>;
}

interface TemporalRelationOccurrence {
  id: string;
  subjectId: string;
  objectId: string;
  predicate: string;
  role?: string;
  placeId: string;
  itemIds: unknown;
  start: number;
  end: number;
}

function getGraphContract() {
  return cloneJson(GRAPH_CONTRACT);
}

function cloneJson(value: unknown): any {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return null;
  }
}

function text(value: unknown, max = 180): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function textList(value: unknown, { maxItems = 48, maxLength = 180 } = {}): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((entry) => text(entry, maxLength)).filter(Boolean))].slice(
    0,
    maxItems,
  );
}

const NON_ENTITY_NODE_TYPES = new Set([
  "action",
  "activity",
  "event",
  "occurrence",
  "process",
  "operation",
  "transaction",
  "interaction",
  "communication",
  "decision",
  "movement",
  "meeting",
  "visit",
  "place",
  "location",
  "date",
  "time",
  "period",
  "geometry",
  "coordinate",
]);

const ENTITY_CONTEXT_KEYS = new Set([
  "time",
  "date",
  "period",
  "start",
  "end",
  "location",
  "place",
  "placeid",
  "geometry",
  "coordinates",
  "latitude",
  "longitude",
  "radius",
  "radiusmeters",
]);

const ACTOR_ENTITY_TYPES = new Set([
  "person",
  "organization",
  "organisation",
  "group",
  "company",
  "corporation",
  "institution",
  "legalentity",
  "juridicalperson",
]);

const ACTOR_OCCURRENCE_KEYS = new Set([
  "birthplace",
  "birthdate",
  "dateofbirth",
  "deathplace",
  "deathdate",
  "dateofdeath",
  "school",
  "education",
  "workplace",
  "employer",
  "employment",
  "profession",
  "occupation",
  "community",
  "association",
  "membership",
  "residence",
  "citizenship",
  "nationality",
  "role",
  "office",
  "appointment",
  "representation",
  "representedentityid",
  "formationdate",
  "foundingdate",
  "dissolutiondate",
]);

const GENERIC_RELATION_KEYS = new Set([
  "relatedto",
  "relationto",
  "associatedwith",
  "associationwith",
  "connectedto",
  "linkedto",
  "linksto",
  "involvedin",
  "involves",
  "involvesobject",
  "participatesin",
  "participatedin",
  "participantof",
  "tookpartin",
  "partof",
  "partofstory",
  "memberof",
  "belongsto",
  "belongto",
  "haspart",
  "contains",
  "containsstory",
  "includes",
  "includesstory",
  "features",
  "protagonistof",
  "presentat",
  "locatedat",
  "occursat",
  "is",
  "was",
  "were",
  "has",
]);

const ACTION_NAME_PATTERN =
  /^(?:called|calls|met|meets|sent|sends|transferred|transfers|paid|pays|visited|visits|arrived|arrives|departed|departs|left|leaves|built|builds|created|creates|attacked|attacks|ordered|orders|warned|warns|approved|approves|authorized|authorizes|signed|signs|moved|moves|travelled|traveled|travels|fled|flees|married|marries|danced|dances|consulted|consults|poisoned|poisons|searched|searches|found|finds|lost|loses|gave|gives|took|takes|received|receives)\b/i;

const ACTION_PREDICATE_PARTICLES = new Set([
  "for",
  "with",
  "to",
  "over",
  "under",
  "through",
  "across",
  "up",
  "down",
  "out",
  "off",
  "away",
  "back",
  "forth",
  "against",
  "around",
]);

const FORBIDDEN_GRAPH_TAXONOMY_KEYS = new Set([
  "category",
  "categoryid",
  "categoryids",
  "categories",
  "group",
  "groupid",
  "groupids",
]);

function semanticKey(value: unknown): string {
  return text(value, 120)
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function entityMentionKey(value: unknown): string {
  return String(value || "")
    .normalize("NFKD")
    .toLocaleLowerCase()
    .replace(/['']s\b/g, "")
    .replace(/['']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function entityMentionVariants(value: unknown): string[] {
  const key = entityMentionKey(value);
  if (!key) return [];
  const variants = new Set([key]);
  const withoutArticle = key.replace(/^(?:the|a|an)\s+/, "");
  if (withoutArticle.length >= 3) variants.add(withoutArticle);
  return [...variants];
}

function itemNarrativeContext(item: any, evidenceById: Map<string, any> | null = null): string {
  if (!item || typeof item !== "object") return "";
  const mediaContext = Array.isArray(item.media)
    ? item.media.map((media) => (typeof media?.alt === "string" ? media.alt : ""))
    : [];
  const evidenceNotes =
    evidenceById instanceof Map
      ? textList(item.evidenceIds, { maxItems: 96, maxLength: 120 })
          .map((id) => evidenceById.get(String(id))?.note)
          .filter((note) => typeof note === "string" && note.trim())
      : [];
  return [
    typeof item.title === "string" ? item.title : "",
    typeof item.description === "string" ? item.description : "",
    ...mediaContext,
    ...evidenceNotes,
  ]
    .filter(Boolean)
    .join(" ");
}

function namedEntityMentions(
  item: any,
  entities: any[],
  evidenceById: Map<string, any> | null = null,
): any[] {
  const context = entityMentionKey(itemNarrativeContext(item, evidenceById));
  if (!context) return [];
  const padded = ` ${context} `;
  const itemStoryId = text(item?.extensions?.narrative?.storyId, 120);
  const groups = new Map();

  for (const entity of Array.isArray(entities) ? entities : []) {
    const id = text(entity?.id, 120);
    if (!id || !validateEntityNode(entity).valid) continue;
    const entityStoryId = text(entity?.attributes?.storyId, 120);
    const canonicalLabel = text(entity?.name || entity?.label || entity?.title, 180);
    const labels = [
      canonicalLabel,
      ...textList(entity?.alternateNames || entity?.aliases, { maxItems: 48, maxLength: 180 }),
    ].filter(Boolean);

    for (const label of labels) {
      const matched = entityMentionVariants(label).some(
        (variant) => variant.length >= 3 && padded.includes(` ${variant} `),
      );
      if (!matched) continue;
      const groupKey = entityMentionKey(label);
      if (!groups.has(groupKey)) {
        groups.set(groupKey, { label: canonicalLabel || label, candidates: [] });
      }
      groups.get(groupKey).candidates.push({ id, storyId: entityStoryId });
    }
  }

  return [...groups.values()]
    .map((group) => {
      const sameStory = itemStoryId
        ? group.candidates.filter((candidate) => candidate.storyId === itemStoryId)
        : [];
      const globalEntities = group.candidates.filter((candidate) => !candidate.storyId);
      const candidates = itemStoryId ? [...sameStory, ...globalEntities] : group.candidates;
      return {
        label: group.label,
        entityIds: [...new Set(candidates.map((candidate) => candidate.id))],
      };
    })
    .filter((mention) => mention.entityIds.length);
}

function graphTaxonomyKeys(raw: any): string[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  const attributes =
    raw.attributes && typeof raw.attributes === "object" && !Array.isArray(raw.attributes)
      ? raw.attributes
      : raw.properties && typeof raw.properties === "object" && !Array.isArray(raw.properties)
        ? raw.properties
        : {};
  return [
    ...new Set(
      [...Object.keys(raw), ...Object.keys(attributes)].filter((key) =>
        FORBIDDEN_GRAPH_TAXONOMY_KEYS.has(semanticKey(key)),
      ),
    ),
  ];
}

function predicateTerms(value: unknown): string[] {
  return text(value, 120)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
}

function temporalEndpointFactKey(endpoint: any, open: boolean): string {
  if (open) return "<open>";
  if (!endpoint || typeof endpoint !== "object") return "";
  const value = text(endpoint.value, 120);
  if (value) return value;
  if (endpoint.certainty === "unknown") {
    return `<unknown:${text(endpoint.earliest, 120)}:${text(endpoint.latest, 120)}:${text(endpoint.sourceText, 120)}>`;
  }
  return "";
}

function temporalFactKey(time: any): string {
  if (!time || typeof time !== "object") return "timeless";
  const type = text(time.type, 24) || "instant";
  const start = temporalEndpointFactKey(time.start, time.openStart === true);
  const end = type === "interval" ? temporalEndpointFactKey(time.end, time.openEnd === true) : "";
  if (!start && type !== "interval") return "timeless";
  return `${type}:${start}->${end}`;
}

function participationFactIdentity(raw: any): [string, string, string] {
  if (!raw || typeof raw !== "object") return ["", "", ""];
  return [
    semanticKey(raw.roleType),
    text(raw.representedEntityId, 120),
    text(raw.organizationId, 120),
  ];
}

function relationshipFactKey(raw: any): string {
  if (!raw || typeof raw !== "object") return "";
  const subjectId = text(raw.subjectId ?? raw.start ?? raw.source, 120);
  const objectId = text(raw.objectId ?? raw.end ?? raw.target, 120);
  const predicate = semanticKey(raw.predicate ?? raw.label ?? raw.type);
  if (!subjectId || !objectId || !predicate) return "";
  return JSON.stringify([
    subjectId,
    predicate,
    objectId,
    semanticKey(raw.role),
    semanticKey(raw.occurrenceType),
    participationFactIdentity(raw.subjectContext),
    participationFactIdentity(raw.objectContext),
    text(raw.placeId || raw.locationId, 120),
    temporalFactKey(raw.time),
  ]);
}

function findDuplicateRelationship(candidate: any, relationships: any[], excludeId = ""): any {
  const key = relationshipFactKey(candidate);
  if (!key) return null;
  return (
    (Array.isArray(relationships) ? relationships : []).find(
      (relationship) =>
        String(relationship?.id || "") !== String(excludeId || "") &&
        relationshipFactKey(relationship) === key,
    ) || null
  );
}

function findMirroredRelationship(candidate: any, relationships: any[], excludeId = ""): any {
  if (!candidate || String(candidate.subjectId || "") === String(candidate.objectId || ""))
    return null;
  const reverseKey = relationshipFactKey({
    ...candidate,
    subjectId: candidate.objectId,
    objectId: candidate.subjectId,
    subjectContext: candidate.objectContext,
    objectContext: candidate.subjectContext,
  });
  if (!reverseKey) return null;
  return (
    (Array.isArray(relationships) ? relationships : []).find(
      (relationship) =>
        String(relationship?.id || "") !== String(excludeId || "") &&
        relationshipFactKey(relationship) === reverseKey,
    ) || null
  );
}

function nameTokens(value: unknown): string[] {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

function withinOneEdit(left: string, right: string): boolean {
  if (left === right) return true;
  if (Math.abs(left.length - right.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      i += 1;
      j += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (left.length > right.length) i += 1;
    else if (left.length < right.length) j += 1;
    else {
      i += 1;
      j += 1;
    }
  }
  return edits + (left.length - i) + (right.length - j) <= 1;
}

/** Same words except one word spelled one letter differently; short labels such as "A" and "B" are distinct. */
function similarSpelling(x: string[], y: string[]): boolean {
  if (x.length !== y.length) return false;
  const differing = x.map((token, index) => [token, y[index] as string]).filter(([a, b]) => a !== b);
  if (differing.length !== 1) return false;
  const [a = "", b = ""] = differing[0] ?? [];
  if (/^\d+$/.test(a) || /^\d+$/.test(b)) return false;
  return a.length >= 4 && b.length >= 4 && withinOneEdit(a, b);
}

/**
 * One entity is one node. Names (display name and alternate names; never the
 * entity's own full name) that normalise to the same words, nest inside each
 * other, or differ by one letter mark two nodes of the same type that are
 * probably one entity drawn twice. `attributes.distinctFrom` lists node ids a
 * reviewer has confirmed are different.
 */
function findNearDuplicateEntities(entities: any[]): NearDuplicateEntityGroup[] {
  const nodes = (Array.isArray(entities) ? entities : [])
    .map((entity) => ({
      id: text(entity?.id, 120),
      type: text(entity?.type, 40),
      names: [entity?.name, ...(Array.isArray(entity?.alternateNames) ? entity.alternateNames : [])]
        .map((name) => nameTokens(name))
        .filter((tokens) => tokens.length > 0),
      distinct: new Set<string>(
        Array.isArray(entity?.attributes?.distinctFrom)
          ? entity.attributes.distinctFrom.map((id: unknown) => text(id, 120))
          : [],
      ),
    }))
    .filter((node) => node.id && node.names.length > 0);
  const parent = new Map<string, string>(nodes.map((node) => [node.id, node.id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root) as string;
    return root;
  };
  const reasons = new Map<string, NearDuplicateEntityGroup["reason"]>();
  const rank = { "same-name": 3, "contained-name": 2, "similar-spelling": 1 } as const;

  // Block candidate pairs instead of comparing every pair: same words, a
  // shared rarest word (containment) or the same words minus one position
  // (one differing word) are the only ways two names can match.
  const candidates = new Set<number>();
  const total = nodes.length;
  const addCandidates = (members: readonly number[] | undefined, self: number) => {
    if (!members) return;
    for (const other of members) {
      if (other === self) continue;
      candidates.add(Math.min(self, other) * total + Math.max(self, other));
    }
  };
  const byFullName = new Map<string, number[]>();
  const byToken = new Map<string, number[]>();
  const byBlank = new Map<string, number[]>();
  const push = (map: Map<string, number[]>, key: string, index: number) => {
    const bucket = map.get(key);
    if (bucket) bucket.push(index);
    else map.set(key, [index]);
  };
  nodes.forEach((node, index) => {
    for (const tokens of node.names) {
      push(byFullName, `${node.type}|${tokens.join(" ")}`, index);
      for (const token of new Set(tokens)) push(byToken, `${node.type}|${token}`, index);
      for (let hole = 0; hole < tokens.length; hole += 1) {
        if ((tokens[hole] as string).length < 4 || /^\d+$/.test(tokens[hole] as string)) continue;
        const rest = tokens.filter((_, position) => position !== hole).join(" ");
        push(byBlank, `${node.type}|${tokens.length}|${hole}|${rest}`, index);
      }
    }
  });
  nodes.forEach((node, index) => {
    for (const tokens of node.names) {
      addCandidates(byFullName.get(`${node.type}|${tokens.join(" ")}`), index);
      for (let hole = 0; hole < tokens.length; hole += 1) {
        if ((tokens[hole] as string).length < 4 || /^\d+$/.test(tokens[hole] as string)) continue;
        const rest = tokens.filter((_, position) => position !== hole).join(" ");
        addCandidates(byBlank.get(`${node.type}|${tokens.length}|${hole}|${rest}`), index);
      }
      if (tokens.length >= 2) {
        let rarest: number[] | undefined;
        for (const token of new Set(tokens)) {
          const members = byToken.get(`${node.type}|${token}`);
          if (!rarest || (members && members.length < rarest.length)) rarest = members;
        }
        addCandidates(rarest, index);
      }
    }
  });
  for (const pair of [...candidates].sort((x, y) => x - y)) {
    {
      const a = Math.floor(pair / total);
      const b = pair % total;
      const left = nodes[a];
      const right = nodes[b];
      if (!left || !right) continue;
      if (left.type !== right.type) continue;
      if (left.distinct.has(right.id) || right.distinct.has(left.id)) continue;
      let reason: NearDuplicateEntityGroup["reason"] | null = null;
      for (const x of left.names) {
        for (const y of right.names) {
          const xs = x.join(" ");
          const ys = y.join(" ");
          let found: NearDuplicateEntityGroup["reason"] | null = null;
          if (xs === ys) found = "same-name";
          else if (
            Math.min(x.length, y.length) >= 2 &&
            (x.every((token) => y.includes(token)) || y.every((token) => x.includes(token)))
          )
            found = "contained-name";
          else if (similarSpelling(x, y)) found = "similar-spelling";
          if (found && (!reason || rank[found] > rank[reason])) reason = found;
        }
      }
      if (!reason) continue;
      parent.set(find(left.id), find(right.id));
      const key = [left.id, right.id].sort().join(" ");
      reasons.set(key, reason);
    }
  }
  const groups = new Map<string, string[]>();
  for (const node of nodes) {
    const root = find(node.id);
    const members = groups.get(root);
    if (members) members.push(node.id);
    else groups.set(root, [node.id]);
  }
  return [...groups.values()]
    .filter((members) => members.length > 1)
    .map((members) => {
      let best: NearDuplicateEntityGroup["reason"] = "similar-spelling";
      for (const [key, reason] of reasons) {
        const [first = "", second = ""] = key.split(" ");
        if (members.includes(first) && members.includes(second) && rank[reason] > rank[best])
          best = reason;
      }
      return { entityIds: members, reason: best };
    });
}

function auditGraphStructure(input: any): GraphAudit {
  const entities = Array.isArray(input?.entities) ? input.entities : [];
  const relationships = Array.isArray(input?.relationships) ? input.relationships : [];
  const entityIds = new Set<string>(
    entities.map((entity) => text(entity?.id, 120)).filter(Boolean),
  );
  const incident = new Set<string>();
  const factGroups = new Map<string, string[]>();
  const mirroredFactPairs: string[][] = [];
  const mirroredSeen = new Set<string>();
  const endpointPairs = new Map<
    string,
    Array<{ id: string; subjectId: string; objectId: string }>
  >();

  for (const relationship of relationships) {
    const subjectId = text(relationship?.subjectId, 120);
    const objectId = text(relationship?.objectId, 120);
    const predicate = text(relationship?.predicate, 120);
    if (
      !subjectId ||
      !objectId ||
      subjectId === objectId ||
      !entityIds.has(subjectId) ||
      !entityIds.has(objectId) ||
      !validateActionPredicate(predicate).valid
    )
      continue;

    incident.add(subjectId);
    incident.add(objectId);

    const key = relationshipFactKey(relationship);
    if (key) {
      const ids = factGroups.get(key);
      if (ids) ids.push(String(relationship.id || ""));
      else factGroups.set(key, [String(relationship.id || "")]);
    }

    const mirrored = findMirroredRelationship(relationship, relationships, relationship.id);
    if (mirrored) {
      const pair = [String(relationship.id || ""), String(mirrored.id || "")].sort();
      const pairKey = pair.join(" ");
      if (!mirroredSeen.has(pairKey)) {
        mirroredSeen.add(pairKey);
        mirroredFactPairs.push(pair);
      }
    }

    const [first, second] = [subjectId, objectId].sort();
    const endpointKey = `${first} ${second}`;
    const endpointRecords = endpointPairs.get(endpointKey);
    const endpointRecord = {
      id: String(relationship.id || ""),
      subjectId,
      objectId,
    };
    if (endpointRecords) endpointRecords.push(endpointRecord);
    else endpointPairs.set(endpointKey, [endpointRecord]);
  }

  const reciprocalActionPairs: Array<{ entityIds: [string, string]; relationshipIds: string[] }> =
    [];
  for (const [endpointKey, records] of endpointPairs) {
    const [first = "", second = ""] = endpointKey.split(" ");
    const forward = records.some(
      (record) => record.subjectId === first && record.objectId === second,
    );
    const reverse = records.some(
      (record) => record.subjectId === second && record.objectId === first,
    );
    if (forward && reverse) {
      reciprocalActionPairs.push({
        entityIds: [first, second] as [string, string],
        relationshipIds: records.map((record) => record.id).filter(Boolean),
      });
    }
  }

  return {
    orphanEntityIds: [...entityIds].filter((id) => !incident.has(id)),
    duplicateFactGroups: [...factGroups.values()].filter((ids) => ids.length > 1),
    mirroredFactPairs,
    reciprocalActionPairs,
    nearDuplicateEntityGroups: findNearDuplicateEntities(entities),
  };
}

function contextPropertyKey(value: unknown): boolean {
  return ENTITY_CONTEXT_KEYS.has(semanticKey(value));
}

function cleanContextFreeAttributes(
  value: unknown,
  { actorContext = false } = {},
): Record<string, any> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const cleaned: Record<string, any> = {};
  for (const [key, entry] of Object.entries(value)) {
    const keySemantic = semanticKey(key);
    if (
      !contextPropertyKey(key) &&
      !(actorContext && ACTOR_OCCURRENCE_KEYS.has(keySemantic)) &&
      !FORBIDDEN_GRAPH_TAXONOMY_KEYS.has(keySemantic)
    ) {
      cleaned[key] = cloneJson(entry);
    }
  }
  return cleaned;
}

export function validateEntityNode(raw: any): ValidationResult {
  const name = text(raw?.name || raw?.label || raw?.title, 180);
  const type = text(raw?.type, 60) || "entity";
  const typeKey = semanticKey(type);
  if (NON_ENTITY_NODE_TYPES.has(typeKey)) {
    return {
      valid: false,
      message: `"${type}" is not an entity-node type. A graph node represents one entity only; actions belong to edge predicates, time belongs to edge.time, and place belongs to edge.placeId.`,
    };
  }
  if (ACTION_NAME_PATTERN.test(name)) {
    return {
      valid: false,
      message: `"${name}" reads like an action. Nodes name one entity only; express the action as an edge predicate.`,
    };
  }
  const attributes = raw?.attributes || raw?.properties;
  if (attributes && typeof attributes === "object" && !Array.isArray(attributes)) {
    const style =
      attributes.style && typeof attributes.style === "object" && !Array.isArray(attributes.style)
        ? attributes.style
        : {};
    const iconCandidate = style.icon ?? attributes.icon;
    if (
      iconCandidate !== undefined &&
      iconCandidate !== null &&
      String(iconCandidate).trim() &&
      !normalizeSemanticIconName(iconCandidate)
    ) {
      return {
        valid: false,
        message: `Unsupported semantic icon “${String(iconCandidate)}”. Use the shared semantic icon vocabulary or leave the icon blank to derive it from entity type.`,
      };
    }

    const invalidKey = Object.keys(attributes).find((key) =>
      ENTITY_CONTEXT_KEYS.has(semanticKey(key)),
    );
    if (invalidKey) {
      return {
        valid: false,
        message: `Node property "${invalidKey}" is spatiotemporal context. Store time on edge.time and place on edge.placeId instead of the entity node.`,
      };
    }

    if (ACTOR_ENTITY_TYPES.has(typeKey)) {
      const occurrenceKey = Object.keys(attributes).find((key) =>
        ACTOR_OCCURRENCE_KEYS.has(semanticKey(key)),
      );
      if (occurrenceKey) {
        return {
          valid: false,
          message: `Actor property "${occurrenceKey}" is historical or role context. Record it as an occurrence/assertion and derive profile summaries from that history.`,
        };
      }
    }
  }
  return { valid: true, message: "" };
}

export function validateActionPredicate(value: unknown): ValidationResult {
  const predicate = text(value, 120);
  if (!predicate)
    return { valid: false, message: "A specific action verb is required for every edge." };
  const key = semanticKey(predicate);
  if (!key || GENERIC_RELATION_KEYS.has(key)) {
    return {
      valid: false,
      message: `"${predicate}" is a generic association, not a specific action. Use a concrete verb such as called, warned, built, transferredTo, acquired, or authorized.`,
    };
  }
  if (
    /^(?:related|associated|connected|linked|involved|participat|member|belong|partof|protagonist|presentat|locatedat|occursat)/.test(
      key,
    )
  ) {
    return {
      valid: false,
      message: `"${predicate}" is too general. Name the concrete action performed by the source toward the target.`,
    };
  }
  if (
    /\b(?:at|near|during|on\s+\d{4}|in\s+\d{4})\b/i.test(predicate) ||
    /(?:At|Near|During|Via|Along|Toward|From|Into|Onto|In)$/.test(predicate) ||
    /\d{4}-\d{2}-\d{2}/.test(predicate)
  ) {
    return {
      valid: false,
      message: `"${predicate}" mixes action with place or time. Keep the label to the action only; select placeId and time separately on the edge.`,
    };
  }
  const terms = predicateTerms(predicate);
  const particle = terms[1];
  if (
    terms.length > 2 ||
    (terms.length === 2 && (!particle || !ACTION_PREDICATE_PARTICLES.has(particle.toLowerCase())))
  ) {
    return {
      valid: false,
      message: `"${predicate}" embeds a noun, instrument, role, cause, or other context in the edge label. Canonical predicates are one action verb, optionally followed by one grammatical particle (for example searchesFor, dancesWith, transferredTo). Model other entities as nodes and time/place/other context as properties.`,
    };
  }
  return { valid: true, message: "" };
}

function normalizeEntity(raw: any, index: number): EntityNode | null {
  if (!raw || typeof raw !== "object") return null;
  if (!validateEntityNode(raw).valid) return null;
  const id = text(raw.id, 120) || `entity-${index + 1}`;
  return {
    id,
    type: text(raw.type, 60) || "entity",
    name: text(raw.name || raw.label || raw.title, 180) || id,
    alternateNames: textList(raw.alternateNames || raw.aliases, { maxItems: 48, maxLength: 180 }),
    identityResolution: ["identified", "unresolved", "disputed"].includes(raw.identityResolution)
      ? raw.identityResolution
      : undefined,
    identifiers: Array.isArray(raw.identifiers) ? cloneJson(raw.identifiers) : [],
    appellations: Array.isArray(raw.appellations) ? cloneJson(raw.appellations) : [],
    semanticMappings: Array.isArray(raw.semanticMappings) ? cloneJson(raw.semanticMappings) : [],
    sourceIds: textList(raw.sourceIds, { maxItems: 96, maxLength: 120 }),
    attributes: cleanContextFreeAttributes(
      normalizeEntityPresentationAttributes(
        raw.properties && typeof raw.properties === "object"
          ? raw.properties
          : raw.attributes && typeof raw.attributes === "object"
            ? raw.attributes
            : {},
      ),
      { actorContext: ACTOR_ENTITY_TYPES.has(semanticKey(raw.type || "entity")) },
    ),
  };
}

function normalizeConfidence(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return Math.min(1, Math.max(0, numeric));
}

function normalizeRelationship(raw: any, index: number, temporal: any): Relationship | null {
  if (!raw || typeof raw !== "object") return null;
  const subjectId = text(raw.subjectId ?? raw.start ?? raw.source, 120);
  const objectId = text(raw.objectId ?? raw.end ?? raw.target, 120);
  const predicate = text(raw.predicate || raw.label || raw.type, 120);
  if (
    !subjectId ||
    !objectId ||
    subjectId === objectId ||
    !validateActionPredicate(predicate).valid
  )
    return null;

  let time = null;
  const sourceTime = raw.time && typeof raw.time === "object" ? raw.time : null;
  if (sourceTime && temporal) {
    const interval =
      sourceTime.type === "interval" ||
      sourceTime.openStart === true ||
      sourceTime.openEnd === true ||
      (sourceTime.end !== null && sourceTime.end !== undefined);
    time = temporal.normalizeExtent(
      sourceTime,
      sourceTime.start?.value || "",
      sourceTime.end?.value || "",
      interval ? "range" : "event",
    );
  }

  return {
    id: text(raw.id, 120) || `relationship-${index + 1}`,
    subjectId,
    objectId,
    predicate,
    role: text(raw.role, 120),
    occurrenceType: text(raw.occurrenceType, 80),
    subjectContext:
      raw.subjectContext &&
      typeof raw.subjectContext === "object" &&
      !Array.isArray(raw.subjectContext)
        ? cloneJson(raw.subjectContext)
        : undefined,
    objectContext:
      raw.objectContext &&
      typeof raw.objectContext === "object" &&
      !Array.isArray(raw.objectContext)
        ? cloneJson(raw.objectContext)
        : undefined,
    semanticMappings: Array.isArray(raw.semanticMappings) ? cloneJson(raw.semanticMappings) : [],
    placeId: text(raw.placeId || raw.locationId, 120),
    itemIds: textList(raw.itemIds || raw.contextItemIds || raw.eventIds, {
      maxItems: 96,
      maxLength: 120,
    }),
    initialState: raw.initialState === "inactive" ? "inactive" : "active",
    time,
    sourceIds: textList(raw.sourceIds, { maxItems: 96, maxLength: 120 }),
    confidence: normalizeConfidence(raw.confidence),
    attributes: cleanContextFreeAttributes(
      raw.properties && typeof raw.properties === "object"
        ? raw.properties
        : raw.attributes && typeof raw.attributes === "object"
          ? raw.attributes
          : {},
    ),
  };
}

const RELATION_CHANGE_OPERATIONS = new Set(["activate", "deactivate", "update"]);

function normalizeRelationChanges(value: unknown): RelationChangeRecord[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 12)
    .map((raw) => {
      if (!raw || typeof raw !== "object") return null;
      const relationshipId = text(raw.relationshipId || raw.edgeId, 120);
      if (!relationshipId) return null;
      const operation = RELATION_CHANGE_OPERATIONS.has(raw.operation) ? raw.operation : "update";
      const predicate = text(raw.predicate, 120);
      if (predicate && !validateActionPredicate(predicate).valid) return null;
      const properties =
        raw.properties && typeof raw.properties === "object" && !Array.isArray(raw.properties)
          ? raw.properties
          : {};
      if (Object.keys(properties).some(contextPropertyKey)) return null;
      return {
        relationshipId,
        operation: operation as "activate" | "deactivate" | "update",
        predicate,
        role: text(raw.role, 120),
        properties: cloneJson(properties),
      };
    })
    .filter(Boolean) as RelationChangeRecord[];
}

function relationChangeIndex(
  input: any,
  temporal: any = defaultTemporalAdapter(),
): Map<string, any[]> {
  const index = new Map();
  for (const item of Array.isArray(input?.items) ? input.items : []) {
    const time = temporal?.sortKey(item.time?.start || item.start);
    if (!Number.isFinite(time)) continue;
    for (const change of normalizeRelationChanges(item.relationChanges)) {
      const record = {
        ...change,
        itemId: item.id,
        itemTitle: item.title || item.id,
        time,
      };
      const key = String(change.relationshipId);
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(record);
    }
  }
  for (const changes of index.values()) {
    changes.sort((a, b) => a.time - b.time || String(a.itemId).localeCompare(String(b.itemId)));
  }
  return index;
}

function relationChangesFor(
  input: any,
  relationshipId: string,
  temporal: any = defaultTemporalAdapter(),
): any[] {
  return relationChangeIndex(input, temporal).get(String(relationshipId)) || [];
}

export function relationshipStateAt(
  input: any,
  relationship: Relationship,
  viewport: any,
  temporal: any = defaultTemporalAdapter(),
  indexedChanges: any[] | null = null,
): RelationshipState {
  const changes = indexedChanges || relationChangesFor(input, relationship.id, temporal);
  const hasViewport = viewport && Number.isFinite(viewport.start) && Number.isFinite(viewport.end);
  const snapshotTime = hasViewport
    ? viewport.start + (viewport.end - viewport.start) / 2
    : Number.POSITIVE_INFINITY;
  let active = relationship.initialState !== "inactive";
  let predicate = relationship.predicate;
  let role = relationship.role || "";
  let attributes = cloneJson(relationship.attributes || {}) || {};

  if (relationship.time && temporal) {
    const bounds = temporal.extentBounds?.(relationship.time);
    if (bounds?.locatable) {
      active = hasViewport ? bounds.end >= viewport.start && bounds.start <= viewport.end : true;
    }
  }

  let changedInWindow = false;
  let lastChange = null;
  for (const change of changes) {
    if (hasViewport && change.time >= viewport.start && change.time <= viewport.end)
      changedInWindow = true;
    if (change.time > snapshotTime) break;
    lastChange = change;
    if (change.operation === "activate") active = true;
    else if (change.operation === "deactivate") active = false;
    else if (change.operation === "update") {
      if (change.predicate) predicate = change.predicate;
      if (change.role) role = change.role;
      attributes = { ...attributes, ...(change.properties || {}) };
    }
  }

  return {
    active,
    changedInWindow,
    predicate,
    role,
    attributes,
    lastChange,
    changes,
  };
}

export function normalizeGraphData(
  input: any,
  temporal: any = defaultTemporalAdapter(),
  spatial: any = globalThis.TimelineSpatial,
): { entities: EntityNode[]; places: any[]; relationships: Relationship[] } {
  const entities = (Array.isArray(input?.entities) ? input.entities : [])
    .map((e: any, i: number) => normalizeEntity(e, i))
    .filter(Boolean);
  const places = spatial?.normalizePlaces?.(input?.places) || [];
  const entityIds = new Set(entities.map((entity) => String(entity.id)));
  const placeIds = new Set(places.map((place) => String(place.id)));
  const relationships = (Array.isArray(input?.relationships) ? input.relationships : [])
    .map((raw: any, index: number) => normalizeRelationship(raw, index, temporal))
    .filter(
      (relationship: Relationship | null) =>
        relationship &&
        entityIds.has(String(relationship.subjectId)) &&
        entityIds.has(String(relationship.objectId)) &&
        (!relationship.subjectContext?.representedEntityId ||
          entityIds.has(String(relationship.subjectContext.representedEntityId))) &&
        (!relationship.subjectContext?.organizationId ||
          entityIds.has(String(relationship.subjectContext.organizationId))) &&
        (!relationship.objectContext?.representedEntityId ||
          entityIds.has(String(relationship.objectContext.representedEntityId))) &&
        (!relationship.objectContext?.organizationId ||
          entityIds.has(String(relationship.objectContext.organizationId))) &&
        (!relationship.placeId || placeIds.has(String(relationship.placeId))),
    );
  return { entities, places, relationships };
}

export function validateGraphInput(
  input: any,
  spatial: any = globalThis.TimelineSpatial,
): string[] {
  const errors: string[] = [];
  const rawEntities = Array.isArray(input?.entities) ? input.entities : [];
  const rawRelationships = Array.isArray(input?.relationships) ? input.relationships : [];
  const rawItems = Array.isArray(input?.items) ? input.items : [];
  const rawStories = Array.isArray(input?.stories) ? input.stories : [];
  const rawPlaces = Array.isArray(input?.places) ? input.places : [];
  const entityIds = new Set<string>();
  const placeIds = new Set<string>();
  const canonicalIds = new Map<string, string>();

  const registerId = (rawId: any, kind: string, label: string): string => {
    const id = text(rawId, 120);
    if (!id) {
      errors.push(
        `${label}: a stable explicit ID is required; generated positional IDs are not canonical.`,
      );
      return "";
    }
    const previous = canonicalIds.get(id);
    if (previous) {
      errors.push(
        `ID "${id}" is reused by ${previous} and ${kind}. Canonical entity, place, chronology, story, and relationship IDs must be unique.`,
      );
    } else {
      canonicalIds.set(id, kind);
    }
    return id;
  };

  rawItems.forEach((item, index) => {
    registerId(item?.id, `chronology item ${index + 1}`, `Chronology item ${index + 1}`);
  });
  rawStories.forEach((story, index) => {
    registerId(story?.id, `story ${index + 1}`, `Story ${index + 1}`);
  });

  rawPlaces.forEach((raw, index) => {
    const label = `Place ${text(raw?.id, 120) || index + 1}`;
    const id = registerId(raw?.id, `place ${index + 1}`, label);
    if (id) placeIds.add(id);
    if (!raw || typeof raw !== "object") {
      errors.push(`${label}: place must be an object.`);
      return;
    }
    const taxonomyKeys = graphTaxonomyKeys(raw);
    if (taxonomyKeys.length) {
      errors.push(
        `${label}: graph/place records cannot carry timeline category/group taxonomy (${taxonomyKeys.join(", ")}). Categories classify chronology items only.`,
      );
    }
    let normalized: { geometry?: unknown } | null = null;
    try {
      normalized = spatial?.normalizePlace?.(raw, index) || null;
    } catch (error) {
      errors.push(`${label}: ${error instanceof Error ? error.message : "invalid geometry."}`);
    }
    if (!normalized?.geometry) {
      errors.push(
        `${label}: canonical place requires Point coordinates or Polygon/MultiPolygon area geometry.`,
      );
    }
  });

  rawEntities.forEach((raw, index) => {
    const label = `Node ${text(raw?.id, 120) || index + 1}`;
    const id = registerId(raw?.id, `entity node ${index + 1}`, label);
    if (id) entityIds.add(id);
    const result = validateEntityNode(raw);
    if (!result.valid) errors.push(`${label}: ${result.message}`);
    const taxonomyKeys = graphTaxonomyKeys(raw);
    if (taxonomyKeys.length) {
      errors.push(
        `${label}: entity nodes cannot carry timeline category/group taxonomy (${taxonomyKeys.join(", ")}). Categories classify chronology items only.`,
      );
    }
  });

  rawRelationships.forEach((raw, index) => {
    if (!raw || typeof raw !== "object") {
      errors.push(`Edge ${index + 1}: edge must be an object.`);
      return;
    }
    const id = registerId(raw.id, `relationship ${index + 1}`, `Edge ${index + 1}`);
    const label = `Edge ${id || index + 1}`;
    const predicate = text(raw.predicate || raw.label || raw.type, 120);
    const predicateResult = validateActionPredicate(predicate);
    if (!predicateResult.valid) errors.push(`${label}: ${predicateResult.message}`);

    const subjectId = text(raw.subjectId || raw.start || raw.source, 120);
    const objectId = text(raw.objectId || raw.end || raw.target, 120);
    if (subjectId && objectId && subjectId === objectId) {
      errors.push(`${label}: source and target must be different entity nodes.`);
    }
    if (!entityIds.has(subjectId))
      errors.push(`${label}: subject/source must reference an entity node.`);
    if (!entityIds.has(objectId))
      errors.push(`${label}: object/target must reference an entity node.`);
  });

  const audit = auditGraphStructure(input);
  for (const ids of audit.duplicateFactGroups) {
    errors.push(
      `Edges ${ids.join(", ")} duplicate one directed action fact. Keep one canonical edge and merge properties.`,
    );
  }
  for (const [first, second] of audit.mirroredFactPairs) {
    errors.push(
      `Edges ${first} and ${second} mirror the same action in opposite directions. Add reverse edges only for genuinely distinct reverse actions.`,
    );
  }
  for (const group of audit.nearDuplicateEntityGroups) {
    errors.push(
      `Nodes ${group.entityIds.join(", ")} look like one entity (${group.reason}). Keep one node, or list the others in attributes.distinctFrom once reviewed.`,
    );
  }
  for (const id of audit.orphanEntityIds) {
    errors.push(
      `Node ${id}: canonical entity is orphaned and must participate in at least one meaningful action edge.`,
    );
  }

  return errors;
}

export function relationshipWindowState(
  relationship: Relationship | null | undefined,
  viewport: TemporalViewport | null | undefined,
  temporal?: TemporalAdapter | null,
): "timeless" | "unknown" | "active" | "inactive" {
  if (!relationship) return "inactive";
  if (!relationship.time) return "timeless";
  const temporalAdapter = temporal ?? defaultTemporalAdapter();
  if (!temporalAdapter) return "unknown";

  const bounds = temporalAdapter.extentBounds?.(relationship.time);
  if (!bounds?.locatable) return "unknown";
  if (!viewport || !Number.isFinite(viewport.start) || !Number.isFinite(viewport.end)) {
    return "active";
  }

  return bounds.end >= viewport.start && bounds.start <= viewport.end ? "active" : "inactive";
}

export function graphForWindow(
  input: unknown,
  viewport: TemporalViewport | null | undefined,
  temporal: TemporalAdapter | undefined = defaultTemporalAdapter(),
): TemporalGraphData {
  const shared = windowGraph(input, viewport, temporal);
  return { ...shared, edges: shared.edges.map(detachEdgeProperties) };
}

function detachEdgeProperties(edge: TemporalGraphEdge): TemporalGraphEdge {
  const properties = edge.properties;
  if (!properties) return edge;
  return {
    ...edge,
    properties: {
      ...properties,
      attributes: cloneJson(properties.attributes),
      lastChange: properties.lastChange ? cloneJson(properties.lastChange) : null,
      changes: cloneJson(properties.changes),
    },
  };
}

/** Window graph whose edge attribute/change objects still alias the model; callers must detach before returning them. */
function windowGraph(
  input: unknown,
  viewport: TemporalViewport | null | undefined,
  temporal: TemporalAdapter | undefined = defaultTemporalAdapter(),
  cache?: Map<string, unknown>,
): TemporalGraphData {
  const inputRecord = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const entities: EntityNode[] = Array.isArray(inputRecord.entities) ? inputRecord.entities : [];
  const relationships: Relationship[] = Array.isArray(inputRecord.relationships)
    ? inputRecord.relationships
    : [];
  let graphData = cache?.get("temporal-graph") as TemporalGraphData | undefined;
  if (!graphData) {
    graphData = toTemporalGraph({ entities, relationships });
    cache?.set("temporal-graph", graphData);
  }
  const states = new Map<string, RelationshipState>();
  const relationshipById = new Map<string, Relationship>(
    relationships.map((relationship): [string, Relationship] => [
      String(relationship.id),
      relationship,
    ]),
  );
  const changesByRelationship = relationChangeIndex(input, temporal);

  for (const relationship of relationships) {
    const derived = relationshipStateAt(
      input,
      relationship,
      viewport,
      temporal,
      changesByRelationship.get(String(relationship.id)) || [],
    );
    states.set(String(relationship.id), derived);
  }

  const edges = graphData.edges
    .map((edge) => {
      const relationship = relationshipById.get(String(edge.id));
      const state = states.get(String(edge.id));
      if (!relationship || !state) return { ...edge, temporalState: "inactive" };

      const structurallyTimeless = !relationship.time && state.changes.length === 0 && state.active;
      const explicitWindowState = relationshipWindowState(
        relationship,
        viewport,
        temporal,
      );
      const temporalState = state.changedInWindow
        ? "changed"
        : structurallyTimeless
          ? "timeless"
          : relationship.time
            ? explicitWindowState === "unknown" && state.active
              ? "unknown"
              : explicitWindowState === "active" && state.active
                ? "active"
                : "inactive"
            : state.active
              ? "active"
              : "inactive";

      return {
        ...edge,
        label: state.predicate,
        temporalState,
        properties: {
          ...edge.properties,
          role: state.role,
          attributes: state.attributes,
          lastChange: state.lastChange,
          changes: state.changes,
        },
      };
    })
    .filter((edge) => edge.temporalState !== "inactive");

  const hasViewport = viewport && Number.isFinite(viewport.start) && Number.isFinite(viewport.end);
  if (!hasViewport) return { ...graphData, edges };

  const visibleNodeIds = new Set<string>();
  for (const edge of edges) {
    visibleNodeIds.add(String(edge.start));
    visibleNodeIds.add(String(edge.end));
  }

  return {
    nodes: graphData.nodes.filter((node) => visibleNodeIds.has(String(node.id))),
    edges,
  };
}

export function neighborhoodGraph(
  input: unknown,
  rootId: unknown,
  viewport: TemporalViewport | null | undefined,
  options: NeighborhoodOptions = {},
): TemporalGraphData {
  const depth = Math.max(0, Math.trunc(options.depth ?? 1));
  const limit = Math.max(1, Math.trunc(options.limit ?? 36));
  const data = windowGraph(input, viewport, undefined, options.cache);
  const nodeById = new Map(data.nodes.map((node) => [String(node.id), node]));
  const root = String(rootId || "");
  if (!root) return { nodes: [], edges: [] };

  const inputRecord = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const items = Array.isArray(inputRecord.items) ? inputRecord.items : [];
  const rootItem = items.find((item) => {
    if (!item || typeof item !== "object") return false;
    return String((item as Record<string, unknown>).id || "") === root;
  });
  const rootItemRecord =
    rootItem && typeof rootItem === "object" ? (rootItem as Record<string, unknown>) : null;
  const rootChangeIds = new Set(
    normalizeRelationChanges(rootItemRecord?.relationChanges).map((change) =>
      String(change.relationshipId),
    ),
  );

  const contextEdges = data.edges.filter((edge) => {
    const itemIds = Array.isArray(edge.properties?.itemIds) ? edge.properties.itemIds : [];
    return (
      String(edge.id) === root ||
      itemIds.some((id) => String(id) === root) ||
      rootChangeIds.has(String(edge.id))
    );
  });

  const selected = new Set<string>();
  if (nodeById.has(root)) selected.add(root);
  for (const edge of contextEdges) {
    selected.add(String(edge.start));
    selected.add(String(edge.end));
  }
  if (!selected.size) return { nodes: [], edges: [] };

  const contextEdgeIds = new Set(contextEdges.map((edge) => String(edge.id)));
  const relevantEdges = data.edges.filter(
    (edge) => edge.temporalState !== "inactive" || contextEdgeIds.has(String(edge.id)),
  );

  let frontier = new Set(selected);
  for (let level = 0; level < depth; level += 1) {
    const next = new Set<string>();
    for (const edge of relevantEdges) {
      const edgeStart = String(edge.start);
      const edgeEnd = String(edge.end);
      if (frontier.has(edgeStart) && !selected.has(edgeEnd)) next.add(edgeEnd);
      if (frontier.has(edgeEnd) && !selected.has(edgeStart)) next.add(edgeStart);
    }

    for (const id of next) {
      if (selected.size >= limit) break;
      selected.add(id);
    }

    frontier = next;
    if (!frontier.size || selected.size >= limit) break;
  }

  return {
    nodes: [...selected]
      .map((id) => nodeById.get(id))
      .filter((node): node is TemporalGraphNode => Boolean(node))
      .map((node) => (options.cache ? cloneJson(node) : node)),
    edges: relevantEdges
      .filter((edge) => selected.has(String(edge.start)) && selected.has(String(edge.end)))
      .map(detachEdgeProperties),
  };
}

export function temporalRelationProjection(
  relationships: unknown,
  temporal?: TemporalAdapter | null,
): TemporalRelationOccurrence[] {
  const projected: TemporalRelationOccurrence[] = [];

  for (const raw of Array.isArray(relationships) ? relationships : []) {
    if (!raw || typeof raw !== "object") continue;
    const relationship = raw as Record<string, unknown>;
    const time =
      relationship.time && typeof relationship.time === "object"
        ? (relationship.time as Record<string, unknown>)
        : null;
    if (!time || !temporal) continue;

    const extent = relationshipOccurrenceExtent(time, (endpoint) => temporal.sortKey(endpoint));
    if (!extent) continue;
    const { start, end } = extent;

    projected.push({
      id: String(relationship.id || ""),
      subjectId: String(relationship.subjectId || ""),
      objectId: String(relationship.objectId || ""),
      predicate: String(relationship.predicate || ""),
      role: relationship.role ? String(relationship.role) : undefined,
      placeId: relationship.placeId ? String(relationship.placeId) : "",
      itemIds: cloneJson(Array.isArray(relationship.itemIds) ? relationship.itemIds : []),
      start,
      end,
    });
  }

  return projected;
}

export function toTemporalGraph({
  entities = [],
  relationships = [],
}: {
  entities?: EntityNode[];
  relationships?: Relationship[];
} = {}): TemporalGraphData {
  const nodes: TemporalGraphNode[] = [];
  const seen = new Set();

  for (const entity of entities) {
    if (!entity?.id || seen.has(entity.id) || !validateEntityNode(entity).valid) continue;
    seen.add(entity.id);
    nodes.push({
      id: entity.id,
      label: entity.name || entity.id,
      properties: {
        timelineType: entity.type || "entity",
        alternateNames: cloneJson(entity.alternateNames || []),
        identifiers: cloneJson(entity.identifiers || []),
        sourceIds: cloneJson(entity.sourceIds || []),
        attributes: cloneJson(entity.attributes || {}),
      },
    });
  }

  const edges = relationships
    .filter(
      (relationship) =>
        seen.has(String(relationship.subjectId)) &&
        seen.has(String(relationship.objectId)) &&
        String(relationship.subjectId) !== String(relationship.objectId) &&
        validateActionPredicate(relationship.predicate).valid,
    )
    .map((relationship) => ({
      id: relationship.id,
      start: relationship.subjectId,
      end: relationship.objectId,
      label: relationship.predicate,
      properties: {
        role: relationship.role || "",
        initialState: relationship.initialState || "active",
        time: cloneJson(relationship.time || null),
        placeId: relationship.placeId || "",
        itemIds: cloneJson(relationship.itemIds || []),
        sourceIds: cloneJson(relationship.sourceIds || []),
        confidence: relationship.confidence ?? null,
        attributes: cloneJson(relationship.attributes || {}),
      },
    }));

  return { nodes, edges };
}

export function migrateLegacySpatialModel(
  input: any,
  spatial: any = globalThis.TimelineSpatial,
): any {
  const migrated = cloneJson(input) || {};
  const rawEntities = Array.isArray(migrated.entities) ? migrated.entities : [];
  const legacyPlaceEntities = rawEntities.filter((entity) =>
    ["place", "location"].includes(semanticKey(entity?.type)),
  );
  const places = spatial?.normalizePlaces?.(migrated.places) || [];
  const placeByKey = new Map(places.map((place) => [JSON.stringify(place.geometry), place]));
  const placeByLegacyId = new Map();

  const addPlace = (raw: any, preferredId = ""): any => {
    if (!spatial?.normalizePlace) return null;
    const candidate = spatial.normalizePlace(
      {
        id: preferredId || raw?.id,
        name: raw?.name || raw?.label || "Place",
        geographicIdentifier: raw?.geographicIdentifier || raw?.attributes?.geographicIdentifier,
        address: raw?.address || raw?.attributes?.address,
        geometry: raw?.geometry || raw?.attributes?.geometry,
        radiusMeters:
          raw?.radiusMeters ?? raw?.attributes?.radiusMeters ?? raw?.attributes?.accuracyMeters,
        icon: raw?.icon || raw?.attributes?.icon || "place",
        markerShape: raw?.markerShape || raw?.attributes?.markerShape || "pin",
        style: raw?.style || raw?.mapStyle || raw?.attributes?.style || {},
        attributes: raw?.attributes || {},
      },
      places.length,
    );
    if (!candidate) return null;
    const key = JSON.stringify(candidate.geometry);
    const existing = placeByKey.get(key);
    if (existing) return existing;
    places.push(candidate);
    placeByKey.set(key, candidate);
    return candidate;
  };

  for (const entity of legacyPlaceEntities) {
    const place = addPlace(entity, text(entity.id, 120));
    if (place) placeByLegacyId.set(String(entity.id), place.id);
  }

  migrated.entities = rawEntities.filter(
    (entity) => !["place", "location"].includes(semanticKey(entity?.type)),
  );
  const entityIds = new Set(migrated.entities.map((entity) => String(entity?.id || "")));

  migrated.relationships = (Array.isArray(migrated.relationships) ? migrated.relationships : [])
    .map((raw: any) => {
      if (!raw || typeof raw !== "object") return raw;
      const relationship = { ...raw };
      let subjectId = text(
        relationship.subjectId ?? relationship.start ?? relationship.source,
        120,
      );
      let objectId = text(relationship.objectId ?? relationship.end ?? relationship.target, 120);

      if (placeByLegacyId.has(subjectId)) {
        subjectId = objectId;
      }
      if (placeByLegacyId.has(objectId)) {
        objectId = subjectId;
      }

      relationship.subjectId = subjectId;
      relationship.objectId = objectId;
      return relationship;
    })
    .filter(
      (relationship) =>
        relationship &&
        entityIds.has(String(relationship.subjectId || "")) &&
        entityIds.has(String(relationship.objectId || "")),
    );

  migrated.places = places;
  return migrated;
}

/** @deprecated Use toTemporalGraph; this alias only serializes canonical graph data. */
export const toOrbGraph = toTemporalGraph;

export const TimelineGraph = Object.freeze({
  GRAPH_CONTRACT_VERSION,
  GRAPH_MODEL_RULES,
  getGraphContract,
  auditGraphStructure,
  findNearDuplicateEntities,
  findDuplicateRelationship,
  findMirroredRelationship,
  relationshipFactKey,
  graphForWindow,
  migrateLegacySpatialModel,
  normalizeGraphData,
  namedEntityMentions,
  itemNarrativeContext,
  validateGraphInput,
  validateActionPredicate,
  validateEntityNode,
  contextPropertyKey,
  normalizeRelationChanges,
  neighborhoodGraph,
  relationshipStateAt,
  relationshipWindowState,
  temporalRelationProjection,
  toTemporalGraph,
  toOrbGraph: toTemporalGraph,
});
