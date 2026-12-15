/** Where the guided-overview sheet sits so it never covers what the reader is looking at. */

import { type LayoutRect, planWorkspacePlacement } from "./workspace-layout.ts";

export interface GuideSheetPlacementInput {
  readonly viewport: LayoutRect;
  readonly sheetHeight: number;
  readonly dockHeight: number;
  /** Rectangles the sheet must not cover, such as the focused event card. */
  readonly protectedRects: readonly LayoutRect[];
}

/** Bottom sheet by default; top when the bottom would cover something protected. */
export function guideSheetPlacement(input: GuideSheetPlacementInput): "bottom" | "top" {
  const { viewport, sheetHeight, dockHeight } = input;
  const margin = 8;
  const snapshot = planWorkspacePlacement({
    viewport,
    protectedRegions: input.protectedRects.map((rect, index) => ({
      id: `protected-${index}`,
      rect,
    })),
    candidates: [
      {
        id: "bottom",
        rect: {
          x: viewport.x + margin,
          y: viewport.y + viewport.height - dockHeight - sheetHeight - margin,
          width: viewport.width - 2 * margin,
          height: sheetHeight,
        },
      },
      {
        id: "top",
        rect: {
          x: viewport.x + margin,
          y: viewport.y + margin,
          width: viewport.width - 2 * margin,
          height: sheetHeight,
        },
      },
    ],
  });
  const bottom = snapshot.candidates.find((c) => c.id === "bottom");
  if (bottom && bottom.violations.length === 0) return "bottom";
  const top = snapshot.candidates.find((c) => c.id === "top");
  return top && top.violations.length === 0 ? "top" : "bottom";
}
