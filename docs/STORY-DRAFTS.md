# Story drafts from external models

Tracking: #799. An LLM is a **proposer**. It never changes a project.

```text
fragments -> claims (exact quote, date, place) -> review -> lum-change-proposal -> validate -> user approval
```

## Draft format (`lum-story-draft` v1)

`{format, version, title, description?, generation?, fragments[{id, sourceId?, text}], claims[{id, fragmentId, quote, subject, predicate, object, date?{value, precision}, place?, significance?, uncertain?, contradicts?[claimId]}]}`

Claim order is story order. The guidance for any provider (OpenAI-compatible, Ollama, Claude, browser models) is `STORY_DRAFT_GUIDANCE` in `src/application/story-draft-review.ts`, also returned by `lum-query draft-review <project>` and the `lum_review_story_draft` tool with `guidance: true`.

## What the review checks (deterministic, no model)

Three things stay distinct (see EVIDENCE-REVIEW-GATES.md): structural validity (the real `lum agent validate-proposal` runs on the proposal in tests, at a nonzero revision), literal text matching (this review), and factual acceptance (a person; never granted here).

Verdicts: `supported` means only a literal quote match against a fragment of a source that exists in the project. It is not factual acceptance. `candidate` means grounded in the draft alone (no source, or a source the project does not hold); candidates are never promoted into operations and appear in `unresolvedFacts`. `unsupported` and `invalid` are excluded too.

| Flag | Meaning |
| --- | --- |
| `quote-not-in-fragment`, `unknown-fragment` | quote or fragment missing |
| `subject-not-in-quote`, `object-not-in-quote` | the quote does not name both endpoints |
| `date-not-in-fragment`, `ambiguous-date`, `precision-mismatch` | the quote must state the date at the claimed precision (hour and minute included); two years in one quote fail closed; precision must match the value |
| `place-not-in-fragment`, `ambiguous-place` | place must be in the quote |
| `ambiguous-subject`, `ambiguous-object` | more than one existing record matches the name; all are listed as `candidates`, none is chosen |
| `self-edge`, `verb-in-name` | domain rules, including two names resolving to one record |
| `no-source`, `unknown-source` | claim stays a `candidate` |
| `undated` | kept, listed in `unresolvedFacts` |
| `contradicted` | both claims kept; the pair is recorded in `unresolvedFacts` |

Duplicate fragment or claim ids, a missing `projectKey` or revision, and malformed drafts fail closed with located errors and no proposal. Relationship ids never collide with existing ones. Promoted relationships carry `confidence: null` and `attributes.basis: "draft-quote-unverified"`. New entities use type `entity`. Places are never created (no coordinates are invented): an existing place is linked, otherwise the name is kept in attributes and listed as unresolved.

Limitation: fragment text comes from the draft. The review cannot yet prove a fragment is the stored text of the source (no immutable locator or hash in project sources). Until sources carry one, a person must check the quote against the source.

## Not done

Review UI (side-by-side contradictions, accept/reject per claim), a built-in model adapter, and place/occurrence creation beyond relationship attributes.
