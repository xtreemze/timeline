import type { ApplicationSelection } from "../../src/application/selection.ts";
import type { WorldCameraState, WorldFocusFraming } from "../../src/layout/world-surface.ts";
import type {
  StoryPlaybackCamera,
  StoryPlaybackTrail,
} from "../../src/projection/story-playback-map.ts";
import type { StoryRoute } from "../../src/projection/story-routes.ts";

export interface CompatibleSpatialView {
  setModel(model: unknown): void;
  setStoryRoutes?(routes: readonly StoryRoute[]): void;
  fitStoryRoutes?(): void;
  setStoryPlaybackPosition?(
    position: StoryPlaybackCamera | null,
    trail?: StoryPlaybackTrail | null,
  ): void;
  setWindow(viewport: unknown): void;
  previewWindow?(viewport: unknown): void;
  setFocus(id: string | number | null, framing?: WorldFocusFraming): void;
  setPicked?(ids: readonly string[]): void;
  setSelection?(selection: ApplicationSelection | null): void;
  setEmphasis?(selection: ApplicationSelection | null): void;
  setPresentationMode?(active: boolean): void;
  hasContext?(): boolean;
  fitToContent?(): void;
  fitContext?(): boolean;
  zoomContext?(): boolean;
  focusEntity?(id: string): void;
  refreshLayout?(): void;
  getCamera?(): WorldCameraState;
  restoreCamera?(camera: Pick<WorldCameraState, "longitude" | "latitude" | "zoom">): void;
  destroy?(): void;
}

export interface CompatibleSpatialViewFactory {
  create(root: HTMLElement | null): CompatibleSpatialView | null;
}

function compatibleFactory(value: unknown): CompatibleSpatialViewFactory | null {
  if (!value || typeof value !== "object") return null;
  const create = Reflect.get(value, "create");
  return typeof create === "function" ? (value as CompatibleSpatialViewFactory) : null;
}

export function selectPrimarySpatialViewFactory(
  worldFactory: unknown,
): CompatibleSpatialViewFactory {
  const world = compatibleFactory(worldFactory);
  if (world) return world;

  throw new Error("A deck.gl WorldView factory must be available before app startup.");
}
