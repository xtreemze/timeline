# Timeline v3 architecture: continuous time, entities, and evidence

Status: proposed architecture for implementation.

This document defines the contracts required to evolve Timeline from a responsive chronology list into a zoomable temporal workspace suitable for research, incident reconstruction, historical analysis, and evidence review.

It is deliberately conservative about standards claims: the product can implement fields and workflows that align with standards, but it must not claim certification or conformance until the applicable licensed standards have been reviewed clause-by-clause and the implementation has been independently assessed where required.

## Product invariants

1. **The continuum is canonical.** Entities, occurrences/relationships, places, evidence, analytical records, stories, views, reports, and exports resolve through canonical identities rather than a view-owned chronology.
2. **Occurrences are modeled before they are projected.** Time, place, relationship, evidence, and narrative context belong to the canonical continuum; horizontal and vertical timelines are temporal projections of it.
3. **The temporal projection is continuous.** Its primary axis is linear and zoomable from century-scale overview to millisecond-scale inspection.
4. **Precision is not certainty.** A value can be precise to a millisecond and still be uncertain; a year-only value can be exact at year precision.
5. **Evidence is never silently rewritten.** Source facts, derived observations, analyst interpretations, and presentation annotations are distinct.
6. **Graph nodes are entity-only records.** People, organizations, software, devices and other domain entities may be nodes; places are reusable spatial records referenced by edges, never nodes.
7. **Local-first remains a product property.** Evidence-grade metadata does not imply a backend, cloud custody, or remote processing.
8. **Rendering is not the source of truth.** Marker position, connector style, terminal shape, icon, image, and expanded presentation are view metadata or derived state.
9. **Interchange is explicit.** Internal records may be richer than any one export format; lossy exports must report what cannot be represented.
10. **Accessibility is part of the data model.** Every semantic icon, image terminal, relationship, and visual state must have a non-visual representation.

## Temporal model

The v2 `start` / `end` strings are insufficient for:
- seconds and milliseconds;
- explicit timezone/UTC offsets;
- year/month/day precision independent of uncertainty;
- approximate, uncertain, open, or bounded dates;
- BCE / extended years;
- non-Gregorian or ordinal reference systems in future;
- preservation of source wording;
- interoperable provenance.

v3 should represent an event's temporal extent as a first-class object.

```json
{
  "time": {
    "type": "instant",
    "start": {
      "value": "2026-09-18T11:35:42.183+08:00",
      "precision": "millisecond",
      "certainty": "exact",
      "calendar": "gregorian",
      "timeZone": "Asia/Manila",
      "sourceText": null
    },
    "end": null
  }
}
```

For uncertain or approximate time:

```json
{
  "time": {
    "type": "interval",
    "start": {
      "value": "1944-06",
      "precision": "month",
      "certainty": "approximate",
      "earliest": "1944-05-15",
      "latest": "1944-07-15",
      "calendar": "gregorian",
      "sourceText": "around June 1944"
    },
    "end": {
      "value": "1944-08",
      "precision": "month",
      "certainty": "uncertain",
      "earliest": "1944-07",
      "latest": "1944-09",
      "calendar": "gregorian",
      "sourceText": "before autumn 1944"
    }
  }
}
```

### Required temporal fields

A temporal endpoint SHOULD support:

- `value`: normalized machine-readable value when known;
- `precision`: `millennium | century | decade | year | month | day | hour | minute | second | millisecond`;
- `certainty`: `exact | approximate | uncertain | inferred | unknown`;
- `earliest` and `latest`: optional bounded uncertainty;
- `calendar`: initially `gregorian`, later extensible;
- `timeZone`: IANA zone identifier when known and meaningful;
- `utcOffset`: preserved source offset when supplied;
- `sourceText`: verbatim human date wording where normalization could lose meaning;
- `referenceSystem`: optional URI/identifier for non-default temporal reference systems.

An endpoint whose date is genuinely unknown may set `value: null` only with `certainty: "unknown"`; it may still carry `earliest`, `latest`, `sourceText`, and `referenceSystem`. This is distinct from an **open interval boundary**. Open intervals use `openStart: true` or `openEnd: true` on the extent and keep the corresponding endpoint `null`. Missing endpoints without an explicit open flag are invalid.

The persisted object is canonical. Numeric epoch coordinates are derived for rendering and indexing. Do not make epoch milliseconds the only stored representation because they erase precision, uncertainty, timezone semantics, source wording, and alternative reference systems. Runtime intersection math may derive negative/positive infinity for explicitly open boundaries, but infinities and sentinel dates are never persisted. An unknown endpoint receives a derived coordinate only from real declared uncertainty bounds; a completely unbounded unknown date remains unlocatable.

Chronology records require a finite, known endpoint value for every boundary that the current finite timeline renderer must draw. Consequently, completely unknown or open chronology boundaries are rejected rather than being silently placed. Temporal graph relationships may retain open/unknown extents because graph topology can expose an `unknown` temporal state without fabricating a chronology coordinate.

### Standards alignment

- ISO 8601-1: basic date/time representation.
- ISO 8601-2: uncertain, approximate, unspecified, interval, and recurring extensions. The 2019 edition remains the published baseline while a second edition is under development in 2026; do not depend on draft-only syntax.
- W3C OWL-Time: explicit `Instant`, `Interval`, temporal precision, duration, and temporal reference systems.
- RFC 5545 iCalendar: optional import/export for `VEVENT`, including persistent `UID`, `DTSTART`, and `DTEND`.

## Continuous axis and viewport

The renderer operates on a `TemporalViewport`:

```ts
interface TemporalViewport {
  start: number;       // derived UTC/proleptic-Gregorian coordinate
  end: number;
  orientation: "horizontal" | "vertical";
  pixelLength: number;
}
```

The initial implementation can use millisecond coordinates for the current supported historical range. If the product later expands to geological/cosmological spans, introduce a wider coordinate abstraction rather than changing event records.

### Scale behavior

- Adaptive ticks MUST support at least:
  - 1/2/5/10/20/50/100/200/500 ms
  - seconds
  - minutes
  - hours
  - days/weeks
  - months/quarters
  - years/decades/centuries
- Tick selection is based on viewport span and target pixel spacing, not hard-coded screen breakpoints.
- Month/year/century ticks are calendar-aware rather than fixed-duration approximations.
- Zoom is anchored at the pointer/focus position.
- Drag pans the viewport.
- Trackpad, wheel, pinch, keyboard, and explicit zoom controls must map to the same viewport operations.
- Horizontal and vertical modes use the same geometry with a primary-axis transform.
- A "fit all" command computes the smallest useful viewport containing all visible temporal envelopes.
- The viewport state is presentation state and MUST NOT mutate event time values.

## Event rendering

Each event projects onto the axis with a connector from its temporal coordinate to a terminal.

A terminal can be:
- semantic icon (default);
- geometric shape;
- image thumbnail;
- evidence/media preview;
- user-selected custom glyph.

Suggested default semantic mapping:
- generic event: circle + calendar/event icon;
- decision: diamond + decision icon;
- evidence: square + evidence/fingerprint/file icon;
- communication: rounded terminal + message icon;
- person-related event: person icon;
- place-related event: map-pin icon;
- alert/incident: triangle + warning icon.

The icon is semantic; terminal shape and connector style can provide redundant visual channels but MUST NOT be the only way category or status is communicated.

### Connector model

```json
{
  "presentation": {
    "terminal": {
      "kind": "icon",
      "shape": "circle",
      "icon": "calendar-event",
      "imageAssetId": null
    },
    "connector": {
      "style": "solid",
      "weight": "normal",
      "elbow": "orthogonal",
      "lane": "auto"
    }
  }
}
```

The layout engine should:
- assign deterministic lanes;
- keep records with identical temporal coordinates as separate terminals and stack them perpendicular to the time axis rather than clustering them;
- keep instant-event cards anchored to their exact temporal coordinate and prioritize those fixed cards for the lane nearest the axis;
- treat an interval card's connector position as presentation-only: the range segment still owns the exact start/end extent, while sufficiently long visible ranges may place their card near the first or last quarter of the visible interval to keep the midpoint available for exact-date events;
- choose interval-card anchor candidates with measured obstacle pressure, preferring positions that avoid instant cards first and other flexible ranges second;
- preserve the previously chosen range side while it remains near-optimal so pan/zoom commits do not make cards flap between ends;
- minimize connector crossings;
- keep labels from obscuring ticks;
- preserve a stable event position while zooming;
- cluster or summarize when density exceeds available space;
- expand a clicked/focused item without shifting any canonical temporal coordinate;
- preserve keyboard focus through re-layout.

The world DAG and timeline declutterers deliberately do not share the full `d3-dag` Sugiyama pass. Sugiyama layering is appropriate for relationship topology because both layout axes are derived; on a timeline the primary coordinate is evidence-bearing time and is not available for graph layout to move. The chronology instead reuses the useful DAG-layout principles—measured node footprints, greedy coordinate choice, deterministic tie breaking, and previous-layout hysteresis—inside a constrained temporal planner. Decrossing remains unnecessary for ordinary event connectors because each card has a single immutable axis anchor; timed relationship bands continue to use their separate routing layer.

World relationship labels are a presentation constraint, not a physics input. After the orientation-aware world DAG and force pass establish stable node positions and routed relationship paths, label placement runs in deterministic screen space against both previously accepted label footprints and every rendered edge segment. Labels stay on a single nearby compass ring around their semantic origin; an ordinary label is suppressed when no nearby slot is clear rather than being displaced far enough to weaken its association. Selection/focus never changes the base label budget, collision priority, or placement order. Selecting an entity is the explicit readability exception: every rendered relationship incident to that entity must expose its predicate label. Those interaction labels are appended after the stable base pass and use a deterministic least-conflicted nearby fallback when the local graph is saturated, so selection never displaces established labels, detaches labels from their origin, or feeds label geometry back into graph physics.

## Entity model

Do not make "person", "place", or "evidence" special text fields on events. Introduce reusable entities and typed relationships.

```json
{
  "entities": [
    {
      "id": "person-1",
      "type": "person",
      "name": "Example Person",
      "identifiers": [{ "scheme": "isni", "value": "..." }],
      "attributes": {}
    },
    {
      "id": "person-2",
      "type": "person",
      "name": "Example Witness",
      "identifiers": [],
      "attributes": {}
    }
  ],
  "places": [
    {
      "id": "place-1",
      "name": "Example Place",
      "geographicIdentifier": "Example Place, Example Region",
      "geometry": { "type": "Point", "coordinates": [18.0686, 59.3293] },
      "crs": "OGC:CRS84",
      "icon": "place",
      "markerShape": "pin"
    }
  ],
  "relationships": [
    {
      "id": "rel-1",
      "subjectId": "person-1",
      "predicate": "witnessed",
      "objectId": "person-2",
      "placeId": "place-1",
      "itemIds": ["event-1"]
    }
  ]
```

### Person/entity alignment

- ISO 27729:2024 (ISNI) can be stored as an optional identifier for public identities. It is not a universal identifier for every private person and must not be required.
- RFC 6350 vCard is useful as an optional interchange target for contact-oriented person/organization records.
- W3C PROV-O distinguishes `Person`, `Organization`, and `SoftwareAgent` and is suitable for provenance mappings.

### Place alignment

- ISO 19112:2019: geographic identifiers and gazetteer concepts.
- ISO 19111:2019: coordinate reference systems.
- RFC 7946 GeoJSON: practical geometry interchange in WGS 84 / CRS84.

The UI creates places in a dedicated reusable registry rather than as graph nodes. A canonical place requires a name plus point or area geometry, may add a Point radius, and carries a semantic icon and marker shape for Leaflet. Edges reference the place by ID; geometry is never copied into nodes or edge labels.

## Evidence and provenance model

Evidence mode is optional per timeline/item. Ordinary historical or project timelines should not require forensic metadata.

A canonical evidence record SHOULD be able to capture:

```json
{
  "id": "evidence-1",
  "type": "evidence",
  "title": "Example image",
  "source": {
    "originalName": "IMG_0001.jpg",
    "mediaType": "image/jpeg",
    "sizeBytes": 4213376,
    "sourceLocator": "device://example/DCIM/IMG_0001.jpg"
  },
  "integrity": {
    "digests": [
      { "algorithm": "SHA-256", "value": "..." }
    ]
  },
  "acquisition": {
    "acquiredAt": "2026-09-18T03:35:42.183Z",
    "acquiredByEntityId": "person-investigator",
    "method": "logical-export",
    "tool": {
      "name": "Example Tool",
      "version": "1.2.3"
    }
  },
  "provenance": {
    "rootExhibitNumber": null,
    "exhibitNumber": null,
    "derivedFromIds": [],
    "custodyEventIds": []
  }
}
```

Evidence/provenance requirements must distinguish:
- source item;
- acquired copy;
- derived artifact;
- observation;
- analytical result;
- interpretation/opinion;
- report/presentation annotation.

Do not collapse these into one mutable record.

### Forensic standards alignment targets

- ISO 21043-2: recognition, recording, collection, transport, and storage of items of potential forensic value.
- ISO 21043-3: analysis.
- ISO 21043-4: interpretation.
- ISO 21043-5: reporting.
- ISO/IEC 27037: identification, collection, acquisition, and preservation of digital evidence.
- ISO/IEC 27041: suitability and adequacy of investigative methods.
- ISO/IEC 27042: analysis and interpretation with continuity, validity, reproducibility, and repeatability.
- ISO/IEC 27043: incident investigation principles and processes.
- CASE/UCO: practical investigation ontology for people, places, tools, actions, evidence objects, chain of custody, and chain of evidence.
- W3C PROV-O: generic provenance graph of Entities, Activities, and Agents.

A standards traceability matrix should be maintained separately. Public UI text should say "supports metadata aligned with..." until formal conformance has been established.

## Chain of custody

Represent custody as events/actions, not a single "current custodian" field.

```json
{
  "id": "custody-1",
  "type": "custody-action",
  "time": { "...": "same TemporalPosition contract" },
  "evidenceIds": ["evidence-1"],
  "fromEntityId": "person-a",
  "toEntityId": "person-b",
  "placeId": "place-1",
  "action": "transfer",
  "reason": "laboratory analysis",
  "recordedByEntityId": "person-c",
  "notes": ""
}
```

For tamper-evident workflows, an audit/hash-chain layer is required. Browser localStorage alone cannot provide evidentiary integrity guarantees.

## Event focus and expansion

Collapsed chronology state:
- terminal with semantic tag icon;
- short label;
- minimal temporal label;
- optional category/status affordance.

Selecting one item is a deliberate viewing operation. Focus never replaces the spatial shell. Instead, the chronology becomes a persistent edge rail, the relation graph remains mounted in the remaining canvas, and focused detail becomes a bounded shell-owned extension of the selected retained timeline card. In horizontal chronology it docks directly above the bottom rail; in vertical chronology it docks directly to the left of the right rail. A presentation-only bridge follows the retained card as the timeline settles, without reparenting the card or changing its canonical temporal coordinate. The focused detail is not a browser top-layer popover, so DOM/top-layer order cannot make the graph or application chrome unexpectedly steal its interactions.

Focus owns a viewport contract. Opening focused detail zooms the chronology inward around the selected event instead of preserving a broad overview. The nearest preceding/following chronology items may remain as relative context when they fit inside that local frame, but distant neighbours never cause focus to zoom out. If the selected event is inside a collision cluster, the viewport zooms further until its projected terminal is unique when temporal separation permits it. Equal timestamps remain lane-separated rather than pretending equal temporal coordinates can diverge.

Focused composition is content-first:
- images and the hero title receive the strongest visual emphasis;
- Context is the first detail tab and uses the full detail width for narrative description;
- location is not repeated inside detail; geographic context remains visible and actionable in the persistent world view;
- Evidence is the second detail tab and can replace the contextual region without moving the timeline rail;
- semantic tags, compact time/range information and provenance remain available without competing with the image/content hierarchy;
- relationship exploration remains in the persistent graph rather than duplicating a second graph inside detail.

Previous and Next are contextual chronology controls, but focus must not change persistent footer composition. They live with the focused-event header alongside “Zoom to related nodes” / “Fit related nodes”, use the same compact icon geometry, and preserve the focused local scale unless the next target requires additional collision separation. The related-node commands operate on the relationships attached to the focused chronology item through `relationship.itemIds[]`. Global World camera/layout commands remain in the persistent View controls. Small edit affordances may appear beside directly editable detail content; they are shortcuts into the same explicit Edit mode, not inline mutation.

The occurrence composer is permanent footer chrome rather than a hidden Edit-only action. In its resting state it is a compact command field; activating it expands that same footer region and may temporarily close larger utility surfaces. There is no separate Compose toolbar or editor-header button. This keeps authoring discoverable without introducing a second authoring-mode entry or changing toolbar geometry when selection changes.

The focused item must not mutate its temporal coordinate or chronology order. Escape or an explicit return action restores the ordinary chronology. Fullscreen may recompose the same shell for the physical viewport, but it must preserve focused detail, timeline context, and graph continuity rather than depending on browser top-layer restoration.

## Stories and analytical layers

Stories remain ordered references and must not alter chronology.

Timed relationships are first-class temporal graph edges. A relationship MAY carry the same `time` extent as an event so the renderer can answer both “who/what is related?” and “during which temporal interval did that relationship hold?”. The timeline reserves a relation band separate from event terminals; full graph exploration is a distinct linked surface.

Timeline exposes entity-node, reusable-place and edge authoring only in explicit Edit mode. Each node is exactly one durable entity. Actions, events, activities, meetings, transactions, decisions, processes, places/locations, dates/times and geometry are categorically not nodes. Directed edges connect entity endpoints and require a specific action verb or verb phrase. The predicate is action-only; `relationship.time` contains when it occurred and `relationship.placeId` references where it occurred. Generic association predicates such as `participatesIn`, `partOf`, `memberOf`, `relatedTo`, `associatedWith` or `connectedTo` are invalid. An edge may carry `itemIds[]` to identify chronology records that contextualize the action without promoting those records into graph nodes. Stories remain narrative references through `story.itemIds[]`, not graph topology. Persistent/no-anchor relations remain supported only when the action relation genuinely lacks a temporal extent and are intentionally not the authoring default.

The graph lens consumes the same canonical data as a temporal slice: timed relations and orphaned topology outside the visible timeline window are removed from the rendered graph, while explicitly persistent relations remain. Timeline bundles Memgraph Orb through npm so force simulation uses its worker-backed path rather than the direct-link main-thread fallback. Dense graphs can switch to WebGL rendering and GPU force without changing canonical records.

Add optional analytical overlays as separate records:
- hypothesis;
- contradiction;
- causality assertion;
- dependency;
- confidence assessment;
- annotation;
- citation;
- cluster;
- alternative interpretation.

These are analytical claims and should be attributable to an agent/source when evidence mode is enabled.

## Migration

v2 → v3 migration:
- `kind: event` becomes an `instant`;
- `kind: range` becomes an `interval`;
- existing `YYYY-MM-DD` becomes precision `day`;
- existing `YYYY-MM-DDTHH:MM` becomes precision `minute`;
- timezone remains unknown rather than assuming local time;
- original strings are preserved during migration;
- categories and story references remain stable;
- new entities/evidence/relationships arrays start empty.

Migration must be deterministic and reversible by export of the original v2 payload until v3 is proven stable.

## Implementation sequence

1. Pure time-scale kernel with adaptive ticks, pan, zoom, fit, and orientation-neutral geometry.
2. v3 temporal schema + v2 migration + validation.
3. Axis renderer integrated with current chronology.
4. Marker terminals, semantic icons/images, connectors, deterministic lane packing, click expansion.
5. Entity/relationship model and editors.
6. Evidence/provenance model, chain-of-custody actions, digests, and source records.
7. CASE/UCO + PROV-O JSON-LD import/export adapters; iCalendar and TimelineJS interchange.
8. Tamper-evident audit/export bundle and reporting.
9. Scale/performance/accessibility certification with large datasets.

## Non-goals for the first implementation

- claiming forensic certification;
- replacing dedicated evidence-container formats;
- embedding binary evidence directly in the chronology JSON;
- requiring ontology knowledge from ordinary users;
- forcing forensic forms on non-forensic timelines;
- geological/cosmological time before the human-history scale is correct and tested.


## Evidence support model

Evidence is reusable top-level data. Chronology items reference evidence by ID rather than embedding the same source repeatedly.

A record can represent:
- article/news source;
- PDF/document exhibit;
- analyst or witness note;
- generic document/record.

The relationship is intentionally phrased as *supports* rather than *proves*. Evidence records carry metadata and explanatory notes; separate provenance, chain-of-custody, authenticity, conflict, and evidentiary-weight models can extend them later.

Uploaded binary documents belong in browser file storage (currently IndexedDB), while canonical JSON keeps stable metadata and a blob key. Exporters must never silently inline large PDF binaries.

## Focus layout variants

Focused-event presentation is canonical-content / derived-layout:

- `hero-split`: large hero field with a supporting information rail;
- `evidence-dossier`: evidence dominates the right-hand reading field while media/context remain on the left;
- `editorial-mosaic`: narrative copy leads and media occupies an asymmetric opposite field.

The variant is stored under `item.presentation.variant`. The content and evidence model do not change between variants.

## Focus composition grid

Focused event presentation uses the six-column overlay system as a composition constraint rather than a generic equal-column dashboard.

- Context spans the full six-column reading width; Location is intentionally absent from the detail surface;
- Evidence spans all six overlay columns when its tab is active;
- landscape chronology favors a shallow, wide hero so the extension sits immediately above the bottom timeline rail;
- portrait chronology favors a taller media field while the extension sits immediately left of the right timeline rail;
- image navigation uses explicit previous/next controls plus position dots, with coarse-pointer hit areas of at least 48 CSS pixels;
- there is no separate Chronology section: the fullscreen timeline is the chronology, and the hero is the focused event selected from it; the hero metadata includes an explicit duration for ranged events.

Hero titles use container-relative `cqi` sizing rather than viewport width and deliberately become larger on focus because they are the primary identity of the selected timeline event. Cap/alphabetic `text-box` trimming is not used on the hero heading because display-face glyph bounds can be clipped. The heading retains block padding, balanced wrapping, and break-word protection for unusually long identifiers.

## Responsive presentation stage

The timeline is the persistent application and presentation canvas. The temporal relation graph retains an independent interaction model, but appears as an explicit overlay exploration surface in normal application mode and as a contextual backdrop inside focused Relations.

Presentation state records two independent dimensions:

1. **timeline orientation** — horizontal or vertical time axis;
2. **available stage shape** — wide, stacked/balanced, or tall.

Physical screen orientation never rewrites the timeline orientation.

### Composition rules

- The timeline owns the entire fullscreen stage at all times; selecting an event never gives a sibling surface layout ownership.
- With no focused event, the timeline axis remains centered.
- With a focused event, the timeline surface still fills the viewport while its axis shifts toward the lower edge for a horizontal timeline or the right edge for a vertical timeline.
- Event detail is promoted to the browser top layer as one responsive overlay. Desktop placement is chosen opposite the active timeline edge: upper/centered for a horizontal timeline and left/centered for a vertical timeline. Constrained mobile layouts progressively become a sheet while leaving timeline context visible.
- Place and relation sections remain part of the event-detail six-column composition. Their existing map and Orb graph renderers are moved behind their respective text as subdued interactive backdrops instead of consuming timeline geometry.
- The detail overlay is intentionally bounded and density-aware: desktop uses a wider but shallower compact composition (up to roughly 900 px for horizontal time or 720 px for vertical time) with clipped/condensed secondary copy so normal desktop cases do not require an internal scroll. Mobile remains a scrollable sheet capped to preserve visible timeline context.
- All visual surfaces use `min-width: 0` / `min-height: 0` contracts so maps, canvases and media can shrink without causing overflow.

### Application-shell ownership

Normal application mode separates persistent workspace commands, contextual chronology actions, and temporary utility surfaces. None of these may silently resize the presentation merely because a panel opens.

- The global bottom app bar is the persistent control plane and remains anchored to the physical bottom edge regardless of chronology orientation or utility-panel state. Its primary command set is Project, Edit, Browse, Compose and View. The dock itself must not require horizontal scrolling on narrow mobile viewports.
- View is the secondary spatial-control utility. Timeline orientation, semantic zoom, auto-advance, fullscreen, world camera controls, world layout controls and specialized analytical utilities live there rather than remaining permanently visible. View opens above the dock without reserving presentation geometry.
- Focused Previous and Next actions join the footer only while an occurrence is focused. Related-world actions remain in View. Edit continues to reuse the existing explicit editor surface until contextual inspectors replace the legacy editor path.
- Selecting an occurrence must not resize, move, or otherwise reflow the timeline in either portrait or landscape. Focused detail layers over the complementary world/graph region while chronology geometry remains identical to the unfocused state.
- Browse is always an overlay utility surface. Opening it never reserves a sidebar column or changes timeline/graph geometry. On phones it occupies the reachable viewport; on wider screens it provides a constrained right-side panel over a scrim. The overlay owns its stacking context and pointer interactions so content beneath cannot intercept input.
- Edit is fullscreen on compact/mobile viewports because form density benefits from the available area. On wider viewports it becomes a bounded right-side sheet over the unchanged presentation rather than a full-width workspace or a layout-reserving column.
- Utility content scrolls vertically inside its own surface. Horizontal overflow is a layout defect: descendants must shrink, wrap, or switch to a narrower internal grid.
- Browse owns search, category filtering, empty-state explanation and the chronology list. Those are not repeated on the primary canvas.
- Item, Story, Category and Graph forms reuse the existing data model inside one editor surface with internal tabs; the global app bar therefore exposes one Edit entry rather than duplicating editor tabs.
- Viewing is the default application paradigm. Browse, View, event focus, graph inspection and fullscreen presentation are non-mutating.
- Edit is the only supported transition into item/story/category/graph mutation mode. Entering it closes focused viewing and other large utilities, while Project lifecycle commands such as load, import, export and clear remain available without entering Edit first.
- The relation graph is a permanent workspace surface rather than a mode. It remains mounted next to the edge-docked timeline in ordinary and fullscreen presentation, including while focused detail is open.
- Project identity remains visible on the timeline rail. Project lifecycle actions remain behind the Project command; dense display controls remain behind View.
- Every interactive mobile control follows the 44 CSS px coarse-pointer target floor, the primary dock never depends on horizontal scrolling for discoverability, and utility/detail surfaces remain safe-area aware with no primary-document scrolling.

### Focused event presentation

Focused event mode does not duplicate chronology in the detail overlay: the fullscreen timeline is the chronology, and the enlarged hero heading is the selected event's identity. It reuses the existing Place and Relations sections rather than creating independent fullscreen lenses. The canonical temporal graph remains one renderer and stays mounted in its persistent graph surface while focused detail layers above it. The presentation map may move into the Place section while retaining pan/zoom/touch interaction.

Text remains the foreground information layer. Map and graph backdrops use reduced opacity/saturation plus a directional paper scrim, keeping labels readable while leaving exposed portions of each visualization directly interactive. The relation graph is a direct-manipulation surface: selecting a node or edge only changes graph selection styling and never opens an inspector, JSON panel, navigation target, or editor.

### Resize synchronization

A `ResizeObserver` measures the presentation stage and updates its shape class. Timeline geometry rerenders after any stage resize. Graph topology is not recomputed merely because presentation dimensions change; Orb is recentered against its existing node positions. Fullscreen changes receive a two-frame geometry refresh so layout, canvas size and graph camera settle after the browser finishes resizing the fullscreen element.


## Fullscreen evidence presentation surfaces

A focused fullscreen event has two compositional layers:

1. the timeline, which permanently owns the full viewport and shifts its axis toward an edge when focus is active;
2. the event-detail top layer, which contains the selected event hero, context, evidence, Place and Relations sections; it does not repeat chronology as a separate section.

The Place section renders stored GeoJSON context behind its foreground text. Semantic-icon markers identify points; LineString/MultiLineString geometries provide tracks or trails; Polygon/MultiPolygon geometries provide areas; GeometryCollection/Feature/FeatureCollection inputs and optional `mapFeatures[]` overlays are supported. Recorded point accuracy may appear as an uncertainty circle. The presentation map is interactive: panning, wheel/pinch zoom, double-click zoom, box zoom and keyboard navigation are enabled.

The Relations section reuses the focused event's one-hop Orb neighborhood behind the foreground relation text. The graph remains interactive for node/edge selection, long-press/touch drag, pan/zoom and force-mediated repositioning. Selection has no interface side effect; mutation is unavailable until the user explicitly enters Edit mode.

Physical screen orientation never mutates the selected timeline-axis orientation; it only influences whether event detail behaves as a bounded popover or a sheet.
