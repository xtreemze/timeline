/**
 * Deterministic review of an LLM-proposed story draft.
 *
 * The model is a proposer. This module never mutates a project: it checks every
 * claim against the exact source fragment it cites, reconciles names with the
 * existing project, keeps contradictions visible, and emits a
 * `lum-change-proposal` that still needs strict validation and user approval.
 */
import { nameMatchReason } from "./project-fact-audit.ts";

export const STORY_DRAFT_FORMAT = "lum-story-draft";
export const STORY_DRAFT_VERSION = 1;

export const STORY_DRAFT_GUIDANCE = `Lūm story draft (format ${STORY_DRAFT_FORMAT}, version ${STORY_DRAFT_VERSION}). You are a proposer; nothing you write changes the project.
Output one JSON object: {format, version, title, description?, generation?{provider,model}, fragments[{id,sourceId?,text}], claims[{id,fragmentId,quote,subject,predicate,object,date?{value,precision},place?,significance?,contradicts?[claimId]}]}.
Rules:
- Subjects, objects and places are nouns (people, groups, organizations, places). Never put a verb in a name.
- A predicate is a directed action, subject to object, in the third person present (warns, replies). Do not mix time or place into it. No self-edges.
- Time and place belong to the claim, not the predicate or name.
- Copy an exact quote from the fragment for every claim. Do not paraphrase the quote.
- Do not invent dates, times, places or coordinates. Omit a field the fragment does not state. Give ISO 8601 values at the precision the source states (year, month, day, hour, minute).
- Preserve uncertainty. If sources disagree, add both claims and list the other id in contradicts. Do not pick a winner.
- Distinguish what a source says from what you infer. Only source statements may become claims.
- Story order is the order of claims; the story does not replace chronology.
Never include credentials or secrets.`;

type Json = Record<string, unknown>;
export type ClaimFlag =
  | "undated"
  | "quote-not-in-fragment"
  | "unknown-fragment"
  | "date-not-in-fragment"
  | "place-not-in-fragment"
  | "contradicted"
  | "no-source"
  | "self-edge"
  | "verb-in-name";
export type ClaimVerdict = "supported" | "unsupported" | "invalid";

export interface ReconciledName {
  readonly name: string;
  readonly existingId: string | null;
  readonly reason: string | null;
}

export interface ReviewedClaim {
  readonly id: string;
  readonly verdict: ClaimVerdict;
  readonly flags: ClaimFlag[];
  readonly subject: ReconciledName | null;
  readonly object: ReconciledName | null;
  readonly place: ReconciledName | null;
}

export interface StoryDraftReview {
  readonly ok: boolean;
  readonly errors: string[];
  readonly claims: ReviewedClaim[];
  readonly contradictions: { claimIds: string[] }[];
  readonly proposal: Json | null;
}

interface NamedRecord {
  readonly id: string;
  readonly name?: string;
}
interface ProjectInput {
  readonly projectKey?: string;
  readonly revision?: number;
  readonly entities?: readonly NamedRecord[];
  readonly places?: readonly NamedRecord[];
  readonly sources?: readonly { readonly id: string }[];
}

const MONTHS = [
  ["january", "enero", "januari"],
  ["february", "febrero", "februari"],
  ["march", "marzo", "mars"],
  ["april", "abril", "april"],
  ["may", "mayo", "maj"],
  ["june", "junio", "juni"],
  ["july", "julio", "juli"],
  ["august", "agosto", "augusti"],
  ["september", "septiembre", "september"],
  ["october", "octubre", "oktober"],
  ["november", "noviembre", "november"],
  ["december", "diciembre", "december"],
];

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;
const squash = (value: string): string => value.replace(/\s+/g, " ").toLowerCase();

function slug(value: string): string {
  return (
    value
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "item"
  );
}

/** True when the fragment states the date's year, and month and day where the precision asks. */
function fragmentStatesDate(fragment: string, value: string): boolean {
  const match = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(value);
  if (!match) return false;
  const haystack = squash(fragment);
  if (value && haystack.includes(value.toLowerCase())) return true;
  const [, year, month, day] = match;
  if (!year || !haystack.includes(year)) return false;
  if (month) {
    const names = MONTHS[Number(month) - 1] ?? [];
    const monthOk =
      names.some((name) => haystack.includes(name)) ||
      haystack.includes(`${year}-${month}`) ||
      new RegExp(`\\b0?${Number(month)}[/.-]`).test(haystack);
    if (!monthOk) return false;
  }
  if (day && !new RegExp(`\\b0?${Number(day)}\\b`).test(haystack)) return false;
  return true;
}

function reconcile(name: string, records: readonly NamedRecord[]): ReconciledName {
  for (const record of records) {
    if (!record.name) continue;
    const reason = nameMatchReason(name, record.name);
    if (reason) return { name, existingId: record.id, reason };
  }
  return { name, existingId: null, reason: null };
}

const looksLikeVerbName = (name: string): boolean =>
  /\b(warned|warns|replied|replies|killed|kills|met|meets|went|goes)\b/i.test(name);

function reviewClaim(
  raw: unknown,
  fragments: Map<string, { text: string; sourceId: string | null }>,
  project: ProjectInput,
): ReviewedClaim {
  const id = isObject(raw) ? (text(raw["id"]) ?? "?") : "?";
  const invalid = (): ReviewedClaim => ({
    id,
    verdict: "invalid",
    flags: [],
    subject: null,
    object: null,
    place: null,
  });
  if (!isObject(raw)) return invalid();
  const fragmentId = text(raw["fragmentId"]);
  const quote = text(raw["quote"]);
  const subjectName = text(raw["subject"]);
  const objectName = text(raw["object"]);
  const predicate = text(raw["predicate"]);
  if (!text(raw["id"]) || !fragmentId || !quote || !subjectName || !objectName || !predicate) {
    return invalid();
  }
  const flags: ClaimFlag[] = [];
  const fragment = fragments.get(fragmentId);
  if (!fragment) flags.push("unknown-fragment");
  else if (!squash(fragment["text"]).includes(squash(quote))) flags.push("quote-not-in-fragment");
  if (fragment && !fragment["sourceId"]) flags.push("no-source");
  const date = isObject(raw["date"]) ? raw["date"] : null;
  const dateValue = date ? text(date["value"]) : null;
  if (!dateValue) flags.push("undated");
  else if (fragment && !fragmentStatesDate(fragment["text"], dateValue)) {
    flags.push("date-not-in-fragment");
  }
  const placeName = text(raw["place"]);
  if (placeName && fragment && !squash(fragment["text"]).includes(squash(placeName))) {
    flags.push("place-not-in-fragment");
  }
  if (squash(subjectName) === squash(objectName)) flags.push("self-edge");
  if (looksLikeVerbName(subjectName) || looksLikeVerbName(objectName)) flags.push("verb-in-name");
  const blocking: ClaimFlag[] = [
    "unknown-fragment",
    "quote-not-in-fragment",
    "date-not-in-fragment",
    "place-not-in-fragment",
    "self-edge",
    "verb-in-name",
  ];
  const verdict: ClaimVerdict = flags.some((flag) => blocking.includes(flag))
    ? "unsupported"
    : "supported";
  return {
    id,
    verdict,
    flags,
    subject: reconcile(subjectName, project.entities ?? []),
    object: reconcile(objectName, project.entities ?? []),
    place: placeName ? reconcile(placeName, project.places ?? []) : null,
  };
}

export function reviewStoryDraft(project: ProjectInput, draft: unknown): StoryDraftReview {
  const failed = (errors: string[]): StoryDraftReview => ({
    ok: false,
    errors,
    claims: [],
    contradictions: [],
    proposal: null,
  });
  if (!isObject(draft)) return failed(["draft: expected an object"]);
  if (draft["format"] !== STORY_DRAFT_FORMAT) return failed([`format: expected ${STORY_DRAFT_FORMAT}`]);
  if (draft["version"] !== STORY_DRAFT_VERSION) return failed([`version: expected ${STORY_DRAFT_VERSION}`]);
  if (!Array.isArray(draft["claims"])) return failed(["claims: expected an array"]);
  if (!Array.isArray(draft["fragments"])) return failed(["fragments: expected an array"]);

  const fragments = new Map<string, { text: string; sourceId: string | null }>();
  for (const fragment of draft["fragments"]) {
    if (!isObject(fragment)) continue;
    const id = text(fragment["id"]);
    const body = text(fragment["text"]);
    if (id && body) fragments.set(id, { text: body, sourceId: text(fragment["sourceId"]) });
  }

  const claims = draft["claims"].map((claim) => reviewClaim(claim, fragments, project));
  const byId = new Map(claims.map((claim) => [claim.id, claim]));
  const contradictions: { claimIds: string[] }[] = [];
  for (const raw of draft["claims"]) {
    if (!isObject(raw) || !Array.isArray(raw["contradicts"])) continue;
    const id = text(raw["id"]);
    for (const other of raw["contradicts"]) {
      if (!id || typeof other !== "string" || !byId.has(other)) continue;
      const claimIds = [other, id].sort();
      if (!contradictions.some((c) => c.claimIds.join() === claimIds.join())) {
        contradictions.push({ claimIds });
      }
      for (const key of claimIds) {
        const reviewed = byId.get(key);
        if (reviewed && !reviewed.flags.includes("contradicted")) reviewed.flags.push("contradicted");
      }
    }
  }

  const accepted = draft["claims"].filter(
    (raw): raw is Json => isObject(raw) && byId.get(text(raw["id"]) ?? "")?.verdict === "supported",
  );
  const operations: Json[] = [];
  const unresolvedFacts: Json[] = [];
  const entityIds = new Map<string, string>();
  const placeIds = new Map<string, string>();
  const usedIds = new Set([...(project.entities ?? []), ...(project.places ?? [])].map((r) => r.id));
  const ensure = (
    name: ReconciledName,
    collection: "entities" | "places",
    ids: Map<string, string>,
  ): string => {
    if (name.existingId) return name.existingId;
    const key = squash(name.name);
    const known = ids.get(key);
    if (known) return known;
    let id = slug(name.name);
    for (let n = 2; usedIds.has(id); n += 1) id = `${slug(name.name)}-${n}`;
    usedIds.add(id);
    ids.set(key, id);
    operations.push({ op: "create", collection, record: { id, name: name.name } });
    return id;
  };
  const knownSources = new Set((project.sources ?? []).map((source) => source.id));
  accepted.forEach((raw) => {
    const reviewed = byId.get(text(raw["id"]) ?? "") as ReviewedClaim;
    const subjectId = ensure(reviewed.subject as ReconciledName, "entities", entityIds);
    const objectId = ensure(reviewed.object as ReconciledName, "entities", entityIds);
    const fragment = fragments.get(text(raw["fragmentId"]) ?? "");
    const sourceId = fragment?.sourceId ?? null;
    const date = isObject(raw["date"]) ? raw["date"] : null;
    const value = date ? text(date["value"]) : null;
    if (reviewed.flags.includes("undated")) {
      unresolvedFacts.push({ claimId: reviewed.id, reason: "undated", note: "No date stated in the source fragment." });
    }
    if (sourceId && !knownSources.has(sourceId)) {
      unresolvedFacts.push({ claimId: reviewed.id, reason: "source-not-in-project", sourceId });
    }
    operations.push({
      op: "create",
      collection: "relationships",
      record: {
        id: `rel-${slug(reviewed.id)}`,
        subjectId,
        predicate: text(raw["predicate"]),
        objectId,
        itemIds: [],
        sourceIds: sourceId && knownSources.has(sourceId) ? [sourceId] : [],
        confidence: raw["uncertain"] === true ? 0.5 : 1,
        time: value
          ? {
              type: "instant",
              start: {
                value,
                ...(text(date?.["precision"]) ? { precision: text(date?.["precision"]) } : {}),
              },
            }
          : null,
        attributes: {
          basis: "source-statement",
          sourceQuote: text(raw["quote"]),
          ...(reviewed.place
            ? { placeName: reviewed.place.name, placeId: ensure(reviewed.place, "places", placeIds) }
            : {}),
        },
      },
    });
  });

  const rejected = claims.filter((claim) => claim.verdict !== "supported");
  const proposal: Json = {
    format: "lum-change-proposal",
    version: 1,
    projectKey: project.projectKey ?? "",
    expectedRevision: project.revision ?? 0,
    verificationRequired: true,
    instruction: text(draft["title"]) ?? "Reviewed story draft",
    unresolvedFacts,
    operations,
    ...(isObject(draft["generation"]) ? { generation: draft["generation"] } : {}),
  };
  return {
    ok: rejected.length === 0,
    errors: rejected.map((claim) => `claim ${claim.id}: ${claim.verdict}`),
    claims,
    contradictions,
    proposal,
  };
}
