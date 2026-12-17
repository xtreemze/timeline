/** Cartesian view of the same deck world topology. Generation coordinates are
 * presentation-only; never interpret them as longitude/latitude or persist them. */
import type { EntityId, RelationshipId } from "../../src/domain/ids.ts";
import {
  createWorldTouchDragArbiter,
  WORLD_TOUCH_HOLD_MS,
} from "../../src/interaction/world-touch-drag-arbiter.ts";
import type {
  CanonicalSelection,
  GraphEdgeProjection,
  GraphProjection,
  GraphSimulationState,
  GraphSurface,
  GraphSurfaceEventListener,
  GraphSurfaceFactory,
} from "../../src/layout/graph-surface.ts";
import { parallelStructureEdgeLanes } from "../../src/layout/story-graph-layout.ts";
import {
  placeStructureLabels,
  separateStructureNodes,
} from "../../src/layout/structure-collision-layout.ts";
import type { WorldRenderPosition } from "../../src/layout/world-geographic-position.ts";
import {
  type WorldEdgeStyle,
  type WorldNodeStyle,
  worldColorBytes,
  worldEdgeStyle,
  worldNodeStyle,
  worldNodeStyleFootprintRadiusPx,
} from "../../src/layout/world-graph-style.ts";
import {
  planarEdgeArrowhead,
  worldArrowStrokeWidthPx,
} from "../../src/layout/world-semantic-presentation.ts";
import { TimelineMotion } from "../timeline-motion.ts";
import {
  deckGraphDirection,
  deckGraphEdgeAlpha,
  deckGraphLabel,
  deckGraphMarker,
  deckGraphMarkerAlpha,
  deckGraphPath,
} from "./deck-graph-layers.ts";
import type {
  DeckRuntimeInstance,
  DeckRuntimePickingInfo,
  DeckWorldRuntime,
} from "./deck-world-surface.ts";
import {
  DECK_WORLD_LAYER_IDS,
  resolveWorldPalette,
  WORLD_PICKING_RADIUS_PX,
  worldGraphLabelSize,
} from "./deck-world-surface.ts";
import { worldNodeMarker } from "./world-node-marker.ts";

type Point = Readonly<{ x: number; y: number }>;
type Camera = Readonly<{ target: readonly [number, number, number]; zoom: number }>;
type NodeDatum = {
  kind: "entity";
  id: EntityId;
  label: string;
  position: WorldRenderPosition;
  style: WorldNodeStyle;
  selected: boolean;
  emphasized: boolean;
};
type EdgeDatum = {
  kind: "relationship";
  id: RelationshipId;
  label: string;
  hasDisplayLabel: boolean;
  targetId: EntityId;
  path:
    | readonly [WorldRenderPosition, WorldRenderPosition]
    | readonly [WorldRenderPosition, WorldRenderPosition, WorldRenderPosition];
  style: WorldEdgeStyle;
  selected: boolean;
  emphasized: boolean;
  targetRadius: number;
};
type LabelDatum = {
  kind: "entity-label" | "relationship-label";
  text: string;
  position: WorldRenderPosition;
  offset: readonly [number, number];
  anchor?: "start" | "middle" | "end";
  emphasized: boolean;
  color: string;
};
const MIN_ZOOM = -10;
const MAX_ZOOM = 5;
const FIT_PADDING_PX = 56;
const EMPTY: GraphProjection = { nodes: [], edges: [] };

function wrapChartLabel(text: string, limit: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > limit) {
      lines.push(line);
      line = "";
    }
    line = line ? `${line} ${word}` : word;
  }
  return [...lines, line];
}

function authoredEdgeLabels(
  edges: readonly EdgeDatum[],
  camera: Camera,
  viewportWidth: number,
): (LabelDatum & { targetId: EntityId })[] {
  const occupied: { left: number; right: number; top: number; bottom: number }[] = [];
  const labels: (LabelDatum & { targetId: EntityId })[] = [];
  const scale = 2 ** camera.zoom;
  const priority = (edge: EdgeDatum) => Number(edge.selected) * 2 + Number(edge.emphasized);
  for (const edge of [...edges].sort((a, b) => priority(b) - priority(a))) {
    const [source, target] = edge.path;
    const lines = wrapChartLabel(edge.label, 21);
    // Measure against the shared 10px monospace relationship label scale.
    const halfWidth = Math.max(...lines.map((line) => line.length)) * 3.2 + 5;
    const halfHeight = lines.length * 6;
    const targetX = (target[0] - camera.target[0]) * scale;
    const horizontalLimit = Math.max(0, viewportWidth / 2 - halfWidth);
    const x = Math.max(-horizontalLimit, Math.min(horizontalLimit, targetX));
    const gap = (target[1] - source[1]) * scale;
    const above = gap >= edge.targetRadius + halfHeight * 2 + 30;
    const offsetY = above
      ? -(edge.targetRadius + 10 + halfHeight)
      : edge.targetRadius + 40 + halfHeight;
    const y = target[1] * scale + offsetY;
    const bounds = { left: x - halfWidth, right: x + halfWidth, top: y - halfHeight, bottom: y + halfHeight };
    if (
      Math.abs(targetX) > viewportWidth / 2 || occupied.some((box) =>
        bounds.left < box.right && bounds.right > box.left &&
        bounds.top < box.bottom && bounds.bottom > box.top,
      )
    ) continue;
    occupied.push(bounds);
    labels.push({
      kind: "relationship-label",
      targetId: edge.targetId,
      text: lines.join("\n"),
      position: target,
      offset: [x - targetX, offsetY],
      emphasized: edge.emphasized,
      color: edge.style.color,
    });
  }
  return labels;
}

function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** Fit the initial hierarchy without inventing geographic locations or cropping its bounds. */
export function fitStructureCamera(
  positions: readonly Point[],
  width: number,
  height: number,
  radial = false,
): Camera {
  if (!positions.length) return { target: [0, 0, 0], zoom: 0 };
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (const { x, y } of positions) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  // The same fixed padding on a short landscape canvas can consume nearly
  // the entire graph and stack even two generation rows on top of each other.
  const horizontalPadding = Math.min(radial ? 115 : FIT_PADDING_PX, width * (radial ? 0.14 : 0.2));
  const verticalPadding = Math.min(FIT_PADDING_PX, height * 0.2);
  const availableWidth = Math.max(1, width - horizontalPadding * 2);
  const availableHeight = Math.max(1, height - verticalPadding * 2);
  const ratio = Math.min(
    1,
    availableWidth / Math.max(1, right - left),
    availableHeight / Math.max(1, bottom - top),
  );
  return { target: [(left + right) / 2, (top + bottom) / 2, 0], zoom: clampZoom(Math.log2(ratio)) };
}

function selectionFor(info: DeckRuntimePickingInfo | null): CanonicalSelection | null {
  const datum = info?.object;
  if (!datum || typeof datum !== "object") return null;
  const kind = Reflect.get(datum, "kind");
  const id = Reflect.get(datum, "id");
  if (typeof id !== "string") return null;
  if (kind === "entity") return { kind, id: id as EntityId };
  if (kind === "relationship") return { kind, id: id as RelationshipId };
  return null;
}

function equals(a: CanonicalSelection | null, b: CanonicalSelection | null) {
  return a?.kind === b?.kind && a?.id === b?.id;
}

export class DeckStructureSurface implements GraphSurface {
  readonly #container: HTMLElement;
  readonly #runtime: DeckWorldRuntime;
  readonly #deck: DeckRuntimeInstance;
  readonly #listener: GraphSurfaceEventListener;
  readonly #arbiter = createWorldTouchDragArbiter();
  readonly #offsets = new Map<EntityId, Point>();
  #resolvedPositions: ReadonlyMap<string, Point> = new Map();
  #lastHandledTouchUp = -Infinity;
  #markerRadii = new Map<EntityId, number>();
  #lastDropped: EntityId | undefined;
  #projection = EMPTY;
  #selection: CanonicalSelection | null = null;
  #hover: CanonicalSelection | null = null;
  #localHover: CanonicalSelection | null = null;
  #camera: Camera = { target: [0, 0, 0], zoom: 0 };
  #hasFit = false;
  #fitDimensions = "";
  #cameraOwned = false;
  #destroyed = false;
  #holdTimer: ReturnType<typeof setTimeout> | null = null;
  #commitTimer: ReturnType<typeof setTimeout> | null = null;
  #drag: {
    pointerId: number;
    entityId: EntityId;
    origin: Point;
    startPosition: Point;
    position: Point;
    capture: Element | null;
  } | null = null;
  #cameraSuspended = false;
  #suppressClick = false;
  #themeQuery: MediaQueryList | null;
  #mutationObserver: MutationObserver | null = null;

  constructor(
    container: HTMLElement,
    runtime: DeckWorldRuntime,
    listener: GraphSurfaceEventListener,
  ) {
    this.#container = container;
    this.#runtime = runtime;
    this.#listener = listener;
    if (!runtime.createOrthographicView || !runtime.createIconLayer)
      throw new Error("Structure mode requires deck.gl OrthographicView and IconLayer");
    const view = runtime.createOrthographicView({ id: "lum-structure", flipY: true });
    this.#themeQuery =
      container.ownerDocument?.defaultView?.matchMedia("(prefers-color-scheme: dark)") ?? null;
    container.dataset.worldSpatialMode = "structure";
    this.#deck = runtime.createDeck({
      parent: container,
      views: [view],
      controller: this.#controller(),
      initialViewState: this.#camera,
      pickingRadius: WORLD_PICKING_RADIUS_PX,
      layers: [],
      getCursor: (state: { isDragging?: boolean }) =>
        this.#drag || state.isDragging ? "grabbing" : this.#localHover ? "pointer" : "grab",
      onHover: (info: DeckRuntimePickingInfo) => {
        if (this.#destroyed || this.#drag) return;
        const next = selectionFor(info);
        if (!equals(this.#localHover, next)) {
          this.#localHover = next;
          this.#publishHover(next);
        }
      },
      onClick: (info: DeckRuntimePickingInfo, event?: { srcEvent?: PointerEvent }) => {
        if (this.#destroyed || this.#suppressClick) return;
        const source = event?.srcEvent;
        if (source?.pointerType === "touch" && source.timeStamp <= this.#lastHandledTouchUp) return;
        const hit = selectionFor(info);
        const id =
          !hit && typeof info.x === "number" && typeof info.y === "number"
            ? this.#markerAt({ x: info.x, y: info.y })
            : null;
        this.#userSelection(hit ?? (id ? { kind: "entity", id } : null));
      },
      onViewStateChange: ({ viewState }: { viewState: Camera & { zoomX?: number } }) => {
        if (this.#destroyed || this.#cameraSuspended) return;
        this.#cameraOwned = true;
        const oldZoom = this.#camera.zoom;
        this.#camera = {
          target: [viewState.target[0], viewState.target[1], 0],
          zoom: clampZoom(viewState.zoomX ?? viewState.zoom),
        };
        this.#publishCamera();
        if (oldZoom !== this.#camera.zoom || this.#usesLabelPlacement()) this.#render();
      },
    });
    container.addEventListener("pointerdown", this.#down, true);
    container.addEventListener("pointermove", this.#move, true);
    container.addEventListener("pointerup", this.#up, true);
    container.addEventListener("pointercancel", this.#cancel, true);
    container.addEventListener("lostpointercapture", this.#cancel, true);
    container.addEventListener("pointerleave", this.#leave, true);
    container.addEventListener("contextmenu", this.#contextMenu, true);
    container.addEventListener("wheel", this.#wheel, true);
    this.#themeQuery?.addEventListener("change", this.#themeChanged);
    if (typeof MutationObserver !== "undefined" && container.ownerDocument?.documentElement) {
      this.#mutationObserver = new MutationObserver(this.#themeChanged);
      this.#mutationObserver.observe(container.ownerDocument.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme", "data-color-scheme"],
      });
    }
    this.#publishCamera();
  }

  #controller() {
    return {
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      dragPan: true,
      dragRotate: false,
      scrollZoom: true,
      touchZoom: true,
      keyboard: { zoomSpeed: 0.5 },
      inertia: this.#container.ownerDocument?.defaultView?.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches
        ? false
        : TimelineMotion.INERTIA_TAU_MS,
    };
  }
  #publishCamera() {
    this.#container.dispatchEvent(
      new CustomEvent("structureviewportchange", {
        bubbles: true,
        detail: { camera: this.#camera },
      }),
    );
    // Cartesian diagnostics follow the same surface-local camera lifecycle; not a worldviewportchange.
    this.#container.dataset.structureCamera = JSON.stringify(this.#camera);
  }
  #setCamera(camera: Camera) {
    this.#camera = camera;
    // Deck tracks native pan/inertia internally; clear its previous initial value
    // before an explicit fit so resetting to the same initial camera still works.
    this.#deck.setProps({ initialViewState: null });
    this.#deck.setProps({ initialViewState: camera });
    this.#publishCamera();
    this.#render();
  }
  #preferredPosition(id: EntityId): Point | null {
    const base = this.#projection.positions?.get(id);
    if (!base) return null;
    if (this.#drag?.entityId === id) return this.#drag.position;
    const offset = this.#offsets.get(id);
    return offset ? { x: base.x + offset.x, y: base.y + offset.y } : base;
  }
  #position(id: EntityId): Point | null {
    return this.#resolvedPositions.get(id) ?? this.#preferredPosition(id);
  }
  #fit() {
    this.#fitDimensions = `${this.#container.clientWidth}x${this.#container.clientHeight}`;
    this.#setCamera(
      fitStructureCamera(
        this.#projection.nodes.flatMap((node) => {
          const p = this.#preferredPosition(node.id);
          return p ? [p] : [];
        }),
        this.#container.clientWidth,
        this.#container.clientHeight,
        this.#usesLabelPlacement(),
      ),
    );
  }
  #themeChanged = () => {
    if (!this.#destroyed) this.#render();
  };

  #usesLabelPlacement(): boolean {
    return Boolean(this.#projection.radialOrigins?.size || this.#projection.comparisonSharedIds);
  }

  setProjection(projection: GraphProjection): void {
    this.#updateProjection(projection);
  }
  transitionProjection(projection: GraphProjection): void {
    this.#updateProjection(projection);
  }
  #updateProjection(projection: GraphProjection) {
    if (this.#destroyed) return;
    this.#projection = projection;
    if (this.#drag && !this.#preferredPosition(this.#drag.entityId))
      this.#finishDrag(this.#drag.pointerId);
    if (
      !this.#hasFit &&
      projection.nodes.length &&
      this.#container.clientWidth > 0 &&
      this.#container.clientHeight > 0
    ) {
      this.#hasFit = true;
      this.#fit();
    } else this.#render();
  }
  updateTemporalEdges(edges: readonly GraphEdgeProjection[]): void {
    if (this.#destroyed) return;
    if (JSON.stringify(this.#projection.edges) === JSON.stringify(edges)) return;
    this.#projection = { ...this.#projection, edges };
    this.#render();
  }
  setSelection(selection: CanonicalSelection | null): void {
    if (this.#destroyed || equals(this.#selection, selection)) return;
    this.#selection = selection;
    this.#render();
  }
  setEmphasis(selection: CanonicalSelection | null): void {
    if (this.#destroyed || equals(this.#hover, selection)) return;
    this.#hover = selection;
    this.#render();
  }
  #publishHover(selection: CanonicalSelection | null): void {
    const handled = !this.#container.dispatchEvent(
      new CustomEvent("worldemphasischange", {
        bubbles: true,
        cancelable: true,
        detail: { selection },
      }),
    );
    if (!handled) this.setEmphasis(selection);
  }
  readonly #clearLocalHover = (): void => {
    if (!this.#localHover) return;
    this.#localHover = null;
    this.#publishHover(null);
  };
  #userSelection(selection: CanonicalSelection | null) {
    this.setSelection(selection);
    this.#listener(
      selection ? { kind: "selection-changed", selection } : { kind: "selection-cleared" },
    );
  }
  recenter(): void {
    if (!this.#destroyed && !this.#drag) {
      this.#cameraOwned = false;
      this.#fit();
    }
  }
  refreshLayout(): void {
    if (this.#destroyed) return;
    if (
      !this.#cameraOwned &&
      this.#fitDimensions !== `${this.#container.clientWidth}x${this.#container.clientHeight}` &&
      this.#projection.nodes.length &&
      this.#container.clientWidth > 0 &&
      this.#container.clientHeight > 0
    ) {
      this.#hasFit = true;
      this.#fit();
    } else this.#deck.redraw(true);
  }
  zoomIn(): void {
    this.#zoom(0.5);
  }
  zoomOut(): void {
    this.#zoom(-0.5);
  }
  #zoom(delta: number) {
    if (!this.#destroyed && !this.#drag) {
      this.#cameraOwned = true;
      this.#setCamera({ ...this.#camera, zoom: clampZoom(this.#camera.zoom + delta) });
    }
  }
  getMode(): string {
    return "deck.gl hierarchy";
  }
  getSimulationState(): GraphSimulationState {
    return { running: false, reason: null, suspendedReasons: [], pendingReasons: [] };
  }

  #render() {
    if (this.#destroyed) return;
    const palette = resolveWorldPalette(this.#container);
    const interacted = this.#hover ?? this.#selection;
    const activeNodeIds = new Set<EntityId>();
    if (interacted?.kind === "entity") activeNodeIds.add(interacted.id as EntityId);
    for (const edge of this.#projection.edges) {
      if (
        (interacted?.kind === "relationship" && edge.id === interacted.id) ||
        (interacted?.kind === "entity" &&
          (edge.sourceId === interacted.id || edge.targetId === interacted.id))
      ) {
        activeNodeIds.add(edge.sourceId);
        activeNodeIds.add(edge.targetId);
      }
    }
    const nodes: NodeDatum[] = this.#projection.nodes.flatMap((node) => {
      const p = this.#preferredPosition(node.id);
      if (!p) return [];
      const selected = this.#selection?.kind === "entity" && this.#selection.id === node.id;
      const emphasized = activeNodeIds.has(node.id);
      return [
        {
          kind: "entity",
          id: node.id,
          label: node.label,
          position: [p.x, p.y, 0],
          selected,
          emphasized,
          style: worldNodeStyle(
            { type: node.kind, attributes: node.attributes, selected, emphasized },
            palette,
          ),
        },
      ];
    });
    const radialOrigins = this.#projection.radialOrigins;
    const placeLabels = this.#usesLabelPlacement();
    if (placeLabels) {
      // Size ring markers from their automatic slots. A held node must not
      // shrink when it crosses another marker; the collision pass clears space.
      const scale = 2 ** this.#camera.zoom;
      for (const node of nodes) {
        const base = this.#projection.positions?.get(node.id);
        if (!base) continue;
        let spacing = Infinity;
        for (const other of nodes) {
          const otherBase = this.#projection.positions?.get(other.id);
          if (other.id === node.id || !otherBase) continue;
          spacing = Math.min(
            spacing,
            Math.hypot(base.x - otherBase.x, base.y - otherBase.y) * scale,
          );
        }
        const radius = worldNodeStyleFootprintRadiusPx(node.style);
        const ratio = Math.min(1, Math.max(0.24, (spacing - 6) / (radius * 2)));
        if (ratio < 1)
          node.style = {
            ...node.style,
            radius: node.style.radius * ratio,
            borderWidth: node.style.borderWidth * ratio,
          };
      }
    }
    this.#markerRadii = new Map(
      nodes.map((node) => [node.id, worldNodeStyleFootprintRadiusPx(node.style)]),
    );
    this.#resolvedPositions = separateStructureNodes(
      nodes.map((node) => ({
        id: node.id,
        x: node.position[0],
        y: node.position[1],
        radiusPx: this.#markerRadii.get(node.id) ?? 0,
      })),
      this.#camera.zoom,
      this.#drag?.entityId ?? this.#lastDropped,
    );
    for (const node of nodes) {
      const p = this.#resolvedPositions.get(node.id);
      if (p) node.position = [p.x, p.y, 0];
    }
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const activeEdges = this.#projection.edges.filter((edge) => edge.temporalState !== "inactive");
    const lanes = parallelStructureEdgeLanes(
      activeEdges.map((edge) => ({
        id: edge.id,
        start: edge.sourceId,
        end: edge.targetId,
      })),
    );
    const edges: EdgeDatum[] = activeEdges.flatMap((edge) => {
      const source = nodeById.get(edge.sourceId),
        target = nodeById.get(edge.targetId);
      if (!source || !target) return [];
      const selected = this.#selection?.kind === "relationship" && this.#selection.id === edge.id;
      const emphasized =
        interacted?.kind === "relationship"
          ? interacted.id === edge.id
          : interacted?.kind === "entity" &&
            (interacted.id === source.id || interacted.id === target.id);
      const style = worldEdgeStyle(
        {
          predicate: edge.predicate ?? edge.label,
          attributes: edge.attributes,
          selected,
          emphasized,
          subdued: !selected && !emphasized,
        },
        palette,
      );
      const start = source.position;
      const end = target.position;
      const dx = end[0] - start[0];
      const dy = end[1] - start[1];
      const length = Math.hypot(dx, dy);
      const shift = ((lanes.get(edge.id) ?? 0) * 32) / 2 ** this.#camera.zoom;
      const bend: WorldRenderPosition = [
        (start[0] + end[0]) / 2 - (length > 0 ? (dy / length) * shift : 0),
        (start[1] + end[1]) / 2 + (length > 0 ? (dx / length) * shift : 0),
        0,
      ];
      return [
        {
          kind: "relationship",
          id: edge.id,
          label: edge.label,
          hasDisplayLabel: edge.predicate !== undefined,
          targetId: target.id,
          path: shift ? [start, bend, end] : [start, end],
          style,
          selected,
          emphasized: Boolean(emphasized),
          targetRadius: worldNodeStyleFootprintRadiusPx(target.style),
        },
      ];
    });
    const directions = edges.flatMap((edge) => {
      const path =
        edge.style.arrow &&
        planarEdgeArrowhead(
          edge.path.length === 3 ? edge.path[1] : edge.path[0],
          edge.path[2] ?? edge.path[1],
          this.#camera.zoom,
          edge.targetRadius,
        );
      return path ? [{ ...edge, path }] : [];
    });
    const authoredEdges = edges.filter((edge) => edge.hasDisplayLabel && edge.path.length === 2 && !placeLabels);
    const authoredLabels = authoredEdgeLabels(authoredEdges, this.#camera, this.#container.clientWidth);
    const authoredIds = new Set(authoredEdges.map(({ id }) => id));
    const authoredTargets = new Set(authoredEdges.map(({ targetId }) => targetId));
    const nodeLabels = nodes
      .filter((node) => {
        const origin = radialOrigins?.get(node.id);
        const base = this.#projection.positions?.get(node.id);
        return (
          !origin ||
          this.#container.clientWidth >= 560 ||
          nodes.length <= 18 ||
          (base?.x === origin.x && base.y === origin.y) ||
          node.selected ||
          (interacted?.kind === "entity" && interacted.id === node.id)
        );
      })
      .map((node) => {
        const origin = radialOrigins?.get(node.id);
        const base = this.#projection.positions?.get(node.id);
        const x = origin && base ? base.x - origin.x : 0;
        const y = origin && base ? base.y - origin.y : 0;
        const length = Math.hypot(x, y);
        const labelDistance = worldNodeStyleFootprintRadiusPx(node.style) + 10;
        const horizontal = length > 0 ? x / length : 0;
        const lines = authoredTargets.has(node.id) ? wrapChartLabel(node.label, 16) : [node.label];
        const label: LabelDatum = {
          kind: "entity-label",
          text: lines.join("\n"),
          position: node.position,
          offset:
            length > 0
              ? [horizontal * labelDistance, (y / length) * labelDistance]
              : [0, labelDistance + (lines.length - 1) * 6],
          anchor: horizontal > 0.3 ? "start" : horizontal < -0.3 ? "end" : "middle",
          emphasized: node.emphasized,
          color: node.selected || node.emphasized ? node.style.fill : palette.ink,
        };
        const direct =
          node.selected || (interacted?.kind === "entity" && interacted.id === node.id);
        const hub = origin && length === 0;
        const shared = this.#projection.comparisonSharedIds?.has(node.id);
        return { node, label, priority: direct ? 5 : hub ? 4 : shared ? 3 : 1 };
      });
    let nodeLabelPlacement: ReturnType<typeof placeStructureLabels> | undefined;
    if (placeLabels) {
      const { clientWidth: width, clientHeight: height } = this.#container;
      const scale = 2 ** this.#camera.zoom;
      const [cx, cy] = this.#camera.target;
      const markers = nodes.map(({ id, position }) => ({
        id,
        x: (position[0] - cx) * scale + width / 2,
        y: (position[1] - cy) * scale + height / 2,
        radiusPx: this.#markerRadii.get(id) ?? 0,
      }));
      const markerById = new Map(markers.map((marker) => [marker.id, marker]));
      nodeLabelPlacement = placeStructureLabels(
        nodeLabels.flatMap(({ node, label, priority }) => {
          const marker = markerById.get(node.id);
          if (!marker) return [];
          const size = worldGraphLabelSize(label);
          return [
            {
              ...marker,
              width: label.text.length * size * 0.64 + 4,
              height: size + 4,
              offset: label.offset,
              anchor: label.anchor ?? "middle",
              priority,
            },
          ];
        }),
        markers,
        { left: 4, right: width - 4, top: 4, bottom: height - 4 },
      );
    }
    const labels: LabelDatum[] = [
      ...nodeLabels.flatMap(({ node, label }) => {
        if (!nodeLabelPlacement) return [label];
        const placement = nodeLabelPlacement.get(node.id);
        return placement ? [{ ...label, ...placement }] : [];
      }),
      ...edges
        .filter((edge) => !authoredIds.has(edge.id) && (!placeLabels || edges.length <= 18 || edge.emphasized || edge.selected))
        .map(
          (edge): LabelDatum => ({
            kind: "relationship-label",
            text: edge.hasDisplayLabel ? wrapChartLabel(edge.label, 21).join("\n") : edge.label,
            position:
              edge.path.length === 3
                ? edge.path[1]
                : [
                    (edge.path[0][0] + edge.path[1][0]) / 2,
                    (edge.path[0][1] + edge.path[1][1]) / 2,
                    0,
                  ],
            offset: [0, -9],
            emphasized: edge.emphasized,
            color: edge.style.color,
          }),
        ),
      ...authoredLabels,
    ];
    const edgeColor = (edge: Pick<EdgeDatum, "style" | "selected" | "emphasized">) =>
      worldColorBytes(edge.style.color, deckGraphEdgeAlpha(edge.selected, edge.emphasized));
    const layers = [
      deckGraphPath(this.#runtime, {
        id: DECK_WORLD_LAYER_IDS.relationships,
        data: edges,
        getPath: (edge: EdgeDatum) => edge.path,
        getWidth: (edge: EdgeDatum) => edge.style.width,
        getColor: edgeColor,
      }),
      deckGraphDirection(this.#runtime, {
        id: DECK_WORLD_LAYER_IDS.relationshipDirections,
        data: directions,
        getPath: (edge: { path: readonly WorldRenderPosition[] }) => edge.path,
        getWidth: worldArrowStrokeWidthPx(),
        getColor: edgeColor,
      }),
      deckGraphMarker(this.#runtime, {
        id: DECK_WORLD_LAYER_IDS.entityIcons,
        data: nodes,
        getPosition: (node: NodeDatum) => node.position,
        getIcon: (node: NodeDatum) => worldNodeMarker(node.style),
        getSize: (node: NodeDatum) => worldNodeMarker(node.style).size,
        getColor: (node: NodeDatum) => [
          255,
          255,
          255,
          deckGraphMarkerAlpha(node.selected, node.emphasized),
        ],
      }),
      deckGraphLabel(this.#runtime, {
        id: DECK_WORLD_LAYER_IDS.labels,
        data: labels,
        getText: (label: LabelDatum) => label.text,
        getPosition: (label: LabelDatum) => label.position,
        getSize: worldGraphLabelSize,
        getColor: (label: LabelDatum) => worldColorBytes(label.color),
        getPixelOffset: (label: LabelDatum) => label.offset,
        getTextAnchor: (label: LabelDatum) => label.anchor ?? "middle",
        getAlignmentBaseline: "center",
        outlineColor: worldColorBytes(palette.paper, 160),
        fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
      }),
    ].filter(Boolean);
    this.#deck.setProps({ layers });
  }

  #point(event: PointerEvent): Point {
    const rect = this.#container.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  #input(event: PointerEvent) {
    return {
      pointerId: event.pointerId,
      point: this.#point(event),
      wallTime: Date.now(),
      eventTimeStamp: event.timeStamp,
    };
  }
  #clearTimers() {
    if (this.#holdTimer !== null) clearTimeout(this.#holdTimer);
    if (this.#commitTimer !== null) clearTimeout(this.#commitTimer);
    this.#holdTimer = this.#commitTimer = null;
  }
  #restoreCamera() {
    if (!this.#destroyed && this.#cameraSuspended && !this.#drag) {
      this.#cameraSuspended = false;
      this.#deck.setProps({ controller: this.#controller() });
    }
  }
  #block(event: Event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  #markerAt(point: Point): EntityId | null {
    const scale = 2 ** this.#camera.zoom;
    const x = (point.x - this.#container.clientWidth / 2) / scale + this.#camera.target[0];
    const y = (point.y - this.#container.clientHeight / 2) / scale + this.#camera.target[1];
    let nearest: EntityId | null = null;
    let closest = Infinity;
    for (const [id, radius] of this.#markerRadii) {
      const position = this.#position(id);
      if (!position) continue;
      const distance = Math.hypot(position.x - x, position.y - y) * scale;
      if (distance <= radius + WORLD_PICKING_RADIUS_PX && distance < closest) {
        nearest = id;
        closest = distance;
      }
    }
    return nearest;
  }
  #down = (event: PointerEvent) => {
    if (this.#destroyed || event.button !== 0) return;
    this.#clearLocalHover();
    if (this.#drag) {
      this.#block(event);
      return;
    }
    this.#restoreCamera();
    this.#suppressClick = false;
    this.#clearTimers();
    const input = this.#input(event);
    if (this.#arbiter.press(input) !== "holding") return;
    const pickNode = (): EntityId | null => {
      try {
        const hit = selectionFor(
          this.#deck.pickObject({
            ...input.point,
            radius: WORLD_PICKING_RADIUS_PX,
            layerIds: [DECK_WORLD_LAYER_IDS.entityIcons],
          }),
        );
        return hit?.kind === "entity" ? (hit.id as EntityId) : this.#markerAt(input.point);
      } catch {
        // Deck may still be uploading the marker after its selection style changes.
        return this.#markerAt(input.point);
      }
    };
    const initialId = pickNode();
    this.#holdTimer = setTimeout(() => {
      this.#holdTimer = null;
      if (this.#destroyed || !this.#arbiter.threshold(input.pointerId, Date.now())) return;
      this.#commitTimer = setTimeout(() => {
        this.#commitTimer = null;
        if (this.#destroyed) return;
        // A picked node's selected marker may acquire a new atlas entry. A
        // stationary hold is still eligible if that texture became pickable
        // during the hold; moving before the threshold still belongs to camera.
        const id = initialId ?? pickNode();
        const position = id ? this.#position(id) : null;
        if (!id || !position || !this.#arbiter.claim(input.pointerId, Date.now())) return;
        this.#cameraSuspended = true;
        this.#suppressClick = true;
        this.#drag = {
          pointerId: input.pointerId,
          entityId: id,
          origin: input.point,
          startPosition: position,
          position,
          capture: event.target instanceof Element ? event.target : null,
        };
        this.#cameraOwned = true;
        this.#deck.setProps({ controller: false, initialViewState: null });
        this.#deck.setProps({ initialViewState: this.#camera });
        this.#container.dataset.worldTouchDrag = "active";
        try {
          this.#drag.capture?.setPointerCapture(input.pointerId);
        } catch {
          /* Pointer may already be released. */
        }
        this.setSelection({ kind: "entity", id });
        this.#listener({
          kind: "interaction-start",
          selection: { kind: "entity", id },
          interaction: "long-press-drag",
        });
      }, 1);
    }, WORLD_TOUCH_HOLD_MS);
  };
  #move = (event: PointerEvent) => {
    if (this.#destroyed) return;
    if (this.#drag) {
      this.#block(event);
      if (event.pointerId !== this.#drag.pointerId) return;
      const p = this.#point(event);
      const scale = 2 ** this.#camera.zoom;
      this.#drag.position = {
        x: this.#drag.startPosition.x + (p.x - this.#drag.origin.x) / scale,
        y: this.#drag.startPosition.y + (p.y - this.#drag.origin.y) / scale,
      };
      this.#render();
      return;
    }
    if (this.#arbiter.move(this.#input(event)) === "camera") this.#clearTimers();
  };
  #finishDrag(pointerId: number) {
    if (this.#drag?.pointerId !== pointerId) return;
    const { capture, entityId, position } = this.#drag;
    // The hierarchy is presentation data and may change while a node is held.
    // Store the drop against the latest slot, not the slot at pickup.
    const base = this.#projection.positions?.get(entityId);
    if (base) {
      this.#offsets.set(entityId, { x: position.x - base.x, y: position.y - base.y });
      this.#lastDropped = entityId;
    }
    this.#drag = null;
    delete this.#container.dataset.worldTouchDrag;
    // Let the terminal pointer event reach the native recognizer before re-enabling pan.
    setTimeout(() => this.#restoreCamera(), 0);
    try {
      if (capture?.hasPointerCapture(pointerId)) capture.releasePointerCapture(pointerId);
    } catch {
      /* Already released. */
    }
  }
  #up = (event: PointerEvent) => {
    const owned = this.#drag !== null;
    const tapped =
      !owned && event.pointerType === "touch" && this.#arbiter.isPending(event.pointerId)
        ? this.#markerAt(this.#point(event))
        : null;
    this.#arbiter.release(event.pointerId);
    this.#clearTimers();
    if (owned) {
      // Match the world view: the original terminal event must reach Mjolnir
      // so its recognizer cannot retain a phantom pointer across gestures.
      if (this.#drag?.pointerId === event.pointerId) {
        event.preventDefault();
        this.#finishDrag(event.pointerId);
      } else this.#block(event);
    } else if (tapped) {
      // Select a visible node at the end of a stationary touch. The deck tap
      // recognizer may deliver its click later while waiting for a second tap.
      this.#lastHandledTouchUp = event.timeStamp;
      this.#suppressClick = true;
      this.#userSelection({ kind: "entity", id: tapped });
    }
  };
  #cancel = (event: PointerEvent) => {
    this.#clearLocalHover();
    this.#arbiter.cancel(event.pointerId);
    this.#clearTimers();
    this.#finishDrag(event.pointerId);
  };
  #leave = (event: PointerEvent) => {
    this.#clearLocalHover();
    if (!this.#drag) {
      this.#arbiter.cancel(event.pointerId);
      this.#clearTimers();
    }
  };
  #contextMenu = (event: Event) => {
    if (this.#drag || this.#holdTimer !== null) this.#block(event);
  };
  #wheel = (event: Event) => {
    if (this.#drag) this.#block(event);
    else this.#restoreCamera();
  };

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#clearTimers();
    this.#arbiter.clear();
    if (this.#drag) this.#finishDrag(this.#drag.pointerId);
    this.#container.removeEventListener("pointerdown", this.#down, true);
    this.#container.removeEventListener("pointermove", this.#move, true);
    this.#container.removeEventListener("pointerup", this.#up, true);
    this.#container.removeEventListener("pointercancel", this.#cancel, true);
    this.#container.removeEventListener("lostpointercapture", this.#cancel, true);
    this.#container.removeEventListener("pointerleave", this.#leave, true);
    this.#container.removeEventListener("contextmenu", this.#contextMenu, true);
    this.#container.removeEventListener("wheel", this.#wheel, true);
    this.#themeQuery?.removeEventListener("change", this.#themeChanged);
    this.#mutationObserver?.disconnect();
    this.#deck.finalize();
    delete this.#container.dataset.worldSpatialMode;
    delete this.#container.dataset.worldRenderer;
    delete this.#container.dataset.structureCamera;
  }
}

export function createDeckStructureSurfaceFactory(runtime: DeckWorldRuntime): GraphSurfaceFactory {
  return {
    create: (container, listener) => new DeckStructureSurface(container, runtime, listener),
  };
}
