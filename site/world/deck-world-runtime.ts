import type { DeckRuntimeInstance, DeckWorldRuntime } from "./deck-world-surface.ts";

export interface DeckWorldBindings {
  readonly deck: (props: Readonly<Record<string, unknown>>) => DeckRuntimeInstance;
  readonly globeView: (props: Readonly<Record<string, unknown>>) => unknown;
  readonly globeControllerType?: () => unknown;
  readonly flyToInterpolator?: () => unknown;
  readonly mapControllerType?: () => unknown;
  readonly orthographicView?: (props: Readonly<Record<string, unknown>>) => unknown;
  readonly mapView?: (props: Readonly<Record<string, unknown>>) => unknown;
  readonly scatterplotLayer: (props: Readonly<Record<string, unknown>>) => unknown;
  readonly pathLayer: (props: Readonly<Record<string, unknown>>) => unknown;
  readonly pathDashExtension?: () => unknown;
  readonly textLayer?: (props: Readonly<Record<string, unknown>>) => unknown;
  readonly iconLayer?: (props: Readonly<Record<string, unknown>>) => unknown;
  readonly solidPolygonLayer?: (props: Readonly<Record<string, unknown>>) => unknown;
  readonly collisionFilterExtension?: () => unknown;
}

export function createDeckWorldRuntime(bindings: DeckWorldBindings): DeckWorldRuntime {
  return Object.freeze({
    createDeck(props) {
      return bindings.deck(props);
    },
    createGlobeView(props) {
      return bindings.globeView(props);
    },
    ...(bindings.globeControllerType
      ? {
          createGlobeControllerType() {
            return bindings.globeControllerType?.() ?? null;
          },
        }
      : {}),
    ...(bindings.flyToInterpolator
      ? {
          createFlyToInterpolator() {
            return bindings.flyToInterpolator?.() ?? null;
          },
        }
      : {}),
    ...(bindings.mapControllerType
      ? {
          createMapControllerType() {
            return bindings.mapControllerType?.() ?? null;
          },
        }
      : {}),
    ...(bindings.mapView
      ? {
          createMapView(props: Readonly<Record<string, unknown>>) {
            return bindings.mapView?.(props) ?? null;
          },
        }
      : {}),
    ...(bindings.orthographicView
      ? {
          createOrthographicView(props: Readonly<Record<string, unknown>>) {
            return bindings.orthographicView?.(props) ?? null;
          },
        }
      : {}),
    createScatterplotLayer(props) {
      return bindings.scatterplotLayer(props);
    },
    createPathLayer(props) {
      return bindings.pathLayer(props);
    },
    ...(bindings.pathDashExtension ? { createPathDashExtension: bindings.pathDashExtension } : {}),
    ...(bindings.solidPolygonLayer
      ? {
          createSolidPolygonLayer(props: Readonly<Record<string, unknown>>) {
            return bindings.solidPolygonLayer?.(props) ?? null;
          },
        }
      : {}),
    ...(bindings.iconLayer
      ? {
          createIconLayer(props: Readonly<Record<string, unknown>>) {
            return bindings.iconLayer?.(props) ?? null;
          },
        }
      : {}),
    ...(bindings.textLayer
      ? {
          createTextLayer(props: Readonly<Record<string, unknown>>) {
            return bindings.textLayer?.(props) ?? null;
          },
        }
      : {}),
    ...(bindings.collisionFilterExtension
      ? {
          createCollisionFilterExtension() {
            return bindings.collisionFilterExtension?.() ?? null;
          },
        }
      : {}),
  });
}
