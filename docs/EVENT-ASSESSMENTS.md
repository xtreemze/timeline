# Event assessments

Facts, reasoning and authority findings belong to the same event, so they live on one card. They are never mixed. A viewer sees the facts first (what happened and how); the why opens on request and every item says what kind of claim it is.

Executable contract: `src/application/event-assessments.ts`, tested in `tests/event-assessments.test.mjs`. The rules run inside `auditProjectFacts` (`lum-query audit`). Display: `site/occurrence-reader.ts`.

## What is a fact, what is not

| Layer | Where it lives | Status |
| --- | --- | --- |
| Facts | the occurrence: title, time, place, participants, relationships, moments, description | recorded fact |
| Reasoning | `attributes.assessments` of kind `hypothesis`, `inference` | hypothesis, inference |
| Investigation | `attributes.assessments` of kind `investigation` | authority finding (file opened by an authority) |
| Findings | `attributes.assessments` of kind `finding` | authority finding |
| Outcomes | `attributes.assessments` of kind `outcome` | authority finding, plus whether it was carried out |

Motives and suspects are hypotheses until an authority decides. A finding is what the authority concluded, not what is true; the label says so. Everything is supported by facts and evidence through `sourceIds` and `basedOn`.

## Data shape

```json
{
  "id": "event-a",
  "title": "Death of Person A",
  "attributes": {
    "assessments": [
      { "id": "a1", "kind": "hypothesis", "name": "Debt dispute motive", "text": "Possible dispute over a loan.", "by": "Analyst", "sourceIds": ["s1"] },
      { "id": "a2", "kind": "inference", "name": "Vehicle link", "text": "Same vehicle seen at both places.", "basedOn": ["a1", "s2"] },
      { "id": "a3", "kind": "investigation", "name": "Prosecutor file", "text": "File opened.", "by": "Prosecutor office", "caseRef": "F-123", "sourceIds": ["s3"] },
      { "id": "a4", "kind": "finding", "name": "Court ruling", "text": "Held responsible.", "by": "Court", "sourceIds": ["s4"] },
      { "id": "a5", "kind": "outcome", "name": "Sentence", "text": "Ten years.", "by": "Court", "enforced": false, "enforcement": "not carried out", "sourceIds": ["s4"] }
    ]
  }
}
```

| Key | Meaning |
| --- | --- |
| `id` | unique within the card |
| `kind` | `investigation`, `hypothesis`, `inference`, `finding`, `outcome` |
| `name` | short noun phrase, no verb, at most 80 characters, no sentence |
| `text` | the detail |
| `status` | optional; defaults from the kind (`hypothesis`, `inference`, otherwise `authority-finding`); a different value is an error |
| `by` | the authority or author; required for investigation, finding and outcome |
| `time` | optional occurrence time shape |
| `sourceIds` | sources that support it |
| `basedOn` | sources or other assessments of the same card it rests on |
| `caseRef` | optional file or case number |
| `enforced` | outcomes only: `true`, `false` or `null` (unknown) |
| `enforcement` | outcomes only: short note, such as "served" or "not carried out" |

The same array is read from `occurrence.attributes.assessments` of a `.lum` project and kept on the timeline item as `item.assessments`.

## Audit

| Finding | Severity | Meaning |
| --- | --- | --- |
| `invalid-assessment` | error | duplicate or missing id, unknown kind, no name, sentence as name, wrong status for the kind, bad `enforced`, unknown source or `basedOn` target |
| `unattributed-finding` | warning | an investigation, finding or outcome names no authority |
| `unsupported-assessment` | warning | cites no source and rests on nothing |

## Display

The event reader shows the facts, then one collapsed section each for investigations, hypotheses and inferences, findings and outcomes, with a count. Each item shows a status label (hypothesis items have dashed borders), who said it, the file number, its sources and what it rests on. Outcomes say whether they were carried out. The map and the timeline are unchanged and show facts only.

## Relation to case reasoning

`site/case-reasoning.ts` holds the full analytic chain at the project root (observations, hypotheses, propositions, lines of enquiry, analyses). Assessments are the per-event summary a reader meets; use the reasoning workspace for competing-hypothesis analysis and link to it from the card when needed.
