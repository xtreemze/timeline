# Edit invalidation

Tracking: #997 (follow-up to #990). Module: `src/application/edit-invalidation.ts`.

Editing a relationship in place must not leave evidence or context attached to a fact it no longer supports.

## Field classes

| Class | Fields | On edit |
| --- | --- | --- |
| invariant | `id` | edits with a missing or changed ID are rejected |
| fact | `subjectId`, `objectId`, `predicate`, `placeId`, `time` | define the edit dimensions subject, object, predicate, place, time |
| predicate-bound | `role`, `occurrenceType`, `semanticMappings` | cleared when the predicate changes, unless confirmed |
| subject-bound / object-bound | `subjectContext`, `objectContext` | cleared when that endpoint changes, unless confirmed |
| provenance-bound | `itemIds`, `sourceIds`, `confidence` | kept, but `attributes.supportReview = "required"` is set when any fact changed and support exists |
| presentation | `attributes` (custom chronology prose etc.) | always preserved |

`assessRelationshipEdit(before, after)` is pure and returns the dimensions, per-field action (`keep`, `clear`, `review`) and `reviewRequired`. `applyReviewedEdit(before, after, {at, confirm})` returns the new relationship plus a history entry holding the previous assertion, so the old fact stays auditable apart from current state. A relationship with no sources, evidence or confidence never gets a false review flag. Reordering keys within a JSON temporal record is not a semantic edit. The field classification is checked against the canonical relationship type.

`supportReview: "required"` is the signal for the audit and for the evidence inspector: the attached support was written for the old assertion and needs a person to re-confirm it.

## Not done

Wiring into the composer edit path and a browser review affordance (belongs with the edit-requests work), and persisting `history` as a canonical collection. Commands in #519 should call `applyReviewedEdit` so edits are transactional.

## Support isolation (review follow-up)

A generic `supportReview` flag was dropped: nothing downstream honoured it. On a material edit, `applyReviewedEdit` now removes the old support from the **current** relationship (`sourceIds` and `itemIds` become empty, `confidence` becomes null, evidence attributes `basis`, `sourceQuote(s)`, `classification` are deleted) unless the caller names them in `confirm`. The existing audit therefore reports the edited assertion as `unsourced` until a person re-verifies it, and exports never show stale support as current. The whole previous assertion, with its support, is in the history entry along with `revision`, the dimensions changed, the fields removed and the fields confirmed. `attributes` is a mixed field: `EVIDENCE_ATTRIBUTE_KEYS` are evidence semantics, all other keys (custom prose, display) are preserved. A changed or empty id throws. `FIELD_CLASSES` is checked against the live `lum-project-v1` schema in a test.

## Composer wiring and history storage

`updateOccurrence` (the composer edit path) now calls `applyReviewedEdit` for every material edit. The relationship keeps `attributes.semanticReview` (what the UI shows) and gains `attributes.editHistory`, an append-only list of entries `{at, revision, dimensions, previous, reverifyFields, confirmed}`; `previous` holds the whole old assertion including its sources, confidence and evidence attributes. History lives in `attributes`, which the strict schema allows for extension, so no schema change is needed and top-level audits see only current support. `itemIds` are structural chronology links and are never cleared. A form that resubmits the old `sourceIds` or `confidence` does not count as re-verification; only different values do. Role is an edit dimension, and role, occurrence type and semantic mappings leave with a changed predicate.

Still not done: a first-class canonical history collection and command-transaction revision binding (#519); `revision` is recorded when the caller supplies it, and the legacy in-app state has none.
