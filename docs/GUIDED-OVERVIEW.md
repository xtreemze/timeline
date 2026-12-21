# Guided overview

A reader who opens a large project should grasp it in a minute and still be able to drill to any detail. The guided overview is the first layer of that: a short, ordered path through the project, with free exploration always one tap away.

## Levels

1. **Overview.** Totals (events, chapters, years) and the chapters on one shared time axis, so the reader sees where the weight of the project sits before reading anything.
2. **Chapter.** A story that is a sequence of events. Each chapter shows its years, its event count and a short summary.
3. **Lead event.** The few events that carry a chapter. The stepper walks them from the first chapter to the last, crossing chapter boundaries.
4. **Detail.** Stepping selects the event and fits the timeline to its precision-aware extent, including the duration of a compound event. The world surface frames the geographic context at country-border scale unless a focused relational hub makes a structure projection more informative. Outside the guide, range-event focus likewise frames the duration rather than its neighbors; instantaneous free-exploration focus retains its local context.

Dismissing the guide before choosing a waypoint leaves the current selection and viewport unchanged. Exiting an active guide waypoint returns to the timeline overview.

Chapter lead ticks jump to their event. Expanded events show interactive moment ticks with names where the timeline has room. Activating a moment opens its context. Closely spaced moments share a tick that opens a list. A preview in either view emphasizes the matching map or timeline features.

Slideshow playback starts from the current guide step and follows the chapter’s ordered leads, playing each lead’s moments in time order. The map position and zoom and the timeline center and zoom move on the same eased transition. Reduced motion uses a direct change. A focused step keeps its graph expanded. In overview, a large connected group keeps five connected representatives in view and can cluster the remainder once at least five members can be grouped.

## How the plan is made

`planGuidedOverview` (`src/application/guided-overview.ts`) is pure and needs no curation:

- Stories become chapters, ordered by their first event. A chapter spans its events' real extents, ranges included. Chart stories (`attributes.graph`) and empty stories are not chapters.
- Lead events are the most significant events of the chapter (`eventSignificance`), capped at five, shown in time order.

An editor or agent curates by setting `attributes.guide` on a story:

| Field | Meaning |
| --- | --- |
| `order` | Reading order; chapters with an order come first, in that order. |
| `summary` | One or two sentences shown on the chapter; falls back to the story description. |
| `leadIds` | Exact lead events, in path order. Unknown ids are dropped. |
| `leads` | How many computed leads to keep when `leadIds` is absent. |
| `skip` | `true` keeps the story out of the tour. |
| `walkthrough` | Optional authored stop. The Guide opens on these stops and offers **Full chronology** for the other chapters. Use one lead per stop. |

Once any story carries a `guide`, the tour is exactly the curated stories; the rest stay reachable from the story list. A project with at least one curated story opens on the guide once; other projects show a "Guide" chip first in the story strip.

### Walkthrough stops

`walkthrough.records` lists chapter occurrences by `eventId`, with an optional `momentId` and short `label`. These records are selectable within the stop. `compareIds` lists the chapter occurrences that stay picked together on the timeline and World surface. Their recorded extents determine the comparison window. The selected occurrence and the comparison membership are independent.

`routeStoryId` can display another story's existing geographic route at the stop. Set `fitComparison` to frame the compared places on entering a stop whose events span multiple regions. `explore` accepts labelled links with `storyIds`, either one story or multiple compatible structures for comparison. **Back to Guide** restores the waypoint and its default comparison after exploration.

## Context-sensitive projection

The selected guide record, its explicit comparison scope (when applicable), or a selected narrative story overview can prefer a radial structure instead of the map. A single connected centre must have at least three distinct neighbours and account for at least 80% of distinct unordered pairs and other participants; ties do not qualify. The same rule is used in real and fictional projects. Repeated actions do not inflate hub strength, and all in-scope actions retain their individual IDs, direction, time and sources. A route, multiple referenced places, or an explicit geographic comparison keeps the map. Scope uses the actual linked occurrence IDs, not matching names or unrelated relationships between the same people.

This is disposable presentation state: it never adds a chart story or changes the guide, timeline selection, canonical locations or evidentiary meaning. Explicit authored structures take precedence. Map and structure share the world surface's stacking context; timeline cards, including their overflow beyond the chronology rail, remain above and interactive over either renderer. The view control switches between map and structure for that context; navigating to a different context restores the derived default. An inferred centre is a reading aid, not a finding of authority, responsibility or guilt.

## Design rules

- Facts first. Chapter text states what is recorded; hypotheses and findings stay in their own sections of the event detail.
- Mobile first: the project heading and chronology rail reserve physical space outside the World canvas. The guide and playback status share a bounded overlay under the heading, stacked in portrait or side by side on short landscape screens. Opening or closing the guide does not change canvas geometry. Selecting a chapter collapses the list into a stepper; controls retain 44px targets, with no hover requirement.
- No animation in the guide itself. Motion belongs to the timeline's focus transition, which the stepper reuses.
- The component (`site/components/reusable/guided-overview.ts`) is domain-neutral and has a Storybook story with fictional data.

## Identity, caching and placement

- A waypoint is one step on the path: chapter plus event, with its own index. An event that leads two chapters gets a waypoint in each and is never visited twice in a row. The component tracks the reader's waypoint index, not an event id.
- Curated `leadIds` count only if the event belongs to that chapter; duplicates are dropped.
- The host rebuilds the plan when `guideInputSignature` changes. The signature covers titles, times, significance, moments, source counts, story membership and guide data, so same-length edits and project swaps invalidate it.
- CSS grid reserves non-overlapping space for the guide and the shared presentation stage. Chapter content scrolls within the guide, while the timeline stays visible and interactive. Closing the guide returns its space to the stage.
