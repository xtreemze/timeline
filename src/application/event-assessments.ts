/**
 * Event assessments: the why, the investigation and what authorities decided, kept on the same
 * event as the facts but never mixed with them. Guidance: docs/EVENT-ASSESSMENTS.md.
 *
 * An occurrence's own title, time, place, participants and relationships are the facts. What a
 * person or an authority thinks about them lives in `attributes.assessments`:
 *   hypothesis / inference   reasoning about motive, suspects, cause (status hypothesis | inference)
 *   investigation            a file or enquiry opened by an authority
 *   finding                  what an authority concluded (ruling, closure, report)
 *   outcome                  a sentence or order, with `enforced` true, false or null (unknown)
 */

import type { AuditFinding } from "./project-fact-audit.ts";

type Rec = Readonly<Record<string, unknown>>;

export const ASSESSMENT_KINDS = ["investigation", "hypothesis", "inference", "finding", "outcome"] as const;
export type AssessmentKind = (typeof ASSESSMENT_KINDS)[number];
export const ASSESSMENT_STATUSES = ["hypothesis", "inference", "authority-finding"] as const;
export type AssessmentStatus = (typeof ASSESSMENT_STATUSES)[number];

export interface EventAssessment {
  readonly id: string;
  readonly kind: AssessmentKind;
  readonly status: AssessmentStatus;
  readonly name: string;
  readonly text: string;
  readonly by: string;
  readonly time: unknown;
  readonly sourceIds: readonly string[];
  readonly basedOn: readonly string[];
  readonly caseRef: string;
  readonly enforced: boolean | null;
  readonly enforcement: string;
}

export type AssessmentSectionKey = "investigations" | "reasoning" | "findings" | "outcomes";
export interface AssessmentSection {
  readonly key: AssessmentSectionKey;
  readonly title: string;
  readonly items: readonly EventAssessment[];
}

export const MAX_ASSESSMENT_NAME = 80;

const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && entry !== "") : [];

const DEFAULT_STATUS: Record<AssessmentKind, AssessmentStatus> = {
  hypothesis: "hypothesis",
  inference: "inference",
  investigation: "authority-finding",
  finding: "authority-finding",
  outcome: "authority-finding",
};

function rawAssessments(occurrence: Rec): readonly Rec[] {
  const value = (occurrence["attributes"] as Rec | undefined)?.["assessments"];
  return Array.isArray(value) ? (value as readonly Rec[]) : [];
}

/** Reads the well-formed assessments of an occurrence; malformed ones are the audit's business. */
export function assessmentsOf(occurrence: unknown): readonly EventAssessment[] {
  const out: EventAssessment[] = [];
  for (const raw of rawAssessments(occurrence as Rec)) {
    const kind = str(raw["kind"]) as AssessmentKind;
    if (!ASSESSMENT_KINDS.includes(kind) || !str(raw["id"])) continue;
    const status = (str(raw["status"]) || DEFAULT_STATUS[kind]) as AssessmentStatus;
    out.push({
      id: str(raw["id"]),
      kind,
      status: ASSESSMENT_STATUSES.includes(status) ? status : DEFAULT_STATUS[kind],
      name: str(raw["name"]),
      text: str(raw["text"]),
      by: str(raw["by"]),
      time: raw["time"] ?? null,
      sourceIds: strings(raw["sourceIds"]),
      basedOn: strings(raw["basedOn"]),
      caseRef: str(raw["caseRef"]),
      enforced: kind === "outcome" && typeof raw["enforced"] === "boolean" ? raw["enforced"] : null,
      enforcement: str(raw["enforcement"]),
    });
  }
  return out;
}

const SECTIONS: readonly { key: AssessmentSectionKey; title: string; kinds: readonly AssessmentKind[] }[] = [
  { key: "investigations", title: "Investigations", kinds: ["investigation"] },
  { key: "reasoning", title: "Hypotheses and inferences", kinds: ["hypothesis", "inference"] },
  { key: "findings", title: "Findings", kinds: ["finding"] },
  { key: "outcomes", title: "Outcomes", kinds: ["outcome"] },
];

/** Groups assessments into the sections a reader sees below the facts; empty sections are dropped. */
export function assessmentSections(list: readonly EventAssessment[]): readonly AssessmentSection[] {
  return SECTIONS.map((section) => ({
    key: section.key,
    title: section.title,
    items: list.filter((entry) => section.kinds.includes(entry.kind)),
  })).filter((section) => section.items.length > 0);
}

export function auditEventAssessments(
  occurrences: readonly unknown[],
  context: { readonly sourceIds?: readonly string[] } = {},
): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const known = context.sourceIds ? new Set(context.sourceIds) : null;
  for (const occurrence of occurrences as readonly Rec[]) {
    const raws = rawAssessments(occurrence);
    if (raws.length === 0) continue;
    const eventId = str(occurrence["id"]);
    const ids = new Set(raws.map((raw) => str(raw["id"])).filter(Boolean));
    const seen = new Set<string>();
    const add = (kind: AuditFinding["kind"], severity: AuditFinding["severity"], message: string): void => {
      findings.push({ kind, severity, recordKind: "occurrence", id: eventId, message });
    };
    for (const raw of raws) {
      const id = str(raw["id"]);
      const label = id || "(no id)";
      const bad = (message: string): void => add("invalid-assessment", "error", `Assessment ${label} of ${eventId}: ${message}`);
      if (!id) bad("has no id.");
      else if (seen.has(id)) bad("is a duplicate id.");
      seen.add(id);
      const kind = str(raw["kind"]) as AssessmentKind;
      if (!ASSESSMENT_KINDS.includes(kind)) {
        bad(`kind "${str(raw["kind"])}" is not one of ${ASSESSMENT_KINDS.join(", ")}.`);
        continue;
      }
      const name = str(raw["name"]);
      if (!name) bad("has no name.");
      else if (name.length > MAX_ASSESSMENT_NAME || /[.!?]$/.test(name)) {
        bad("name is a sentence; use a short noun phrase and put the detail in text.");
      }
      const status = str(raw["status"]);
      if (status && status !== DEFAULT_STATUS[kind]) {
        bad(`status "${status}" does not fit a ${kind} (expected ${DEFAULT_STATUS[kind]}).`);
      }
      const enforced = raw["enforced"];
      if (enforced !== undefined && kind !== "outcome") bad("enforced belongs to outcomes only.");
      else if (enforced !== undefined && enforced !== null && typeof enforced !== "boolean") {
        bad("enforced must be true, false or null.");
      }
      const sourceIds = strings(raw["sourceIds"]);
      const basedOn = strings(raw["basedOn"]);
      if (known) {
        for (const sourceId of sourceIds) {
          if (!known.has(sourceId)) bad(`sourceIds names "${sourceId}", which is not a source.`);
        }
      }
      for (const target of basedOn) {
        if (target === id) bad("is based on itself.");
        else if (!ids.has(target) && !sourceIds.includes(target) && !(known?.has(target) ?? false)) {
          bad(`basedOn names "${target}", which is not a source or another assessment of this event.`);
        }
      }
      if ((kind === "finding" || kind === "outcome" || kind === "investigation") && !str(raw["by"])) {
        add("unattributed-finding", "warning", `${kind} ${label} of ${eventId} names no authority (by).`);
      }
      if (sourceIds.length === 0 && basedOn.length === 0) {
        add("unsupported-assessment", "warning", `${kind} ${label} of ${eventId} cites no source and rests on nothing.`);
      }
    }
  }
  return findings;
}
