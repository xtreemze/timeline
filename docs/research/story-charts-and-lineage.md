# Showing organization charts and family lineage in Lūm

Status: research recommendation, nothing implemented. Written 14 Dec 2026. This repo is public, so the note contains no case data.

## Question

Organization charts (authority top-down) and family lineage (earliest ancestor down, one generation per row) are not timelines. Is one story per family or organization still the right container, or is there a better model?

## What Lūm does today

Verified in `src/layout/story-graph-layout.ts` and `src/layout/generation-layout.ts`:

- A story can carry `extensions.graph` with `layout: "generations"`, a member list (`entityIds`) and three predicate lists (`descent`, `descentInverse`, `peer`). The story, not the layout code, says which relationship means "ancestor of".
- The graph view is scoped to those members. Edges whose `temporalState` is `inactive` at the cursor are dropped, and a member appears only while at least one of its relations holds. So the timeline cursor already drives membership over time.
- Each node gets a rank (its generation) and sits on one horizontal row. Peer links (partners, co-owners) share a row. Back edges are dropped to keep the structure acyclic. Disconnected families sit side by side.

So the "chart as a view of the story" idea is already the shape of the code. The open questions are discovery, selection linking and the layout's limits.

## Findings from prior art

Sources are listed at the end. Where a page did not state something I say so rather than infer it.

**Genealogy tools model the couple, not just the person.** Gramps keeps a separate Family record that relates partners, carries a type (married, unmarried, civil union, custom) and holds the children; events are separate shareable objects, and a child can belong to more than one family ([Gramps data model discussion](https://archive.fhiso.org/BetterGEDCOM/GRAMPS%20Data%20Model.html)). The same idea runs through GEDCOM's FAM records. Consequence for Lūm: a row of people joined by "partner" peers works for simple cases, but multiple partners, half-siblings and remarriage are easier to draw if a union is a small connector node that children hang from. Lūm can keep its flat predicates and have the layout synthesise the union connector, without changing the data standard.

**Genealogy chart types are named views of one dataset.** Topola offers ancestors, descendants, hourglass (both directions) and relatives charts over the same data ([Topola](https://www.github.com/PeWu/topola), Apache-2.0, D3 SVG). Family Chart is an MIT-licensed D3 library with zoom, pan and focus-on-person navigation ([family-chart](https://github.com/donatso/family-chart)). Neither page documents touch support or how multiple marriages are laid out, so I could not confirm either is mobile-ready. Lesson: "descendant chart from the earliest ancestor" and "hourglass around the selected person" are two modes of one chart, not two stories.

**Link-analysis tools separate the chart from the timeline and link them.** i2 Analyst's Notebook offers association charts for entities and links and timeline charts where dated items become event frames and undated ones become theme lines ([i2 charts](https://docs.i2group.com/anb/9.4.0/charts.html), [timeline charts](https://docs.i2group.com/ibase/10.0.1/creating_timeline_charts.html)). The pages I could read do not describe selection syncing across the two, so I do not claim that. The useful lesson is the split itself: structure and time are different views of the same items, and undated structure must still be drawable. For Lūm, a chart edge with no date should render as always true, flagged by the existing precision indicator.

**Time on a graph: animation is not enough.** A controlled study on large touch displays compared small multiples, interactive animation and interactive timeslicing for dynamic networks. Timeslicing helped when comparing distant points in time and helped less for contiguous intervals ([Lee, Archambault, Nacenta](https://arxiv.org/abs/2008.12747)). An earlier study by Archambault and colleagues on animation versus small multiples and mental-map preservation is indexed at [PubMed](https://pubmed.ncbi.nlm.nih.gov/20498503/); I could not read its abstract here, so I do not cite its result. Practical reading: scrubbing the cursor should keep nodes in stable positions (preserve the mental map), and a "compare two dates" affordance is worth considering for charts, for example "who held the company in 2009 versus 2011".

**Layout engine.** d3-dag provides Sugiyama layered, Zherebko and grid layouts and needs explicit node sizes ([d3-dag](https://github.com/erikbrinkman/d3-dag)). The page does not say how multi-parent nodes are placed, and the repo defers a d3-dag 2 upgrade. Lūm's own generation layout already guarantees the property Carlos asked for (one generation per row) which Sugiyama only approximates, so it should stay the chart engine. d3-dag stays for the general graph view.

## Options compared

| Option | Fit | Cost | Verdict |
| --- | --- | --- | --- |
| A. Separate non-timeline "chart" objects beside stories | Clear mental model | Second container, second persistence path, duplicate membership rules | No. Breaks "one story per family or organization" and the shared cursor |
| B. One story per family/org, chart as the story's default view (current direction) | Reuses scoping, cursor, precision flags, file format | Needs discovery, kind tag, selection link | **Recommended** |
| C. Adopt a genealogy library (family-chart, Topola) | Mature couple layouts | D3 SVG, own state and styling, unproven touch support; fights Lit and token design; would not draw org charts | No for the engine; borrow ideas only |
| D. Adopt a general layered layout (d3-dag Sugiyama) for charts | Already in repo | Rows are approximate, multi-parent placement unclear | No; keep generation layout |

## Recommendation

1. **Keep one story per family or organization** and make the chart that story's primary view. Record the story's kind (`family`, `organization`, `sequence`) in `extensions.graph` or a sibling field, and open `family` and `organization` stories on their chart and `sequence` stories on the timeline. The chart is a lens on the story, not a second object.
2. **Add hourglass focus to family charts.** Default: whole descendant chart from the earliest ancestor. Tapping a person offers "focus": ancestors above, descendants below. This is the genealogy convention and shrinks big families on a phone.
3. **Model unions in layout only.** Synthesise a small union connector for partner peers so children attach to the pair, and so half-siblings and remarriage read correctly. No change to the .lum node and edge standards.
4. **Link chart selection and timeline both ways.** Selecting a person or role highlights their events on the timeline; selecting an event pans the chart to its participants. Selection stays in one shared state, matching how the map and timeline already link.
5. **Keep the cursor as membership control with stable positions.** Compute node positions once over the story's whole span and let nodes appear and fade as relations start and end, so scrubbing does not reshuffle the chart. Consider a two-date compare mode later (Lee et al. suggests value for distant dates).
6. **Mobile-first controls.** Pinch and drag everywhere on the chart, a fit-to-width button, tap for a compact detail sheet (same as the timeline's), no hover dependence. Rows stay horizontal, and wide generations scroll horizontally rather than shrink below a readable size. Verify in dark mode and with dense families on a phone, per the project's QA rule.
7. **Weak-precision and undated edges stay visible.** Undated structural edges draw as always valid with the precision flag; dated ones follow the cursor.

## Suggested order of work (if Carlos wants it)

1. Story kind tag and open-on-chart behaviour.
2. Two-way selection link.
3. Stable positions across the cursor.
4. Union connector and hourglass focus.
5. Phone QA pass (dark mode, dense family, contrast, overlap).

## Limits of this research

Search results gave titles and links, and several pages (PubMed, i2 chart pages, Topola, family-chart) did not state layout or touch details. Claims above are limited to what those pages said or what the Lūm source shows. Before choosing option C, someone should try family-chart and Topola on a phone.

## Sources

- Gramps data model discussion: https://archive.fhiso.org/BetterGEDCOM/GRAMPS%20Data%20Model.html
- Topola: https://www.github.com/PeWu/topola
- family-chart: https://github.com/donatso/family-chart
- i2 Analyst's Notebook charts: https://docs.i2group.com/anb/9.4.0/charts.html
- i2 iBase timeline charts: https://docs.i2group.com/ibase/10.0.1/creating_timeline_charts.html
- Lee, Archambault, Nacenta, interactive timeslicing for dynamic graphs: https://arxiv.org/abs/2008.12747
- Animation, small multiples and mental-map preservation: https://pubmed.ncbi.nlm.nih.gov/20498503/
- d3-dag: https://github.com/erikbrinkman/d3-dag
