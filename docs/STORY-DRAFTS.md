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

Verdicts: `supported` means only a literal quote match against an independently host-resolved fragment with a source ID and locator. It is not factual acceptance. `candidate` means grounded in the draft alone (no source, unknown source, or no independently matched fragment); candidates are never promoted into operations and appear in `unresolvedFacts`. `unsupported` and `invalid` are excluded too.

| Flag | Meaning |
| --- | --- |
| `quote-not-in-fragment`, `unknown-fragment` | quote or fragment missing |
| `subject-not-in-quote`, `object-not-in-quote` | the quote does not name both endpoints |
| `date-not-in-fragment`, `ambiguous-date`, `precision-mismatch` | the quote must state the date at the claimed precision (hour and minute included); two years in one quote fail closed; precision must match the value |
| `place-not-in-fragment`, `ambiguous-place` | place must be in the quote |
| `ambiguous-subject`, `ambiguous-object` | more than one existing record matches the name; all are listed as `candidates`, none is chosen |
| `self-edge`, `verb-in-name` | domain rules, including two names resolving to one record |
| `no-source`, `unknown-source`, `unverified-fragment` | claim stays a `candidate` |
| `undated` | kept, listed in `unresolvedFacts` |
| `contradicted` | both claims kept; the pair is recorded in `unresolvedFacts` |

Duplicate fragment or claim ids, a missing `projectKey` or revision, and malformed drafts fail closed with located errors and no proposal. Relationship ids never collide with existing ones. Promoted relationships carry `confidence: null` and `attributes.basis: "draft-quote-unverified"`. New entities use type `entity`. Places are never created (no coordinates are invented): an existing place is linked, otherwise the name is kept in attributes and listed as unresolved.

A model-supplied fragment or locator is never its own verification. The host can independently retrieve source text and pass `StoryDraftSourceContext.verifiedFragments` records (`id`, `sourceId`, `locator`, `text`) through the third argument of `reviewStoryDraft` or `createToolRunner`; this context is not a query-tool argument and is not included in query metadata. Exactly one host record must match the fragment ID, source ID and text, with a nonempty locator. The operation retains that locator in `attributes.sourceLocator`. The host must bind retrieval to the canonical evidence and its lineage; the match itself establishes neither authenticity nor assertion truth.

The existing CLI and WebMCP adapters do not yet independently resolve source fragments, so they return candidates rather than source-supported create operations until that adapter is implemented. WebMCP also needs canonical project key/revision rather than a title-only compatibility view. Missing revision fails closed; the CLI/MCP file loader passes the envelope revision.

## Host source retrieval

A draft's own fragment text never elevates a claim. The host retrieves stored source text itself: `lum-query fragments <project> --sources-dir <dir>` reads `<dir>/<sourceId>.txt` (or `.md`) for each source the project declares, splits it into paragraph fragments (`<sourceId>#p1`, `#p2`, … with locator `source:<sourceId>#pN`) and lists them. A claim is verified only when its fragment id, source id and text match one of these exactly. `lum-query draft-review <project> draft.json --sources-dir <dir>` and `lum-query mcp <project> --sources-dir <dir>` apply the same check; without a directory every claim stays a `candidate`. The directory is host configuration, never a tool argument. The browser WebMCP has no stored source text yet, so claims stay candidates there.

Limitation: a stored text file is only as authentic as the host's copy; hashes or custody records for source files are not checked.

## Not done

Review UI (side-by-side contradictions, accept/reject per claim), a built-in model adapter, and place/occurrence creation beyond relationship attributes.
