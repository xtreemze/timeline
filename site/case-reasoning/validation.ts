/**
 * Reasoning integrity validation, methodology review and record ordering.
 */

import { detectCycles, incomingEdges, indexReasoning } from "./analysis.ts";
import { STAGE_ORDER } from "./catalog.ts";
import { dependencyIds, normalizeReasoning, recordsOf } from "./normalize.ts";
import { idList, text } from "./values.ts";

export interface ValidationFinding {
  severity: string;
  code: string;
  recordId: string;
  message: string;
}

export function validateReasoning(reasoning: any, options: any = {}): ValidationFinding[] {
  const { normalized, records, recordById, knownIds } = indexReasoning(reasoning, [
    ...idList(options.externalIds),
    ...idList(options.entityIds),
  ]);
  const findings: ValidationFinding[] = [];

  const add = (severity: string, code: string, recordId: string | undefined, message: string) =>
    findings.push({ severity, code, recordId: recordId || "", message });

  for (const record of records) {
    for (const depId of dependencyIds(record)) {
      if (!knownIds.has(depId))
        add("error", "broken-reference", record.id, `Reference ${depId} does not resolve.`);
    }

    if (record.type === "citation") {
      const assertion = recordById.get(text(record.assertionId, 160));
      if (!record.assertionId) {
        add(
          "error",
          "citation-assertion-missing",
          record.id,
          "Citation does not identify an assertion.",
        );
      } else if (!assertion) {
        add(
          "error",
          "citation-assertion-broken",
          record.id,
          `Citation assertion ${record.assertionId} does not resolve.`,
        );
      } else if (assertion.type !== "assertion") {
        add(
          "error",
          "citation-assertion-type",
          record.id,
          "Citation target is not a factual assertion.",
        );
      } else if (!idList(assertion.citationIds).includes(record.id)) {
        add(
          "warning",
          "citation-backlink-missing",
          record.id,
          "Assertion does not include this citation in citationIds.",
        );
      }
      if (!record.evidenceId)
        add(
          "error",
          "citation-evidence-missing",
          record.id,
          "Citation does not identify evidence.",
        );
      if (!record.locator)
        add(
          "warning",
          "citation-locator-missing",
          record.id,
          "Citation has no valid pinpoint locator.",
        );
    }
    if (record.type === "assertion") {
      for (const citationId of idList(record.citationIds)) {
        const citation = recordById.get(citationId);
        if (citation && citation.type !== "citation") {
          add(
            "error",
            "assertion-citation-type",
            record.id,
            `Reference ${citationId} is not a citation.`,
          );
        } else if (citation?.assertionId && citation.assertionId !== record.id) {
          add(
            "error",
            "citation-assertion-mismatch",
            record.id,
            `Citation ${citationId} points to assertion ${citation.assertionId}.`,
          );
        }
      }
    }

    if (record.type === "assumption") {
      if (idList(record.basisIds).length === 0 && record.inputIds.length === 0) {
        add(
          "warning",
          "assumption-basis-missing",
          record.id,
          "Assumption has no linked basis, evidence, or input record.",
        );
      }
      if (
        ["challenged", "rejected"].includes(record.status) &&
        !record.rationale &&
        !record.limitations
      ) {
        add(
          "warning",
          "assumption-challenge-rationale-missing",
          record.id,
          "Challenged or rejected assumptions should record rationale or limitations.",
        );
      }
    }
    if (record.type === "question") {
      if (record.status === "answered" && idList(record.answerAssertionIds).length === 0) {
        add(
          "warning",
          "answered-question-without-assertion",
          record.id,
          "Answered question has no linked answer assertion.",
        );
      }
      if (record.status === "deferred" && !record.rationale) {
        add(
          "warning",
          "deferred-question-rationale-missing",
          record.id,
          "Deferred question should record why it is not currently pursued.",
        );
      }
    }
    if (record.type === "lineOfEnquiry") {
      if (["deferred", "not-pursued"].includes(record.status) && !record.rationale) {
        add(
          "error",
          "enquiry-rationale-required",
          record.id,
          "Deferred or not-pursued line of enquiry requires a recorded rationale.",
        );
      }
      if (record.status === "completed" && idList(record.resultIds).length === 0) {
        add(
          "warning",
          "completed-enquiry-result-missing",
          record.id,
          "Completed line of enquiry has no linked result, observation, or assertion.",
        );
      }
      if (
        ["discriminate", "falsify"].includes(text(record.testType, 80)) &&
        idList(record.hypothesisIds).length === 0 &&
        idList(record.propositionIds).length === 0
      ) {
        add(
          "warning",
          "enquiry-alternative-target-missing",
          record.id,
          "Discriminating or falsification enquiry should identify the hypothesis or proposition it tests.",
        );
      }
    }
    if (record.type === "indicator") {
      if (
        ["observed", "absent"].includes(text(record.state, 80)) &&
        idList(record.observationIds).length === 0
      ) {
        add(
          "warning",
          "indicator-observation-missing",
          record.id,
          "Observed or absent indicator should link the observation establishing that state.",
        );
      }
    }
    if (record.type === "informationReview") {
      if (idList(record.targetIds).length === 0) {
        add(
          "error",
          "information-review-target-missing",
          record.id,
          "Information-quality review requires at least one target source, evidence, observation, or assertion.",
        );
      }
      if (
        ["conflicted", "limited"].includes(text(record.finding, 80)) &&
        !record.rationale &&
        !record.limitations
      ) {
        add(
          "warning",
          "information-review-limitation-missing",
          record.id,
          "Conflicted or limited information should record the reason or limitation.",
        );
      }
    }

    if (
      record.type === "hypothesis" &&
      [
        ...idList(record.observationIds),
        ...idList(record.assertionIds),
        ...idList(record.sourceIds),
        ...idList(record.inputIds),
      ].length === 0 &&
      incomingEdges(record.id, normalized).length === 0
    ) {
      add(
        "warning",
        "unsupported-hypothesis",
        record.id,
        "Hypothesis has no linked observations, assertions, sources, inputs, or analytical support edges.",
      );
    }
    if (record.type === "hypothesis" && record.hypothesisKind === "identity") {
      if (!record.unknownEntityId) {
        add(
          "error",
          "identity-unknown-missing",
          record.id,
          "Identity hypothesis must identify the unresolved entity being tested.",
        );
      }
      if (!record.alternativeGroupId) {
        add(
          "error",
          "identity-alternative-group-missing",
          record.id,
          "Identity hypothesis must belong to an alternative group.",
        );
      }
      if (record.candidateScope === "none-known") {
        if (record.candidateEntityId) {
          add(
            "error",
            "identity-none-known-has-candidate",
            record.id,
            "A none-known alternative must not identify a candidate entity.",
          );
        }
      } else if (!record.candidateEntityId) {
        add(
          "error",
          "identity-candidate-missing",
          record.id,
          "Identity hypothesis must identify a candidate entity or use candidateScope none-known.",
        );
      }
      if (
        record.unknownEntityId &&
        record.candidateEntityId &&
        record.unknownEntityId === record.candidateEntityId
      ) {
        add(
          "error",
          "identity-self-candidate",
          record.id,
          "An unresolved entity cannot be its own candidate identity hypothesis.",
        );
      }
    }
    if (
      record.type === "analysis" &&
      record.mode === "evaluative" &&
      idList(record.propositionIds).length < 2
    ) {
      add(
        "warning",
        "evaluative-alternatives-required",
        record.id,
        "Evaluative analysis should identify at least two alternative propositions.",
      );
    }
    if (record.type === "claim" && dependencyIds(record).length === 0) {
      add(
        "warning",
        "unsupported-claim",
        record.id,
        "Claim has no linked factual, analytical, rule, or source support.",
      );
    }
    if (record.type === "thesis" && idList(record.claimIds).length === 0) {
      add("warning", "unsupported-thesis", record.id, "Thesis has no linked claims.");
    }
    if (record.type === "legalIssue" && idList(record.ruleIds).length === 0) {
      add(
        "warning",
        "legal-rule-gap",
        record.id,
        "Legal issue has no linked rule or authority-derived rule.",
      );
    }
  }

  const identityGroups = new Map<string, Record<string, any>[]>();
  for (const hypothesis of normalized.hypotheses) {
    if (
      hypothesis.hypothesisKind !== "identity" ||
      typeof hypothesis.alternativeGroupId !== "string" ||
      !hypothesis.alternativeGroupId
    )
      continue;
    const group = identityGroups.get(hypothesis.alternativeGroupId) ?? [];
    group.push(hypothesis);
    identityGroups.set(hypothesis.alternativeGroupId, group);
  }
  for (const [groupId, hypotheses] of identityGroups) {
    const unknownIds = new Set(
      hypotheses.map((hypothesis) => hypothesis.unknownEntityId).filter(Boolean),
    );
    if (unknownIds.size > 1) {
      add(
        "error",
        "identity-group-mixed-unknowns",
        groupId,
        "Identity alternative group mixes hypotheses about different unresolved entities.",
      );
    }
    if (hypotheses.length < 2) {
      add(
        "warning",
        "identity-alternatives-required",
        groupId,
        "Identity analysis should retain at least two competing alternatives.",
      );
    }
    if (!hypotheses.some((hypothesis) => hypothesis.candidateScope === "none-known")) {
      add(
        "warning",
        "identity-open-world-alternative-missing",
        groupId,
        "Identity analysis has no explicit none-of-the-known-candidates alternative.",
      );
    }
  }

  for (const edge of normalized.edges) {
    if (!knownIds.has(edge.fromId))
      add("error", "broken-edge-source", edge.id, `Edge source ${edge.fromId} does not resolve.`);
    if (!knownIds.has(edge.toId))
      add("error", "broken-edge-target", edge.id, `Edge target ${edge.toId} does not resolve.`);
    if (edge.fromId === edge.toId)
      add("error", "self-edge", edge.id, "Analytical edge cannot point to itself.");
  }

  for (const cycle of detectCycles(records, normalized)) {
    add(
      "error",
      "provenance-cycle",
      cycle[0],
      `Analytical dependency cycle detected: ${cycle.join(" -> ")}`,
    );
  }

  return findings.sort(
    (a, b) =>
      a.severity.localeCompare(b.severity) ||
      a.recordId.localeCompare(b.recordId) ||
      a.code.localeCompare(b.code),
  );
}

export function methodologyReview(reasoning: any, options: any = {}) {
  const normalized = normalizeReasoning(reasoning);
  const findings = validateReasoning(reasoning, options);
  const alternativeGroups = new Map<string, Record<string, any>[]>();

  for (const hypothesis of normalized.hypotheses) {
    if (typeof hypothesis.alternativeGroupId !== "string" || !hypothesis.alternativeGroupId)
      continue;
    const group = alternativeGroups.get(hypothesis.alternativeGroupId) ?? [];
    group.push(hypothesis);
    alternativeGroups.set(hypothesis.alternativeGroupId, group);
  }

  const disconfirmingCoverage = [...alternativeGroups.entries()].map(
    ([alternativeGroupId, hypotheses]) => {
      const hypothesisIds = new Set(hypotheses.map((hypothesis) => hypothesis.id));
      const enquiries = normalized.linesOfEnquiry.filter(
        (enquiry) =>
          enquiry.status !== "deferred" &&
          enquiry.status !== "not-pursued" &&
          ["discriminate", "falsify"].includes(text(enquiry.testType, 80)) &&
          idList(enquiry.hypothesisIds).some((id) => hypothesisIds.has(id)),
      );
      const coveredHypothesisIds = new Set<string>();
      for (const enquiry of enquiries) {
        for (const hypothesisId of idList(enquiry.hypothesisIds)) {
          if (hypothesisIds.has(hypothesisId)) coveredHypothesisIds.add(hypothesisId);
        }
      }
      const missingHypothesisIds = [...hypothesisIds]
        .filter((hypothesisId) => !coveredHypothesisIds.has(hypothesisId))
        .sort();
      return {
        alternativeGroupId,
        hypothesisIds: [...hypothesisIds].sort(),
        enquiryIds: enquiries.map((enquiry: any) => enquiry.id).sort(),
        coveredHypothesisIds: [...coveredHypothesisIds].sort(),
        missingHypothesisIds,
        hasDisconfirmingTest: missingHypothesisIds.length === 0,
      };
    },
  );

  return {
    openQuestionIds: normalized.questions
      .filter((record: any) => record.status === "open")
      .map((record: any) => record.id)
      .sort(),
    assumptionIdsNeedingReview: normalized.assumptions
      .filter((record: any) => ["open", "challenged"].includes(record.status))
      .map((record: any) => record.id)
      .sort(),
    activeEnquiryIds: normalized.linesOfEnquiry
      .filter((record: any) => ["proposed", "active"].includes(record.status))
      .map((record: any) => record.id)
      .sort(),
    deferredEnquiryIds: normalized.linesOfEnquiry
      .filter((record: any) => ["deferred", "not-pursued"].includes(record.status))
      .map((record: any) => record.id)
      .sort(),
    unresolvedInformationReviewIds: normalized.informationReviews
      .filter((record: any) =>
        ["conflicted", "limited", "unknown"].includes(text(record.finding, 80)),
      )
      .map((record: any) => record.id)
      .sort(),
    unknownIndicatorIds: normalized.indicators
      .filter((record: any) => record.state === "unknown")
      .map((record: any) => record.id)
      .sort(),
    alternativeGroupsWithoutDisconfirmingTest: disconfirmingCoverage
      .filter((entry) => !entry.hasDisconfirmingTest)
      .map((entry) => entry.alternativeGroupId)
      .sort(),
    disconfirmingCoverage,
    validationFindings: findings,
  };
}

export function orderedRecords(reasoning: any): Record<string, any>[] {
  const normalized = normalizeReasoning(reasoning);
  const records = recordsOf(normalized);
  const rank = new Map(STAGE_ORDER.map((type, index) => [type, index]));
  const recordById = new Map(records.map((record) => [record.id, record]));
  const outgoing = new Map(records.map((record) => [record.id, new Set<string>()]));
  const indegree = new Map(records.map((record) => [record.id, 0]));

  const compare = (a: Record<string, any>, b: Record<string, any>) =>
    (rank.get(a.type) ?? 999) - (rank.get(b.type) ?? 999) || a.id.localeCompare(b.id);

  function link(prerequisiteId: string, dependentId: string) {
    if (
      prerequisiteId === dependentId ||
      !recordById.has(prerequisiteId) ||
      !recordById.has(dependentId)
    )
      return;
    const dependents = outgoing.get(prerequisiteId);
    if (dependents!.has(dependentId)) return;
    dependents!.add(dependentId);
    indegree.set(dependentId, indegree.get(dependentId)! + 1);
  }

  for (const record of records) {
    for (const dependencyId of dependencyIds(record)) link(dependencyId, record.id);
  }

  for (const edge of normalized.edges) {
    if (edge.predicate === "opposes") continue;
    if (edge.predicate === "supersedes") {
      link(edge.toId, edge.fromId);
    } else {
      link(edge.fromId, edge.toId);
    }
  }

  const ready = records.filter((record) => indegree.get(record.id) === 0).sort(compare);
  const ordered: Record<string, any>[] = [];

  while (ready.length) {
    const record = ready.shift()!;
    ordered.push(record);
    const dependents = [...outgoing.get(record.id)!].map((id) => recordById.get(id)!).sort(compare);
    for (const dependent of dependents) {
      const next = indegree.get(dependent.id)! - 1;
      indegree.set(dependent.id, next);
      if (next === 0) {
        ready.push(dependent);
        ready.sort(compare);
      }
    }
  }

  if (ordered.length !== records.length) {
    const emitted = new Set(ordered.map((record) => record.id));
    ordered.push(...records.filter((record) => !emitted.has(record.id)).sort(compare));
  }

  return ordered;
}
