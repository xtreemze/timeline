/**
 * Temporal graph visualization component.
 * Owns application-level graph projection/focus state while rendering through GraphSurface.
 */

import type { ApplicationSelection } from "../src/application/selection.ts";
import { type EntityId, entityId, relationshipId } from "../src/domain/ids.ts";
import { relationshipDisplayLabel } from "../src/presentation/relationship-label.ts";
import type {
  CanonicalSelection,
  GraphEdgeProjection,
  GraphProjection,
  GraphSurface,
  GraphSurfaceEvent,
  GraphSurfaceFactory,
  GraphTemporalState,
} from "../src/layout/graph-surface.ts";
import {
  type StructureGraphConfig,
  scopeToStoryGraph,
  storyGraphPlacement,
} from "../src/layout/story-graph-layout.ts";
import {
  addSemanticStyleConsensus,
  type OccurrenceNodeSemanticStyle,
  type OccurrenceSemanticCategory,
  relationshipOccurrenceSemanticStyles,
  withOccurrenceNodeStyle,
} from "../src/presentation/occurrence-semantic-color.ts";

interface Viewport {
  start: number;
  end: number;
}

interface Node {
  id: string | number;
  label?: string;
  properties?: Record<string, unknown>;
}

interface Edge {
  id: string | number;
  start: string | number;
  end: string | number;
  label?: string;
  temporalState?: GraphTemporalState;
  properties?: Record<string, unknown>;
  oriented?: boolean;
}

interface GraphData {
  nodes: Node[];
  edges: Edge[];
}

interface Model {
  entities: any[];
  relationships: any[];
  items: any[];
  stories: any[];
  categories: readonly OccurrenceSemanticCategory[];
}

interface SimulationState {
  running: boolean;
  durationMs?: number;
  mode?: string;
}

interface TimelineGraphRuntime {
  neighborhoodGraph(
    model: Model,
    focusedId: string,
    viewport: Viewport | null,
    options: { depth: number; limit: number },
  ): GraphData;
  graphForWindow(model: Model, viewport: Viewport | null): GraphData;
}

function hasFunction(value: unknown, key: string): boolean {
  return (
    typeof value === "object" && value !== null && typeof Reflect.get(value, key) === "function"
  );
}

function getGraph(): TimelineGraphRuntime {
  const graph = Reflect.get(globalThis, "TimelineGraph");
  if (!hasFunction(graph, "neighborhoodGraph") || !hasFunction(graph, "graphForWindow")) {
    throw new Error("TimelineGraph must load before TemporalGraphView.");
  }
  return graph as TimelineGraphRuntime;
}

function formatWindow(viewport: Viewport | null): string {
  if (!viewport) return "All time";
  const formatter = new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return `${formatter.format(new Date(viewport.start))} – ${formatter.format(new Date(viewport.end))}`;
}

function graphProjection(data: GraphData, structureModel?: Model): GraphProjection {
  const semantics =
    structureModel &&
    relationshipOccurrenceSemanticStyles(
      structureModel.categories,
      structureModel.items,
      structureModel.relationships,
    );
  const styles = new Map<EntityId, OccurrenceNodeSemanticStyle | null>();
  if (semantics) {
    for (const edge of data.edges) {
      if (edge.temporalState === "inactive") continue;
      const inherited = semantics.nodeSemanticStyleByRelationshipId.get(
        relationshipId(String(edge.id)),
      );
      if (!inherited) continue;
      addSemanticStyleConsensus(styles, entityId(String(edge.start)), inherited);
      addSemanticStyleConsensus(styles, entityId(String(edge.end)), inherited);
    }
  }
  return {
    nodes: data.nodes.map((node) => ({
      id: entityId(String(node.id)),
      label: node.label || String(node.id),
      kind:
        typeof node.properties?.timelineType === "string" ? node.properties.timelineType : "entity",
      attributes: withOccurrenceNodeStyle(
        node.properties?.attributes,
        styles.get(entityId(String(node.id))),
      ),
    })),
    edges: data.edges.map((edge) => {
      const predicate = edge.label || String(edge.id);
      const attributes = edge.properties?.attributes;
      const label = relationshipDisplayLabel(
        attributes,
        predicate,
        edge.oriented ? "inverseLabel" : "label",
      );
      return {
        id: relationshipId(String(edge.id)),
        sourceId: entityId(String(edge.start)),
        targetId: entityId(String(edge.end)),
        label,
        ...(label !== predicate ? { predicate } : {}),
        temporalState: edge.temporalState,
        attributes,
      };
    }),
  };
}

function topologySignature(data: GraphProjection): string {
  return JSON.stringify({
    nodes: data.nodes
      .map((node) => [String(node.id), node.label, node.kind, node.attributes])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    edges: data.edges
      .map((edge): [string, string, string, string, string | undefined, unknown] => [
        String(edge.id),
        String(edge.sourceId),
        String(edge.targetId),
        edge.label,
        edge.predicate,
        edge.attributes,
      ])
      .sort((a, b) => a[0].localeCompare(b[0])),
  });
}

class TemporalGraphViewController {
  private root: HTMLElement;
  private canvas: HTMLElement | null;
  private status: HTMLElement | null;
  private windowLabel: HTMLElement | null;
  private model: Model;
  private viewport: Viewport | null;
  private focusedId: string | null;
  private signature: string;
  private presentationMode: boolean;
  private hasFocusedContext: boolean;
  private hasRenderedData: boolean;
  private selection: CanonicalSelection | null;
  private layoutFrame: number;
  private lastCanvasSize: string;
  private surface: GraphSurface;
  private resizeObserver: ResizeObserver | null;
  private pointerHeldUntil: number;
  private cachedEdgesWhileHeld: GraphEdgeProjection[] | null;
  private edgeUpdateDelayTimer: ReturnType<typeof globalThis.setTimeout> | 0;
  private storyGraph: StructureGraphConfig | null = null;
  private releaseTimelineTracking: (() => void) | null = null;
  private destroyed = false;

  constructor(root: HTMLElement, surfaceFactory: GraphSurfaceFactory) {
    this.root = root;
    this.canvas = root.querySelector(".temporal-graph-canvas, .story-chart-canvas");
    this.status =
      root.querySelector("[data-graph-status]") ||
      root.closest(".graph-lens")?.querySelector("[data-graph-status]") ||
      null;
    this.windowLabel = root.querySelector("[data-graph-window]");
    this.model = { entities: [], relationships: [], items: [], stories: [], categories: [] };
    this.viewport = null;
    this.focusedId = null;
    this.signature = "";
    this.presentationMode = false;
    this.hasFocusedContext = false;
    this.hasRenderedData = false;
    this.selection = null;
    this.layoutFrame = 0;
    this.lastCanvasSize = "";
    this.pointerHeldUntil = 0;
    this.cachedEdgesWhileHeld = null;
    this.edgeUpdateDelayTimer = 0;

    if (!this.canvas) throw new Error("Temporal graph canvas is required.");
    this.surface = surfaceFactory.create(this.canvas, (event) => this.handleSurfaceEvent(event));

    // Listen for pointer events on the timeline surface to coordinate edge connection delays
    this.setupPointerEventTracking();

    if ("ResizeObserver" in globalThis && this.canvas) {
      this.resizeObserver = new ResizeObserver((entries: ResizeObserverEntry[]) => {
        const entry = entries.find((candidate) => candidate.target === this.canvas);
        if (!entry) return;
        const width = Math.round(entry.contentRect.width);
        const height = Math.round(entry.contentRect.height);
        if (width <= 0 || height <= 0) return;
        const size = `${width}x${height}`;
        if (size === this.lastCanvasSize) return;
        this.lastCanvasSize = size;
        cancelAnimationFrame(this.layoutFrame);
        this.layoutFrame = requestAnimationFrame(() => {
          this.layoutFrame = 0;
          this.surface.refreshLayout();
        });
      });
      this.resizeObserver.observe(this.canvas);
    } else {
      this.resizeObserver = null;
    }
  }

  private handleSurfaceEvent(event: GraphSurfaceEvent): void {
    if (this.destroyed) return;
    if (event.kind === "selection-changed") {
      this.activateSelection(event.selection);
      return;
    }
    if (event.kind === "selection-cleared") {
      this.selection = null;
      this.publishSelection(null);
      return;
    }
    if (event.kind === "interaction-start") {
      this.selectForInteraction(event.selection, event.interaction);
      return;
    }
    this.renderSimulationState(event);
  }

  private renderSimulationState(state: SimulationState): void {
    if (!this.status) return;
    const suffix = state.running
      ? " · arranging"
      : state.durationMs
        ? ` · settled ${Math.round(state.durationMs)} ms`
        : "";
    this.status.dataset.simulationMode = state.mode || "worker-cpu";
    this.status.dataset.simulationRunning = String(Boolean(state.running));
    const countText = this.status.dataset.edgeCount || "0 / 0 edges active";
    this.status.textContent = `${countText} · ${state.mode || "worker-cpu"}${suffix}`;
  }

  private setupPointerEventTracking(): void {
    // Find the timeline surface and listen to pointer events
    const timelineSurface = this.root
      .closest("[data-view-name]")
      ?.querySelector(".timeline-surface");
    if (!timelineSurface) return;

    const onPointerDown = () => {
      this.pointerHeldUntil = performance.now() + 2000; // Hold edge states for at least 2 seconds
      // Clear any pending edge update delay
      if (this.edgeUpdateDelayTimer) globalThis.clearTimeout(this.edgeUpdateDelayTimer);
      this.edgeUpdateDelayTimer = 0;
    };

    const onPointerUp = () => {
      const now = performance.now();
      const heldDuration = Math.max(0, this.pointerHeldUntil - now);
      if (heldDuration > 0) {
        // Wait for the remaining hold duration before allowing edge updates
        if (this.edgeUpdateDelayTimer) globalThis.clearTimeout(this.edgeUpdateDelayTimer);
        this.edgeUpdateDelayTimer = globalThis.setTimeout(() => {
          this.edgeUpdateDelayTimer = 0;
          this.pointerHeldUntil = 0;
          this.cachedEdgesWhileHeld = null;
          // Re-render with latest edge states
          this.render();
        }, heldDuration);
      } else {
        this.pointerHeldUntil = 0;
        this.cachedEdgesWhileHeld = null;
      }
    };

    timelineSurface.addEventListener("pointerdown", onPointerDown, { capture: true });
    timelineSurface.addEventListener("pointerup", onPointerUp, { capture: true });
    timelineSurface.addEventListener("pointercancel", onPointerUp, { capture: true });
    this.releaseTimelineTracking = () => {
      timelineSurface.removeEventListener("pointerdown", onPointerDown, { capture: true });
      timelineSurface.removeEventListener("pointerup", onPointerUp, { capture: true });
      timelineSurface.removeEventListener("pointercancel", onPointerUp, { capture: true });
    };
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.layoutFrame) cancelAnimationFrame(this.layoutFrame);
    this.layoutFrame = 0;
    this.resizeObserver?.disconnect();
    this.releaseTimelineTracking?.();
    this.releaseTimelineTracking = null;
    if (this.edgeUpdateDelayTimer) globalThis.clearTimeout(this.edgeUpdateDelayTimer);
    this.edgeUpdateDelayTimer = 0;
    this.surface.destroy();
  }

  private isPointerHeld(): boolean {
    return performance.now() < this.pointerHeldUntil;
  }

  setModel(model: any): void {
    this.model = {
      entities: Array.isArray(model?.entities) ? model.entities : [],
      relationships: Array.isArray(model?.relationships) ? model.relationships : [],
      items: Array.isArray(model?.items) ? model.items : [],
      stories: Array.isArray(model?.stories) ? model.stories : [],
      categories: Array.isArray(model?.categories) ? model.categories : [],
    };
    this.render();
  }

  /** Scopes the graph to the selected structures; null restores the free graph. */
  setStoryGraph(config: StructureGraphConfig | null): void {
    if (JSON.stringify(config) === JSON.stringify(this.storyGraph)) return;
    this.storyGraph = config;
    this.signature = "";
    this.hasRenderedData = false;
    // A chart opened before its model arrives would draw an empty graph first and then switch layouts.
    if (config && !this.model.entities.length) return;
    this.render();
  }

  setWindow(viewport: Viewport | null): void {
    this.viewport =
      viewport && Number.isFinite(viewport.start) && Number.isFinite(viewport.end)
        ? { start: viewport.start, end: viewport.end }
        : null;
    this.render();
  }

  setSelection(selection: ApplicationSelection | null): void {
    const next =
      selection?.kind === "entity"
        ? { kind: "entity" as const, id: entityId(selection.id) }
        : selection?.kind === "relationship"
          ? { kind: "relationship" as const, id: relationshipId(selection.id) }
          : null;
    if (this.selection?.kind === next?.kind && this.selection?.id === next?.id) return;
    this.selection = next;
    this.surface.setSelection(next);
  }

  setEmphasis(selection: ApplicationSelection | null): void {
    this.surface.setEmphasis?.(
      selection?.kind === "entity"
        ? { kind: "entity", id: entityId(selection.id) }
        : selection?.kind === "relationship"
          ? { kind: "relationship", id: relationshipId(selection.id) }
          : null,
    );
  }

  private publishSelection(selection: CanonicalSelection | null): void {
    this.root.dispatchEvent(
      new CustomEvent("worldselectionchange", {
        bubbles: true,
        detail: { selection },
      }),
    );
  }

  setFocus(id: string | number | null): void {
    const next = id ? String(id) : null;
    if (next === this.focusedId) return;
    this.focusedId = next;
    this.signature = "";
    this.selection = null;
    this.surface.setSelection(null);
    this.render();
  }

  resetView(): void {
    this.surface.recenter();
  }

  zoomIn(): void {
    this.surface.zoomIn();
  }

  zoomOut(): void {
    this.surface.zoomOut();
  }

  refreshLayout(): void {
    cancelAnimationFrame(this.layoutFrame);
    this.layoutFrame = requestAnimationFrame(() => {
      this.layoutFrame = 0;
      this.surface.refreshLayout();
    });
  }

  setPresentationMode(active: boolean): void {
    this.presentationMode = Boolean(active);
    this.root.dataset.presentationMode = String(this.presentationMode);
  }

  hasContext(): boolean {
    return this.hasFocusedContext;
  }

  fitContext(): boolean {
    if (!this.focusedId || !this.hasFocusedContext) return false;
    this.surface.recenter();
    return true;
  }

  zoomContext(): boolean {
    if (!this.focusedId || !this.hasFocusedContext) return false;
    this.surface.recenter();
    this.surface.zoomIn();
    return true;
  }

  private selectForInteraction(
    selection: CanonicalSelection,
    interaction: "long-press-drag",
  ): void {
    if (selection.kind !== "entity") return;
    this.selection = selection;
    this.publishSelection(selection);
    this.root.dispatchEvent(
      new CustomEvent("graphnodeselect", {
        bubbles: true,
        detail: { id: selection.id, interaction },
      }),
    );
  }

  private activateSelection(selection: CanonicalSelection): void {
    this.selection = selection;
    this.publishSelection(selection);
    const data = this.currentGraphData();

    if (selection.kind === "entity") {
      const node = data.nodes.find((candidate) => String(candidate.id) === String(selection.id));
      this.root.dispatchEvent(
        new CustomEvent("graphselectionchange", {
          bubbles: true,
          detail: {
            kind: "node",
            id: selection.id,
            timelineType:
              typeof node?.properties?.timelineType === "string"
                ? node.properties.timelineType
                : "entity",
          },
        }),
      );
      return;
    }

    const edge = data.edges.find((candidate) => String(candidate.id) === String(selection.id));
    this.root.dispatchEvent(
      new CustomEvent("graphselectionchange", {
        bubbles: true,
        detail: {
          kind: "edge",
          id: selection.id,
          start: edge?.start,
          end: edge?.end,
        },
      }),
    );
  }

  private currentGraphData(): GraphData {
    const graph = getGraph();
    if (this.storyGraph && !this.focusedId) {
      const data = graph.graphForWindow(this.model, this.viewport);
      return scopeToStoryGraph(this.storyGraph, {
        nodes: data.nodes.map((node) => ({ ...node, id: String(node.id) })),
        edges: data.edges.map((edge) => ({
          ...edge,
          id: String(edge.id),
          start: String(edge.start),
          end: String(edge.end),
        })),
      });
    }
    return this.focusedId
      ? graph.neighborhoodGraph(this.model, this.focusedId, this.viewport, {
          depth: 1,
          limit: 36,
        })
      : graph.graphForWindow(this.model, this.viewport);
  }

  private render(): void {
    const data = this.currentGraphData();
    let projection = graphProjection(
      data,
      this.storyGraph && !this.focusedId ? this.model : undefined,
    );
    if (this.storyGraph && !this.focusedId) {
      // Keep orientation metadata from the scoped graph; inverse relations have already been oriented.
      const { positions, radialOrigins, sharedIds } = storyGraphPlacement(this.storyGraph, data);
      projection = {
        ...projection,
        positions: new Map(
          [...positions].map(([id, position]) => [entityId(id), { x: position.x, y: position.y }]),
        ),
        radialOrigins: new Map([...radialOrigins].map(([id, origin]) => [entityId(id), origin])),
        ...(sharedIds ? { comparisonSharedIds: new Set(sharedIds.map(entityId)) } : {}),
      };
    }
    const selection = this.selection;
    if (selection) {
      const records = selection.kind === "entity" ? data.nodes : data.edges;
      if (!records.some((record) => String(record.id) === selection.id)) {
        this.selection = null;
      }
    }
    const nextHasFocusedContext = Boolean(
      this.focusedId && data.nodes.length > 1 && data.edges.length > 0,
    );
    if (nextHasFocusedContext !== this.hasFocusedContext) {
      this.hasFocusedContext = nextHasFocusedContext;
      this.root.dispatchEvent(
        new CustomEvent("graphcontextchange", {
          bubbles: true,
          detail: {
            focusedId: this.focusedId,
            hasContext: this.hasFocusedContext,
            nodeCount: data.nodes.length,
            edgeCount: data.edges.length,
          },
        }),
      );
    }
    const scopeText = this.focusedId ? `${data.nodes.length} relevant nodes · ` : "";
    const timelessCount = data.edges.filter((edge) => edge.temporalState === "timeless").length;
    const persistentText = timelessCount ? ` · ${timelessCount} persistent` : "";
    const countText = `${scopeText}${data.edges.length} relations in window${persistentText}`;
    if (this.status) {
      this.status.dataset.edgeCount = countText;
      this.status.textContent = `${countText} · ${this.surface.getMode()}`;
    }
    if (this.windowLabel) this.windowLabel.textContent = formatWindow(this.viewport);

    const graphIsEmpty = data.nodes.length === 0 && data.edges.length === 0;
    const nextSignature = `${topologySignature(projection)}|${
      projection.positions
        ? [...projection.positions]
            .map(([id, point]) => `${id}:${point.x},${point.y}`)
            .sort()
            .join(";")
        : ""
    }`;
    if (nextSignature !== this.signature) {
      this.signature = nextSignature;
      if (this.hasRenderedData) {
        if (graphIsEmpty) this.surface.setProjection(projection);
        else this.surface.transitionProjection(projection);
      } else {
        this.surface.setProjection(projection);
        this.hasRenderedData = true;
      }
      if (this.selection) this.surface.setSelection(this.selection);
    } else {
      // When pointer is held, cache the current edge states and don't update them
      if (this.isPointerHeld()) {
        if (!this.cachedEdgesWhileHeld) {
          this.cachedEdgesWhileHeld = projection.edges.slice();
        }
        this.surface.updateTemporalEdges(this.cachedEdgesWhileHeld);
      } else {
        this.cachedEdgesWhileHeld = null;
        this.surface.updateTemporalEdges(projection.edges);
      }
    }
  }
}

export function create(
  root: HTMLElement | null,
  surfaceFactory: GraphSurfaceFactory,
): TemporalGraphViewController | null {
  if (!root) return null;
  return new TemporalGraphViewController(root, surfaceFactory);
}

const TemporalGraphViewObj = { create } as const;

export const TemporalGraphView = Object.freeze(TemporalGraphViewObj);
