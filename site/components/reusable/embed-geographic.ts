// biome-ignore lint/correctness/noUnresolvedImports: Vite query transforms CSS into its inline default string for Shadow DOM.
import leafletCss from "leaflet/dist/leaflet.css?inline";
import { css, html, LitElement, nothing, unsafeCSS } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { Leaflet as L } from "../../../src/leaflet-entry.js";
import {
  type GeographicBasemapShape,
  type GeographicExtent,
  type GeographicMarkerKind,
  type GeographicReplayModel,
  type GeographicReplayRow,
  type GeographicReplayView,
  projectGeographicBasemap,
  projectGeographicReplay,
} from "../../../src/projection/geographic-replay.ts";
// biome-ignore lint/correctness/noUnresolvedImports: Vite inline CSS is a default string for the shadow root.
import chipGeometry from "../../design/chip-geometry.css?inline";
import { embedThemeStyles } from "./embed-theme.ts";

const EMPTY_MODEL: GeographicReplayModel = Object.freeze({
  layers: [],
  features: [],
  observations: [],
});
const EMPTY_VIEW: GeographicReplayView = Object.freeze({
  mode: "history",
  at: 0,
  range: { start: 0, end: 0 },
  visibleLayerIds: [],
});
const timeLabel = (at: number) =>
  Number.isSafeInteger(at) && at >= 0 && at <= 8_640_000_000_000_000
    ? new Date(at).toISOString()
    : "Unknown time";

const markerLabels: Readonly<Record<GeographicMarkerKind, string>> = Object.freeze({
  place: "Place",
  bus: "Bus",
  "bike-station": "Bike station",
  "rail-station": "Rail station",
  airport: "Airport",
});
const markerPaths: Readonly<Record<GeographicMarkerKind, string>> = Object.freeze({
  place: "M12 21S5 14 5 8a7 7 0 0 1 14 0c0 6-7 13-7 13z M12 11a3 3 0 1 0 0-6a3 3 0 0 0 0 6",
  bus: "M5 18V6a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v12H5z M5 11h14 M8 18v3 M16 18v3 M8 15h1 M15 15h1",
  "bike-station":
    "M7 17a4 4 0 1 0 0 .1 M17 17a4 4 0 1 0 0 .1 M7 17l5-9 5 9 M7 17h10 M10 8h4 M13 5h4",
  "rail-station":
    "M6 17V5a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v12H6z M6 10h12 M9 17l-3 5 M15 17l3 5 M9 14h1 M14 14h1",
  airport: "M12 2v20 M12 6L3 15v2l9-4 9 4v-2l-9-9 M12 18l-4 3 M12 18l4 3",
});
function semanticLabel(row: GeographicReplayRow): string {
  return row.kind && markerLabels[row.kind] ? markerLabels[row.kind] : "Place";
}
function updateMarkerContent(content: HTMLElement, row: GeographicReplayRow): void {
  const kind = row.kind && markerPaths[row.kind] ? row.kind : "place";
  const count =
    row.observationKind === "count" ? (row.count === null ? "?" : String(row.count)) : null;
  const key = kind + ":" + String(count);
  if (content.dataset.presentationKey === key) return;
  content.dataset.presentationKey = key;
  const svg = content.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  const path = content.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", markerPaths[kind]);
  svg.append(path);
  content.replaceChildren(svg);
  if (count !== null) {
    const number = content.ownerDocument.createElement("span");
    number.textContent = count;
    content.append(number);
  }
}
function statusLabel(row: GeographicReplayRow): string {
  if (row.state === "fixed") return "Fixed geography";
  if (row.state === "unknown")
    return row.observationKind === "count" ? "Count unknown" : "Position unknown";
  if (row.state === "stale")
    return row.observationKind === "count" ? "Count stale" : "Position stale";
  return row.observationKind === "count" ? "Count: " + String(row.count) : "Observed position";
}
interface RetainedLayer {
  geometryKey: string;
  layer: ReturnType<typeof L.geoJSON> | ReturnType<typeof L.marker>;
  marker: ReturnType<typeof L.marker> | null;
  markerText: HTMLElement | null;
}

/** Optional framework-neutral geographic surface; no implicit network or clock. */
export class LuumEmbedGeographicElement extends LitElement {
  static properties = {
    model: { attribute: false },
    basemap: { attribute: false },
    basemapAttribution: { type: String, attribute: "basemap-attribution" },
    view: { attribute: false },
    selectedId: { type: String, attribute: "selected-id" },
    ariaLabel: { type: String, attribute: "aria-label" },
  };
  static styles = [
    embedThemeStyles,
    unsafeCSS(leafletCss),
    unsafeCSS(chipGeometry),
    css`
      :host { display:block; min-inline-size:0; color:var(--luum-embed-ink, #211d14); }
      [part="surface"] { min-inline-size:0; border:2px solid var(--_luum-line); border-radius:var(--_luum-radius); background:var(--_luum-paper); color:inherit; }
      [part="controls"] { display:flex; flex-wrap:wrap; align-items:center; gap:0.5rem; padding:0.65rem; }
      button { min-block-size:44px; padding:0.45rem 0.65rem; border:2px solid var(--_luum-line); border-radius:var(--_luum-radius); background:var(--_luum-paper); color:inherit; cursor:pointer; }
      button.luum-embed-chip { --chip-size:max(44px,var(--size-chip-l,2.75rem)); display:inline-flex; align-items:center; gap:.375rem; border-width:1px; border-radius:calc(var(--chip-size) / 2); padding-block:0; padding-inline:var(--chip-inset) calc(var(--chip-size) * .36); }
      .luum-embed-chip .semantic-icon { display:grid; place-items:center; color:var(--_luum-accent); font-size:.75rem; }
      button[aria-pressed="true"] { border-color:var(--_luum-accent); box-shadow:inset 0 3px 0 var(--_luum-accent); }
      [part="cursor"] { display:grid; gap:0.25rem; flex:1 1 11rem; min-inline-size:0; font-size:0.85rem; }
      input[type=range] { inline-size:100%; min-block-size:44px; margin:0; accent-color:var(--_luum-accent); }
      [part="map"] { position:relative; isolation:isolate; block-size:var(--luum-embed-geographic-height,22rem); min-block-size:12rem; background:var(--_luum-panel); color:inherit; font:inherit; }
      .leaflet-container a { color:var(--_luum-accent); }
      .leaflet-bar a { min-inline-size:44px; min-block-size:44px; line-height:44px; background:var(--_luum-paper); color:var(--luum-embed-ink, #211d14); border-color:var(--_luum-line); }
      .leaflet-container .leaflet-control-zoom a:focus-visible { outline:3px solid var(--_luum-focus); outline-offset:-3px; }
      .luum-geo-marker { display:grid; place-items:center; border-radius:50%; border:2px solid var(--_luum-line); background:var(--_luum-paper); color:var(--luum-embed-ink, #211d14); font-size:0.8rem; font-weight:800; box-sizing:border-box; }
      .luum-geo-marker > span { display:grid; justify-items:center; align-items:center; gap:0; line-height:1; }
      .luum-geo-marker svg { inline-size:21px; block-size:21px; }
      .luum-geo-marker[data-selected="true"] { border:4px solid var(--_luum-accent); }
      .luum-geo-marker:focus-visible { outline:3px solid var(--_luum-focus); outline-offset:3px; }
      [part="layers"], [part="features"] { display:flex; gap:0.5rem; flex-wrap:wrap; align-items:stretch; padding:0.65rem; }
      [part="feature"] { flex:1 1 10rem; min-inline-size:0; max-inline-size:100%; text-align:start; display:grid; gap:0.2rem; overflow-wrap:anywhere; }
      [part="detail"], [part="note"] { font-size:0.8rem; color:var(--_luum-muted); overflow-wrap:anywhere; }
      [part="note"] { padding:0.65rem; margin:0; }
    `,
  ];
  declare model: GeographicReplayModel;
  declare basemap: readonly GeographicBasemapShape[];
  declare basemapAttribution: string;
  declare view: GeographicReplayView;
  declare selectedId: string;
  declare ariaLabel: string;

  private map: ReturnType<typeof L.map> | null = null;
  private observer: ResizeObserver | null = null;
  private contextLayer: ReturnType<typeof L.layerGroup> | null = null;
  private contextRenderer: ReturnType<typeof L.svg> | null = null;
  private lastBasemap: readonly GeographicBasemapShape[] | undefined;
  private contextExtent: GeographicExtent | undefined;
  private retained = new Map<string, RetainedLayer>();
  private framed = false;
  private fitFrame: number | null = null;
  private lastExtent: GeographicExtent | undefined;
  private lifecycle = 0;

  constructor() {
    super();
    this.model = EMPTY_MODEL;
    this.basemap = [];
    this.basemapAttribution = "";
    this.view = EMPTY_VIEW;
    this.selectedId = "";
    this.ariaLabel = "Geographic replay";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    const generation = ++this.lifecycle;
    void this.updateComplete.then(() => {
      if (this.isConnected && generation === this.lifecycle) this.syncMap();
    });
  }

  override disconnectedCallback(): void {
    this.lifecycle++;
    if (this.fitFrame !== null) cancelAnimationFrame(this.fitFrame);
    this.fitFrame = null;
    this.observer?.disconnect();
    this.observer = null;
    this.map?.remove();
    this.map = null;
    this.retained.clear();
    this.contextLayer = null;
    this.contextRenderer = null;
    this.lastBasemap = undefined;
    this.contextExtent = undefined;
    this.framed = false;
    this.lastExtent = undefined;
    super.disconnectedCallback();
  }

  protected override updated(): void {
    this.syncMap();
  }

  private rows(): readonly GeographicReplayRow[] {
    return projectGeographicReplay(this.model, this.view);
  }

  private emit(name: string, detail: object): void {
    this.dispatchEvent(
      new CustomEvent(name, { bubbles: true, composed: true, detail: Object.freeze(detail) }),
    );
  }

  private select(id: string): void {
    if (!this.isConnected || id === this.selectedId || !this.rows().some((row) => row.id === id))
      return;
    this.selectedId = id;
    this.emit("luum-embed-select", { kind: "geographic", id });
  }

  private toggleLayer(id: string): void {
    if (!(this.isConnected && this.model.layers.some((layer) => layer.id === id))) return;
    const visible = new Set(this.view.visibleLayerIds);
    const enabled = !visible.has(id);
    if (enabled) visible.add(id);
    else visible.delete(id);
    this.view = Object.freeze({ ...this.view, visibleLayerIds: [...visible] });
    this.emit("luum-embed-geographic-layer", { id, visible: enabled });
  }

  private extent(extent: GeographicExtent): void {
    if (!this.isConnected || (this.view.extent ?? "nearby") === extent) return;
    this.view = Object.freeze({ ...this.view, extent });
    this.emit("luum-embed-geographic-extent", { extent });
  }

  private cursor(at: number, mode: GeographicReplayView["mode"]): void {
    if (
      !(this.isConnected && Number.isSafeInteger(at)) ||
      at < this.view.range.start ||
      at > this.view.range.end ||
      (at === this.view.at && mode === this.view.mode)
    )
      return;
    this.view = Object.freeze({ ...this.view, at, mode });
    this.emit("luum-embed-geographic-cursor", { at, mode });
  }

  private stylePath(selected: boolean) {
    return {
      color: selected ? "var(--_luum-accent)" : "var(--_luum-line)",
      weight: selected ? 5 : 3,
      fillOpacity: 0.12,
    };
  }

  private fit(): void {
    if (!this.map || this.retained.size === 0) return;
    const container = this.map.getContainer();
    if (!(container.clientWidth > 0 && container.clientHeight > 0)) return;
    this.map.invalidateSize({ pan: false, animate: false });
    const bounds = L.latLngBounds([]);
    for (const item of this.retained.values())
      bounds.extend(item.marker ? item.marker.getLatLng() : item.layer.getBounds());
    if (bounds.isValid()) {
      this.map.fitBounds(bounds, { padding: [30, 30], maxZoom: 16, animate: false });
      this.framed = true;
    }
  }

  /** Fit the latest host projection after nested host/component updates settle.
   * A pending empty extent remains unframed until canonical geometry arrives. */
  private scheduleFit(): void {
    if (this.framed || this.fitFrame !== null) return;
    const generation = this.lifecycle;
    this.fitFrame = requestAnimationFrame(() => {
      this.fitFrame = null;
      if (this.isConnected && this.lifecycle === generation && !this.framed) this.fit();
    });
  }

  private syncBasemap(map: ReturnType<typeof L.map>, extent: GeographicExtent): void {
    if (this.lastBasemap === this.basemap && this.contextExtent === extent) return;
    this.lastBasemap = this.basemap;
    this.contextExtent = extent;
    if (!this.contextLayer) {
      const pane = map.createPane("luum-basemap");
      pane.style.zIndex = "350";
      pane.style.pointerEvents = "none";
      pane.setAttribute("aria-hidden", "true");
      this.contextRenderer = L.svg({ pane: "luum-basemap" });
      this.contextLayer = L.layerGroup().addTo(map);
    }
    this.contextLayer.clearLayers();
    for (const shape of projectGeographicBasemap(this.basemap, extent)) {
      const area = shape.geometry.type === "Polygon" || shape.geometry.type === "MultiPolygon";
      L.geoJSON(shape.geometry, {
        pane: "luum-basemap",
        renderer: this.contextRenderer ?? undefined,
        interactive: false,
        style: {
          color: "var(--_luum-muted)",
          weight: area ? 1 : 1.5,
          opacity: area ? 0.45 : 0.55,
          fill: area,
          fillColor:
            shape.kind === "water"
              ? "var(--luum-embed-geographic-water, #8aaec0)"
              : "var(--luum-embed-geographic-land, #a9ad91)",
          fillOpacity: 0.24,
        },
      }).addTo(this.contextLayer);
    }
  }

  private syncMap(): void {
    if (!this.isConnected) return;
    const surface = this.renderRoot.querySelector<HTMLElement>('[part="map"]');
    if (!surface) return;
    if (!this.map) {
      this.map = L.map(surface, {
        attributionControl: false,
        zoomControl: true,
        boxZoom: false,
        scrollWheelZoom: false,
        zoomAnimation: false,
        markerZoomAnimation: false,
        fadeAnimation: false,
      }).setView([0, 0], 2);
      // The embed deliberately never attaches tile layers or public geo services.
      this.observer = new ResizeObserver(() => {
        this.map?.invalidateSize({ pan: false, animate: false });
        this.scheduleFit();
      });
      this.observer.observe(surface);
    }
    const map = this.map;
    const extent = this.view.extent ?? "nearby";
    this.syncBasemap(map, extent);
    if (extent !== this.lastExtent) {
      this.framed = false;
      this.lastExtent = extent;
    }
    const rows = this.rows().filter((row) => row.geometry !== null);
    const ids = new Set(rows.map((row) => row.id));
    for (const [id, retained] of this.retained) {
      if (!ids.has(id)) {
        retained.layer.off();
        retained.layer.remove();
        this.retained.delete(id);
      }
    }
    for (const row of rows) {
      const geometry = row.geometry;
      if (!geometry) continue;
      const key = JSON.stringify(geometry);
      const old = this.retained.get(row.id);
      if (old && old.marker && geometry.type === "Point") {
        if (key !== old.geometryKey)
          old.marker.setLatLng([geometry.coordinates[1], geometry.coordinates[0]]);
        old.geometryKey = key;
      } else if (old && (old.geometryKey !== key || old.marker)) {
        old.layer.off();
        old.layer.remove();
        this.retained.delete(row.id);
      }
      if (!this.retained.has(row.id)) {
        if (geometry.type === "Point") {
          const content = this.ownerDocument.createElement("span");
          const marker = L.marker([geometry.coordinates[1], geometry.coordinates[0]], {
            icon: L.divIcon({
              html: content,
              className: "luum-geo-marker",
              iconSize: [44, 44],
              iconAnchor: [22, 22],
            }),
            title: row.label,
            alt: row.label,
            keyboard: true,
          })
            .on("click", () => this.select(row.id))
            .addTo(map);
          this.retained.set(row.id, {
            geometryKey: key,
            layer: marker,
            marker,
            markerText: content,
          });
        } else {
          const layer = L.geoJSON(geometry, { style: this.stylePath(row.id === this.selectedId) });
          layer.on("click", () => this.select(row.id)).addTo(map);
          this.retained.set(row.id, { geometryKey: key, layer, marker: null, markerText: null });
        }
      }
      const retained = this.retained.get(row.id);
      if (!retained) continue;
      if (retained.marker && retained.markerText) {
        updateMarkerContent(retained.markerText, row);
        const el = retained.marker.getElement();
        if (el) {
          el.dataset.featureId = row.id;
          el.dataset.selected = String(row.id === this.selectedId);
          el.dataset.state = row.state;
          el.dataset.markerKind = row.kind ?? "place";
          el.setAttribute(
            "aria-label",
            row.label + " (" + semanticLabel(row) + "): " + statusLabel(row),
          );
          el.setAttribute("aria-pressed", String(row.id === this.selectedId));
          el.title = row.label + " (" + semanticLabel(row) + "): " + statusLabel(row);
        }
      } else {
        retained.layer.setStyle(this.stylePath(row.id === this.selectedId));
      }
    }
    this.scheduleFit();
  }

  protected override render() {
    const rows = this.rows();
    const visible = new Set(this.view.visibleLayerIds);
    return html`
      <section part="surface" aria-label=${this.ariaLabel}>
        <div part="controls">
          <label part="cursor">Replay cursor: ${timeLabel(this.view.at)} (${this.view.mode})
            <input aria-label="Replay cursor" type="range" min=${this.view.range.start} max=${this.view.range.end}
              step="1" .value=${String(this.view.at)} aria-valuetext=${timeLabel(this.view.at)}
              @input=${(event: Event) => this.cursor(Number((event.currentTarget as HTMLInputElement).value), "history")}>
          </label>
          <button type="button" aria-pressed=${String(this.view.mode === "live")}
            @click=${() => this.cursor(this.view.range.end, "live")}>Live</button>
          <button type="button" @click=${() => this.fit()}>Fit map</button>
          <button class="luum-embed-chip" type="button" aria-pressed=${String((this.view.extent ?? "nearby") === "nearby")} @click=${() => this.extent("nearby")}><span class="semantic-icon" aria-hidden="true">●</span>Nearby</button>
          <button class="luum-embed-chip" type="button" aria-pressed=${String(this.view.extent === "regional")} @click=${() => this.extent("regional")}><span class="semantic-icon" aria-hidden="true">●</span>Regional</button>
        </div>
        <div part="layers" role="group" aria-label="Map layers">
          ${repeat(
            this.model.layers,
            (layer) => layer.id,
            (layer) => html`<button class="luum-embed-chip" part="layer" type="button"
            aria-pressed=${String(visible.has(layer.id))} @click=${() => this.toggleLayer(layer.id)}><span class="semantic-icon" aria-hidden="true">●</span>${layer.label}</button>`,
          )}
        </div>
        <div part="map" role="region" aria-label="Geographic map"></div>
        <p part="note">Source geometry and optional host-supplied decorative context. Historical positions are last known observations, never interpolated. ${typeof this.basemapAttribution === "string" && this.basemapAttribution.length <= 500 ? this.basemapAttribution : nothing}</p>
        <div part="features" role="group" aria-label="Map features">
          ${
            rows.length
              ? repeat(
                  rows,
                  (row) => row.id,
                  (row) => html`<button part="feature" type="button" value=${row.id}
            aria-pressed=${String(this.selectedId === row.id)} @click=${() => this.select(row.id)}>
            <strong>${row.label}</strong><span part="detail">${semanticLabel(row)} · ${statusLabel(row)}</span>
            ${row.observedAt === null ? nothing : html`<span part="detail">Observed ${timeLabel(row.observedAt)} · age ${row.ageMs} ms</span>`}
            ${row.receivedAt === null ? nothing : html`<span part="detail">Received ${timeLabel(row.receivedAt)}</span>`}
          </button>`,
                )
              : html`<p part="note">No features in the visible layers</p>`
          }
        </div>
      </section>
    `;
  }
}
