# Embedding Lūm projections

Lūm ships a browser-native embed bundle for projects that want to present their own chronology or relationship data without mounting the Lūm application shell.

## Release artifact

Tagged releases publish `luum-embed-<version>.zip`. The archive contains:

- `luum-embed.js` — self-registering ES module.
- `luum-embed.d.ts` — public TypeScript contract.
- `README.md` — the embedding contract for that release.
- `SHA256SUMS` — checksums for the release payload.

The browser module registers these custom elements:

- `<luum-embed-timeline>`
- `<luum-embed-graph>`

They are standard custom elements implemented with Lit. Consumers do not need React, Solid, Vue, or the Lūm application shell.

## Minimal usage

```html
<script type="module" src="./luum-embed.js"></script>

<luum-embed-timeline id="history"></luum-embed-timeline>

<script type="module">
  const timeline = document.querySelector("#history");
  timeline.items = [
    { id: "o-1", timeLabel: "1843", label: "Notes published" },
    { id: "o-2", timeLabel: "1852", label: "Translation circulated" }
  ];

  timeline.addEventListener("luum-embed-select", (event) => {
    console.log(event.detail.kind, event.detail.id);
  });
</script>
```

Graph data is supplied as canonical host-owned ids plus disposable presentation coordinates:

```js
const graph = document.querySelector("luum-embed-graph");
graph.nodes = [
  { id: "ada", label: "Ada Lovelace", position: { x: 28, y: 50 } },
  { id: "engine", label: "Analytical Engine", position: { x: 72, y: 50 } }
];
graph.edges = [
  { id: "described", sourceId: "ada", targetId: "engine", label: "described" }
];
```

Use a unique, stable node ID even when labels match. Assign `graph.selectedId` to synchronize a plan, list, or controller with the graph. Host assignments are silent. Activating a different current node updates the property and emits one `luum-embed-select` with `{ kind: "graph", id }`. The host can echo that ID or replace it. If the ID is absent from the current nodes, the graph shows no pressed button and leaves the property available for the host to reconcile.

Graph edges are visual. To inspect connections, provide a host-owned list or plan with edge labels and status, keyed by edge ID and its endpoint IDs. Keep this available when the embed cannot load.

## Using a Lūm file

A Lūm project remains the source of truth. Embeds are projections; they must not mutate canonical entity, occurrence, place, evidence, or story records. A host that loads a Lūm project should project the active records into the small public embed contracts above.

For a timeline, use occurrence identity for `id`; derive `timeLabel` from the occurrence's canonical temporal evidence; and use the occurrence/action label as `label`.

For a graph, use canonical entity ids for node ids. Relationship/occurrence ids remain edge ids. Layout coordinates are presentation-only and must never be written back as geographic or temporal evidence.

The embed API deliberately accepts projected data instead of owning file persistence. This keeps embeds safe for read-only articles, documentation pages, dashboards, static sites, and apps with their own storage or Lūm-file loading strategy.

## Styling

The components use Shadow DOM and expose CSS custom properties and parts. Host pages can set:

```css
luum-embed-timeline,
luum-embed-graph {
  --luum-embed-font: system-ui, sans-serif;
  --luum-embed-paper: Canvas;
  --luum-embed-ink: CanvasText;
  --luum-embed-muted: GrayText;
  --luum-embed-accent: #236f5e;
  --luum-embed-focus: #1d6d5d;
  --luum-embed-radius: 0.5rem;
  --luum-embed-shadow: none;
}
```

Public parts are `surface`, `rail`, `item`, `time`, `label`, `detail` for the timeline and `surface`, `edge`, `edge-label`, `node`, `node-label`, `node-detail` for the graph.

## Compatibility contract

The v0.4 embed contract is framework-neutral, browser-native, and read-only with respect to canonical Lūm data. Selection is communicated with the bubbling/composed `luum-embed-select` event. Minor releases may add optional fields, CSS variables, parts, or elements; removing or changing existing public fields/events requires a major version.


## Generic project-site aliases

The same release bundle also contains the framework-neutral project-site aliases `<xt-project-timeline>`, `<xt-project-graph>`, and `<xt-project-media-viewer>`. They are documented as a separate presentation-site contract in [PROJECT-SITE-KIT.md](./PROJECT-SITE-KIT.md); Lūm-specific names remain stable for existing consumers.

## Optional geography and observation replay (0.6.7)

The same release contains separately loadable `luum-embed-geographic.js` and
`luum-embed-geographic.d.ts`. Import them only if a map is needed. The ordinary
timeline/graph embed and project-site kit do not import Leaflet. The optional
entry uses Leaflet 1.9.4 for map camera, pan, touch, zoom and rendering; it never
mounts the Lūm workspace or replaces its canonical globe-first WorldSurface.
There are no automatic tiles, external map services, credentials, geolocation,
storage, polling or network requests. Supply approved source geometry locally.
The optional map is a vector surface and may intentionally have no basemap.

Host-owned public properties are `model`, `view`, `selectedId`, and
`ariaLabel`. Feature IDs, layer IDs, and receipt IDs must be unique and stable.
A feature has separate fixed WGS84 GeoJSON geometry and, optionally,
`observationKind: "position" | "count"` plus a positive integer `maxAgeMs`.
A moving feature starts with `geometry: null`; a fixed count station has a
Point. The supported marker roles are `place`, `bus`, `bike-station`,
`rail-station`, and `airport`; the corresponding icon and accessible semantic
label are projection-only. The model accepts static GeoJSON Point, LineString,
MultiLineString, Polygon and MultiPolygon geometry. Canonical geometry is never
rewritten or shifted by renderer placement. Geographic source geometries
crossing discontinuities should already be split by the host; Leaflet's flat
Mercator display is not the canonical globe.

Time values use epoch milliseconds. Each observation carries explicit
`observedAt` and `receivedAt` (when the host learned it). The cursor shows only
observations known by that time, selecting the newest actual observation time
and then the latest receipt time; late older observations cannot rewind a newer
position. An unknown/null sample is not zero, stale positions disappear after
the feature's maximum age, and stale or missing station counts are unknown rather
than invented availability. Planned/scheduled and predicted events are distinct
timeline entries and **never** produce inferred GPS samples. No interpolation
between samples, no browser-generated observation, no current clock inference.
The helper `projectGeographicReplay(model, view)` returns read-only projected
rows, and `geographicReplayTimeline(model, range)` returns chronological receipt
moments with explicit receipt/observation time and scheduled/predicted kinds.
The timeline's `at` is receipt time for observations or intended time for planned
events; the host can filter predicted events by their received time if presenting
an as-known list. A timeline may show known future plans, but those are not
observations.

The host owns the cursor range, current timestamp and explicit `live`/ `history`
mode. The map never advances its own clock or performs playback. An optional
host-owned `extent: "nearby" | "regional"` defaults to nearby; features marked
`extent: "regional"` appear only when regional is selected, while ordinary
features remain in both. The explicit extent action fits visible features;
ordinary observation updates preserve camera. Fit map is also available on
demand. Layer visibility and canonical selection remain independent of camera or
time. Host assignments are silent. User actions are synchronous bubbling,
composed intents:

- `luum-embed-select`: `{ kind: "geographic", id }` (feature identity).
- `luum-embed-geographic-cursor`: `{ mode, at }` (history scrub or requested live
  endpoint; host can replace with the actual current accepted time).
- `luum-embed-geographic-layer`: `{ id, visible }`.
- `luum-embed-geographic-extent`: `{ extent }`.

The host may immediately echo or override an intent. Selected IDs absent from
the current view remain host-owned, but no stale button emits selection. No
event is emitted by a host write. Feature list buttons allow equivalent
keyboard/touch selection even when a location is missing or off-screen, and
map markers are retained by feature ID across updates. To link the existing
timeline, use the same host state and moment ID mapping, not a second clock:

```html
<script type="module" src="./luum-embed.js"></script>
<script type="module">
  import { geographicReplayTimeline } from "./luum-embed-geographic.js";
  await customElements.whenDefined("luum-embed-timeline");
  const map = document.querySelector("luum-embed-geographic");
  const timeline = document.querySelector("luum-embed-timeline");
  // Synthetic illustration; all real data is host-owned.
  map.model = {
    layers: [{ id: "moving", label: "Moving subjects" }],
    features: [{ id: "subject", layerId: "moving", label: "Subject",
      geometry: null, observationKind: "position", maxAgeMs: 30000 }],
    observations: [{ id: "receipt-1", featureId: "subject", kind: "position",
      observedAt: 1000, receivedAt: 1200, position: [0, 0] }],
  };
  map.view = { mode: "history", at: 1200, range: { start: 0, end: 10000 },
    visibleLayerIds: ["moving"], extent: "nearby" };
  const moments = geographicReplayTimeline(map.model, map.view.range);
  timeline.items = moments.map(moment => ({
    id: moment.id, label: moment.label, timeLabel: new Date(moment.at).toISOString(),
    detail: moment.kind,
  }));
  timeline.addEventListener("luum-embed-select", event => {
    const moment = moments.find(item => item.id === event.detail.id);
    if (!moment) return;
    map.view = { ...map.view, mode: "history", at: moment.at };
    map.selectedId = moment.featureId;
  });
  map.addEventListener("luum-embed-geographic-cursor", event => {
    map.view = { ...map.view, ...event.detail };
    timeline.selectedId = moments.find(item => item.at === map.view.at)?.id ?? "";
  });
  map.addEventListener("luum-embed-select", event => {
    const moment = moments.find(item => item.featureId === event.detail.id && item.at === map.view.at);
    timeline.selectedId = moment?.id ?? "";
  });
</script>
<luum-embed-geographic></luum-embed-geographic>
<luum-embed-timeline></luum-embed-timeline>
```

The optional surface uses the same theme tokens and exposes `surface`,
`controls`, `cursor`, `layers`, `layer`, `map`, `features`, `feature`,
`detail`, and `note` parts. Set `--luum-embed-geographic-height` to adjust the
map height; preserve the accessible accompanying feature list. Both light and
dark themes are host-configurable through existing embed tokens. The geographic
bundle must remain opt-in and independently loadable without external modules.

## Lūm chips and independent statistics timelines

The ordinary `luum-embed.js` also registers `<luum-embed-chips>`. It uses the
same canonical chip geometry stylesheet as Lūm's own story strips, category
tags and group chips (`--chip-size`, `--chip-lead`, round leading icon with
correct inset). The embedded actionable variant keeps a minimum 44px target.
Its host-owned `items` accept stable ID, label, optional detail, tone
(`neutral`, `positive`, `warning`, `critical`, `unknown`), optional
`kind: "action" | "status"`, and disabled state. Status chips are informational
and not buttons; actions toggle with native keyboard/touch activation. Assign
`selectedIds` to synchronize filters externally; host writes are silent. Each
successful user toggle dispatches `luum-embed-chip-toggle`, bubbling/composed
with `{ id, selected }`. Duplicate ambiguous IDs produce no selectable chip;
removed chips cannot emit stale intents. Use the existing theme tokens to
control host colors; provide text for unknown/error states, not color alone.

A panel of date/time statistics needs only the ordinary bundle, even when a
different panel uses a map. The original timeline does not require geography,
a Lūm project or a particular data source. Use exact host-projected date labels,
values and stable sample IDs; do not interpolate missing samples or fabricate
statistics. The host can synchronize chips, a table/chart and one timeline using
its own selection without mounting a map or another application's state store.

```html
<script type="module" src="./luum-embed.js"></script>
<luum-embed-chips id="filters"></luum-embed-chips>
<luum-embed-timeline id="statistics"></luum-embed-timeline>
<script type="module">
  await customElements.whenDefined("luum-embed-chips");
  const chips = document.querySelector("#filters");
  const statistics = document.querySelector("#statistics");
  chips.items = [
    { id: "daily", label: "Daily", kind: "action" },
    { id: "missing", label: "Another sensor unknown", kind: "status", tone: "unknown" }
  ];
  statistics.items = [
    { id: "sample-1", timeLabel: "Day one", label: "7 accepted observations" },
    { id: "sample-2", timeLabel: "Day two", label: "9 accepted observations" }
  ];
  chips.addEventListener("luum-embed-chip-toggle", event => {
    chips.selectedIds = event.detail.selected ? [event.detail.id] : [];
    // The host chooses the desired range / projected statistics.
  });
</script>
```

Optional decorative map context is host-owned and independent of the model:

```js
geo.basemap = [
  { extents: ["nearby"], kind: "road", geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] } },
  { extents: ["regional"], kind: "land", geometry: { type: "Polygon", coordinates: [[[0,0], [1,0], [1,1], [0,0]]] } },
];
geo.basemapAttribution = "Synthetic example";
```

Use explicit `extents` (`nearby`, `regional`, or both), optional `kind` (`road`, `land`, `water`, `boundary`), and WGS84 GeoJSON line/polygon or multi-line/multi-polygon shapes. Replace the array for changes; clock/cursor updates retain the existing context layer. Malformed shapes are omitted; excessive input fails closed at 4096 shapes, 10,000 positions per shape, and 100,000 positions total. Context has no canonical IDs or events, cannot receive selections, creates no markers or timeline rows, and never modifies fit bounds. The host supplies any necessary source credits via `basemapAttribution` (plain text, maximum 500 characters); the embed does not fetch basemap data or tiles. Theme hosts may set `--luum-embed-geographic-land` and `--luum-embed-geographic-water`.