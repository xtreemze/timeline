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
- Use only fragments the host lists (id, sourceId and text copied unchanged; ids look like source-1#p2). Fragments you write yourself stay unverified candidates.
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
  | "unknown-source"
  | "unverified-fragment"
  | "subject-not-in-quote"
  | "object-not-in-quote"
  | "ambiguous-subject"
  | "ambiguous-object"
  | "ambiguous-place"
  | "ambiguous-date"
  | "precision-mismatch"
  | "relationship-id-taken"
  | "self-edge"
  | "verb-in-name";
/**
 * `supported` means only: the quote matches a host-resolved source fragment at
 * a recorded locator, the claim's endpoints, date and place appear in that
 * quote, and no name is ambiguous. It is never factual acceptance; a person must
 * still verify the claim against the source.
 * `candidate` lacks independently resolved fragment provenance and is never
 * promoted into operations.
 */
export type ClaimVerdict = "supported" | "candidate" | "unsupported" | "invalid";

export interface ReconciledName {
  readonly name: string;
  readonly existingId: string | null;
  readonly reason: string | null;
  /** Every existing record that matched; more than one means the name is ambiguous. */
  readonly candidates: string[];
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
  readonly relationships?: readonly { readonly id: string }[];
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

const PRECISIONS = ["year", "month", "day", "hour", "minute", "second"] as const;

function valuePrecision(value: string): (typeof PRECISIONS)[number] | null {
  if (/^\d{4}$/.test(value)) return "year";
  if (/^\d{4}-\d{2}$/.test(value)) return "month";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return "day";
  if (/^\d{4}-\d{2}-\d{2}T\d{2}$/.test(value)) return "hour";
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return "minute";
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) return "second";
  return null;
}

/**
 * The quote must state the date at the claimed precision. More than one distinct
 * year in the quote is ambiguous and fails closed.
 */
function quoteStatesDate(quote: string, value: string): "yes" | "no" | "ambiguous" {
  const match = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?(?:T(\d{2})(?::(\d{2}))?)?/.exec(value);
  if (!match) return "no";
  const haystack = squash(quote);
  const years = new Set(haystack.match(/\b(1[5-9]\d{2}|20\d{2})\b/g) ?? []);
  if (years.size > 1) return "ambiguous";
  const [, year, month, day, hour, minute] = match;
  if (!year || !haystack.includes(year)) return "no";
  if (month) {
    const names = MONTHS[Number(month) - 1] ?? [];
    const ok =
      names.some((name) => haystack.includes(name)) ||
      haystack.includes(`${year}-${month}`) ||
      new RegExp(`\\b0?${Number(month)}[/.-]`).test(haystack);
    if (!ok) return "no";
  }
  if (day && !new RegExp(`\\b0?${Number(day)}\\b`).test(haystack)) return "no";
  if (hour && !new RegExp(`\\b0?${Number(hour)}[:h.]?${minute ?? ""}`).test(haystack)) return "no";
  return "yes";
}

function reconcile(name: string, records: readonly NamedRecord[]): ReconciledName {
  const candidates: { id: string; reason: string }[] = [];
  for (const record of records) {
    if (!record.name) continue;
    const reason = nameMatchReason(name, record.name);
    if (reason) candidates.push({ id: record.id, reason });
  }
  const ids = candidates.map((candidate) => candidate.id);
  const [only] = candidates;
  return candidates.length === 1 && only
    ? { name, existingId: only.id, reason: only.reason, candidates: ids }
    : { name, existingId: null, reason: null, candidates: ids };
}

const looksLikeVerbName = (name: string): boolean =>
  /\b(warned|warns|replied|replies|killed|kills|met|meets|went|goes)\b/i.test(name);

/** Host-owned source retrieval result; never take these records from a model draft. */
export interface VerifiedStoryFragment {
  readonly id: string;
  readonly sourceId: string;
  readonly locator: string;
  readonly text: string;
}

export interface StoryDraftSourceContext {
  readonly verifiedFragments?: readonly VerifiedStoryFragment[];
}

interface FragmentInfo {
  readonly text: string;
  readonly sourceId: string | null;
  readonly locator: string | null;
}

function reviewClaim(
  raw: unknown,
  fragments: Map<string, FragmentInfo>,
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
  else if (!fragment.text.includes(quote)) flags.push("quote-not-in-fragment");
  if (fragment && !fragment.sourceId) flags.push("no-source");
  else if (fragment?.sourceId && !(project.sources ?? []).some((s) => s.id === fragment.sourceId)) {
    flags.push("unknown-source");
  } else if (fragment && !fragment.locator) {
    flags.push("unverified-fragment");
  }
  const quoted = squash(quote);
  const subject = reconcile(subjectName, project.entities ?? []);
  const object = reconcile(objectName, project.entities ?? []);
  if (!quoted.includes(squash(subjectName))) flags.push("subject-not-in-quote");
  if (!quoted.includes(squash(objectName))) flags.push("object-not-in-quote");
  if (subject.candidates.length > 1) flags.push("ambiguous-subject");
  if (object.candidates.length > 1) flags.push("ambiguous-object");
  const date = isObject(raw["date"]) ? raw["date"] : null;
  const dateValue = date ? text(date["value"]) : null;
  if (!dateValue) flags.push("undated");
  else {
    const stated = quoteStatesDate(quote, dateValue);
    if (stated === "no") flags.push("date-not-in-fragment");
    if (stated === "ambiguous") flags.push("ambiguous-date");
    const declared = text(date?.["precision"]);
    if (declared !== null && declared !== valuePrecision(dateValue)) flags.push("precision-mismatch");
    if (valuePrecision(dateValue) === null) flags.push("precision-mismatch");
  }
  const placeName = text(raw["place"]);
  const place = placeName ? reconcile(placeName, project.places ?? []) : null;
  if (placeName && !quoted.includes(squash(placeName))) flags.push("place-not-in-fragment");
  if (place && place.candidates.length > 1) flags.push("ambiguous-place");
  const sameEndpoint =
    squash(subjectName) === squash(objectName) ||
    (subject.existingId !== null && subject.existingId === object.existingId);
  if (sameEndpoint) flags.push("self-edge");
  if (looksLikeVerbName(subjectName) || looksLikeVerbName(objectName)) flags.push("verb-in-name");
  const blocking: ClaimFlag[] = [
    "unknown-fragment",
    "quote-not-in-fragment",
    "subject-not-in-quote",
    "object-not-in-quote",
    "ambiguous-subject",
    "ambiguous-object",
    "ambiguous-place",
    "ambiguous-date",
    "precision-mismatch",
    "date-not-in-fragment",
    "place-not-in-fragment",
    "self-edge",
    "verb-in-name",
  ];
  const verdict: ClaimVerdict = flags.some((flag) => blocking.includes(flag))
    ? "unsupported"
    : flags.includes("no-source") || flags.includes("unknown-source") || flags.includes("unverified-fragment")
      ? "candidate"
      : "supported";
  return { id, verdict, flags, subject, object, place };
}

export function reviewStoryDraft(
  project: ProjectInput,
  draft: unknown,
  context: StoryDraftSourceContext = {},
): StoryDraftReview {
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
  if (!text(project.projectKey)) return failed(["project: projectKey is required"]);
  if (!Number.isInteger(project.revision) || (project.revision as number) < 0) {
    return failed(["project: a numeric revision is required"]);
  }

  const errors: string[] = [];
  const fragments = new Map<string, FragmentInfo>();
  for (const fragment of draft["fragments"]) {
    if (!isObject(fragment)) continue;
    const id = text(fragment["id"]);
    const body = text(fragment["text"]);
    if (!id || !body) continue;
    if (fragments.has(id)) {
      errors.push(`fragments: duplicate id ${id}`);
      continue;
    }
    const sourceId = text(fragment["sourceId"]);
    // Only the host can supply an independent retrieval result. A matching source
    // metadata ID alone does not establish that the draft text came from that source.
    const matches = (context.verifiedFragments ?? []).filter(
      (verified) =>
        verified.id === id &&
        verified.sourceId === sourceId &&
        verified.text === body &&
        Boolean(text(verified.locator)),
    );
    const locator = matches.length === 1 ? text(matches[0]?.locator) : null;
    fragments.set(id, { text: body, sourceId, locator });
  }
  const seen = new Set<string>();
  for (const raw of draft["claims"]) {
    const id = isObject(raw) ? text(raw["id"]) : null;
    if (!id) continue;
    if (seen.has(id)) errors.push(`claims: duplicate id ${id}`);
    seen.add(id);
  }
  if (errors.length > 0) return failed(errors);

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

  const operations: Json[] = [];
  const unresolvedFacts: Json[] = [];
  const fragmentOf = new Map<string, string | null>();
  for (const raw of draft["claims"]) {
    if (isObject(raw) && text(raw["id"])) {
      fragmentOf.set(text(raw["id"]) as string, fragments.get(text(raw["fragmentId"]) ?? "")?.sourceId ?? null);
    }
  }
  const knownSource = (id: string | null | undefined): string[] =>
    id && (project.sources ?? []).some((source) => source.id === id) ? [id] : [];
  for (const claim of claims) {
    const sourceIds = knownSource(fragmentOf.get(claim.id));
    if (claim.verdict === "supported" && claim.flags.includes("undated")) {
      unresolvedFacts.push({
        id: `draft-${claim.id}-undated`,
        question: `What date does the source give for claim ${claim.id}?`,
        note: "The quote states no date; none was invented.",
        ...(sourceIds.length ? { sourceIds } : {}),
      });
    }
    if (claim.verdict !== "supported") {
      unresolvedFacts.push({
        id: `draft-${claim.id}-${claim.verdict}`,
        question: `Is claim ${claim.id} supported by a source in the project?`,
        note: `Verdict ${claim.verdict}; flags: ${claim.flags.join(", ") || "none"}. Not promoted into operations.`,
        ...(sourceIds.length ? { sourceIds } : {}),
      });
    }
  }
  for (const claim of claims) {
    if (claim.verdict === "supported" && claim.place && !claim.place.existingId) {
      unresolvedFacts.push({
        id: `draft-${claim.id}-place`,
        question: `Which place record is "${claim.place.name}" in claim ${claim.id}? No coordinates were invented.`,
        note: "The place is kept as attributes.placeName until a place record with geometry exists.",
      });
    }
  }
  for (const group of contradictions) {
    unresolvedFacts.push({
      id: `draft-contradiction-${group.claimIds.join("-")}`,
      question: `Which of claims ${group.claimIds.join(" and ")} does the evidence support?`,
      note: "The draft marks these claims as contradicting each other; neither was resolved.",
    });
  }

  const entityIds = new Map<string, string>();
  const usedIds = new Set([...(project.entities ?? []), ...(project.places ?? [])].map((r) => r.id));
  const relationshipIds = new Set((project.relationships ?? []).map((r) => r.id));
  const ensure = (
    name: ReconciledName,
    collection: "entities",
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
    operations.push({
      op: "create",
      collection,
      record: {
        id,
        type: "entity",
        name: name.name,
        alternateNames: [],
        sourceIds: [],
        attributes: { basis: "draft-unverified" },
      },
    });
    return id;
  };

  for (const raw of draft["claims"]) {
    if (!isObject(raw)) continue;
    const reviewed = byId.get(text(raw["id"]) ?? "");
    if (!reviewed || reviewed.verdict !== "supported") continue;
    let relId = `rel-${slug(reviewed.id)}`;
    for (let n = 2; relationshipIds.has(relId); n += 1) relId = `rel-${slug(reviewed.id)}-${n}`;
    relationshipIds.add(relId);
    const subjectId = ensure(reviewed.subject as ReconciledName, "entities", entityIds);
    const objectId = ensure(reviewed.object as ReconciledName, "entities", entityIds);
    const fragment = fragments.get(text(raw["fragmentId"]) ?? "");
    const sourceId = fragment?.sourceId ?? null;
    const date = isObject(raw["date"]) ? raw["date"] : null;
    const value = date ? text(date["value"]) : null;
    operations.push({
      op: "create",
      collection: "relationships",
      record: {
        id: relId,
        subjectId,
        predicate: text(raw["predicate"]),
        objectId,
        itemIds: [],
        sourceIds: sourceId ? [sourceId] : [],
        confidence: null,
        time: value
          ? { type: "instant", start: { value, precision: valuePrecision(value) } }
          : null,
        attributes: {
          basis: "draft-quote-unverified",
          sourceQuote: text(raw["quote"]),
          sourceLocator: fragment?.locator,
          ...(reviewed.place && !reviewed.place.existingId ? { placeName: reviewed.place.name } : {}),
        },
        ...(reviewed.place?.existingId ? { placeId: reviewed.place.existingId } : {}),
      },
    });
  }

  const rejected = claims.filter((claim) => claim.verdict !== "supported");
  const proposal: Json = {
    $schema: "https://xtreemze.github.io/timeline/schemas/lum-change-proposal-v1.schema.json",
    format: "lum-change-proposal",
    version: 1,
    projectKey: project.projectKey,
    expectedRevision: project.revision,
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
