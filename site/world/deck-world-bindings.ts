/**
 * Real deck.gl bindings for the renderer-neutral DeckWorldRuntime adapter.
 *
 * This is the only module in the world execution path that is allowed to
 * import deck.gl/luma.gl directly. `deck-world-runtime.ts` and
 * `deck-world-surface.ts` stay renderer-neutral and depend only on the
 * structural `DeckWorldBindings` interface; this module fulfils that
 * interface with the actual `@deck.gl/core` / `@deck.gl/layers` classes.
 */
import {
  Deck,
  FlyToInterpolator,
  _GlobeController as GlobeController,
  _GlobeView as GlobeView,
  type LayersList,
  MapController,
  MapView,
  OrthographicView,
} from "@deck.gl/core";
import { CollisionFilterExtension, PathStyleExtension } from "@deck.gl/extensions";
import {
  IconLayer,
  PathLayer,
  ScatterplotLayer,
  SolidPolygonLayer,
  TextLayer,
} from "@deck.gl/layers";
import { TimelineMotion } from "../timeline-motion.ts";
import type { DeckWorldBindings } from "./deck-world-runtime.ts";
import type { DeckRuntimeInstance, DeckRuntimePickingInfo } from "./deck-world-surface.ts";
import { WorldRendererHealth, type WorldRendererState } from "./world-renderer-health.ts";

type RealDeckProps = ConstructorParameters<typeof Deck>[0];

function createManagedDeck(
  initial: RealDeckProps,
  health: WorldRendererHealth,
): DeckRuntimeInstance {
  let latest = { ...initial };
  let deck: InstanceType<typeof Deck> | null = null;
  let disposed = false;

  const fail = (): void => {
    if (!disposed) health.fail();
  };
  deck = new Deck({
    ...latest,
    deviceProps: worldDeviceProps(),
    onDeviceInitialized(device) {
      if (disposed) return;
      initial.parent?.setAttribute("data-world-renderer", device.type);
      latest.onDeviceInitialized?.(device);
      void device.lost.then(fail);
    },
    onAfterRender(context) {
      if (disposed) return;
      if (context.device.isLost) {
        fail();
        return;
      }
      health.ready();
      latest.onAfterRender?.(context);
    },
    onError(error, layer) {
      if (disposed) return;
      if (!layer) fail();
      if (latest.onError) latest.onError(error, layer);
      else console.error(error);
    },
  });

  return Object.freeze({
    setProps(props) {
      if (disposed) return;
      const next = props as RealDeckProps;
      latest = { ...latest, ...next };
      deck?.setProps(next);
    },
    pickObject(options) {
      if (!deck) return null;
      return (deck.pickObject(options as Parameters<typeof deck.pickObject>[0]) ??
        null) as DeckRuntimePickingInfo | null;
    },
    async pickObjectAsync(options) {
      if (!deck) return null;
      const picked = await deck.pickObjectAsync(
        options as Parameters<typeof deck.pickObjectAsync>[0],
      );
      return disposed ? null : ((picked ?? null) as DeckRuntimePickingInfo | null);
    },
    getViewports(rect) {
      return deck?.isInitialized
        ? deck.getViewports(rect as Parameters<typeof deck.getViewports>[0])
        : [];
    },
    redraw(force) {
      deck?.redraw(force);
    },
    finalize() {
      if (disposed) return;
      disposed = true;
      health.dispose();
      const previous = deck;
      deck = null;
      latest = {};
      previous?.finalize();
    },
  });
}

const WEIGHTED_GLOBE_DECAY = 5;
const WEIGHTED_GLOBE_NORMALIZATION = 1 / (1 - Math.exp(-WEIGHTED_GLOBE_DECAY));

function weightedGlobeEasing(progress: number): number {
  const t = Math.max(0, Math.min(1, progress));
  return (1 - Math.exp(-WEIGHTED_GLOBE_DECAY * t)) * WEIGHTED_GLOBE_NORMALIZATION;
}

type GlobeControllerEvent = Parameters<InstanceType<typeof GlobeController>["handleEvent"]>[0];
type GlobeControllerCenterEvent = Parameters<InstanceType<typeof GlobeController>["getCenter"]>[0];

function globeEventTimestamp(event: GlobeControllerCenterEvent): number {
  const candidate = event as GlobeControllerCenterEvent & {
    readonly timeStamp?: unknown;
    readonly srcEvent?: { readonly timeStamp?: unknown };
  };
  const timestamp = Number(candidate.srcEvent?.timeStamp ?? candidate.timeStamp);
  if (Number.isFinite(timestamp)) return timestamp;
  return globalThis.performance?.now?.() ?? Date.now();
}

interface TouchBearingConstraintState {
  bearing: number | null;
  singleTouchPan: boolean;
  awaitingTransitionEnd: boolean;
  inTransition: boolean;
  directPanRelease: boolean;
}

function pointerTypeForGlobeEvent(event: GlobeControllerEvent): string | undefined {
  const candidate = event as GlobeControllerEvent & {
    readonly pointerType?: unknown;
    readonly srcEvent?: { readonly pointerType?: unknown };
  };
  if (typeof candidate.pointerType === "string") return candidate.pointerType;
  return typeof candidate.srcEvent?.pointerType === "string"
    ? candidate.srcEvent.pointerType
    : undefined;
}

/**
 * deck.gl owns globe gesture recognition, projection, constraints, and release
 * inertia. Lūm only shapes ordinary direct-pan input through the shared weighted
 * response and enforces the product rule that one-finger touch pan must not add
 * camera roll. Explicit rotation, multi-touch, geographic velocity history, and
 * transition lifecycle remain deck-native.
 */
class TimelineWeightedGlobeController extends GlobeController {
  readonly #touchBearing: TouchBearingConstraintState;
  #weightedPanCenter: [number, number] | null = null;
  #weightedPanLastTime = 0;

  constructor(options: ConstructorParameters<typeof GlobeController>[0]) {
    const touchBearing: TouchBearingConstraintState = {
      bearing: null,
      singleTouchPan: false,
      awaitingTransitionEnd: false,
      inTransition: false,
      directPanRelease: false,
    };
    const clearTouchBearing = () => {
      touchBearing.bearing = null;
      touchBearing.awaitingTransitionEnd = false;
    };

    super({
      ...options,
      onViewStateChange: (parameters) => {
        const shouldLockBearing =
          touchBearing.bearing !== null &&
          (touchBearing.singleTouchPan || touchBearing.awaitingTransitionEnd);
        const releaseMomentum =
          touchBearing.directPanRelease && Number(parameters.viewState.transitionDuration) > 0;
        options.onViewStateChange({
          ...parameters,
          viewState:
            shouldLockBearing || releaseMomentum
              ? {
                  ...parameters.viewState,
                  ...(shouldLockBearing ? { bearing: touchBearing.bearing } : {}),
                  ...(releaseMomentum
                    ? { transitionEasing: TimelineMotion.releaseMomentumEasing }
                    : {}),
                }
              : parameters.viewState,
        });
      },
      onStateChange: (interactionState) => {
        if (interactionState.inTransition === true) {
          touchBearing.inTransition = true;
        } else if (interactionState.inTransition === false) {
          touchBearing.inTransition = false;
          if (touchBearing.awaitingTransitionEnd && !touchBearing.singleTouchPan) {
            clearTouchBearing();
          }
        }
        options.onStateChange(interactionState);
      },
    });

    this.#touchBearing = touchBearing;
    this.transition = Object.assign({}, this.transition, {
      transitionDuration: TimelineMotion.INERTIA_TAU_MS,
      transitionEasing: weightedGlobeEasing,
    });
  }

  #clearWeightedPan(): void {
    this.#weightedPanCenter = null;
    this.#weightedPanLastTime = 0;
  }

  /**
   * Shape only the direct pointer path. deck.gl 9.4 remains authoritative for
   * globe projection, geographic velocity history, great-circle release
   * inertia, constraints, rebound, and transition lifecycle.
   */
  override getCenter(event: GlobeControllerCenterEvent): [number, number] {
    const raw = super.getCenter(event);

    if (event.type === "panstart") {
      const candidate = event as GlobeControllerCenterEvent & {
        readonly rightButton?: boolean;
      };
      const directPan = !candidate.rightButton && !this.isFunctionKeyPressed(event);
      if (!directPan) {
        this.#clearWeightedPan();
        return raw;
      }

      const now = globeEventTimestamp(event);
      this.#weightedPanCenter = raw;
      this.#weightedPanLastTime = now;
      return raw;
    }

    const current = this.#weightedPanCenter;
    if (event.type !== "panmove" || !current) return raw;
    const now = globeEventTimestamp(event);
    const response = TimelineMotion.responseForElapsed(now - this.#weightedPanLastTime);
    this.#weightedPanLastTime = now;
    const weighted: [number, number] = [
      current[0] + (raw[0] - current[0]) * response,
      current[1] + (raw[1] - current[1]) * response,
    ];
    this.#weightedPanCenter = weighted;
    return weighted;
  }

  override handleEvent(event: GlobeControllerEvent): boolean {
    if (event.type === "panstart") {
      if (pointerTypeForGlobeEvent(event) === "touch") {
        const { bearing = 0 } = this.controllerState.getViewportProps();
        this.#touchBearing.bearing = bearing;
        this.#touchBearing.singleTouchPan = true;
        this.#touchBearing.awaitingTransitionEnd = false;
      } else {
        this.#touchBearing.bearing = null;
        this.#touchBearing.singleTouchPan = false;
        this.#touchBearing.awaitingTransitionEnd = false;
      }
    }

    const endsSingleTouchPan = event.type === "panend" && this.#touchBearing.singleTouchPan;
    if (endsSingleTouchPan) {
      this.#touchBearing.awaitingTransitionEnd = true;
    }

    if (event.type === "pinchstart" || event.type === "multipanstart") {
      this.#clearWeightedPan();
    }

    // deck's native pan history has no expiry on pointer-up, and its
    // exponential easing initially exceeds the velocity used to compute
    // native release distance. Keep native geometry and history, but apply
    // the same expiry and velocity-continuous easing as the timeline.
    const directPanRelease = event.type === "panend" && this.#weightedPanCenter !== null;
    const nativeInertia = this.inertia;
    this.#touchBearing.directPanRelease = directPanRelease;
    if (
      directPanRelease &&
      globeEventTimestamp(event) - this.#weightedPanLastTime >
        TimelineMotion.RELEASE_SAMPLE_WINDOW_MS
    ) {
      this.inertia = 0;
    }
    let handled: boolean;
    try {
      handled = super.handleEvent(event);
    } finally {
      this.inertia = nativeInertia;
      this.#touchBearing.directPanRelease = false;
    }

    if (event.type === "panend") this.#clearWeightedPan();

    if (endsSingleTouchPan) {
      this.#touchBearing.singleTouchPan = false;
      if (!this.#touchBearing.inTransition) {
        this.#touchBearing.bearing = null;
        this.#touchBearing.awaitingTransitionEnd = false;
      }
    }

    return handled;
  }
}

/**
 * WebGPU stays opt-in until Lūm's interaction and visual certification suites
 * establish parity with the production WebGL2 backend. deck.gl 9.4 supports
 * async picking on WebGPU; unsupported extensions (notably collision filtering)
 * continue to use Lūm's CPU semantic/declutter fallback.
 */
export function worldDeviceProps() {
  return { type: "webgl" as const };
}

function createRealDeckWorldBindings(): DeckWorldBindings {
  return Object.freeze({
    deck(props) {
      const { onRendererStateChange, onBrowseWorldObjects, ...deckProps } =
        props as ConstructorParameters<typeof Deck>[0] & {
          onRendererStateChange?: (state: WorldRendererState) => void;
          onBrowseWorldObjects?: () => void;
        };
      const parent = deckProps.parent ?? undefined;
      const health = new WorldRendererHealth(parent, onRendererStateChange, onBrowseWorldObjects);
      return createManagedDeck(deckProps, health);
    },
    globeView(props) {
      return new GlobeView(props as ConstructorParameters<typeof GlobeView>[0]);
    },
    globeControllerType() {
      return TimelineWeightedGlobeController;
    },
    flyToInterpolator() {
      return new FlyToInterpolator();
    },
    mapControllerType() {
      return MapController;
    },
    mapView(props) {
      return new MapView(props as ConstructorParameters<typeof MapView>[0]);
    },
    orthographicView(props) {
      return new OrthographicView(props as ConstructorParameters<typeof OrthographicView>[0]);
    },
    scatterplotLayer(props) {
      return new ScatterplotLayer(props as ConstructorParameters<typeof ScatterplotLayer>[0]);
    },
    pathLayer(props) {
      return new PathLayer(props as ConstructorParameters<typeof PathLayer>[0]);
    },
    solidPolygonLayer(props) {
      return new SolidPolygonLayer(props as ConstructorParameters<typeof SolidPolygonLayer>[0]);
    },
    iconLayer(props) {
      return new IconLayer(props as ConstructorParameters<typeof IconLayer>[0]);
    },
    textLayer(props) {
      return new TextLayer(props as ConstructorParameters<typeof TextLayer>[0]);
    },
    pathDashExtension() {
      return new PathStyleExtension({ dashMode: "path" });
    },
    collisionFilterExtension() {
      return new CollisionFilterExtension();
    },
  });
}

export const realDeckWorldBindings = createRealDeckWorldBindings();

export async function loadRealDeckWorldBindings(): Promise<DeckWorldBindings> {
  return realDeckWorldBindings;
}
