# Temporal graph and interaction architecture

This document defines the rendering and interchange foundation for dense chronology, temporal relationships and future large-scale relation exploration.

## Collision-driven event clustering

Clustering is view state, never canonical data.

1. Each visible item is projected from time into its current pixel position.
2. Adjacent projected terminals are fused only when their positions would collide at the current zoom.
3. A cluster stores references to the underlying items plus the earliest/latest temporal coordinates.
4. Clicking a cluster uses the same weighted viewport interpolation as ordinary zoom, expanding the local interval until the underlying events have enough visual room to separate.
5. Zooming out can fuse the same events again without changing any event record.

This makes clustering reversible and deterministic from the current viewport.

## Weighted motion

Zoom already converges toward a target viewport. Panning now follows the same physical language:

- pointer movement is sampled with Pointer Events;
- when available, `PointerEvent.getCoalescedEvents()` contributes higher-resolution motion samples;
- live panning follows the pointer through an exponential response rather than jumping directly to every sample;
- release velocity is estimated from recent samples;
- viewport velocity decays exponentially after release to create inertial continuation;
- keyboard pan targets use the same weighted viewport interpolation;
- `prefers-reduced-motion` disables inertial continuation.

The motion primitives live in `site/timeline-motion.js` so future node drag/drop and graph-surface manipulation can use the same response constants.

## Haptics

Haptics are optional progressive enhancement.

Timeline attempts short, low-intensity feedback for:

- event-cluster fusion/splitting;
- event/cluster selection;
- release into inertial motion.

Stationary occurrence-card long press also picks a card without opening its reader. This applies to touch and desktop primary-button holds, using the same timer and normal click suppression.

Native macOS hosts may deliver user-initiated semantic feedback via AppKit's current default performer. The [local-only native pilot](../native/macos/README.md) demonstrates this path. An ordinary browser/PWA cannot call AppKit. Native rejection does not trigger a duplicate browser pulse. Browser touch uses `navigator.vibrate()` where supported; legacy browser gestures preserve their existing vibration path. Explicit pointer or keyboard events are quiet in ordinary browsers. Controller rumble is available only when the actual originating controller is supplied, never merely because a controller is connected.

Haptics never block interaction and unsupported/rejected effects are ignored. Programmatic cluster/layout events never cross the native bridge. Native world gestures and production application packaging remain separately gated.

The anchored viewport date fields also emit a single small calendar detent (`date`, 4 ms browser vibration) when a previously visible value changes during trusted, direct timeline navigation. Both edges and multiple calendar units share one pulse, with a 140 ms refractory interval and no queued playback. Initial fields, newly displayed hierarchy units, unchanged fields, programmatic restoration, playback, and the inertial continuation of a gesture are silent. A pinch-scale tick or touch-drag start takes priority when the same input produces both. The date detent does not rumble unrelated connected gamepads. Reduced motion changes animations, not the semantic date feedback; unsupported vibration is a no-op.

The native macOS pilot (#1461) remains separate from the public web runtime. When integrating it, admit `date` as a trusted semantic event through its existing versioned native bridge, map it to the AppKit level-change performer, respect system settings and native throttling, and use only one transport. An ordinary browser/PWA cannot invoke AppKit directly; physical trackpad feedback needs native-host certification.

## Ambient temporal typography

Months containing one to three visible chronology segments may be promoted into an ambient `MMM YYYY` accent. The accent is:

- bottom-aligned in landscape;
- edge-aligned with vertical writing in portrait;
- visually behind events and range segments;
- paired with compact day/time tick labels to avoid repeating month/year on every mark.

Monaspace Krypton v1.400 is used for this numeric/time display layer because Monaspace supports texture healing through the `calt` OpenType feature. The CSS also uses:

- `font-variant-numeric: tabular-nums slashed-zero`;
- `font-size-adjust: ex-height from-font`;
- `text-box: trim-both ex alphabetic`;
- the Monaspace stylistic-set features enabled for the ambient accent.

References:

- https://github.com/githubnext/monaspace
- https://developer.chrome.com/blog/css-text-box-trim

## Viewport canvas and overlay grid

The timeline owns the application viewport and is not compressed into a page-level column layout. Content surfaces that float above it use a compact six-column internal grid.

- chronology geometry always uses the full available timeline canvas;
- event detail, editor sheets, browser sheets and inspectors use bounded overlays;
- focused Place and Relations sections reuse the canonical map and graph inside that six-column overlay;
- graph, map and text layers never become sibling columns that shrink or crop the timeline;
- timeline-axis coordinates remain continuous and do not snap to overlay columns.


## Temporal graph contract

The canonical model deliberately separates entity topology from spatial context:

```json
{
  "entities": [
    { "id": "person-a", "type": "person", "name": "Example Person", "attributes": {} },
    { "id": "person-b", "type": "person", "name": "Example Witness", "attributes": {} }
  ],
  "places": [
    {
      "id": "place-a",
      "name": "Example Place",
      "geometry": { "type": "Point", "coordinates": [18.0686, 59.3293] },
      "crs": "OGC:CRS84",
      "radiusMeters": 250,
      "icon": "place",
      "markerShape": "pin"
    }
  ],
  "relationships": [
    {
      "id": "rel-1",
      "subjectId": "person-a",
      "objectId": "person-b",
      "predicate": "witnessed",
      "placeId": "place-a",
      "itemIds": ["event-1"],
      "time": {
        "type": "interval",
        "start": { "value": "2026-09-01", "precision": "day", "certainty": "exact", "calendar": "gregorian" },
        "end": { "value": "2026-09-30", "precision": "day", "certainty": "exact", "calendar": "gregorian" }
      },
      "attributes": {}
    }
  ]
}
```

A node represents exactly one entity. Places, locations, coordinates, geometry, dates, times, periods, actions and events are never graph nodes. A relationship label contains only the action predicate. Its temporal extent is stored in `relationship.time`; its spatial context is a `relationship.placeId` reference to one canonical `places[]` record. Those properties drive timeline and map projections independently from the label.

`itemIds[]` links an action back to chronology/presentation records without turning chronology items into graph nodes. Untimed relationships remain valid only when the action genuinely has no temporal extent.

## Renderer-neutral temporal graph data

`TimelineGraph.toTemporalGraph()` emits entities with unique node IDs and relationships with unique IDs, start and end IDs. Entity type, relationship time, place references, chronology context and attributes remain available to projection consumers. Place geometry stays in the canonical place registry.

The deprecated `toOrbGraph()` name is retained as a data-only alias for existing integrations; it does not load or require a renderer.

## Large-scale direction

The timeline and relation graph should remain coordinated but independently renderable:

- timeline: temporal projection, clustering, month/year context and relation activity bands;
- graph: entity topology, relation density, neighborhoods and graph algorithms;
- shared selection: selecting an event/entity/edge highlights its counterpart on the other surface;
- shared temporal filter: the rendered graph is a temporal slice of the timeline viewport; timed relations outside the window leave the rendered topology, while explicitly persistent relations remain;
- GPU/WebGL should be preferred for graph density, while the chronology remains semantic DOM where practical;
- graph clustering/level-of-detail must be based on viewport density rather than mutating graph records.

This separation prevents the force layout from becoming the source of truth for chronological position.


## Authoring surface

The Graph editor now exposes the canonical graph directly.

### Node contract

A node is one entity, with no verb/action and no spatiotemporal context. The minimum authoring shape is:

```json
{
  "id": "person-a",
  "type": "person",
  "name": "Example Person",
  "attributes": {
    "role": "investigator",
    "caseId": "A-42"
  }
}
```

The UI labels `attributes` as **Properties** because graph-database users typically reason about node properties rather than implementation field names. Import normalization accepts either `properties` or `attributes`. Node validation rejects place/location, date/time/period, coordinates, geometry, latitude/longitude, radius and similar fields: those describe an action's context, not the entity itself.

### Place contract

Places are reusable spatial records outside graph topology. Create a place once and reference it from many edges:

```json
{
  "id": "place-a",
  "name": "Example Place",
  "geometry": { "type": "Point", "coordinates": [18.0686, 59.3293] },
  "crs": "OGC:CRS84",
  "radiusMeters": 250,
  "icon": "place",
  "markerShape": "pin"
}
```

Geometry may be a Point, Polygon or MultiPolygon. A Point may additionally carry `radiusMeters`. `icon` is the semantic marker icon and `markerShape` is one of `pin`, `circle`, `square` or `diamond`. Canonical-place identity is deduplicated so equivalent name/geometry/radius records are reused instead of copied.

### Edge contract

Edges are directed subject–action–object statements:

```json
{
  "id": "rel-1",
  "subjectId": "person-a",
  "predicate": "called",
  "objectId": "person-b",
  "role": "caller",
  "placeId": "place-a",
  "attributes": {
    "channel": "phone"
  },
  "time": {
    "type": "interval",
    "start": { "value": "2026-09-01", "precision": "day", "certainty": "exact", "calendar": "gregorian" },
    "end": { "value": "2026-09-30", "precision": "day", "certainty": "exact", "calendar": "gregorian" }
  }
}
```

The action label is stored in `predicate` and contains the action only. It must not contain a place name, date/time, or spatial/temporal suffix such as “at”, “near” or “during”. Both endpoints must reference reusable entity nodes, and they must be different entities. Self-loop edges (`subjectId === objectId`) are structurally invalid: if an action has no meaningful second entity, it remains chronology context rather than being represented by a synthetic loop. `placeId` and `time` are independent edge properties. Chronology items and stories are never graph endpoints: `relationships[].itemIds[]` records which timeline items contextualize an action, while story membership stays in `story.itemIds[]`. Referential normalization rejects invalid entity endpoints or unknown place references.

Authoring SHOULD give a relation an instant or interval whenever its temporal extent is known. The editor therefore defaults new relations to a dated instant. “Persistent / no temporal anchor” is an explicit exception for genuinely timeless topology rather than the default way to avoid entering a date.

## Canonical property-graph discipline

Timeline follows a stricter profile than a general labelled-property graph. The normative rules, external Memgraph/Neo4j/Neptune references, type contract, deduplication identity, cycle policy, and n-ary-action guidance are collected in [GRAPH-MODELING-RULES.md](GRAPH-MODELING-RULES.md).

At runtime, `TimelineGraph.GRAPH_MODEL_RULES` publishes the profile, `relationshipFactKey()` defines canonical action-fact identity, `auditGraphStructure()` detects orphan entities/duplicate facts/mirrored copies while preserving legitimate reciprocal cycles, and `validateGraphInput()` enforces the same rules on strict input. The editor uses `findDuplicateRelationship()` and `findMirroredRelationship()` before mutation so authoring and import validation do not diverge.

A cycle is not intrinsically invalid. Two opposite-direction edges are allowed when they describe different actions or distinct temporal facts. What is prohibited is using a same-action reverse copy as a substitute for query-time bidirectionality, or creating a dummy node/edge simply to force a chronology action into the graph.

## Timeline-synchronized graph lens

The deck.gl WorldSurface is the exploratory geographic renderer. The structure lens (`site/temporal-graph-view.ts`) passes canonical graph projections to `DeckStructureSurface`, using deck.gl's orthographic view and shared semantic marker, edge, arrow and label presentation.

- Persistent relations remain visible; timed relations follow the timeline viewport and event-driven relation state.
- Structure hierarchy slots are derived presentation coordinates, not geography. Screen-space marker separation moves automatic nodes horizontally without changing their rows; a held or last-dropped node takes priority. Zooming into a chart relaxes collision displacement back toward preferred slots. The layout and manual offsets never rewrite the canonical graph.
- Timeline navigation changes edge state without rebuilding unchanged topology.
- Canonical selection is shared with the application; pan, zoom and node drag do not mutate authored entities, relations, dates or anchors.
- WorldView remains the sole geographic renderer; deployment requires a supported deck.gl graphics backend.

## Event-driven relation lifecycle

A relation can exist independently of a chronology event, while events can change its state without rewriting prior history.

- `relationships[].initialState` is `active` by default and can be `inactive`.
- `item.relationChanges[]` references an existing relationship.
- `activate` makes that edge active from the event timestamp.
- `deactivate` makes it inactive from the event timestamp.
- `update` can change the effective action label, role, and/or merge a property patch from the event timestamp.
- changes are replayed in canonical event-time order to derive edge state for the current timeline window.

The focused-event graph uses the focused item's `itemIds[]` relationship context plus any `relationChanges[]` references to seed the relevant canonical entity-to-entity edges. The event itself never enters graph topology.

## Focused graph integration

Each focused chronology event receives a bounded one-hop graph neighborhood. The canonical world projection supplies the relations context rather than receiving separate layout ownership. The graph itself has no card header, toolbar, inspector, JSON dump, or click-triggered navigation. Clicking a node or edge only selects it in place; pan, zoom, drag and force response remain available. Editing graph records is confined to the explicit Edit surface.

## Presentation graph semantics

When an event is focused, the global graph switches from the full case topology to a bounded one-hop entity neighborhood seeded by relationships whose `itemIds[]` contain that chronology item and by relationships named in the item's `relationChanges[]`. The neighborhood retains:

- entity nodes connected by those contextual action edges;
- neighboring entity nodes reachable within the configured depth;
- temporally active or explicitly timeless action relations among those nodes;
- an otherwise-inactive canonical relation when the focused event itself changes it.

Inactive unrelated edges are excluded from neighborhood traversal so the presentation graph remains explanatory rather than becoming a miniature version of the entire case graph.

The world and structure surfaces share semantic node and edge styling based on entity type, authored style, and relation predicate.

### Drag execution

An active node drag owns its original pointer. The camera remains fixed until release; movement updates the same node independently of subsequent picking. Geographic drags pin the derived position in the world force simulation while preserving altitude. Structure drags hold an absolute Cartesian presentation position even when the hierarchy recalculates; on release the offset is relative to the latest slot. Canonical geography and relation semantics are unchanged.

## Coincident chronology coordinates

Distinct chronology records may legitimately share the same exact temporal coordinate. Pixel zoom cannot separate identical coordinates, so they MUST NOT be fused into a cluster whose only action is further zoom. Coincident records remain individual timeline items and are assigned perpendicular presentation lanes so their terminals stack without covering one another. Clustering remains appropriate only for distinct temporal coordinates that collide at the current scale.

## Range tracing

A range is visually meaningful for every point in its interval, not just its start/end. If any portion of a range intersects the viewport, Timeline derives a presentation anchor from the midpoint of the visible intersection. The label terminal and connector use that anchor while the displayed date text retains the canonical start/end values. This keeps an on-screen range traceable to its event even when the actual start lies outside the viewport. Semantic zoom only changes the temporal viewport; it must not suppress items that intersect that viewport. Close/isolated zoom therefore preserves a spanning range even when neither endpoint is currently on-screen.
