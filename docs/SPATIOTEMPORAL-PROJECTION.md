# Occurrence-centered spatiotemporal world projection

Status: architectural contract  
Parents: #236, #244, #247  
Execution: #386, #438, #436/#439, #437, #445, #433, #249, #41

## Decision

Lūm is occurrence-centered and world-surface based.

- **Entities persist.**
- **Occurrences activate/deactivate.**
- **Places remain globally anchored canonical records.**
- **Earth is the default spatial reference frame when geography exists.**
- **Topology is rendered above geography, not beside it in a separately synchronized graph.**
- **The retained timeline remains the complementary temporal surface.**
- **Renderer, physics, camera, altitude and graph positions remain derived.**

An occurrence is the domain junction for relationship + time + place + evidence. The application coordination center is a shared spatiotemporal viewport and projection layer, not deck.gl, luma.gl, cosmos.gl, Sigma, Orb, Leaflet, D3, or the timeline renderer.

```
CanonicalProject
  ├─ entities
  ├─ occurrences / relationship facts
  ├─ places
  ├─ evidence
  └─ stories
        ↓
Runtime indexes
  ├─ SemanticGraphIndex
  ├─ TemporalOccurrenceIndex
  └─ SpatialAnchorIndex
        ↓
SpatiotemporalViewport
        ↓
SpatiotemporalProjection
  ├─ TimelineProjection
  ├─ WorldProjection
  └─ AccessibilityProjection
        ↓
Replaceable execution adapters
  ├─ WorldSurface
  │    └─ deck.gl/luma.gl globe-first reference implementation
  ├─ ForceSimulation
  │    ├─ cosmos.gl-derived/shared-GPU experiment
  │    ├─ worker/reference solver
  │    └─ future custom GPU/WASM solver if measured
  └─ compatibility/reference surfaces
       └─ Sigma topology-only reference
```

The previous long-term split into `GraphProjection + MapProjection` is superseded. Geography and graph topology are two coordinate/constraint systems over the same `WorldProjection`.

## Occurrence activation

For a temporal viewport `[w0,w1]`, an occurrence is logically active when:

```
occurrence.start <= w1
AND
effectiveEnd(occurrence) >= w0
```

An instantaneous occurrence has `effectiveEnd = start`.

Rendering may retain entering/leaving material for continuity and may ramp physical influence across several ticks, but this must not alter logical activation.

## Canonical identity versus rendered instances

Canonical entities do not acquire one permanent location merely because their occurrences happen at places.

Each active canonical entity has exactly one rendered world node. If its active occurrences reference several places, that one node carries several geographic anchors:

```
canonical entity Alice ●
  ├─ anchor → Stockholm
  ├─ anchor → Copenhagen
  └─ anchor → Malmö
```

The node carries the canonical entity ID plus the active occurrence IDs and spatial anchors that currently constrain it. Selection, evidence, neighborhood queries and editing resolve through that single canonical identity.

Spatial multiplicity belongs to anchors and occurrence context, never to replicated entity nodes.

## Coordinate model

`WorldProjection` may provide several derived coordinate channels for one rendered instance:

```ts
interface WorldInstance {
  canonicalId: string;
  occurrenceId?: string;

  geographicAnchor?: {
    longitude: number;
    latitude: number;
    sourceAltitude?: number;
    certainty?: number;
  };

  localOffset?: readonly [number, number];
  visualAltitude?: number;
  topologyPosition?: readonly [number, number, number?];
}
```

Rules:

- WGS84/source-backed place geometry is canonical when supported by evidence.
- topology coordinates are disposable;
- local tangent offsets around a geographic anchor are disposable;
- visual altitude is presentation state, not evidence of physical elevation;
- derived geographic offsets for unlocated nodes are never written back as place evidence;
- renderer coordinates, globe Cartesian coordinates, ECEF values, GPU buffers and camera transforms are runtime state only.

## Globe-first world surface

The default spatial presentation is a 3D globe/world surface when spatial context is available.

Geographic anchors lie on or near the Earth surface. Relational topology is elevated so nodes and edges remain legible and directly interactable.

Conceptually:

```
      entity ●────● entity
              \  /
               \/
          occurrence anchor
                 │
                 ◎ place
          ─────────────
             Earth
```

Visual altitude may depend on semantic zoom, density and interaction state. It must remain deterministic for fixed projection inputs and must not masquerade as canonical altitude.

### Zoom and local graph room

`worldFloatingGraphRadiusPx(zoom)` is not constant: it grows by 10% of the base radius per zoom level above 3 and is capped at 2x the base (`WORLD_LOCAL_GRAPH_RADIUS_PX`). The earlier rule that graph scale is invariant under zoom is withdrawn; the camera still owns map scale, and Sugiyama/D3 still own graph topology.

### Screen placement contract

Placement has two owners and one order. The D3/DAG layout owns where a marker belongs (metres around its place, scaled by `worldPresentationOffsetScale`). A final, optional **screen adjustment** only separates markers that would still overlap on screen. It never changes anchors or stored offsets, and it is the only thing allowed to do so on screen:

- It measures with the **deck viewport itself** (`viewport.project` / `unproject`), so globe curvature, bearing, pitch, altitude and the antimeridian are honoured. It skips back-facing and far off-screen markers.
- The solver (`src/layout/world-screen-spread.ts`) is pure, deterministic and independent of input order. It pushes overlapping markers apart by at most one viewport graph radius (which grows with zoom like the local graph radius, see above); only an acquired drag is pinned. Selection retains the settled rendered position rather than snapping it to its original anchor.
- Results are stored as **geographic positions**, not pixels, and are recomputed only when the projection, the quarter-level zoom band, the 5-degree bearing/pitch band, drag, viewport size or roughly half a screen of panning changes. Ordinary pan and zoom frames reuse them, so markers do not swim. A deck viewport that lags the camera by more than 0.3 zoom levels keeps the previous result.
- **Bounded cost:** at most 1,500 markers take part (pinned first, then by visual weight); the solver runs at most 160 iterations and stops at a pair-check budget (150,000 by default); it counts as settled when no overlap exceeds 1 px and reports `truncated`. `DeckWorldSurface.getPlacementDiagnostics()` exposes participants, displaced count, `capped`, `truncated`, iterations and pair checks. Dense same-anchor piles of 1k, 10k and 50k markers are covered by tests.
- The **zoom buttons** (`DeckWorldSurface.zoomBy`) zoom in toward the densest place (most entities, at least three), like a pointer-anchored zoom, so an off-centre cluster grows toward the reader instead of sliding away. Zooming out, and scenes without a dense place, zoom about the centre.
- **Large groups reveal only where they fit.** Measured with fictional dense fixtures (`tests/dense-cluster-readability.test.mjs`): up to about 40 markers with hub edges settle with no overlap and under 12% of edge length hidden under another marker; at 60 and above, the phone spacing budget (about 250 px) is not enough and the solver reports `truncated`. A tap on a group of more than 32 members therefore zooms toward it (to zoom 3, `worldDenseRevealMinZoom`) instead of revealing it; a second tap reveals it.
- **Crowded places cluster in sub-groups of at most 40** (`overviewClusterGroups`, `WORLD_OVERVIEW_SUBGROUP_MAX_MEMBERS`). A crowded place is split into connected parts led by their most significant member, and stray members of small groups are pooled per place so none is left too few to cluster. A tap opens only the tapped sub-group (`#revealedClusterMemberIds`); the rest stay clustered, and when several clusters share a place each is named after its lead. The map's "Back to the whole group" control (`collapseRevealedClusters`) closes everything that was opened. Groups defined in the .lum file will take precedence over these automatic parts once the authored-group fields land; the planner is the single place to add that.
- **Levels, one Back at a time**: groups that share one spot are one marker at the true place showing the total (`sharedSpots`, `SPOT_ID_PREFIX`). A tap splits it into its sub-groups, which stand on a ring around the spot with the middle left free for the single markers that belong there (`fanSharedMarkers` with `hubPx`), each tied to the spot by a thin leader line (`lum-world-group-leaders`). A tap on a sub-group opens it, and the other groups' rings and counts are not drawn. Back goes opened group, then sub-groups, then the single marker. Group markers are obstacles for the spacing solver, so single markers stay clear of rings and counts. Every member is counted once: sub-groups add up to the total on the single marker (tested).
- **Sizes are the drawn ones** (`worldBillboardScale`): deck applies perspective to "pixel" sizes, so markers raised above the globe are drawn about 1.2 times larger than nominal. The spacing solver, the group rings and the name placement all use the drawn size. Names also keep out from under the Back button, and a name whose marker is on screen never takes a slot off screen.
- **Splitting a spot** pans (never zooms) so all its groups are on screen. Rings of nearby spots that would run into each other become one ring, each group still tied to its own place. A tap inside a group ring belongs to the group even when an edge passes over it. Back restores the exact view from before each level, also after the viewer has dragged or pinched.
- **Opening a group**: the "Back to the whole group" control is a labelled chip over the map (the toolbar can be off-screen on narrow widths). Opening pans, never zooms, so the group is in view. The spacing budget grows with the marker count (`worldSpreadBudgetPx`, 35% packing, up to 70% of the longer screen side), and edges between opened members are drawn at alpha 150 (`DECK_GRAPH_OPENED_EDGE_ALPHA`) so they stay readable in dark mode. Opening frames the group: it is centred and, if it would not fit, the map zooms out just enough (never in), and Back restores the exact earlier camera. Labels that would be clipped by the screen edge or sit on another node's marker are hidden rather than shown (selected or hovered ones stay); they return when there is room. Edges between opened members are at least 2 px wide.
- **Opened groups fit the visible area**: `frameWorldGroup` (src/layout/world-group-frame.ts) frames the group inside the map minus the top bar, the back chip and the timeline (`WORLD_GROUP_VIEW_INSETS_PX`), centring on the group's bounding box. While a group is open the spacing solver keeps markers that start inside that area inside it (`bounds`), and members folded into a group marker no longer take room from the drawn markers. Sub-group size follows the screen (`worldSubgroupCapacity`, 30% packing density, never below 12 or above 40), so a phone gets smaller groups than a desktop.
- **Group markers show their count**: each group ring carries its member count in its middle (layer `lum-world-cluster-counts`); groups that share a spot fan their counts around their own rings. Square markers keep an extra 12% of room at their corners (`worldNodeSpacingRadiusPx`) so diagonal neighbours do not touch.
- **Group markers are separate**: groups stacked on one spot are laid out as separate markers (`fanSharedMarkers`): the largest keeps the spot and the rest take a ring around it, none touching. Nearby places that merge into one group are split into equal parts when the group is larger than the screen can show legibly (`splitByCapacity`). While a group is open the other groups' counts are hidden, the gap between markers is 14 px (`WORLD_OPEN_GROUP_GAP_PX`), group size on a phone is about 14, and markers anchored anywhere in the view are pulled inside the visible area. On the fictional hub fixture in `tests/dense-cluster-readability.test.mjs` this cut the hidden edge length on a phone from 9.2% (22 markers, 8 px gap) to 6.7% (14 markers, 14 px gap).
- **Names**: the three most significant members on screen get a name even where the planner dropped it, but only in a clear slot (not over a marker or a group ring, not clipped by the screen edge) or when selected.
- **Opening frame**: content that spans several countries (fit zoom below `COUNTRY_SCALE_MIN_FIT_ZOOM`, 3) opens on the busiest 12 degree region (`densestRegionPositions`), never the whole globe; with no clear leader the whole content stays in frame. "Show whole world" reaches the rest.
- **Edge-aware spacing was tried and rejected.** Pulling linked markers together while spacing them (annealed link attraction in the solver) hid 27-35% of edge length on the dense fixtures against 5-8% for plain spacing, because it packs markers into a denser blob that more edges cross. Given room (100 markers, 500 px budget) plain spacing keeps under 12% hidden with no overlap. The lever is how many markers are revealed at once, not where the solver puts them.
- **Required edge labels are capped by zoom.** Selecting a place or marker requires only its strongest incident edge labels (`worldRequiredEdgeLabelCap`: 4 at zoom 1 or below, growing about 1.6x per level). The rest appear when the label budget has room, so zoomed-out views do not pile up labels.
- Edges, labels, picking and drag use the adjusted position; the tether layer draws a leader line from the true anchor to a displaced marker.

At local/high zoom, a planar/tangent representation may be used when it materially improves precision or interaction, while retaining the same `WorldProjection` identities and anchors.

## Spatial anchors and forces

`SpatialAnchorIndex` maps occurrence/place evidence into renderer-neutral geographic constraints.

One entity may be influenced by multiple places. No entity receives a canonical location merely because it participates in a placed occurrence.

Anchors carry at least:

- place/occurrence identity;
- geographic geometry or representative coordinate;
- certainty/precision;
- influence strength;
- whether the anchor is direct or inherited through an incident occurrence.

Force/layout behavior is conceptually:

```
F(instance) =
  F_topology
+ F_repulsion
+ F_collision
+ F_cluster
+ F_geographic
+ F_altitude
+ F_user
```

Exact/direct place evidence may strongly constrain the entity node. When several placed occurrences are active for the same entity, their anchors jointly constrain that one node. Approximate evidence may use a softer radius/influence. Unlocated material has no invented canonical coordinates and may be positioned by topology around related anchored nodes.

### Force execution semantics

The renderer-neutral simulation request uses **excitation**, a dimensionless temporary force-gain control. It is not a d3-force `alpha` or `alphaTarget`. A value of `0` means baseline backend force gain; larger values may accelerate response during topology changes, dragging, or post-drop settling. Backend-specific adapters may translate excitation to their own heat/iteration controls, but must preserve the request priority and settling semantics.

Reference-solver dimensions are explicit:

- local east/north offsets, collision radii, place precision, link rest lengths, and geographic neighborhood distances are metres;
- visual altitude is metres of presentation offset, not source elevation evidence;
- mass, anchor influence, edge strength, damping, and excitation are dimensionless;
- settle energy is the reference backend's mean squared per-node velocity/activity criterion and must not be interpreted as d3 alpha.

Small same-place groups use exact pair evaluation. Dense same-place groups use a deterministic spatial-neighbor index whose radius is derived from rendered collision footprint and bounded place precision. Hard collision/readability neighbors remain exact, while distant inverse-square repulsion may be omitted in the dense path. Same-place relationship springs are evaluated independently of that neighbor index. Cross-place interaction retains its separate world-space broad phase and is not widened by the dense-local optimization.

Places remain anchors/records, not semantic graph nodes.

### Manual layout controls

The world footer may expose two explicit operator commands:

- **Reorganize relationship layout (D3 DAG)** recomputes the local Sugiyama/DAG organization and routed relationship hints. This bypasses the per-place DAG result cache and stability hysteresis for that pass, then feeds fresh targets back into the live force solver as soft positional preferences. It never snaps rendered positions.
- **Relax graph forces (D3 force)** reheats the current force scene without recomputing DAG targets.

The commands deliberately use different rules for geography:

- a geographic place is an immutable anchor/coordinate frame for the command, not a movable DAG or force node;
- anchored entity instances may reorganize only in local tangent-space offsets around their owning anchor and remain subject to geographic anchor influence/precision;
- cross-place relationships remain semantic/force relationships and do not pull one place coordinate toward another;
- unanchored instances receive no invented place and no DAG target merely because a manual reorganization was requested; they remain force-owned by topology, collision, and related constraints;
- a manual force relaxation may move anchored and unanchored entity instances according to their applicable forces, but it never edits stored place geometry or anchor evidence.


## WorldProjection

`WorldProjection` is the derived scene contract shared by geography and graph rendering. It should include renderer-neutral records for:

- active occurrence instances;
- canonical entity identity;
- relationship/edge identity;
- place anchors and geometry;
- local graph/topology constraints;
- visual altitude policy inputs;
- selection/focus state;
- temporal/filter weights;
- significance/LOD;
- provenance needed for accessible/contextual presentation.

It must not contain deck.gl classes, luma resources, Sigma objects, Cosmos objects, WebGL/WebGPU handles, DOM state or mutable camera objects.

## WorldSurface

The strategic renderer boundary is `WorldSurface`, not separate long-term `GraphSurface` and `MapSurface` APIs.

Representative contract:

```ts
interface WorldSurface {
  setProjection(projection: WorldProjection): void;
  setTemporalWindow(range: TemporalRange): void;
  setSelection(selection: CanonicalSelection | null): void;

  focusEntity(id: EntityId): void;
  focusOccurrence(id: CanonicalOccurrenceId): void;
  focusPlace(id: PlaceId): void;

  getCamera(): WorldCameraState;
  setCamera(camera: WorldCameraState): void;

  pick(point: ScreenPoint): WorldHit | null;
  refresh(): void;
  destroy(): void;
}
```

Legacy `GraphSurface` and map adapters may remain during migration but should converge on this world-surface boundary rather than become permanent sibling architectures.

## Technology roles

### deck.gl / luma.gl

The reference world-surface direction is deck.gl on luma.gl because it natively addresses geographic coordinates, globe projection, altitude, GPU picking, geospatial layers, binary attributes and a shared GPU device abstraction.

deck.gl is an execution technology, not a domain dependency. Globe-specific limitations must be measured and isolated behind `WorldSurface`.

### cosmos.gl / Cosmograph engine

Cosmos is primarily evaluated as a GPU force/simulation technology, not as the owner of geography.

Do not require per-frame GPU → CPU → GPU position round-trips merely to combine Cosmos simulation with deck rendering. Evaluate:

1. shared-device/shared-buffer integration where public APIs permit;
2. controlled-cadence readback only for prototypes;
3. extracting/replicating the needed GPU force techniques in a Lūm-owned luma module if direct integration is insufficient.

### Sigma

Sigma becomes a topology-only reference/fallback surface useful for parity, diagnostics and modular-renderer comparisons. It is not the strategic world renderer because its primary coordinate/camera model is 2D.

### Leaflet

Orb has been removed. The deck.gl orthographic structure surface shares the world renderer’s presentation contract. Leaflet may remain for editing/reference or fallback paths, but the target architecture does not require a separately synchronized map beneath a graph.

## Timeline relationship

The retained semantic timeline remains a separate first-class surface.

```
TemporalOccurrenceIndex
         │
         ├────────────→ TimelineProjection → TimelineSurface
         │
         └────────────→ WorldProjection → WorldSurface
```

Both consume the same logical occurrence activation. The activation ID is `CanonicalOccurrenceId`: either a standalone `OccurrenceId` or the `RelationshipId` of an ungrouped relationship-derived occurrence. Timeline and World must not independently reinterpret that ID set.

The canonical flow is:

```
CanonicalProject
      ↓
projectCanonicalOccurrences()
      ↓
TemporalOccurrenceIndex<CanonicalProjectedOccurrence>
      ↓
active CanonicalOccurrenceId[]
      ├────────────→ TimelineProjection / TimelineSurface
      └────────────→ WorldProjection / WorldSurface
                         ↓
               expand standalone occurrence
               into participant nodes + child
               relationship topology
```

Timeline movement should preferentially update retained projection/filter state rather than reconstruct the world scene. GPU filtering/binary attribute updates may be used when they preserve exact canonical semantics.

## Interaction ownership

Lūm owns gesture meaning through the shared interaction coordinator.

The input implementation may use Pointer Events directly or an adapter such as mjolnir.js, but renderer-native gesture semantics must not become application semantics.

Required vocabulary:

- tap/select;
- double-tap zoom/focus;
- globe rotate/orbit;
- empty-space pan where applicable;
- pinch zoom/rotate/pan;
- long-press + drag direct node manipulation;
- depth-aware picking;
- weighted/inertial release;
- deterministic cancellation/lost-capture handling;
- keyboard/D-pad equivalents.

A drag of an elevated node changes derived layout state only. It cannot rewrite occurrence place evidence.

## Data and GPU path

At scale, projection output should be able to materialize into typed/columnar buffers without changing canonical persistence.

Preferred direction:

```
CanonicalProject
      ↓
indexes / projection
      ↓
renderer-neutral columnar scene data
      ↓
GPU buffers
      ↓
WorldSurface
```

Arrow/DuckDB remains optional and benchmark-gated by #434. Graphology remains semantic topology/query infrastructure, not the render buffer.

## Migration rules

1. Keep occurrence activation and temporal-index work independent of renderer migration.
2. Introduce `WorldProjection` and `WorldSurface` alongside current graph/map compatibility contracts.
3. Prototype deck globe + elevated node/edge picking before deleting remaining legacy renderer paths.
4. Move spatial-anchor consumers from Leaflet pixel anchors to world/geographic constraints.
5. Prove mobile touch, depth picking, long-press dragging, camera behavior and reduced-motion semantics.
6. Evaluate Cosmos/shared-GPU force integration only after the world-scene contract is stable.
7. Retire separate map/graph synchronization once world-surface parity is certified.

## Non-goals

- turning places into semantic graph entities merely for rendering;
- storing visual altitude or graph position as physical geography;
- forcing every occurrence/entity to have a geographic location;
- replacing Lūm's retained semantic timeline with a histogram timeline;
- making deck.gl, Cosmos, Graphology, Arrow or DuckDB canonical persistence;
- adopting a generic rigid-body engine without a measured graph-layout requirement;
- preserving a permanent multi-renderer architecture when one certified world surface is sufficient.
