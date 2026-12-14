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
