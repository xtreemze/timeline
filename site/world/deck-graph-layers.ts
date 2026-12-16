import type { DeckWorldRuntime } from "./deck-world-surface.ts";

/** Common deck topology presentation. Callers supply coordinate-space-specific data and accessors. */
export function deckGraphPath(runtime: DeckWorldRuntime, props: Readonly<Record<string, unknown>>) {
  return runtime.createPathLayer({
    pickable: true,
    widthUnits: "pixels",
    parameters: { cullMode: "none" },
    ...props,
  });
}

export function deckGraphDirection(
  runtime: DeckWorldRuntime,
  props: Readonly<Record<string, unknown>>,
) {
  return deckGraphPath(runtime, {
    widthMinPixels: 0,
    jointRounded: true,
    capRounded: true,
    ...props,
  });
}

export function deckGraphMarker(
  runtime: DeckWorldRuntime,
  props: Readonly<Record<string, unknown>>,
) {
  return runtime.createIconLayer?.({
    pickable: true,
    billboard: true,
    sizeUnits: "pixels",
    parameters: { cullMode: "none", depthCompare: "always" },
    ...props,
  });
}

export function deckGraphLabel(
  runtime: DeckWorldRuntime,
  props: Readonly<Record<string, unknown>>,
) {
  return runtime.createTextLayer?.({
    pickable: false,
    billboard: true,
    characterSet: "auto",
    sizeUnits: "pixels",
    fontWeight: 700,
    fontSettings: { sdf: true, fontSize: 64, buffer: 8, radius: 16 },
    outlineWidth: 3,
    parameters: { cullMode: "none", depthCompare: "always" },
    ...props,
  });
}

/** Shared opacity, not part of canonical state. */
export function deckGraphEdgeAlpha(selected: boolean, emphasized: boolean): number {
  return selected ? 255 : emphasized ? 106 : 72;
}

export function deckGraphMarkerAlpha(selected: boolean, emphasized: boolean): number {
  return selected ? 255 : emphasized ? 238 : 230;
}
