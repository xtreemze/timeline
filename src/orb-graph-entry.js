import {
  EdgeLineStyleType,
  GraphObjectState,
  NodeShapeType,
  OrbEventType,
  OrbView,
} from "@memgraph/orb";
import { iconPathData } from "../site/event-presentation.ts";
import { TimelineMotion } from "../site/timeline-motion.ts";
import {
  connectedGraphComponents,
  graphComponentTopologySignature,
  packComponentRects,
} from "./graph-component-packing.js";
import { surfacePointerMayStartDirectManipulation } from "./interaction/surface-input-policy.ts";
import { createGraphSimulationCoordinator } from "./layout/graph-simulation-coordinator.ts";
import {
  defaultSemanticIconForEntityType,
  normalizeSemanticIconName,
} from "./presentation/semantic-icons.ts";

const FORCE_DENSE_NODE_THRESHOLD = 1000;
const LARGE_GRAPH_NODE_THRESHOLD = 1200;
const GRAPH_LABEL_NODE_THRESHOLD = 1800;
const GPU_LAYOUT_NODE_THRESHOLD = 3000;
const TOUCH_NODE_HOLD_MS = 420;
const TOUCH_NODE_MOVE_TOLERANCE_PX = 12;
const TOUCH_NODE_TARGET_DIAMETER_PX = 44;
const TOUCH_EDGE_TARGET_RADIUS_PX = 22;
const TOUCH_DOUBLE_TAP_MS = 320;
const TOUCH_DOUBLE_TAP_DISTANCE_PX = 28;
const GRAPH_DOUBLE_TAP_WHEEL_DELTA_PX = -280;
const GRAPH_MIN_ZOOM = 0.002;
const GRAPH_MAX_ZOOM = 2.5;
const GRAPH_KEYBOARD_PAN_PX = 72;
const DRAG_FEEDBACK_FLASH_MS = 150;
const DRAG_Z_INDEX_OFFSET = 3;
const INTERACTION_SETTLE_MS = 4400;
const DRAG_ALPHA_TARGET = 0.034;
const RELEASE_ALPHA_TARGET = 0.009;
const TOPOLOGY_ALPHA_TARGET = 0.018;
const TOPOLOGY_EDGE_RELEASE_MS = 420;
const TOPOLOGY_SETTLE_MS = 1500;
const TOPOLOGY_ENTRY_OFFSET = 28;
const COMPONENT_PACKING_GAP = 112;
const CENTER_ATTRACTION_STRENGTH = 0.004;
const motion = TimelineMotion;

function resolvedColor(container, name, fallback) {
  const value = getComputedStyle(container).getPropertyValue(name).trim();
  if (!value) return fallback;
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) return value;
  return fallback;
}

let webGL2Support;

function supportsWebGL2() {
  if (webGL2Support !== undefined) return webGL2Support;
  try {
    const canvas = document.createElement("canvas");
    webGL2Support = Boolean(canvas.getContext("webgl2"));
  } catch {
    webGL2Support = false;
  }
  return webGL2Support;
}

const iconCache = new Map();

function semanticType(data) {
  const type = String(data?.properties?.timelineType || "entity").toLowerCase();
  if (type === "chronology-item") return "event";
  if (type === "story") return "story";
  if (type.includes("person") || type.includes("group")) return "person";
  if (type.includes("place") || type.includes("location")) return "place";
  if (type.includes("evidence") || type.includes("document") || type.includes("record"))
    return "evidence";
  if (type.includes("organization") || type.includes("company") || type.includes("agency"))
    return "organization";
  if (type.includes("device") || type.includes("software")) return "device";
  if (type.includes("account")) return "account";
  return "relation";
}

function semanticIconName(data, type) {
  const authored = data?.properties?.attributes?.style?.icon ?? data?.properties?.attributes?.icon;
  const canonicalAuthored = normalizeSemanticIconName(authored);
  if (canonicalAuthored) return canonicalAuthored;

  const canonicalType = defaultSemanticIconForEntityType(data?.properties?.timelineType);
  if (canonicalType) return canonicalType;

  if (type === "event") return "milestone";
  if (type === "story") return "relation";
  if (type === "organization") return "group";
  if (type === "device" || type === "account") return "object";
  return "relation";
}

function semanticIconUrl(icon) {
  if (iconCache.has(icon)) return iconCache.get(icon);
  const paths = iconPathData(icon);
  const fallbackPaths = paths.length > 0 ? paths : iconPathData("relation");
  const pathMarkup = fallbackPaths.map((d) => `<path d="${d}"/>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" color="white" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${pathMarkup}</svg>`;
  const url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  iconCache.set(icon, url);
  return url;
}

function nodeShape(type) {
  if (type === "event") return NodeShapeType.DIAMOND;
  if (type === "story") return NodeShapeType.HEXAGON;
  if (type === "organization") return NodeShapeType.SQUARE;
  if (type === "evidence") return NodeShapeType.DIAMOND;
  if (type === "device" || type === "account") return NodeShapeType.HEXAGON;
  return NodeShapeType.CIRCLE;
}

function create(container, handlers = {}) {
  if (!(container instanceof HTMLElement)) throw new TypeError("Orb graph container is required.");

  const palette = {
    ink: resolvedColor(container, "--ink", "#181716"),
    muted: resolvedColor(container, "--muted", "#79736b"),
    paper: resolvedColor(container, "--paper", "#f8f6f2"),
    focus: resolvedColor(container, "--focus", "#315fbd"),
    story: resolvedColor(container, "--story", "#7256b5"),
  };

  let destroyed = false;
  let currentMode = "worker-cpu";
  // Fixed node positions for structured layouts (generation rows); null runs the free force layout.
  let staticPositions = null;
  let lastSizeClass = "";
  let lastRendererType = "";
  let firstRender = true;
  let touchHold = null;
  let touchTap = null;
  let lastTouchTap = null;
  let touchReleaseFallback = 0;
  let touchDragBlockedUntilRelease = false;
  let suppressGraphClickUntil = 0;
  let selectedGraphObject = null;
  let activeDragNodeId = null;
  let dragFlashNodeId = null;
  let dragFlashTimer = 0;
  let cameraGesture = null;
  let cameraInertiaAnimationFrame = 0;
  let graphRenderAnimationFrame = 0;
  let touchDragAnimationFrame = 0;
  let pendingTouchDrag = null;
  let userOwnsCamera = false;
  let pendingAutoFit = false;
  let lastPackedTopologySignature = "";
  let interactionSettleTimer = 0;
  let competingGestureResumeTimer = 0;
  const competingPointerIds = new Set();
  let forceNodeCount = 0;
  let hasGraphData = false;
  const topologyTimers = new Set();
  const activeTouchPointers = new Set();

  const orb = new OrbView(container, {
    render: {
      type: "canvas",
      backgroundColor: null,
      fitZoomMargin: 0.14,
      minZoom: GRAPH_MIN_ZOOM,
      maxZoom: GRAPH_MAX_ZOOM,
      labelsIsEnabled: true,
      labelsOnEventIsEnabled: true,
      shadowIsEnabled: false,
      contextAlphaOnEvent: 0.18,
      contextAlphaOnEventIsEnabled: true,
    },
    layout: {
      type: "force",
      options: {
        links: { distance: 132, strength: 0.58, iterations: 2 },
        manyBody: { strength: -190, theta: 0.86, distanceMin: 20, distanceMax: 2400 },
        collision: { radius: 34, strength: 0.68, iterations: 3 },
        alpha: { alpha: 0.09, alphaMin: 0.003, alphaDecay: 0.018, alphaTarget: 0 },
        isSimulatingOnDataUpdate: true,
        isSimulatingOnSettingsUpdate: false,
        isSimulatingOnUnstick: true,
        isPhysicsEnabled: true,
        centering: { x: 0, y: 0, strength: 0.004 },
        positioning: {
          forceX: { x: 0, strength: CENTER_ATTRACTION_STRENGTH },
          forceY: { y: 0, strength: CENTER_ATTRACTION_STRENGTH },
        },
        useGPU: false,
      },
    },
    interaction: {
      isDragEnabled: true,
      isZoomEnabled: true,
    },
    zoomFitTransitionMs: 520,
  });

  const ORB_TOUCH_DRAG_EVENT_TYPES = new Set([
    "touchstart",
    "touchmove",
    "touchend",
    "touchcancel",
  ]);
  const ORB_NATIVE_CAMERA_DRAG_EVENT_TYPES = new Set(["mousedown"]);

  function removeOrbTouchDragListeners() {
    const canvas = orb.canvas;
    const listeners = Array.isArray(canvas?.__on) ? canvas.__on : null;
    if (!canvas || !listeners?.length) return;

    const retained = [];
    for (const listener of listeners) {
      const isTouchDragListener =
        listener?.name === "drag" && ORB_TOUCH_DRAG_EVENT_TYPES.has(listener.type);
      if (!isTouchDragListener) {
        retained.push(listener);
        continue;
      }
      canvas.removeEventListener(listener.type, listener.listener, listener.options);
    }

    if (retained.length) canvas.__on = retained;
    else delete canvas.__on;
  }

  // Orb 1.1.0 wires d3-drag before d3-zoom. d3-drag consumes touchstart and
  // touchmove when a node is its subject, which prevents camera navigation
  // from taking over when Timeline cancels a pending long press. Timeline owns
  // touch node dragging directly, so keep Orb drag for mouse input only.
  removeOrbTouchDragListeners();

  function removeOrbNativeCameraDragListeners() {
    const canvas = orb.canvas;
    const listeners = Array.isArray(canvas?.__on) ? canvas.__on : null;
    if (!canvas || !listeners?.length) return;

    const retained = [];
    for (const listener of listeners) {
      const isNativeCameraDrag =
        listener?.name === "zoom" && ORB_NATIVE_CAMERA_DRAG_EVENT_TYPES.has(listener.type);
      if (!isNativeCameraDrag) {
        retained.push(listener);
        continue;
      }
      canvas.removeEventListener(listener.type, listener.listener, listener.options);
    }

    if (retained.length) canvas.__on = retained;
    else delete canvas.__on;
  }

  // Timeline owns background mouse/pen camera dragging so it can use the same
  // weighted response and release decay as the chronology. Keep Orb/D3 wheel,
  // double-click, and multi-touch zoom listeners intact.
  removeOrbNativeCameraDragListeners();

  // Orb 1.1.0 only rebinds freshly loaded graph data into d3-force from its
  // data-update simulation path. Keep that path enabled in this legacy adapter
  // so Timeline never manually activates a simulator still bound to stale data.
  // Settings-driven restarts remain disabled and temporal style updates do not
  // mutate topology.
  //
  // Orb 1.1.0 does not apply its exposed node mass field to d3-force acceleration.
  // Perceived weight therefore comes from a deliberately low-energy force profile:
  // smaller reheats and weaker centering/repulsion spread correction across more ticks
  // instead of letting topology changes snap nodes across the canvas.
  function forceAlphaProfile(nodeCount = forceNodeCount, alphaTarget = 0, reheat = true) {
    const dense = nodeCount >= FORCE_DENSE_NODE_THRESHOLD;
    return {
      alpha: reheat ? (dense ? 0.07 : 0.09) : dense ? 0.012 : 0.016,
      alphaMin: dense ? 0.0035 : 0.003,
      alphaDecay: dense ? 0.02 : 0.018,
      alphaTarget,
    };
  }

  function forceLayoutOptions(nodeCount = forceNodeCount, alphaTarget = 0, reheat = true) {
    const dense = nodeCount >= FORCE_DENSE_NODE_THRESHOLD;
    const useGPU = currentMode === "gpu-main-force";
    return {
      links: { distance: dense ? 128 : 168, strength: 0.5, iterations: 2 },
      manyBody: {
        strength: dense ? -125 : -190,
        theta: 0.84,
        distanceMin: 24,
        // Keep legacy Orb's many-body field local even during drag. The
        // strategic world solver owns geographic cross-place interaction;
        // globally expanding this cutoff makes every node repel every other
        // node and causes unrelated components to drift.
        distanceMax: dense ? 1800 : 3200,
      },
      collision: {
        radius: dense ? 30 : 42,
        strength: 0.66,
        iterations: 3,
      },
      alpha: forceAlphaProfile(nodeCount, alphaTarget, reheat),
      isSimulatingOnDataUpdate: !staticPositions,
      isSimulatingOnSettingsUpdate: false,
      isSimulatingOnUnstick: !staticPositions,
      isPhysicsEnabled: !staticPositions,
      centering: { x: 0, y: 0, strength: dense ? 0.0028 : 0.004 },
      positioning: {
        forceX: { x: 0, strength: dense ? 0.0028 : 0.0035 },
        forceY: { y: 0, strength: dense ? 0.0028 : 0.0035 },
      },
      useGPU,
    };
  }

  function forceSimulator() {
    const simulator = orb?._simulator;
    if (
      simulator &&
      typeof simulator.setSettings === "function" &&
      typeof simulator.activateSimulation === "function"
    ) {
      return simulator;
    }
    return null;
  }

  function touchDragSimulator() {
    const simulator = forceSimulator();
    if (
      simulator &&
      typeof simulator.startDragNode === "function" &&
      typeof simulator.dragNode === "function" &&
      typeof simulator.endDragNode === "function"
    ) {
      return simulator;
    }
    return null;
  }

  function applySimulationRequest(request) {
    // Generation rows are fixed; waking the force simulation would run it on unresolved links.
    if (staticPositions) return true;
    const layout = {
      type: "force",
      options: forceLayoutOptions(forceNodeCount, request.alphaTarget, request.reheat),
    };
    const simulator = forceSimulator();
    if (simulator) {
      simulator.setSettings(layout);
      if (request.reason !== "idle") simulator.activateSimulation();
      return true;
    }
    // Renderer switches can temporarily detach Orb's simulator. Keep the
    // request pending so Timeline can retry once render reattaches it.
    orb.setSettings({ layout });
    return false;
  }

  const simulationCoordinator = createGraphSimulationCoordinator({
    apply: applySimulationRequest,
    stop() {
      const simulator = forceSimulator();
      if (simulator && typeof simulator.stopSimulation === "function") {
        simulator.stopSimulation();
      }
    },
  });

  function requestSimulation(reason, alphaTarget, { reheat = true } = {}) {
    return simulationCoordinator.request({ reason, alphaTarget, reheat });
  }

  function releaseSimulation(reason) {
    return simulationCoordinator.release(reason);
  }

  function clearInteractionSettleTimer() {
    if (!interactionSettleTimer) return;
    globalThis.clearTimeout(interactionSettleTimer);
    interactionSettleTimer = 0;
  }

  function setInteractionHeat(alphaTarget) {
    clearInteractionSettleTimer();
    requestSimulation("topology", alphaTarget);
  }

  function clearCompetingGestureResumeTimer() {
    if (!competingGestureResumeTimer) return;
    globalThis.clearTimeout(competingGestureResumeTimer);
    competingGestureResumeTimer = 0;
  }

  function isCompetingSurfaceTarget(target) {
    if (!(target instanceof Element)) return false;
    if (target.closest(".temporal-graph-canvas, .graph-lens")) return false;
    return Boolean(target.closest(".timeline-surface, .presentation-map, .leaflet-container"));
  }

  function pauseForceForCompetingGesture() {
    clearCompetingGestureResumeTimer();
    simulationCoordinator.suspend("competing-surface");
  }

  function resumeForceAfterCompetingGesture() {
    clearCompetingGestureResumeTimer();
    competingGestureResumeTimer = globalThis.setTimeout(() => {
      competingGestureResumeTimer = 0;
      if (competingPointerIds.size || !hasGraphData) return;
      simulationCoordinator.resume("competing-surface");
    }, 180);
  }

  const onCompetingPointerDown = (event) => {
    if (!isCompetingSurfaceTarget(event.target)) return;
    // Do not pause force if a node is currently being dragged
    if (touchHold?.activated) return;
    competingPointerIds.add(event.pointerId);
    pauseForceForCompetingGesture();
  };

  const onCompetingPointerEnd = (event) => {
    if (!competingPointerIds.delete(event.pointerId)) return;
    if (!competingPointerIds.size) resumeForceAfterCompetingGesture();
  };

  const onCompetingWheel = (event) => {
    if (!isCompetingSurfaceTarget(event.target)) return;
    pauseForceForCompetingGesture();
    resumeForceAfterCompetingGesture();
  };

  function keepForceActiveAfterInteraction() {
    clearInteractionSettleTimer();
    requestSimulation("post-drop", RELEASE_ALPHA_TARGET);
    interactionSettleTimer = globalThis.setTimeout(() => {
      interactionSettleTimer = 0;
      releaseSimulation("post-drop");
    }, INTERACTION_SETTLE_MS);
  }

  function isTouchInput(event) {
    if (!event) return false;
    if (event.pointerType === "touch") return true;
    if (String(event.type || "").startsWith("touch")) return true;
    return Boolean(event.touches || event.changedTouches);
  }

  function eventClientPoint(event) {
    const source = event?.touches?.[0] || event?.changedTouches?.[0] || event;
    const x = Number(source?.clientX);
    const y = Number(source?.clientY);
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  }

  function setDragEnabled(enabled) {
    orb.setSettings({ interaction: { isDragEnabled: enabled } });
  }

  function clampCameraTransform(transform) {
    if (
      !transform ||
      typeof transform.scale !== "function" ||
      !Number.isFinite(transform.k) ||
      transform.k <= 0
    ) {
      return null;
    }
    const boundedScale = Math.min(GRAPH_MAX_ZOOM, Math.max(GRAPH_MIN_ZOOM, transform.k));
    if (Math.abs(boundedScale - transform.k) < 1e-9) return transform;
    return transform.scale(boundedScale / transform.k);
  }

  function syncCameraZoomState() {
    const canvas = orb.canvas;
    const renderer = orb?._renderer;
    const transform = clampCameraTransform(renderer?.transform);
    if (!canvas || !transform) {
      if (
        canvas &&
        renderer?.transform &&
        (!Number.isFinite(renderer.transform.k) || renderer.transform.k <= 0)
      ) {
        orb.recenter();
      }
      return;
    }
    // D3 zoom updates canvas.__zoom before Orb's zoom callback runs. When
    // camera ownership is disabled, Orb intentionally ignores that callback,
    // so reset D3's private state to the renderer's authoritative transform
    // before changing ownership to avoid a jump on the next touch gesture.
    canvas.__zoom = transform;
    if (renderer && renderer.transform !== transform) renderer.transform = transform;
  }

  function setZoomEnabled(enabled) {
    syncCameraZoomState();
    orb.setSettings({ interaction: { isZoomEnabled: enabled } });
  }

  function cancelCameraInertia() {
    if (cameraInertiaAnimationFrame) cancelAnimationFrame(cameraInertiaAnimationFrame);
    cameraInertiaAnimationFrame = 0;
  }

  function scheduleGraphRender() {
    if (graphRenderAnimationFrame) return;
    graphRenderAnimationFrame = requestAnimationFrame(() => {
      graphRenderAnimationFrame = 0;
      orb.render();
    });
  }

  function cancelScheduledGraphRender() {
    if (graphRenderAnimationFrame) cancelAnimationFrame(graphRenderAnimationFrame);
    graphRenderAnimationFrame = 0;
  }

  function markCameraOwnedByUser() {
    userOwnsCamera = true;
    pendingAutoFit = false;
  }

  function releaseCameraToAutoFit() {
    userOwnsCamera = false;
    pendingAutoFit = false;
  }

  function requestAutoFit() {
    if (!userOwnsCamera) pendingAutoFit = true;
  }

  function applyPendingAutoFit() {
    if (userOwnsCamera || !pendingAutoFit) return false;
    pendingAutoFit = false;
    orb.recenter();
    return true;
  }

  function applyCameraPan(deltaX, deltaY) {
    const canvas = orb.canvas;
    const transform = clampCameraTransform(canvas?.__zoom || orb?._renderer?.transform);
    if (!canvas || !transform || typeof transform.translate !== "function") return false;
    markCameraOwnedByUser();
    const next = transform.translate(deltaX / transform.k, deltaY / transform.k);
    canvas.__zoom = next;
    if (orb._renderer) orb._renderer.transform = next;
    orb.render();
    return true;
  }

  function startCameraInertia(velocity) {
    if (
      destroyed ||
      !velocity ||
      prefersReducedMotion() ||
      !motion?.decayVelocity ||
      velocity.magnitude < (motion.STOP_VELOCITY_PX_PER_MS || 0.012)
    ) {
      return;
    }
    cancelCameraInertia();
    let velocityX = velocity.x;
    let velocityY = velocity.y;
    let lastFrame = 0;

    const step = (now) => {
      cameraInertiaAnimationFrame = 0;
      const magnitude = Math.hypot(velocityX, velocityY);
      if (magnitude < (motion.STOP_VELOCITY_PX_PER_MS || 0.012)) return;

      const elapsed = lastFrame ? Math.min(48, Math.max(1, now - lastFrame)) : 16;
      lastFrame = now;
      velocityX = motion.decayVelocity(velocityX, elapsed);
      velocityY = motion.decayVelocity(velocityY, elapsed);
      if (!applyCameraPan(velocityX * elapsed, velocityY * elapsed)) return;

      if (Math.hypot(velocityX, velocityY) >= (motion.STOP_VELOCITY_PX_PER_MS || 0.012)) {
        cameraInertiaAnimationFrame = requestAnimationFrame(step);
      }
    };

    cameraInertiaAnimationFrame = requestAnimationFrame(step);
  }

  function beginCameraGesture(event, target) {
    cancelCameraInertia();
    const transform = orb.canvas?.__zoom || orb?._renderer?.transform;
    if (
      !surfacePointerMayStartDirectManipulation(event) ||
      target?.object ||
      !transform ||
      typeof transform.translate !== "function" ||
      !motion?.appendPointerVectorSamples ||
      !motion?.estimatePointerVectorVelocity ||
      !motion?.responseForElapsed
    ) {
      cameraGesture = null;
      return;
    }
    const startClientPoint = eventClientPoint(event);
    if (!startClientPoint) {
      cameraGesture = null;
      return;
    }
    cameraGesture = {
      pointerId: event.pointerId,
      startClientPoint,
      startTransform: transform,
      weightedTransform: transform,
      lastTime: Number(event.timeStamp) || performance.now(),
      samples: [],
      moved: false,
    };
    motion.appendPointerVectorSamples(cameraGesture.samples, event);
    try {
      container.setPointerCapture?.(event.pointerId);
    } catch {
      // Weighted panning still works when pointer capture is unavailable.
    }
  }

  function updateCameraGesture(event) {
    if (!cameraGesture || cameraGesture.pointerId !== event.pointerId) return false;
    const gesture = cameraGesture;
    motion.appendPointerVectorSamples(gesture.samples, event);
    const origin = gesture.startClientPoint;
    if (!origin) return false;

    const deltaX = event.clientX - origin.x;
    const deltaY = event.clientY - origin.y;
    if (Math.hypot(deltaX, deltaY) > TOUCH_NODE_MOVE_TOLERANCE_PX) {
      gesture.moved = true;
    }

    const target = gesture.startTransform.translate(
      deltaX / gesture.startTransform.k,
      deltaY / gesture.startTransform.k,
    );
    const now = Number(event.timeStamp) || performance.now();
    const response = motion.responseForElapsed(now - gesture.lastTime);
    gesture.lastTime = now;
    const current = gesture.weightedTransform;
    const next = current.translate(
      ((target.x - current.x) * response) / current.k,
      ((target.y - current.y) * response) / current.k,
    );
    gesture.weightedTransform = next;
    if (orb.canvas) orb.canvas.__zoom = next;
    if (orb._renderer) orb._renderer.transform = next;
    scheduleGraphRender();
    return true;
  }

  function finishCameraGesture(event) {
    if (!cameraGesture || cameraGesture.pointerId !== event.pointerId) return;
    const gesture = cameraGesture;
    cameraGesture = null;
    releaseTouchPointerCapture(event.pointerId);
    if (event.type === "pointercancel" || !gesture.moved) return;
    markCameraOwnedByUser();
    motion.appendPointerVectorSamples(gesture.samples, event);
    const velocity = motion.estimatePointerVectorVelocity(gesture.samples);
    suppressGraphClickUntil = performance.now() + 300;
    void motion.pulseHaptic?.("release");
    requestAnimationFrame(() => startCameraInertia(velocity));
  }

  function zoomGraphAtClientPoint(point) {
    if (!point || !orb.canvas) return;
    const event = new WheelEvent("wheel", {
      clientX: point.x,
      clientY: point.y,
      deltaY: GRAPH_DOUBLE_TAP_WHEEL_DELTA_PX,
      deltaMode: 0,
      bubbles: true,
      cancelable: true,
    });
    orb.canvas.dispatchEvent(event);
  }

  function registerTouchTap(event, tap) {
    if (!tap || tap.cancelled) return false;
    const now = performance.now();
    const point = eventClientPoint(event);
    const previous = lastTouchTap;
    touchTap = null;
    if (!point) return false;

    if (
      previous &&
      now - previous.time <= TOUCH_DOUBLE_TAP_MS &&
      Math.hypot(point.x - previous.x, point.y - previous.y) <= TOUCH_DOUBLE_TAP_DISTANCE_PX
    ) {
      lastTouchTap = null;
      suppressGraphClickUntil = now + 450;
      zoomGraphAtClientPoint(point);
      return true;
    }

    lastTouchTap = { time: now, x: point.x, y: point.y };
    return false;
  }

  function selectGraphObject(object) {
    if (
      selectedGraphObject &&
      selectedGraphObject !== object &&
      selectedGraphObject.getState?.() === GraphObjectState.SELECTED
    ) {
      selectedGraphObject.setState(GraphObjectState.NONE, { isNotifySkipped: true });
    }
    selectedGraphObject = object || null;
    if (selectedGraphObject) {
      selectedGraphObject.setState(GraphObjectState.SELECTED, { isNotifySkipped: true });
    }
    orb.render();
  }

  function clearDragFlashTimer() {
    if (!dragFlashTimer) return;
    globalThis.clearTimeout(dragFlashTimer);
    dragFlashTimer = 0;
  }

  function beginDragFeedback(node, { flash = false, haptic = false } = {}) {
    const rawId = node?.getId?.() ?? node?.getData?.()?.id;
    if (rawId === null || rawId === undefined) return;
    const nodeId = String(rawId);
    const sameNode = activeDragNodeId === nodeId;
    activeDragNodeId = nodeId;
    if (flash) {
      clearDragFlashTimer();
      dragFlashNodeId = nodeId;
      dragFlashTimer = globalThis.setTimeout(() => {
        dragFlashTimer = 0;
        if (activeDragNodeId !== nodeId || dragFlashNodeId !== nodeId) return;
        dragFlashNodeId = null;
        orb.render();
      }, DRAG_FEEDBACK_FLASH_MS);
    } else if (!sameNode) {
      dragFlashNodeId = null;
    }
    orb.render();
    if (haptic) void motion?.pulseHaptic?.("drag");
  }

  function endDragFeedback({ haptic = false } = {}) {
    const hadActiveDrag = activeDragNodeId !== null;
    clearDragFlashTimer();
    activeDragNodeId = null;
    dragFlashNodeId = null;
    if (hadActiveDrag) orb.render();
    if (haptic) void motion?.pulseHaptic?.("release");
  }

  function clearTouchReleaseFallback() {
    if (!touchReleaseFallback) return;
    globalThis.clearTimeout(touchReleaseFallback);
    touchReleaseFallback = 0;
  }

  function clearTouchHoldTimer() {
    if (!touchHold?.timer) return;
    globalThis.clearTimeout(touchHold.timer);
    touchHold.timer = 0;
  }

  function clearTouchHoldVisual() {
    container.style.removeProperty("--graph-touch-hold-x");
    container.style.removeProperty("--graph-touch-hold-y");
  }

  function releaseTouchPointerCapture(pointerId) {
    if (!Number.isFinite(pointerId)) return;
    try {
      if (container.hasPointerCapture?.(pointerId)) container.releasePointerCapture(pointerId);
    } catch {
      // The browser can release capture before pointerup/pointercancel reaches us.
    }
  }

  function finishActiveTouchNodeDrag({ settle = true } = {}) {
    if (!touchHold?.activated) return false;
    const node = touchHold.node;
    const pointerId = touchHold.pointerId;
    if (touchDragAnimationFrame) cancelAnimationFrame(touchDragAnimationFrame);
    touchDragAnimationFrame = 0;
    flushPendingTouchDrag();
    const simulator = touchDragSimulator();
    if (simulator && node) simulator.endDragNode(node.getId());
    releaseSimulation("drag");
    endDragFeedback({ haptic: settle });
    // Mark inactive before releasing capture because browsers may dispatch
    // lostpointercapture synchronously from releasePointerCapture().
    touchHold.activated = false;
    releaseTouchPointerCapture(pointerId);
    if (settle) keepForceActiveAfterInteraction();
    return true;
  }

  function finishTouchGesture() {
    clearTouchReleaseFallback();
    clearTouchHoldTimer();
    if (touchHold?.activated) finishActiveTouchNodeDrag({ settle: false });
    touchHold = null;
    touchDragBlockedUntilRelease = false;
    delete container.dataset.touchDrag;
    clearTouchHoldVisual();
    setDragEnabled(true);
    setZoomEnabled(true);
  }

  function cancelPendingTouchHold() {
    if (!touchHold || touchHold.activated) return;
    markCameraOwnedByUser();
    clearTouchHoldTimer();
    touchHold = null;
    touchDragBlockedUntilRelease = true;
    container.dataset.touchDrag = "cancelled";
    clearTouchHoldVisual();
    setDragEnabled(false);
    setZoomEnabled(true);
  }

  function touchGeometry(event) {
    const point = eventClientPoint(event);
    if (!point || !orb.canvas) return null;
    const rect = orb.canvas.getBoundingClientRect();
    const globalPoint = {
      x: Math.max(0, Math.min(rect.width, point.x - rect.left)),
      y: Math.max(0, Math.min(rect.height, point.y - rect.top)),
    };
    const localPoint = orb.getSimulationPosition(globalPoint);
    return { event, globalPoint, localPoint };
  }

  function flushPendingTouchDrag() {
    const pending = pendingTouchDrag;
    pendingTouchDrag = null;
    if (!pending || !touchHold?.activated) return false;
    const activeNodeId = touchHold.node?.getId?.();
    if (String(activeNodeId) !== String(pending.nodeId)) return false;
    const simulator = touchDragSimulator();
    if (!simulator) return false;
    simulator.dragNode(pending.nodeId, pending.localPoint);
    clearInteractionSettleTimer();
    return true;
  }

  function scheduleTouchDrag(nodeId, localPoint) {
    pendingTouchDrag = { nodeId, localPoint };
    if (touchDragAnimationFrame) return;
    touchDragAnimationFrame = requestAnimationFrame(() => {
      touchDragAnimationFrame = 0;
      flushPendingTouchDrag();
    });
  }

  function cancelScheduledTouchDrag() {
    if (touchDragAnimationFrame) cancelAnimationFrame(touchDragAnimationFrame);
    touchDragAnimationFrame = 0;
    pendingTouchDrag = null;
  }

  function simulationRadiusForPixels(globalPoint, radiusPx) {
    if (!orb.canvas || !globalPoint) return 0;
    const rect = orb.canvas.getBoundingClientRect();
    const direction = globalPoint.x + radiusPx <= rect.width ? 1 : -1;
    const offsetPoint = {
      x: Math.max(0, Math.min(rect.width, globalPoint.x + radiusPx * direction)),
      y: globalPoint.y,
    };
    const localStart = orb.getSimulationPosition(globalPoint);
    const localEnd = orb.getSimulationPosition(offsetPoint);
    return Math.hypot(localEnd.x - localStart.x, localEnd.y - localStart.y);
  }

  function expandedTouchNode(localPoint, globalPoint) {
    const exact = orb.data.getNearestNode(localPoint);
    if (exact) return exact;
    const minimumRadius = simulationRadiusForPixels(globalPoint, TOUCH_NODE_TARGET_DIAMETER_PX / 2);
    let best = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    const nodes = orb.data.getNodes();
    for (let index = nodes.length - 1; index >= 0; index -= 1) {
      const node = nodes[index];
      const center = node.getCenter?.();
      if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.y)) continue;
      const distance = Math.hypot(localPoint.x - center.x, localPoint.y - center.y);
      const hitRadius = Math.max(Number(node.getBorderedRadius?.()) || 0, minimumRadius);
      if (distance <= hitRadius && distance < bestDistance) {
        best = node;
        bestDistance = distance;
      }
    }
    return best;
  }

  function touchTargetPayload(event) {
    const geometry = touchGeometry(event);
    if (!geometry) return null;
    const node = expandedTouchNode(geometry.localPoint, geometry.globalPoint);
    if (node) return { ...geometry, kind: "node", object: node };
    const edgeTolerance = simulationRadiusForPixels(
      geometry.globalPoint,
      TOUCH_EDGE_TARGET_RADIUS_PX,
    );
    const edge = orb.data.getNearestEdge(geometry.localPoint, edgeTolerance);
    return edge
      ? { ...geometry, kind: "edge", object: edge }
      : { ...geometry, kind: null, object: null };
  }

  function _touchNodePayload(event) {
    const payload = touchTargetPayload(event);
    return payload?.kind === "node"
      ? {
          node: payload.object,
          event,
          globalPoint: payload.globalPoint,
          localPoint: payload.localPoint,
        }
      : null;
  }

  function beginTouchHold({ node, event, globalPoint, localPoint }) {
    clearTouchReleaseFallback();
    clearTouchHoldTimer();
    setDragEnabled(false);
    // Freeze the camera while the hold threshold is unresolved. If movement
    // exceeds the tolerance, cancelPendingTouchHold() re-enables camera zoom
    // before Orb receives the rest of that gesture.
    setZoomEnabled(false);
    touchDragBlockedUntilRelease = true;

    if (activeTouchPointers.size > 1) {
      touchHold = null;
      container.dataset.touchDrag = "cancelled";
      return;
    }

    touchHold = {
      node,
      pointerId: event.pointerId,
      startClientPoint: eventClientPoint(event),
      startGlobalPoint: globalPoint,
      startLocalPoint: localPoint,
      activated: false,
      timer: 0,
    };
    container.style.setProperty("--graph-touch-hold-x", `${globalPoint.x}px`);
    container.style.setProperty("--graph-touch-hold-y", `${globalPoint.y}px`);
    container.dataset.touchDrag = "holding";

    touchHold.timer = globalThis.setTimeout(() => {
      if (!touchHold || touchHold.node !== node || activeTouchPointers.size > 1) return;
      touchHold.activated = true;
      touchTap = null;
      lastTouchTap = null;
      touchDragBlockedUntilRelease = false;
      container.dataset.touchDrag = "active";
      beginDragFeedback(node, { flash: true, haptic: true });
      // Once the long press resolves, Timeline owns this pointer. Do not rely
      // on Orb/D3 preserving a drag gesture that began while node dragging was
      // intentionally disabled during the hold threshold.
      setDragEnabled(false);
      setZoomEnabled(false);
      cancelCameraInertia();
      cameraGesture = null;
      const simulator = touchDragSimulator();
      // Apply force heat before entering the simulator's drag state so any
      // settings-driven simulation restart cannot clear or reorder drag setup.
      requestSimulation("drag", DRAG_ALPHA_TARGET);
      simulator?.startDragNode();
      try {
        container.setPointerCapture?.(touchHold.pointerId);
      } catch {
        // Pointer capture is an enhancement; direct simulator drag still works.
      }
      selectGraphObject(node);
      handlers.onNodeLongPress?.(node.getData());
    }, TOUCH_NODE_HOLD_MS);
  }

  function onPointerDown(event) {
    if (!surfacePointerMayStartDirectManipulation(event)) return;
    const target = touchTargetPayload(event);
    if (event.pointerType !== "touch") {
      if (target?.kind === "node") {
        // Orb/D3 starts native mouse dragging from its later compatibility
        // mousedown handler. Apply force settings now, while capture-phase
        // pointerdown still precedes that drag start, so a settings-driven
        // simulation restart cannot disturb the active drag state.
        cancelCameraInertia();
        cameraGesture = null;
        requestSimulation("drag", DRAG_ALPHA_TARGET);
      } else {
        beginCameraGesture(event, target);
      }
      return;
    }

    activeTouchPointers.add(event.pointerId);
    if (activeTouchPointers.size > 1) {
      if (cameraGesture?.pointerId !== null && cameraGesture?.pointerId !== undefined)
        releaseTouchPointerCapture(cameraGesture.pointerId);
      cameraGesture = null;
      cancelCameraInertia();
      if (touchHold?.activated) {
        // An activated node drag owns the gesture until its original pointer
        // is released. Additional fingers must not turn camera zoom back on.
        touchTap = null;
        lastTouchTap = null;
        setDragEnabled(false);
        setZoomEnabled(false);
        return;
      }
      markCameraOwnedByUser();
    } else {
      beginCameraGesture(event, target);
    }
    touchTap = {
      pointerId: event.pointerId,
      startClientPoint: eventClientPoint(event),
      target,
      cancelled: false,
    };
    if (activeTouchPointers.size > 1) {
      touchTap = null;
      lastTouchTap = null;
      if (touchHold && !touchHold.activated) cancelPendingTouchHold();
      touchDragBlockedUntilRelease = true;
      setDragEnabled(false);
      setZoomEnabled(true);
      return;
    }

    const payload =
      target?.kind === "node"
        ? {
            node: target.object,
            event,
            globalPoint: target.globalPoint,
            localPoint: target.localPoint,
          }
        : null;
    if (payload) beginTouchHold(payload);
  }

  function onPointerMove(event) {
    // An activated touch node drag has exclusive ownership. Handle it before
    // camera motion so stale or interrupted camera state can never translate
    // the graph under the dragged node.
    if (
      event.pointerType === "touch" &&
      touchHold?.activated &&
      touchHold.pointerId === event.pointerId
    ) {
      event.preventDefault();
      event.stopPropagation();
      const geometry = touchGeometry(event);
      if (geometry) scheduleTouchDrag(touchHold.node.getId(), geometry.localPoint);
      return;
    }

    updateCameraGesture(event);
    if (event.pointerType !== "touch") return;
    if (touchTap?.pointerId === event.pointerId && !touchTap.cancelled) {
      const origin = touchTap.startClientPoint;
      if (origin) {
        const distance = Math.hypot(event.clientX - origin.x, event.clientY - origin.y);
        if (distance > TOUCH_NODE_MOVE_TOLERANCE_PX) {
          touchTap.cancelled = true;
          lastTouchTap = null;
        }
      }
    }
    if (!touchHold) return;
    const origin = touchHold.startClientPoint;
    if (!origin) return;
    const distance = Math.hypot(event.clientX - origin.x, event.clientY - origin.y);
    if (distance > TOUCH_NODE_MOVE_TOLERANCE_PX) {
      cancelPendingTouchHold();
      beginCameraGesture(event, null);
    }
  }

  function _scheduleTouchReleaseFallback() {
    clearTouchReleaseFallback();
    touchReleaseFallback = globalThis.setTimeout(() => {
      if (touchHold?.activated || touchDragBlockedUntilRelease) finishTouchGesture();
    }, 48);
  }

  function onPointerUp(event) {
    finishCameraGesture(event);
    if (event.pointerType !== "touch") return;
    const tap = touchTap?.pointerId === event.pointerId ? touchTap : null;
    const ownsActiveNodeDrag = Boolean(
      touchHold?.activated && touchHold.pointerId === event.pointerId,
    );
    activeTouchPointers.delete(event.pointerId);

    if (ownsActiveNodeDrag) {
      touchTap = null;
      lastTouchTap = null;
      finishActiveTouchNodeDrag();
      // Keep the gesture exclusive until all contacts lift. D3 may have seen
      // the additional touch while zoom was disabled; handing it camera control
      // mid-gesture can produce a discontinuous transform.
      finishTouchGesture();
      if (activeTouchPointers.size) {
        setDragEnabled(false);
        setZoomEnabled(false);
        touchDragBlockedUntilRelease = true;
      }
      return;
    }

    if (activeTouchPointers.size) {
      touchTap = null;
      return;
    }
    if (touchHold?.activated) {
      touchTap = null;
      lastTouchTap = null;
      finishActiveTouchNodeDrag();
      finishTouchGesture();
      return;
    }
    finishTouchGesture();
    if (event.type === "pointercancel") {
      touchTap = null;
      lastTouchTap = null;
      return;
    }
    if (tap && !tap.cancelled) {
      const didDoubleTap = registerTouchTap(event, tap);
      if (!didDoubleTap && tap.target?.object) {
        suppressGraphClickUntil = performance.now() + 300;
        selectGraphObject(tap.target.object);
        if (tap.target.kind === "node") handlers.onNodeClick?.(tap.target.object.getData());
        if (tap.target.kind === "edge") handlers.onEdgeClick?.(tap.target.object.getData());
      }
    } else {
      touchTap = null;
    }
  }

  function onTouchMoveCapture(event) {
    const nodeDragOwnsGesture = Boolean(touchHold?.activated);
    const weightedCameraOwnsGesture = Boolean(cameraGesture && activeTouchPointers.size === 1);
    if (!nodeDragOwnsGesture && !weightedCameraOwnsGesture) return;
    // Orb 1.1.0's camera uses D3 touch listeners on the canvas. Once Timeline
    // owns either an active node drag or a one-finger weighted camera pan,
    // block D3's direct touchmove path. Multi-touch remains available to D3
    // for pinch zoom because cameraGesture is cleared when a second touch lands.
    event.preventDefault();
    event.stopPropagation();
  }

  function onTouchEnd(event) {
    if (event.touches?.length) return;
    activeTouchPointers.clear();
    cameraGesture = null;
    if (touchHold?.activated) {
      finishActiveTouchNodeDrag();
      finishTouchGesture();
      return;
    }
    finishTouchGesture();
  }

  function abortTouchInteraction() {
    cancelCameraInertia();
    cameraGesture = null;
    touchTap = null;
    lastTouchTap = null;
    activeTouchPointers.clear();
    if (touchHold?.activated) finishActiveTouchNodeDrag();
    finishTouchGesture();
  }

  const onWindowBlur = () => {
    abortTouchInteraction();
    competingPointerIds.clear();
    clearCompetingGestureResumeTimer();
    simulationCoordinator.resume("competing-surface");
  };
  const onVisibilityChange = () => {
    if (document.visibilityState === "hidden") {
      simulationCoordinator.suspend("hidden");
      abortTouchInteraction();
      return;
    }
    simulationCoordinator.resume("hidden");
  };

  const onClickCapture = (event) => {
    if (performance.now() >= suppressGraphClickUntil) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  const onWheelCapture = () => {
    markCameraOwnedByUser();
    cancelCameraInertia();
  };
  const onGraphKeyDown = (event) => {
    if (event.target !== container || event.altKey || event.ctrlKey || event.metaKey) return;
    let handled = true;
    cancelCameraInertia();
    switch (event.key) {
      case "ArrowLeft":
        applyCameraPan(GRAPH_KEYBOARD_PAN_PX, 0);
        break;
      case "ArrowRight":
        applyCameraPan(-GRAPH_KEYBOARD_PAN_PX, 0);
        break;
      case "ArrowUp":
        applyCameraPan(0, GRAPH_KEYBOARD_PAN_PX);
        break;
      case "ArrowDown":
        applyCameraPan(0, -GRAPH_KEYBOARD_PAN_PX);
        break;
      case "+":
      case "=":
        markCameraOwnedByUser();
        orb.zoomIn();
        break;
      case "-":
      case "_":
        markCameraOwnedByUser();
        orb.zoomOut();
        break;
      case "Home":
      case "0":
        releaseCameraToAutoFit();
        orb.recenter();
        break;
      default:
        handled = false;
    }
    if (handled) {
      event.preventDefault();
    }
  };
  const onLostPointerCapture = (event) => {
    if (!touchHold?.activated || touchHold.pointerId !== event.pointerId) return;
    finishActiveTouchNodeDrag();
    finishTouchGesture();
  };

  container.addEventListener("click", onClickCapture, { capture: true });
  container.addEventListener("wheel", onWheelCapture, { capture: true, passive: true });
  container.addEventListener("keydown", onGraphKeyDown);
  container.addEventListener("pointerdown", onPointerDown, { capture: true });
  container.addEventListener("pointermove", onPointerMove, { capture: true });
  container.addEventListener("pointerup", onPointerUp, { capture: true });
  container.addEventListener("pointercancel", onPointerUp, { capture: true });
  container.addEventListener("lostpointercapture", onLostPointerCapture, { capture: true });
  container.addEventListener("touchmove", onTouchMoveCapture, { capture: true, passive: false });
  container.addEventListener("touchend", onTouchEnd);
  container.addEventListener("touchcancel", onTouchEnd);
  globalThis.addEventListener?.("blur", onWindowBlur);
  document.addEventListener("visibilitychange", onVisibilityChange);
  document.addEventListener("pointerdown", onCompetingPointerDown, true);
  document.addEventListener("pointerup", onCompetingPointerEnd, true);
  document.addEventListener("pointercancel", onCompetingPointerEnd, true);
  document.addEventListener("wheel", onCompetingWheel, { capture: true, passive: true });

  function nodeStyle(data) {
    const type = semanticType(data);
    const icon = semanticIconName(data, type);
    const nodeId = String(data?.id ?? "");
    const isDragged = Boolean(nodeId) && nodeId === activeDragNodeId;
    const isDragFlash = isDragged && nodeId === dragFlashNodeId;
    const transition = data?.__timelineTransition || "active";
    const exiting = transition === "exiting";
    const entering = transition === "entering";
    const baseColor =
      type === "event"
        ? palette.focus
        : type === "story"
          ? palette.story
          : type === "evidence"
            ? "#8a4f2b"
            : type === "place"
              ? "#3e6d5b"
              : type === "person"
                ? "#4b5f86"
                : type === "organization"
                  ? "#6b526f"
                  : palette.ink;
    const color = exiting ? palette.muted : baseColor;
    const size = staticPositions ? 14 : type === "event" ? 12 : type === "story" ? 13 : 10;
    const transitionSize = exiting ? Math.max(6, size * 0.72) : entering ? size * 0.88 : size;
    const baseZIndex = type === "event" ? 4 : type === "story" ? 3 : 2;
    return {
      // The acquisition flash is a discrete state change, not a positional
      // transition; the elevated z-order lasts only while the node is dragged.
      size: isDragFlash ? transitionSize * 1.16 : transitionSize,
      mass: type === "event" ? 3.4 : type === "story" ? 3 : 1.8,
      shape: nodeShape(type),
      imageUrl: semanticIconUrl(icon),
      imageUrlSelected: semanticIconUrl(icon),
      color,
      // Interaction must preserve the node's semantic/category colour.
      colorHover: color,
      colorSelected: isDragFlash ? palette.paper : color,
      borderColor: palette.paper,
      borderColorHover: palette.paper,
      borderColorSelected: isDragFlash ? color : palette.paper,
      borderWidth: exiting ? 1 : 2,
      borderWidthSelected: isDragFlash ? 6 : 4,
      label: data?.label || String(data?.id || ""),
      fontSize: staticPositions ? 15 : exiting ? 10 : 12,
      fontColor: exiting ? palette.muted : palette.ink,
      fontBackgroundColor: palette.paper,
      zIndex: baseZIndex + (isDragged ? DRAG_Z_INDEX_OFFSET : 0),
    };
  }

  function edgeSemantic(data) {
    const label = String(data?.label || "").toLowerCase();
    if (/call|message|email|contact|communicat/.test(label))
      return { glyph: "☎", color: "#496f8c" };
    if (/transfer|own|pay|send|receive|deliver/.test(label))
      return { glyph: "⇢", color: "#8a5b2d" };
    if (/authoriz|approv|decid|permit/.test(label)) return { glyph: "✓", color: palette.story };
    if (/investigat|review|audit|inspect|verify/.test(label))
      return { glyph: "⌕", color: "#596b86" };
    if (/occur|locat|visit|travel|arriv/.test(label)) return { glyph: "⌖", color: "#3e6d5b" };
    if (/interview|witness|particip|meet|corroborat/.test(label))
      return { glyph: "↔", color: "#6b526f" };
    return { glyph: "→", color: palette.focus };
  }

  function edgeStyle(data) {
    const state = data?.temporalState || "timeless";
    const transition = data?.__timelineTransition || "active";
    const releasing = transition === "releasing";
    const entering = transition === "entering";
    const inactive = state === "inactive";
    const changed = state === "changed";
    const timeless = state === "timeless";
    const semantic = edgeSemantic(data);
    if (staticPositions) {
      // A chart is read as a hierarchy: solid, clearly visible lines with arrows from the higher level down.
      return {
        color: palette.ink,
        colorHover: palette.focus,
        colorSelected: palette.focus,
        width: 1.8,
        widthHover: 2.6,
        widthSelected: 2.6,
        arrowSize: 2,
        label: "",
        fontSize: 11,
        fontColor: palette.ink,
        fontBackgroundColor: palette.paper,
        lineStyle: { type: EdgeLineStyleType.SOLID },
      };
    }
    const color = releasing
      ? palette.muted
      : inactive || timeless
        ? palette.muted
        : changed
          ? palette.story
          : semantic.color;
    return {
      color,
      // Hover/selection reveals the relationship's semantic colour; temporal
      // inactivity is represented only by the ordinary muted presentation.
      colorHover: semantic.color,
      colorSelected: semantic.color,
      width: releasing
        ? 0.42
        : entering
          ? 1.45
          : inactive
            ? 0.35
            : timeless
              ? 0.6
              : changed
                ? 1.5
                : 0.9,
      widthHover: 1.8,
      widthSelected: 2.2,
      arrowSize: releasing ? 0.65 : entering ? 1.45 : inactive ? 0.8 : 1.25,
      // Generation rows carry their meaning in the layout; edge text would only crowd the rows.
      label: inactive || staticPositions ? "" : `${semantic.glyph} ${data?.label || ""}`.trim(),
      fontSize: 11,
      fontColor: color,
      fontBackgroundColor: palette.paper,
      lineStyle:
        releasing || inactive
          ? { type: EdgeLineStyleType.DASHED }
          : { type: EdgeLineStyleType.SOLID },
    };
  }

  orb.data.setDefaultStyle({
    getNodeStyle(node) {
      return nodeStyle(node.getData());
    },
    getEdgeStyle(edge) {
      return edgeStyle(edge.getData());
    },
  });

  const onNodeClick = ({ node }) => {
    selectGraphObject(node);
    handlers.onNodeClick?.(node.getData());
  };
  const onEdgeClick = ({ edge }) => {
    selectGraphObject(edge);
    handlers.onEdgeClick?.(edge.getData());
  };
  const onNodeDragStart = (payload) => {
    // Capture-phase pointerdown already requested drag heat before Orb enters
    // native drag state. Do not independently restart the simulator here.
    beginDragFeedback(payload?.node);
    clearInteractionSettleTimer();
  };
  const onNodeDrag = () => {
    clearInteractionSettleTimer();
  };
  const onNodeDragEnd = (payload) => {
    endDragFeedback();
    releaseSimulation("drag");
    keepForceActiveAfterInteraction();
    if (isTouchInput(payload.event) && touchHold?.activated) finishTouchGesture();
  };
  const onSimulationStart = () =>
    handlers.onSimulationState?.({ running: true, mode: currentMode });
  const onSimulationEnd = ({ durationMs }) => {
    handlers.onSimulationState?.({ running: false, mode: currentMode, durationMs });
    const simulationState = simulationCoordinator.getState();
    if (simulationState.reason === "topology" && topologyTimers.size === 0) {
      releaseSimulation("topology");
    } else if (
      simulationState.reason === "post-drop" ||
      simulationState.reason === "geometry-refresh"
    ) {
      releaseSimulation(simulationState.reason);
    }
    if (firstRender) {
      firstRender = false;
      requestAutoFit();
    }
    if (packDisconnectedComponents()) requestAutoFit();
    applyPendingAutoFit();
  };

  orb.events.on(OrbEventType.NODE_CLICK, onNodeClick);
  orb.events.on(OrbEventType.EDGE_CLICK, onEdgeClick);
  orb.events.on(OrbEventType.NODE_DRAG_START, onNodeDragStart);
  orb.events.on(OrbEventType.NODE_DRAG, onNodeDrag);
  orb.events.on(OrbEventType.NODE_DRAG_END, onNodeDragEnd);
  orb.events.on(OrbEventType.SIMULATION_START, onSimulationStart);
  orb.events.on(OrbEventType.SIMULATION_END, onSimulationEnd);

  function setPerformanceMode(nodeCount) {
    forceNodeCount = nodeCount;
    const forceDense = nodeCount >= FORCE_DENSE_NODE_THRESHOLD;
    const labelsEnabled = nodeCount < GRAPH_LABEL_NODE_THRESHOLD;
    const wantsWebGL = nodeCount >= LARGE_GRAPH_NODE_THRESHOLD && supportsWebGL2();
    const wantsGPU = nodeCount >= GPU_LAYOUT_NODE_THRESHOLD && wantsWebGL;
    const rendererType = wantsWebGL ? "webgl" : "canvas";
    const sizeClass = `${rendererType}:${wantsGPU ? "gpu" : "worker"}:${forceDense ? "force-dense" : "force-normal"}:${labelsEnabled ? "labels" : "no-labels"}`;
    if (sizeClass === lastSizeClass) return;
    lastSizeClass = sizeClass;
    currentMode = wantsGPU ? "gpu-main-force" : "worker-cpu";
    if (rendererType !== lastRendererType) {
      lastRendererType = rendererType;
      orb.setRenderer(rendererType);
      // Renderer switches recreate the canvas and re-register Orb's D3 handlers.
      removeOrbTouchDragListeners();
      removeOrbNativeCameraDragListeners();
    }
    orb.setSettings({
      render: {
        labelsIsEnabled: labelsEnabled,
        labelsOnEventIsEnabled: true,
        shadowIsEnabled: false,
        minZoom: GRAPH_MIN_ZOOM,
        maxZoom: GRAPH_MAX_ZOOM,
      },
      layout: {
        type: "force",
        options: {
          ...forceLayoutOptions(nodeCount, 0),
          useGPU: wantsGPU,
        },
      },
    });
  }

  function clearTopologyTimers() {
    for (const timer of topologyTimers) globalThis.clearTimeout(timer);
    topologyTimers.clear();
  }

  function scheduleTopologyStep(callback, delay) {
    const timer = globalThis.setTimeout(() => {
      topologyTimers.delete(timer);
      callback();
    }, delay);
    topologyTimers.add(timer);
  }

  function prefersReducedMotion() {
    return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
  }

  function transitionRecord(record, state) {
    return { ...record, __timelineTransition: state };
  }

  function currentNodeRecords() {
    return orb.data.getNodes().map((node) => node.getData());
  }

  function currentEdgeRecords() {
    return orb.data.getEdges().map((edge) => edge.getData());
  }

  function packDisconnectedComponents() {
    const nodeRecords = currentNodeRecords();
    const edgeRecords = currentEdgeRecords();
    const signature = graphComponentTopologySignature(nodeRecords, edgeRecords);
    if (signature === lastPackedTopologySignature) return false;
    lastPackedTopologySignature = signature;

    const components = connectedGraphComponents(nodeRecords, edgeRecords);
    if (components.length <= 1) return false;

    const nodeObjects = new Map(
      orb.data
        .getNodes()
        .map((node) => [String(node.getData()?.id ?? ""), node])
        .filter(([id]) => id),
    );
    const componentRects = [];

    for (const component of components) {
      let minX = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;

      for (const id of component) {
        const node = nodeObjects.get(String(id));
        const position = node?.getPosition?.() || node?.getCenter?.();
        if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) continue;
        const radius = Math.max(18, Number(node?.getBorderedRadius?.()) || 0);
        minX = Math.min(minX, position.x - radius);
        maxX = Math.max(maxX, position.x + radius);
        minY = Math.min(minY, position.y - radius);
        maxY = Math.max(maxY, position.y + radius);
      }

      if (![minX, maxX, minY, maxY].every(Number.isFinite)) continue;
      componentRects.push({
        key: component[0],
        nodeIds: component,
        minX,
        maxX,
        minY,
        maxY,
      });
    }

    if (componentRects.length <= 1) return false;

    const width = Math.max(1, Number(container.clientWidth) || 1);
    const height = Math.max(1, Number(container.clientHeight) || 1);
    const aspectRatio = Math.max(0.35, Math.min(3, width / height));
    const plan = packComponentRects(componentRects, {
      aspectRatio,
      gap: COMPONENT_PACKING_GAP,
    });
    const offsets = new Map(plan.placements.map((placement) => [placement.key, placement]));
    let moved = false;

    for (const component of componentRects) {
      const offset = offsets.get(component.key);
      if (!offset || !Number.isFinite(offset.dx) || !Number.isFinite(offset.dy)) continue;
      if (Math.abs(offset.dx) < 1 && Math.abs(offset.dy) < 1) continue;

      for (const id of component.nodeIds) {
        const node = nodeObjects.get(String(id));
        const position = node?.getPosition?.() || node?.getCenter?.();
        if (!node || !position || !Number.isFinite(position.x) || !Number.isFinite(position.y))
          continue;
        node.setPosition({
          x: position.x + offset.dx,
          y: position.y + offset.dy,
        });
      }
      moved = true;
    }

    if (moved) orb.render();
    return moved;
  }

  function markNodeTransition(id, state) {
    const node = orb.data.getNodeById(id);
    if (!node) return;
    const next = transitionRecord(node.getData(), state);
    node.setData(next, { isNotifySkipped: true });
    node.setStyle(nodeStyle(next), { isNotifySkipped: true });
  }

  function markEdgeTransition(id, state) {
    const edge = orb.data.getEdgeById(id);
    if (!edge) return;
    const next = transitionRecord(edge.getData(), state);
    edge.setData(next, { isNotifySkipped: true });
    edge.setStyle(edgeStyle(next), { isNotifySkipped: true });
  }

  function deterministicAngle(id) {
    const text = String(id);
    let hash = 0;
    for (let index = 0; index < text.length; index += 1) {
      hash = ((hash << 5) - hash + text.charCodeAt(index)) | 0;
    }
    return ((Math.abs(hash) % 360) * Math.PI) / 180;
  }

  function positionIncomingNodes(incomingNodes, desiredEdges) {
    const incomingIds = new Set(incomingNodes.map((node) => String(node.id)));
    for (const record of incomingNodes) {
      const node = orb.data.getNodeById(record.id);
      if (!node) continue;
      const adjacent = desiredEdges
        .filter(
          (edge) =>
            String(edge.start) === String(record.id) || String(edge.end) === String(record.id),
        )
        .map((edge) => (String(edge.start) === String(record.id) ? edge.end : edge.start));
      const anchorId = adjacent.find((id) => !incomingIds.has(String(id))) ?? adjacent[0];
      if (anchorId === null || anchorId === undefined) continue;
      const anchor = orb.data.getNodeById(anchorId);
      const position = anchor?.getPosition?.();
      if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) continue;
      const angle = deterministicAngle(record.id);
      node.setPosition({
        x: position.x + Math.cos(angle) * TOPOLOGY_ENTRY_OFFSET,
        y: position.y + Math.sin(angle) * TOPOLOGY_ENTRY_OFFSET,
      });
    }
  }

  function finalizeTopology(data) {
    const nodes = Array.isArray(data?.nodes) ? data.nodes : [];
    const edges = Array.isArray(data?.edges) ? data.edges : [];
    const desiredNodeIds = new Set(nodes.map((node) => String(node.id)));
    const desiredEdgeIds = new Set(edges.map((edge) => String(edge.id)));
    const removeEdgeIds = currentEdgeRecords()
      .filter((edge) => !desiredEdgeIds.has(String(edge.id)))
      .map((edge) => edge.id);
    const removeNodeIds = currentNodeRecords()
      .filter((node) => !desiredNodeIds.has(String(node.id)))
      .map((node) => node.id);
    if (removeEdgeIds.length || removeNodeIds.length) {
      orb.data.remove({ edgeIds: removeEdgeIds, nodeIds: removeNodeIds });
    }
    orb.data.merge({
      nodes: nodes.map((node) => transitionRecord(node, "active")),
      edges: edges.map((edge) => transitionRecord(edge, "active")),
    });
    setPerformanceMode(nodes.length);
    orb.render();
  }

  function seedInitialNodePositions() {
    const nodes = orb.data.getNodes();
    const count = Math.max(1, nodes.length);
    const radius = Math.max(36, Math.min(180, 28 * Math.sqrt(count)));
    nodes.forEach((node, index) => {
      const position = node.getPosition?.();
      if (position && Number.isFinite(position.x) && Number.isFinite(position.y)) return;
      const angle =
        deterministicAngle(node.getData?.()?.id ?? index) + (index / count) * Math.PI * 2;
      node.setPosition?.({
        x: Math.cos(angle) * radius,
        y: Math.sin(angle) * radius,
      });
    });
  }

  function sameIds(current, next) {
    const wanted = Array.isArray(next) ? next : [];
    if (current.length !== wanted.length) return false;
    const ids = new Set(current.map((record) => String(record.id)));
    return wanted.every((record) => ids.has(String(record.id)));
  }

  function readStaticPositions(data) {
    const entries = data?.positions ? Object.entries(data.positions) : [];
    return entries.length ? new Map(entries) : null;
  }

  // Fit a chart so labels stay inside the canvas, and open wide charts at a readable size on
  // their top row (the earliest ancestor or the top authority) instead of shrinking them to specks.
  const READABLE_CHART_ZOOM = 0.6;
  function fitStaticChart() {
    if (!staticPositions || staticPositions.size === 0) return;
    const settings = orb?._renderer?._settings;
    const points = [...staticPositions.values()].filter(
      (point) => Number.isFinite(point.x) && Number.isFinite(point.y),
    );
    if (!points.length) return;
    const xs = points.map((point) => point.x);
    const width = Math.max(1, Math.max(...xs) - Math.min(...xs));
    // A label reaches about 95 layout units past its node on each side.
    if (settings) settings.fitZoomMargin = Math.max(0.14, 190 / width);
    orb.recenter();
  }
  function openWideChartReadably() {
    const renderer = orb?._renderer;
    const canvas = orb?.canvas;
    const transform = canvas?.__zoom;
    if (
      !renderer ||
      !canvas ||
      !transform ||
      !(transform.k < READABLE_CHART_ZOOM) ||
      !staticPositions?.size
    )
      return;
    const points = [...staticPositions.values()].filter(
      (point) => Number.isFinite(point.x) && Number.isFinite(point.y),
    );
    const topY = Math.min(...points.map((point) => point.y));
    const top = points.filter((point) => point.y === topY);
    const rootX = top.reduce((sum, point) => sum + point.x, 0) / top.length;
    const k = READABLE_CHART_ZOOM;
    // The root sits at the top centre; the drawing continues below and to the sides by panning.
    // Orb draws a simulation point at transform.apply([x + width / 2, y + height / 2]); put the
    // root at the top centre of the canvas at the readable zoom.
    const width = renderer._width ?? canvas.clientWidth;
    const height = renderer._height ?? canvas.clientHeight;
    const next = new transform.constructor(
      k,
      width / 2 - k * (rootX + width / 2),
      96 - k * (topY + height / 2),
    );
    canvas.__zoom = next;
    renderer.transform = next;
    markCameraOwnedByUser();
    orb.render();
  }

  function applyStaticLayout() {
    if (!staticPositions) return;
    clearInteractionSettleTimer();
    const simulator = forceSimulator();
    if (simulator && typeof simulator.stopSimulation === "function") simulator.stopSimulation();
    for (const node of orb.data.getNodes()) {
      const point = staticPositions.get(String(node.getData?.()?.id ?? node.id));
      if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
        node.setPosition({ x: point.x, y: point.y });
      }
    }
    requestAutoFit();
    orb.render(() => {
      if (destroyed) return;
      applyPendingAutoFit();
      // The renderer has the new positions by the next frame; fit once more so the whole chart shows.
      globalThis.requestAnimationFrame?.(() => {
        if (!destroyed && staticPositions && !userOwnsCamera) {
          fitStaticChart();
          // The fit animates for zoomFitTransitionMs; adjust once it has settled.
          globalThis.setTimeout?.(() => {
            if (!destroyed && staticPositions && !userOwnsCamera) openWideChartReadably();
          }, 700);
        }
      });
    });
    handlers.onSimulationState?.({ running: false, mode: currentMode, durationMs: 0 });
  }

  function setData(data) {
    clearTopologyTimers();
    cancelCameraInertia();
    cameraGesture = null;
    finishTouchGesture();
    releaseCameraToAutoFit();
    lastPackedTopologySignature = "";
    selectedGraphObject = null;
    const nodes = Array.isArray(data?.nodes) ? data.nodes : [];
    const edges = Array.isArray(data?.edges) ? data.edges : [];
    const wasStatic = staticPositions !== null;
    staticPositions = readStaticPositions(data);
    // Entering or leaving generation rows changes the force settings, which are otherwise cached by size.
    if (wasStatic !== (staticPositions !== null)) lastSizeClass = "";
    setPerformanceMode(nodes.length);
    firstRender = true;
    orb.data.setup({
      nodes: nodes.map((node) => transitionRecord(node, "active")),
      edges: edges.map((edge) => transitionRecord(edge, "active")),
    });
    seedInitialNodePositions();
    hasGraphData = true;
    if (staticPositions) {
      applyStaticLayout();
      return;
    }
    // Render the new data first. Orb may replace its renderer/simulator while
    // materializing a new topology, so never mark a request applied against
    // the pre-render simulator. If the post-render simulator is still
    // detached, the coordinator keeps this request pending for a later retry.
    orb.render(() => {
      simulationCoordinator.retry();
    });
    requestSimulation("topology", 0);
    handlers.onSimulationState?.({ running: true, mode: currentMode });
  }

  function transitionData(data) {
    if (!hasGraphData) {
      setData(data);
      return;
    }

    clearTopologyTimers();
    const nextStatic = readStaticPositions(data);
    if (nextStatic) {
      // Generation rows move nodes to fixed places, so there is no force transition to animate.
      const sameNodes = sameIds(currentNodeRecords(), data.nodes);
      const sameEdges = sameIds(currentEdgeRecords(), data.edges);
      if (staticPositions && sameNodes && sameEdges) {
        staticPositions = nextStatic;
        applyStaticLayout();
      } else {
        setData(data);
      }
      return;
    }
    if (staticPositions) {
      staticPositions = null;
      setData(data);
      return;
    }
    const nodes = Array.isArray(data?.nodes) ? data.nodes : [];
    const edges = Array.isArray(data?.edges) ? data.edges : [];
    const currentNodes = currentNodeRecords();
    const currentEdges = currentEdgeRecords();
    const currentNodeIds = new Set(currentNodes.map((node) => String(node.id)));
    const currentEdgeById = new Map(currentEdges.map((edge) => [String(edge.id), edge]));
    const desiredNodeIds = new Set(nodes.map((node) => String(node.id)));
    const desiredEdgeIds = new Set(edges.map((edge) => String(edge.id)));

    const outgoingNodes = currentNodes.filter((node) => !desiredNodeIds.has(String(node.id)));
    const outgoingEdges = currentEdges.filter((edge) => !desiredEdgeIds.has(String(edge.id)));
    const incomingNodes = nodes.filter((node) => !currentNodeIds.has(String(node.id)));
    const rewiredEdges = edges.filter((edge) => {
      const current = currentEdgeById.get(String(edge.id));
      return (
        current &&
        (String(current.start) !== String(edge.start) || String(current.end) !== String(edge.end))
      );
    });
    const rewiredIds = new Set(rewiredEdges.map((edge) => String(edge.id)));
    const enteringEdges = edges.filter((edge) => !currentEdgeById.has(String(edge.id)));
    const stableEdges = edges.filter(
      (edge) => currentEdgeById.has(String(edge.id)) && !rewiredIds.has(String(edge.id)),
    );
    const topologyChanged = Boolean(
      outgoingNodes.length ||
        outgoingEdges.length ||
        incomingNodes.length ||
        enteringEdges.length ||
        rewiredEdges.length,
    );
    if (topologyChanged) requestAutoFit();
    if (!topologyChanged) {
      orb.data.merge({
        nodes: nodes.map((node) => transitionRecord(node, "active")),
        edges: edges.map((edge) => transitionRecord(edge, "active")),
      });
      setPerformanceMode(nodes.length);
      orb.render();
      return;
    }

    if (prefersReducedMotion()) {
      const breakIds = [
        ...outgoingEdges.map((edge) => edge.id),
        ...rewiredEdges.map((edge) => currentEdgeById.get(String(edge.id))?.id),
      ].filter((id) => id !== null && id !== undefined);
      if (breakIds.length || outgoingNodes.length) {
        orb.data.remove({
          edgeIds: [...new Set(breakIds)],
          nodeIds: outgoingNodes.map((node) => node.id),
        });
      }
      orb.data.merge({
        nodes: nodes.map((node) => transitionRecord(node, "active")),
        edges: edges.map((edge) => transitionRecord(edge, "active")),
      });
      setPerformanceMode(nodes.length);
      orb.render();
      requestSimulation("topology", TOPOLOGY_ALPHA_TARGET, { reheat: false });
      return;
    }

    setPerformanceMode(Math.max(currentNodes.length, nodes.length));
    orb.data.merge({
      nodes: nodes.map((node) =>
        transitionRecord(node, currentNodeIds.has(String(node.id)) ? "active" : "entering"),
      ),
    });
    positionIncomingNodes(incomingNodes, edges);
    orb.data.merge({
      edges: [
        ...stableEdges.map((edge) => transitionRecord(edge, "active")),
        ...enteringEdges.map((edge) => transitionRecord(edge, "entering")),
      ],
    });

    for (const node of outgoingNodes) markNodeTransition(node.id, "exiting");
    for (const edge of outgoingEdges) markEdgeTransition(edge.id, "releasing");
    for (const edge of rewiredEdges)
      markEdgeTransition(currentEdgeById.get(String(edge.id))?.id, "releasing");

    orb.render();
    setInteractionHeat(TOPOLOGY_ALPHA_TARGET);

    scheduleTopologyStep(() => {
      const breakIds = [
        ...outgoingEdges.map((edge) => edge.id),
        ...rewiredEdges.map((edge) => currentEdgeById.get(String(edge.id))?.id),
      ].filter((id) => id !== null && id !== undefined);
      if (breakIds.length) orb.data.remove({ edgeIds: [...new Set(breakIds)] });
      if (rewiredEdges.length) {
        orb.data.merge({
          edges: rewiredEdges.map((edge) => transitionRecord(edge, "entering")),
        });
      }
      orb.render();
      setInteractionHeat(TOPOLOGY_ALPHA_TARGET);
    }, TOPOLOGY_EDGE_RELEASE_MS);

    scheduleTopologyStep(() => {
      if (outgoingNodes.length) {
        orb.data.remove({ nodeIds: outgoingNodes.map((node) => node.id) });
      }
      finalizeTopology(data);
      keepForceActiveAfterInteraction();
      if (!simulationCoordinator.getState().suspendedReasons.length) {
        releaseSimulation("topology");
      }
    }, TOPOLOGY_SETTLE_MS);
  }

  function updateTemporalEdges(edges) {
    for (const next of Array.isArray(edges) ? edges : []) {
      const edge = orb.data.getEdgeById(next.id);
      if (!edge) continue;
      edge.setData(next, { isNotifySkipped: true });
      edge.setStyle(edgeStyle(next), { isNotifySkipped: true });
    }
    orb.render();
  }

  return Object.freeze({
    setData,
    transitionData,
    updateTemporalEdges,
    select(kind, id) {
      const object = kind === "edge" ? orb.data.getEdgeById(id) : orb.data.getNodeById(id);
      if (!object) return false;
      selectGraphObject(object);
      return true;
    },
    clearSelection() {
      selectGraphObject(null);
    },
    recenter() {
      cancelCameraInertia();
      cameraGesture = null;
      releaseCameraToAutoFit();
      orb.recenter();
    },
    refreshLayout() {
      if (!hasGraphData) return;
      orb.render(() => {
        if (!userOwnsCamera) orb.recenter();
      });
    },
    zoomIn() {
      cancelCameraInertia();
      markCameraOwnedByUser();
      orb.zoomIn();
    },
    zoomOut() {
      cancelCameraInertia();
      markCameraOwnedByUser();
      orb.zoomOut();
    },
    getNodePosition(id) {
      const position = orb.data.getNodeById(id)?.getPosition?.();
      if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return null;
      return { x: position.x, y: position.y };
    },
    getNodeCanvasPosition(id) {
      const position = orb.data.getNodeById(id)?.getPosition?.();
      if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return null;
      const canvasPoint = orb.getCanvasPosition(position);
      if (!canvasPoint || !Number.isFinite(canvasPoint.x) || !Number.isFinite(canvasPoint.y)) {
        return null;
      }
      return { x: canvasPoint.x, y: canvasPoint.y };
    },
    getMode() {
      return currentMode;
    },
    getSimulationState() {
      return simulationCoordinator.getState();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearDragFlashTimer();
      cancelCameraInertia();
      cancelScheduledGraphRender();
      cancelScheduledTouchDrag();
      cameraGesture = null;
      finishTouchGesture();
      clearInteractionSettleTimer();
      clearCompetingGestureResumeTimer();
      simulationCoordinator.clear();
      competingPointerIds.clear();
      clearTopologyTimers();
      container.removeEventListener("click", onClickCapture, true);
      container.removeEventListener("wheel", onWheelCapture, true);
      container.removeEventListener("keydown", onGraphKeyDown);
      container.removeEventListener("pointerdown", onPointerDown, true);
      container.removeEventListener("pointermove", onPointerMove, true);
      container.removeEventListener("pointerup", onPointerUp, true);
      container.removeEventListener("pointercancel", onPointerUp, true);
      container.removeEventListener("lostpointercapture", onLostPointerCapture, true);
      container.removeEventListener("touchmove", onTouchMoveCapture, true);
      container.removeEventListener("touchend", onTouchEnd);
      container.removeEventListener("touchcancel", onTouchEnd);
      globalThis.removeEventListener?.("blur", onWindowBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.removeEventListener("pointerdown", onCompetingPointerDown, true);
      document.removeEventListener("pointerup", onCompetingPointerEnd, true);
      document.removeEventListener("pointercancel", onCompetingPointerEnd, true);
      document.removeEventListener("wheel", onCompetingWheel, true);
      orb.events.off(OrbEventType.NODE_CLICK, onNodeClick);
      orb.events.off(OrbEventType.EDGE_CLICK, onEdgeClick);
      orb.events.off(OrbEventType.NODE_DRAG_START, onNodeDragStart);
      orb.events.off(OrbEventType.NODE_DRAG, onNodeDrag);
      orb.events.off(OrbEventType.NODE_DRAG_END, onNodeDragEnd);
      orb.events.off(OrbEventType.SIMULATION_START, onSimulationStart);
      orb.events.off(OrbEventType.SIMULATION_END, onSimulationEnd);
      orb.destroy();
    },
  });
}

export const TimelineOrbGraph = Object.freeze({
  create,
  version: "1.1.0",
});
