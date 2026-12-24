import type { ApplicationSelection } from "../../src/application/selection.ts";
import { entityId, type PlaceId, placeId, relationshipId } from "../../src/domain/ids.ts";
import { D3WorldForceSimulation } from "../../src/layout/d3-world-force-simulation.ts";
import type { WorldDagLayoutOrientation } from "../../src/layout/world-dag-layout.ts";
import type { WorldForceLayoutSample } from "../../src/layout/world-force-layout.ts";
import type {
  WorldForceSimulationBackend,
  WorldForceTuning,
} from "../../src/layout/world-force-simulation.ts";
import type { WorldCameraState, WorldFocusFraming } from "../../src/layout/world-surface.ts";
import type {
  StoryPlaybackCamera,
  StoryPlaybackTrail,
} from "../../src/projection/story-playback-map.ts";
import type { StoryRoute } from "../../src/projection/story-routes.ts";
import { LuumWorldSurfaceElement } from "../components/world-surface-element.ts";
import { createDeckWorldRuntime, type DeckWorldBindings } from "./deck-world-runtime.ts";
import { DeckWorldSurface } from "./deck-world-surface.ts";
import { loadWorldBasemap } from "./world-basemap.ts";
import { createWorldLayoutControls } from "./world-layout-inspector.ts";
import {
  WorldProjectionView,
  type WorldViewModel,
  type WorldViewViewport,
} from "./world-projection-view.ts";
import {
  type WorldDagOperatorSettings,
  WorldViewRuntimeController,
} from "./world-view-controller.ts";

export interface WorldFrameScheduler {
  request(callback: (timestamp: number) => void): number;
  cancel(handle: number): void;
  now(): number;
}

export interface WorldApplicationView {
  setModel(model: WorldViewModel): void;
  setStoryRoutes(routes: readonly StoryRoute[]): void;
  fitStoryRoutes(): void;
  setStoryPlaybackPosition(
    position: StoryPlaybackCamera | null,
    trail?: StoryPlaybackTrail | null,
  ): void;
  setWindow(viewport: WorldViewViewport | null): void;
  previewWindow(viewport: WorldViewViewport | null): void;
  setFocus(id: string | number | null, framing?: WorldFocusFraming): void;
  setPicked?(ids: readonly string[]): void;
  setSelection(selection: ApplicationSelection | null): void;
  setEmphasis(selection: ApplicationSelection | null): void;
  setPresentationMode(active: boolean): void;
  hasContext(): boolean;
  fitToContent(): void;
  fitContext(): boolean;
  zoomContext(): boolean;
  refreshLayout(): void;
  reorganizeDag(settings?: WorldDagOperatorSettings): boolean;
  setForceTuning(tuning: WorldForceTuning, placeId?: PlaceId): boolean;
  relaxForce(): boolean;
  getCamera(): WorldCameraState;
  restoreCamera(camera: Pick<WorldCameraState, "longitude" | "latitude" | "zoom">): void;
  destroy(): void;
}

export interface WorldViewFactory {
  create(root: HTMLElement | null): WorldApplicationView | null;
}

export interface WorldViewFactoryForceBackend extends WorldForceSimulationBackend {
  getSnapshot?(): readonly WorldForceLayoutSample[];
  getChangedSnapshot?(): readonly WorldForceLayoutSample[];
}

export interface WorldViewFactoryOptions {
  readonly bindings: DeckWorldBindings;
  readonly scheduler?: WorldFrameScheduler;
  readonly createForceBackend?: () => WorldViewFactoryForceBackend;
}

/**
 * Wall-clock and tick budget for one layout run (after a model/window change,
 * wake or drop). An active drag is never cut short.
 */
export const WORLD_LAYOUT_RUN_BUDGET_MS = 4_000;
export const WORLD_LAYOUT_RUN_MAX_TICKS = 600;

function viewportDagOrientation(
  root: HTMLElement,
  container: HTMLElement,
): WorldDagLayoutOrientation {
  const view = root.ownerDocument?.defaultView;
  const width = view?.innerWidth || root.clientWidth || container.clientWidth;
  const height = view?.innerHeight || root.clientHeight || container.clientHeight;
  return width > height ? "left-to-right" : "top-to-bottom";
}

function browserScheduler(): WorldFrameScheduler {
  return Object.freeze({
    request(callback) {
      return globalThis.requestAnimationFrame(callback);
    },
    cancel(handle) {
      globalThis.cancelAnimationFrame(handle);
    },
    now() {
      return globalThis.performance.now();
    },
  });
}

class ScheduledWorldProjectionView implements WorldApplicationView {
  readonly #view: WorldProjectionView;
  readonly #runtime: WorldViewRuntimeController;
  readonly #scheduler: WorldFrameScheduler;
  readonly #surface: DeckWorldSurface;
  readonly #cleanup?: () => void;

  #frame = 0;
  #lastFrameAt = 0;
  #runStartedAt: number | null = null;
  #runTicks = 0;
  #wasDragging = false;
  #selection: ApplicationSelection | null = null;
  #destroyed = false;

  constructor(
    view: WorldProjectionView,
    runtime: WorldViewRuntimeController,
    scheduler: WorldFrameScheduler,
    surface: DeckWorldSurface,
    cleanup?: () => void,
  ) {
    this.#view = view;
    this.#runtime = runtime;
    this.#scheduler = scheduler;
    this.#surface = surface;
    this.#cleanup = cleanup;
  }

  setModel(model: WorldViewModel): void {
    this.#assertAlive();
    this.#view.setModel(model);
    this.#restartBudget();
    this.#schedule();
  }

  setStoryRoutes(routes: readonly StoryRoute[]): void {
    this.#surface.setStoryRoutes(routes);
  }

  fitStoryRoutes(): void {
    this.#surface.fitStoryRoutes();
  }

  setStoryPlaybackPosition(
    position: StoryPlaybackCamera | null,
    trail?: StoryPlaybackTrail | null,
  ): void {
    this.#surface.setStoryPlaybackPosition(position, trail);
  }

  setWindow(viewport: WorldViewViewport | null): void {
    this.#assertAlive();
    if (!this.#view.setWindow(viewport)) return;

    // High-frequency timeline motion comes through previewWindow and never
    // touches the force budget. A committed temporal projection is a new
    // bounded layout epoch and must not inherit an already-spent run.
    this.#restartBudget();
    this.#schedule();
  }

  previewWindow(viewport: WorldViewViewport | null): void {
    this.#assertAlive();
    this.#view.previewWindow(viewport);
  }

  setFocus(id: string | number | null, framing?: WorldFocusFraming): void {
    this.#assertAlive();
    if (!this.#view.setFocus(id, framing)) return;
    this.#restartBudget();
    this.#schedule();
  }

  setPicked(ids: readonly string[]): void {
    this.#assertAlive();
    this.#view.setPicked(ids);
    this.#restartBudget();
    this.#schedule();
  }

  setSelection(selection: ApplicationSelection | null): void {
    this.#assertAlive();
    this.#selection = selection;
    this.#runtime.setSelection(
      selection === null
        ? null
        : selection.kind === "entity"
          ? { kind: "entity", id: entityId(selection.id) }
          : selection.kind === "relationship"
            ? { kind: "relationship", id: relationshipId(selection.id) }
            : { kind: "place", id: placeId(selection.id) },
    );
  }

  setEmphasis(selection: ApplicationSelection | null): void {
    this.#assertAlive();
    this.#surface.setEmphasis(
      selection === null
        ? null
        : selection.kind === "entity"
          ? { kind: "entity", id: entityId(selection.id) }
          : selection.kind === "relationship"
            ? { kind: "relationship", id: relationshipId(selection.id) }
            : { kind: "place", id: placeId(selection.id) },
    );
  }

  getSelectedPlaceId(): PlaceId | null {
    this.#assertAlive();
    return this.#selection?.kind === "place" ? placeId(this.#selection.id) : null;
  }

  setPresentationMode(active: boolean): void {
    this.#assertAlive();
    this.#view.setPresentationMode(active);
  }

  hasContext(): boolean {
    this.#assertAlive();
    return this.#view.hasContext();
  }

  fitToContent(): void {
    this.#runtime.fitToContent();
  }

  fitContext(): boolean {
    this.#assertAlive();
    return this.#view.fitContext();
  }

  zoomContext(): boolean {
    this.#assertAlive();
    return this.#view.zoomContext();
  }

  refreshLayout(): void {
    this.#assertAlive();
    this.#view.refreshLayout();
  }

  reorganizeDag(settings: WorldDagOperatorSettings = {}): boolean {
    this.#assertAlive();
    const changed = this.#runtime.reorganizeDag(settings);
    if (changed) {
      this.#restartBudget();
      this.#schedule();
    }
    return changed;
  }

  setForceTuning(tuning: WorldForceTuning, placeId?: PlaceId): boolean {
    this.#assertAlive();
    const changed = this.#runtime.setForceTuning(tuning, placeId);
    if (changed) {
      this.#restartBudget();
      this.#schedule();
    }
    return changed;
  }

  relaxForce(): boolean {
    this.#assertAlive();
    const changed = this.#runtime.relaxForce();
    if (changed) {
      this.#restartBudget();
      this.#schedule();
    }
    return changed;
  }

  getCamera(): WorldCameraState {
    this.#assertAlive();
    return this.#surface.getCamera();
  }

  restoreCamera(camera: Pick<WorldCameraState, "longitude" | "latitude" | "zoom">): void {
    this.#assertAlive();
    const { longitude, latitude, zoom } = camera;
    if (![longitude, latitude, zoom].every(Number.isFinite)) return;
    this.#surface.setCamera({ ...this.#surface.getCamera(), longitude, latitude, zoom });
  }

  wake(): void {
    this.#assertAlive();
    this.#restartBudget();
    this.#schedule();
  }

  /** Schedule another frame without extending the current layout run. */
  pulse(): void {
    this.#assertAlive();
    this.#schedule();
  }

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    if (this.#frame) this.#scheduler.cancel(this.#frame);
    this.#frame = 0;
    this.#lastFrameAt = 0;
    this.#view.destroy();
    this.#cleanup?.();
  }

  /**
   * New data, committed temporal projections, and explicit wakes start a fresh
   * bounded layout budget. Transient timeline motion is routed through
   * previewWindow, so it cannot keep extending a force run.
   */
  #restartBudget(): void {
    this.#runStartedAt = null;
    this.#runTicks = 0;
  }

  #schedule(): void {
    if (this.#frame || this.#destroyed) return;
    this.#lastFrameAt = this.#scheduler.now();
    this.#frame = this.#scheduler.request((timestamp) => this.#tick(timestamp));
  }

  #tick(timestamp: number): void {
    this.#frame = 0;
    if (this.#destroyed) return;

    const elapsed = timestamp - this.#lastFrameAt;
    const deltaMs = Number.isFinite(elapsed) && elapsed > 0 ? Math.min(32, elapsed) : 1000 / 60;
    this.#lastFrameAt = timestamp;

    const state = this.#runtime.step(deltaMs);
    const wantsFrames =
      !state.cameraInteractionActive &&
      (state.simulationRunning || !state.simulationSettled || state.dragging || state.settlingDrag);
    if (!wantsFrames) return;

    // Dropping a node starts a fresh run so its neighbours keep relaxing
    // around the new position, however long the drag itself took.
    if (this.#wasDragging && !state.dragging) this.#restartBudget();
    this.#wasDragging = state.dragging;
    this.#runStartedAt ??= timestamp;
    this.#runTicks += 1;
    const budgetSpent =
      timestamp - this.#runStartedAt >= WORLD_LAYOUT_RUN_BUDGET_MS ||
      this.#runTicks >= WORLD_LAYOUT_RUN_MAX_TICKS;
    if (budgetSpent && !state.dragging) {
      // The energy criterion may never be met (anchor springs oscillate) and
      // on slow devices each frame is expensive, so an unbounded loop starves
      // the main thread. Freeze the layout where it is.
      this.#runtime.settle();
      return;
    }
    this.#frame = this.#scheduler.request((next) => this.#tick(next));
  }

  #assertAlive(): void {
    if (this.#destroyed) throw new Error("World application view has been destroyed.");
  }
}

/** Reveal the initial World zoom without focusing it or scrolling the page.
 * The view group scrolls on wider layouts; the complete dock scrolls on phones.
 */
function revealInitialWorldZoom(controls: HTMLElement): void {
  const zoom = controls.querySelector<HTMLElement>('[aria-label="World zoom"]');
  if (!zoom) return;
  // Someone who already opened a menu or focused a control here keeps it in place.
  const dock = controls.closest(".app-footer-bar");
  if (dock?.querySelector(':focus, [aria-expanded="true"]')) return;
  for (const selector of [".app-footer-view", ".app-footer-bar"]) {
    const scroller = controls.closest<HTMLElement>(selector);
    if (!scroller || scroller.scrollWidth <= scroller.clientWidth) continue;
    const target = zoom.getBoundingClientRect();
    const bounds = scroller.getBoundingClientRect();
    if (target.left >= bounds.left && target.right <= bounds.right) continue;
    // In the shared phone dock, reveal zoom with the smallest shift so playback
    // stays in reach. Wider layouts scroll the view group independently.
    const delta =
      selector === ".app-footer-bar" && controls.closest('[data-reading="true"]')
        ? target.right > bounds.right
          ? Math.ceil(target.right - bounds.right)
          : Math.floor(target.left - bounds.left)
        : (target.left + target.right - bounds.left - bounds.right) / 2;
    scroller.scrollBy({ left: delta, behavior: "instant" });
  }
}

export function createWorldViewFactory(options: WorldViewFactoryOptions): WorldViewFactory {
  const scheduler = options.scheduler ?? browserScheduler();
  const deckRuntime = createDeckWorldRuntime(options.bindings);
  let initialDockPositioned = false;

  return Object.freeze({
    create(root: HTMLElement | null): WorldApplicationView | null {
      if (!root) return null;

      const container = root.querySelector<HTMLElement>(".temporal-graph-canvas") ?? root;
      const surface = new DeckWorldSurface(container, deckRuntime);
      const controls =
        typeof container.querySelector === "function"
          ? container.querySelector<HTMLElement>(".world-camera-controls")
          : null;
      const footerSlot =
        typeof root.ownerDocument?.querySelector === "function"
          ? root.ownerDocument.querySelector<HTMLElement>("[data-world-controls-slot]")
          : null;
      if (controls && footerSlot) {
        controls.classList.add("is-footer-control");
        footerSlot.appendChild(controls);
        if (!initialDockPositioned) {
          initialDockPositioned = true;
          root.ownerDocument.defaultView?.requestAnimationFrame(() => {
            if (controls.isConnected) revealInitialWorldZoom(controls);
          });
        }
      }
      loadWorldBasemap()
        .then((basemap) => {
          try {
            surface.setBasemap(basemap);
          } catch {
            // Surface destroyed before the geography arrived.
          }
        })
        .catch(() => {});
      const forceBackend: WorldViewFactoryForceBackend =
        options.createForceBackend?.() ?? new D3WorldForceSimulation();
      const runtime = new WorldViewRuntimeController({
        surface,
        forceBackend,
        ...(typeof forceBackend.getChangedSnapshot === "function" ||
        typeof forceBackend.getSnapshot === "function"
          ? {
              layoutReadback: {
                read: () =>
                  forceBackend.getChangedSnapshot?.() ??
                  forceBackend.getSnapshot?.() ??
                  Object.freeze([]),
              },
            }
          : {}),
      });
      const view = new WorldProjectionView(runtime);
      let layoutControls: HTMLElement | null = null;
      let removeDagOrientationListener: (() => void) | null = null;
      const scheduledView = new ScheduledWorldProjectionView(
        view,
        runtime,
        scheduler,
        surface,
        () => {
          removeDagOrientationListener?.();
          removeDagOrientationListener = null;
          layoutControls?.remove();
          layoutControls = null;
        },
      );

      const syncDagOrientation = (): void => {
        if (runtime.setDagOrientation(viewportDagOrientation(root, container))) {
          scheduledView.wake();
        }
      };
      syncDagOrientation();
      const browserWindow = root.ownerDocument?.defaultView;
      if (browserWindow && typeof browserWindow.addEventListener === "function") {
        browserWindow.addEventListener("resize", syncDagOrientation, { passive: true });
        removeDagOrientationListener = () =>
          browserWindow.removeEventListener("resize", syncDagOrientation);
      }

      if (footerSlot && root.ownerDocument) {
        layoutControls = createWorldLayoutControls(root.ownerDocument, {
          reorganizeDag: (settings) => scheduledView.reorganizeDag(settings),
          relaxForce: () => scheduledView.relaxForce(),
          setForceTuning: (tuning, selectedPlaceId) =>
            scheduledView.setForceTuning(tuning, selectedPlaceId),
          getSelectedPlaceId: () => scheduledView.getSelectedPlaceId(),
        });
        footerSlot.appendChild(layoutControls);
      }

      if (root instanceof LuumWorldSurfaceElement) {
        root.adoptView(scheduledView);
      }

      surface.setCameraInteractionSink({
        setCameraInteractionActive(active) {
          if (runtime.setCameraInteractionActive(active)) scheduledView.wake();
        },
      });

      surface.setClusterForceSink({
        setClusteredPlaceIds(placeIds, detachedLinkPlaceIds) {
          runtime.setClusteredPlaceIds(placeIds, detachedLinkPlaceIds);
          scheduledView.wake();
        },
      });

      surface.setNodeDragSink({
        begin(pointerId, instanceId, position) {
          const claimed = runtime.beginNodeDrag(pointerId, instanceId, position);
          if (claimed) scheduledView.wake();
          return claimed;
        },
        update(pointerId, position) {
          const changed = runtime.updateNodeDrag(pointerId, position);
          // Pointer movement keeps RAF alive but must not restart the run
          // budget on every event; begin/drop are the layout epochs.
          if (changed) scheduledView.pulse();
          return changed;
        },
        release(pointerId) {
          const released = runtime.releaseNodeDrag(pointerId);
          if (released) scheduledView.wake();
          return released;
        },
        cancel(reason) {
          runtime.cancelNodeDrag(reason);
          scheduledView.wake();
        },
      });

      return scheduledView;
    },
  });
}
