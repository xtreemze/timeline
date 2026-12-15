/**
 * Legal-case evaluation profile (docs/LEGAL-CASE-EVALUATION-PROFILE.md), first slice.
 *
 * An application-level view over a project. It is not a canonical collection: nothing here is
 * written into project JSON. It keeps apart what happened (occurrences), what a source says
 * (citations with pinpoints), and the legal questions asked of them (issues), and it checks:
 *  - citations resolve to a source, carry a pinpoint and a typed relation;
 *  - a provision version is in force on the date it is applied (no silent retroactive law);
 *  - an occurrence carries no legal characterization;
 *  - a disposition comes from the competent authority;
 *  - service and receipt times that are unknown stay unknown;
 *  - a review is not complete without a counterclaim, limitations and an independent reviewer.
 *
 * It decides no legal outcome, probability or admissibility, and accepts nothing automatically.
 */

type Rec = Readonly<Record<string, unknown>>;

export type CitationRelation = "supports" | "contradicts" | "contextualizes" | "mentions";
const RELATIONS: readonly string[] = ["supports", "contradicts", "contextualizes", "mentions"];

export interface LegalCitation {
  readonly sourceId: string;
  readonly locator: { readonly kind: string; readonly value: string } | null;
  readonly relation: CitationRelation | string;
}

export interface LegalInterpretation {
  readonly id: string;
  readonly stance: "favorable" | "opposing" | "neutral";
  readonly summary: string;
  readonly assumptions: readonly string[];
  readonly citations: readonly LegalCitation[];
}

export interface LegalIssue {
  readonly id: string;
  readonly question: string;
  readonly authorityId: string;
  readonly competence: { readonly authorityId: string; readonly remedy: string };
  readonly provisionVersionIds: readonly string[];
  readonly applicableDate: string;
  readonly materialOccurrenceIds: readonly string[];
  readonly interpretations: readonly LegalInterpretation[];
  readonly decision?: {
    readonly occurrenceId: string;
    readonly authorityId: string;
    /** A key present with null means the time is unknown; a missing key was never asserted. */
    readonly timing: Readonly<
      Record<string, { readonly value: string; readonly precision: string } | null>
    >;
  };
  readonly disposition?: {
    readonly kind:
      | "merits"
      | "procedural"
      | "supplementation"
      | "misclassified"
      | "failure-to-decide";
    readonly authorityId: string;
  };
  readonly limitations?: readonly string[];
  readonly review: {
    readonly analyst: string;
    readonly reviewer: string | null;
    readonly status: string;
  };
}

export interface LegalProfile {
  readonly authorities: readonly { readonly id: string; readonly name: string }[];
  readonly provisions: readonly {
    readonly id: string;
    readonly title: string;
    readonly versions: readonly {
      readonly id: string;
      readonly effectiveFrom: string;
      readonly effectiveTo: string | null;
    }[];
  }[];
  readonly issues: readonly LegalIssue[];
}

export type LegalFindingKind =
  | "citation-invalid"
  | "rule-version-mismatch"
  | "characterization-on-occurrence"
  | "competence-mismatch"
  | "missing-reference"
  | "timing-unknown";

export interface LegalFinding {
  readonly kind: LegalFindingKind;
  readonly severity: "info" | "warning" | "error";
  readonly issueId: string;
  readonly message: string;
  readonly occurrenceId?: string;
  readonly unknown?: readonly string[];
  /** True when an unqualified conclusion on the issue must not be drawn. */
  readonly blocksConclusion?: boolean;
}

const CHARACTERIZATION_KEYS = ["lawful", "unlawful", "legality", "legalValidity", "legallyValid"];

const list = (value: unknown): readonly Rec[] =>
  Array.isArray(value) ? (value as readonly Rec[]) : [];
const str = (value: unknown): string => (typeof value === "string" ? value : "");

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function auditLegalProfile(profile: LegalProfile, project: Rec): LegalFinding[] {
  const findings: LegalFinding[] = [];
  const sourceIds = new Set(list(project["sources"]).map((source) => str(source["id"])));
  const occurrences = new Map(
    list(project["occurrences"]).map((occurrence) => [str(occurrence["id"]), occurrence]),
  );
  const versions = new Map(
    profile.provisions.flatMap((provision) =>
      provision.versions.map((version) => [version.id, version] as const),
    ),
  );
  const flagged = new Set<string>();

  for (const issue of profile.issues) {
    for (const id of issue.materialOccurrenceIds) {
      if (!occurrences.has(id)) {
        findings.push({
          kind: "missing-reference",
          severity: "error",
          issueId: issue.id,
          message: `Material occurrence "${id}" is not in the project.`,
        });
      }
    }
    for (const interpretation of issue.interpretations) {
      for (const citation of interpretation.citations) {
        const problems: string[] = [];
        if (!sourceIds.has(citation.sourceId))
          problems.push(`source "${citation.sourceId}" is not in the project`);
        if (!citation.locator || !str(citation.locator.value).trim())
          problems.push("no pinpoint locator");
        if (!RELATIONS.includes(citation.relation))
          problems.push(`relation "${citation.relation}" is not one of ${RELATIONS.join(", ")}`);
        if (problems.length > 0) {
          findings.push({
            kind: "citation-invalid",
            severity: "error",
            issueId: issue.id,
            message: `Citation in ${interpretation.id}: ${problems.join("; ")}.`,
          });
        }
      }
    }
    for (const versionId of issue.provisionVersionIds) {
      const version = versions.get(versionId);
      if (!version) {
        findings.push({
          kind: "missing-reference",
          severity: "error",
          issueId: issue.id,
          message: `Provision version "${versionId}" is not in the profile.`,
        });
      } else if (
        issue.applicableDate < version.effectiveFrom ||
        (version.effectiveTo !== null && issue.applicableDate > version.effectiveTo)
      ) {
        findings.push({
          kind: "rule-version-mismatch",
          severity: "error",
          issueId: issue.id,
          blocksConclusion: true,
          message: `${versionId} is in force ${version.effectiveFrom} to ${version.effectiveTo ?? "now"}, not on ${issue.applicableDate}; do not conclude until the version in force is applied.`,
        });
      }
    }
    const ids = [
      ...issue.materialOccurrenceIds,
      ...(issue.decision ? [issue.decision.occurrenceId] : []),
    ];
    for (const id of ids) {
      const attributes = (occurrences.get(id)?.["attributes"] ?? {}) as Rec;
      if (!flagged.has(id) && CHARACTERIZATION_KEYS.some((key) => key in attributes)) {
        flagged.add(id);
        findings.push({
          kind: "characterization-on-occurrence",
          severity: "warning",
          issueId: issue.id,
          occurrenceId: id,
          message: `Occurrence ${id} carries a legal characterization; keep what happened on the occurrence and the legal question on the issue.`,
        });
      }
    }
    if (issue.disposition && issue.disposition.authorityId !== issue.competence.authorityId) {
      findings.push({
        kind: "competence-mismatch",
        severity: "warning",
        issueId: issue.id,
        message: `Disposition by ${issue.disposition.authorityId}, but ${issue.competence.authorityId} holds the competence for the ${issue.competence.remedy} remedy.`,
      });
    }
    if (issue.decision) {
      const unknown = Object.entries(issue.decision.timing)
        .filter(([, value]) => value === null)
        .map(([key]) => key);
      if (unknown.length > 0) {
        findings.push({
          kind: "timing-unknown",
          severity: "info",
          issueId: issue.id,
          unknown,
          message: `Timing not known: ${unknown.join(", ")}.`,
        });
      }
    }
  }
  return findings;
}

/** A review is complete only with a counterclaim, stated limitations and an independent reviewer. */
export function canCompleteReview(issue: LegalIssue): {
  readonly ok: boolean;
  readonly missing: readonly string[];
} {
  const missing: string[] = [];
  if (!issue.interpretations.some((interpretation) => interpretation.stance === "opposing"))
    missing.push("counterclaim");
  if (!issue.limitations || issue.limitations.length === 0) missing.push("limitations");
  if (!issue.review.reviewer || issue.review.reviewer === issue.review.analyst)
    missing.push("reviewer");
  return { ok: missing.length === 0, missing };
}

/** A frozen copy holding one authority's issues and the evidence they rest on. The inputs are not changed. */
export function projectAuthorityReport(profile: LegalProfile, project: Rec, authorityId: string) {
  const issues = clone(profile.issues.filter((issue) => issue.authorityId === authorityId));
  const occurrenceIds = new Set(
    issues.flatMap((issue) => [
      ...issue.materialOccurrenceIds,
      ...(issue.decision ? [issue.decision.occurrenceId] : []),
    ]),
  );
  const occurrences = clone(
    list(project["occurrences"]).filter((occurrence) => occurrenceIds.has(str(occurrence["id"]))),
  );
  const cited = new Set([
    ...issues.flatMap((issue) =>
      issue.interpretations.flatMap((interpretation) =>
        interpretation.citations.map((citation) => citation.sourceId),
      ),
    ),
    ...occurrences.flatMap((occurrence) =>
      Array.isArray(occurrence["sourceIds"]) ? (occurrence["sourceIds"] as string[]) : [],
    ),
  ]);
  const sources = clone(list(project["sources"]).filter((source) => cited.has(str(source["id"]))));
  const provisionIds = new Set(issues.flatMap((issue) => issue.provisionVersionIds));
  const provisions = clone(
    profile.provisions.filter((provision) =>
      provision.versions.some((version) => provisionIds.has(version.id)),
    ),
  );
  return deepFreeze({ authorityId, issues, occurrences, sources, provisions });
}
