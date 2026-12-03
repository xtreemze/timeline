# Evidence review gates for investigative projects

This companion checklist operationalizes [case analysis methodology](CASE-ANALYSIS-METHODOLOGY.md), [evidence model](EVIDENCE-MODEL.md), [canonical occurrences](CANONICAL-OCCURRENCES.md) and [portable interchange](LUM-PROJECT-INTERCHANGE.md). It is a review procedure, not a new schema, certification standard or legal rule. Existing canonical contracts prevail.

## Separate structural and substantive review

| Gate | Review question | Never infer |
| --- | --- | --- |
| Identity | Are stable IDs unique in their declared scope and references resolvable? | Different IDs establish independent sources |
| Temporal | Are event, document, receipt, service and observation clocks distinguished? Are precision, offsets and conflicting accounts preserved? | A sort order proves sequence of overlapping or coarse times |
| Provenance | Is the source, locator, acquisition/custody and derivative lineage available where required? | A hash or imported copy establishes issuer authenticity |
| Observation | Is what was actually examined distinguished from reported conduct? | An official statement or complaint proves underlying allegations |
| Reasoning | Are contrary evidence, alternative explanations, assumptions and unresolved questions visible? | More citations means higher probability of truth |
| Legal analysis | Are jurisdiction, authority, applicable date, requested remedy and actual disposition distinguished? | A proposed remedy, draft, or structurally valid project establishes a ruling |
| Presentation | Do views retain attribution, limitations, uncertainty and canonical IDs? | A visual layout establishes chronology, causation or guilt |
| Release | Is disclosure explicitly authorized for the exact artifact and audience? | A local import, merge, or successful validation permits publication |

## Consumer boundary

Lūm is a public, generic engine. Private investigations retain their evidence originals, custody records, jurisdiction-specific legal rules, authority responses, filing states and disclosure approvals in their own restricted environments. Public examples, CI fixtures, screenshots, showcase recordings, error output and agent context must contain synthetic or independently approved disclosure-safe material. Never copy a confidential case merely to reproduce a bug.

Consumers should pin a compatible schema and validator revision, preserve source IDs, review import diagnostics, and keep additional jurisdiction-specific overlays outside canonical interchange unless a versioned domain contract supports them. Do not fork the core temporal model to accommodate one case. A private overlay must not silently overwrite the canonical record.

## Review and testing

For each change affecting evidence semantics, identify the owning contract and lowest deterministic test. Cover duplicate IDs, unresolved references, same-source derivatives, competing explanations and imprecise timestamps where relevant to the changed behavior. For projection or export changes, verify that limitations remain visible and no inferred record is promoted. Follow [AGENTS.md](../AGENTS.md) RED/GREEN/REFACTOR rules for behavior changes. Review [testing](TESTING.md) and [formal presentation](FORMAL-PRESENTATION.md).

A successful structural check is necessary but not sufficient for authenticity, admissibility, legal sufficiency or release.
