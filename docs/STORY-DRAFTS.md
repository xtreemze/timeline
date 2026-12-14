# Story drafts from external models

Tracking: #799. An LLM is a **proposer**. It never changes a project.

```text
fragments -> claims (exact quote, date, place) -> review -> lum-change-proposal -> validate -> user approval
```

## Draft format (`lum-story-draft` v1)

`{format, version, title, description?, generation?, fragments[{id, sourceId?, text}], claims[{id, fragmentId, quote, subject, predicate, object, date?{value, precision}, place?, significance?, uncertain?, contradicts?[claimId]}]}`

Claim order is story order. The guidance for any provider (OpenAI-compatible, Ollama, Claude, browser models) is `STORY_DRAFT_GUIDANCE` in `src/application/story-draft-review.ts`, also returned by `lum-query draft-review <project>` and the `lum_review_story_draft` tool with `guidance: true`.

## What the review checks (deterministic, no model)

| Flag | Meaning | Effect |
| --- | --- | --- |
| `quote-not-in-fragment` | the quote is not verbatim in the cited fragment | claim excluded |
| `unknown-fragment` | cited fragment missing | excluded |
| `date-not-in-fragment` | year, month or day not stated in the fragment | excluded |
| `place-not-in-fragment` | place name not in the fragment | excluded |
| `self-edge`, `verb-in-name` | domain rules | excluded |
| `undated`, `no-source` | nothing to verify | kept, listed in `unresolvedFacts` |
| `contradicted` | claims name each other in `contradicts` | kept, both visible in `contradictions` |

Names are reconciled with existing entities and places using the same rules as the audit (`same-name`, `contained-name`, `similar-spelling`), so existing records are reused. Malformed or partial drafts return located errors or `invalid` claims and never throw.

The result's `proposal` is a `lum-change-proposal` for supported claims only, with `verificationRequired: true`. Run `lum agent validate-proposal` and `apply` (see LUM-AGENT-PROPOSALS.md); apply writes a separate candidate.

## Not done

Review UI (side-by-side contradictions, accept/reject per claim), a built-in model adapter, and place/occurrence creation beyond relationship attributes.
