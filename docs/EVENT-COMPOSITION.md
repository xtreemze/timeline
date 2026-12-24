# Event composition

What makes one event, how a compound event holds its moments, and how a dense chronology stays readable when zoomed out. Executable contract: `src/application/event-composition.ts`, tested in `tests/event-composition.test.mjs`. The audit rules run inside `auditProjectFacts` (`lum-query audit`).

## Purpose

Lūm gives a high-level view in space and time, usually read from start to end, with room to dive into detail. The graph holds simple relations with one action per edge. An event holds several moments that can evolve over time, and the view shows them elegantly: ticks grow in when an event expands (a short transform and opacity animation, off under reduced motion), and nothing animates unless it adds meaning. Performance is part of the contract: planning is a single pass over the viewport's items, and the phone frame-rate budget determines how many terminals fit, while clusters retain every member.

## What is one event

An event is one thing that happened, described once. Several cards for one thing make the timeline longer and the whole view harder to read, so:

1. **Same day, same place or same person: one event until shown otherwise.** Two or more cards on one calendar day that share a place or a participant are flagged `same-day-cluster`. Merge them into one card (keeping every source and note), or keep one as the parent and make the others its moments (below).
2. **One card per distinct fact, not per source.** Reports of one incident from several sources become one card with several sources.
3. **A card inside a short compound event may be a moment.** A dated card that lies within the dates of another card of at most 60 days, and shares its place or a person, is flagged `nested-event`. Longer spans are phases or periods: they give context and nothing is nested into them.
4. **Different places or different people on one day are different events.** The audit does not flag them.
5. Use a range only when no specific date exists. A compound event may be a range because its moments carry the exact dates.

## Compound events and moments

A compound event (a kidnapping, a trial, a journey) is one card, the parent. Its dated sub-moments live on it in `attributes.moments`:

```json
{
  "id": "event-a",
  "title": "Abduction of Person A",
  "time": { "type": "range", "start": { "value": "2020-03-01", "precision": "day" }, "end": { "value": "2020-03-04", "precision": "day" } },
  "attributes": {
    "significance": 4,
    "moments": [
      { "id": "event-a-m1", "name": "Capture", "time": { "type": "instant", "start": { "value": "2020-03-01T21:30", "precision": "minute" }, "end": null } },
      { "id": "event-a-m2", "name": "Ransom call", "time": { "type": "instant", "start": { "value": "2020-03-02", "precision": "day" }, "end": null }, "sourceIds": ["s1"] }
    ]
  }
}
```

Rules, enforced as `invalid-moment` errors:

- Every moment has a unique `id` (within its parent), a non-empty `name`, and a usable `time` in the same extent shape as an occurrence.
- A moment lies inside its parent's dates. Hours and minutes are kept when a source gives them.
- Names follow the node standards: a short noun phrase, no verb. Moments are not graph nodes and carry no relationships; actions between entities stay on edges.
- A moment may cite its own `sourceIds`; otherwise it inherits the parent's.
- A moment may specify an `icon` from the [shared semantic vocabulary](ICON-RULES.md). Choose a glyph for the action or record, with labels and dates carrying provenance and precision. Missing or unknown icon names render as plain ticks.
- Moments do not nest. One level only.

Authoring review: keep ticks to short phrases (about five words, including any tick description). Review longer entries and entries with attached media as candidates for separate events so their evidence has room. A source citation by itself is not a media attachment. The read-only audit flags candidates; it does not rewrite a project, detach legacy media, or move dates.

## Significance

`attributes.significance` is an integer from 1 (minor) to 5 (defining). When it is absent Lūm derives a weight: 1, plus one for every two sources (up to two), plus one when the event has moments. Authors set it explicitly for the events that anchor the story; those lead dense clusters without hiding lower-rated events.

## Display: collapse, cluster, expand

`planEventDisplay` decides what a viewport shows, from the window and the width in pixels:

- **Zoomed out, every in-window event remains available.** Pixel clustering, rather than significance-based thinning, represents crowded occurrences with selectable aggregate terminals. Significance ranks the cluster's lead and members; it never removes an occurrence.
- **A compound event is one collapsed card** while it is unselected and too narrow on screen to give each of its moments a tick (30 px each by default).
- **It expands when there is room**, showing a tick per moment inside its range, and always expands when selected.
- **The selected event is always shown**, whatever its significance.
- Events outside the window are excluded from the visible chronology.

Rendering (`site/timeline-view.ts`, via `planItemDisplay`): moments render as ticks along the event's range segment; the adapter carries `significance` and `moments` onto each item as `extensions.eventComposition`. Rendering uses theme tokens and tokenised components, and must be checked on a phone viewport in the light and dark schemes (see `AGENTS.md`, colour-scheme QA).

## Clusters

Dense events that still do not fit become a cluster tile. The tile is led by its most significant member (`leaderId`; the earliest on a tie; `rankedItemIds` orders the rest) and shows that event's title with "+N nearby". A tap on a tile never picks an event, zooms, or moves the timeline or map: it lists the members in place, most significant first, and the reader chooses. Choosing a member focuses it with `moveViewport: false`. The list shows the lead first, then the members that relate to it (same place or a shared participant, via `splitClusterMembers`) under "Related to the lead", then the rest under "Nearby". Esc or a tap elsewhere closes the list.

## Authored structure (the file leads, the app follows)

The `.lum` file may declare how its events group and rank at each zoom level. Authored structure takes precedence over automatic clustering, which remains the fallback for everything the file does not declare. All of it lives in an occurrence's `attributes`:

| Attribute | Meaning |
| --- | --- |
| `significance` | Overview tier, 1 (minor) to 5 (defining). Higher tiers survive zooming out first and lead their cluster. |
| `moments` | Dated sub-moments of a compound event (see above). |
| `partOf` | Id of the parent occurrence of a compound event. The parent leads; the parts collapse into it. One level only. |
| `cluster` | An authored group id. Members sharing it collapse into one tile. |
| `clusterLead` | `true` on the one member that leads its cluster; otherwise the highest `significance`, then the earliest. |
| `clusterLabel` | Optional tile label for the group. |

Rules, enforced as `invalid-structure` errors: `partOf` names an existing occurrence other than itself, whose own `partOf` is empty; an event sets `partOf` or `cluster`, not both; a cluster has at least two members and at most one `clusterLead`.

Display: an authored group collapses to one tile while its members' spread on screen is under 120 px per member, so it opens into cards as the reader zooms in. It also opens when one of its members is chosen. A group with one member in view is not a cluster. The map applies the same group ids: members of one group collapse into one marker at the same zoom rule.

Where the file declares nothing, automatic clustering by distance applies, led by significance as above. Unstructured, unrated, crowded stretches (six or more events within a week) are flagged `crowded-region`, with a `suggestion` an agent can act on: rate the defining events, group related ones with a shared `cluster` id, or make a compound event the `partOf` parent of its parts. `lum-query audit` and `lum_audit` return the findings, so an agent restructures the file through the usual proposal workflow.

## Audit summary

| Finding | Severity | Meaning |
| --- | --- | --- |
| `same-day-cluster` | warning | Cards on one day sharing a place or person: probably one event. |
| `nested-event` | warning | A dated card inside a short event at its place or with its people: review whether it is a tick or a separate event. |
| `invalid-moment` | error | A moment is unnamed, undated, duplicated or outside its parent. |
| `moment-event-review` | warning | Review a long or media-backed moment for its own event. |
| `invalid-structure` | error | `partOf` or `cluster` names a missing parent, nests too deep, or breaks the group rules. |
| `crowded-region` | info | Many unrated, unstructured events in one week; carries a `suggestion` for an agent. |

### Relationship overflow and card spacing

The relationship rail has separate temporal marks and compact 44 CSS-pixel overflow choosers. A
chooser is not a duration mark. It is positioned at the visible group's projected midpoint; nearby
choosers that would collide combine their visible member lists without changing any source extent.
The relationship list stays outside the calendar rail and, where space permits, clear of event
cards. On landscape timelines the tick labels, relationship marks, and anchored calendar endpoints
occupy distinct cross-axis bands. Cluster terminals use the same one-sided footprint as individual
cards when allocating their lane.

Explicit cluster expansion removes selected cluster members from the aggregation candidates and packs their individual cards at their existing dates if space permits. When the lane budget is exhausted the cluster remains reachable and the UI instructs the reader to zoom in. Linked relationship actions retain independent canonical identities and precision on the relationship rail; authored moment ticks remain the source of moment playback rather than being synthesized from relationship dates.
