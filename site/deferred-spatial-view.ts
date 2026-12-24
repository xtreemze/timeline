import type { ApplicationSelection } from "../src/application/selection.ts";
import type { WorldCameraState, WorldFocusFraming } from "../src/layout/world-surface.ts";
import type {
  StoryPlaybackCamera,
  StoryPlaybackTrail,
} from "../src/projection/story-playback-map.ts";
import type { StoryRoute } from "../src/projection/story-routes.ts";

type RestoredCamera = Pick<WorldCameraState, "longitude" | "latitude" | "zoom">;

export interface DeferredSpatialView {
  setModel(model: unknown): void;
  setStoryRoutes?(routes: readonly StoryRoute[]): void;
  fitStoryRoutes?(): void;
  setStoryPlaybackPosition?(
    position: StoryPlaybackCamera | null,
    trail?: StoryPlaybackTrail | null,
  ): void;
  getCamera?(): WorldCameraState | undefined;
  restoreCamera?(camera: RestoredCamera): void;
  setWindow(viewport: unknown): void;
  previewWindow?(viewport: unknown): void;
  setFocus(id: string | number | null, framing?: WorldFocusFraming): void;
  setSelection?(selection: ApplicationSelection | null): void;
  setEmphasis?(selection: ApplicationSelection | null): void;
  setPicked?(ids: readonly string[]): void;
  setPresentationMode?(active: boolean): void;
  hasContext?(): boolean;
  fitToContent?(): void;
  fitContext?(): boolean;
  zoomContext?(): boolean;
  refreshLayout?(): void;
  destroy?(): void;
}

export interface DeferredSpatialViewFactory {
  create(root: HTMLElement | null): DeferredSpatialView | null;
}

export interface DeferredSpatialViewFactoryOptions {
  readonly fallback?: () =>
    | DeferredSpatialViewFactory
    | null
    | Promise<DeferredSpatialViewFactory | null>;
  readonly onError?: (error: unknown) => void;
}

type DeferredSpatialViewFactoryLoader = () =>
  | DeferredSpatialViewFactory
  | Promise<DeferredSpatialViewFactory>;

export function createDeferredSpatialViewFactory(
  loader: DeferredSpatialViewFactoryLoader,
  options: DeferredSpatialViewFactoryOptions = {},
): DeferredSpatialViewFactory {
  let factoryPromise: Promise<DeferredSpatialViewFactory> | null = null;

  function loadFactory(): Promise<DeferredSpatialViewFactory> {
    factoryPromise ??= Promise.resolve()
      .then(loader)
      .catch(async (error) => {
        options.onError?.(error);
        const fallback = await options.fallback?.();
        if (fallback) return fallback;
        throw error;
      });
    return factoryPromise;
  }

  return Object.freeze({
    create(root: HTMLElement | null): DeferredSpatialView | null {
      if (!root) return null;

      let delegate: DeferredSpatialView | null = null;
      let destroyed = false;
      let routes: readonly StoryRoute[] = [];
      let playbackPosition: StoryPlaybackCamera | null = null;
      let playbackTrail: StoryPlaybackTrail | null = null;
      let hasModel = false;
      let model: unknown;
      let hasWindow = false;
      let viewport: unknown;
      let hasFocus = false;
      let focus: string | number | null = null;
      let focusFraming: WorldFocusFraming | undefined;
      let selection: ApplicationSelection | null | undefined;
      let emphasis: ApplicationSelection | null | undefined;
      let pickedIds: readonly string[] | undefined;
      let hasPresentationMode = false;
      let presentationMode = false;
      let refreshPending = false;
      let fitPending = false;
      let pendingCamera: RestoredCamera | undefined;

      function attach(next: DeferredSpatialView | null): void {
        if (!next) return;
        if (destroyed) {
          next.destroy?.();
          return;
        }

        delegate = next;
        if (hasModel) delegate.setModel(model);
        if (routes.length) delegate.setStoryRoutes?.(routes);
        if (hasWindow) delegate.setWindow(viewport);
        if (hasFocus) delegate.setFocus(focus, focusFraming);
        if (selection !== undefined) delegate.setSelection?.(selection);
        if (emphasis !== undefined) delegate.setEmphasis?.(emphasis);
        if (pickedIds !== undefined) delegate.setPicked?.(pickedIds);
        if (hasPresentationMode) delegate.setPresentationMode?.(presentationMode);
        if (refreshPending) delegate.refreshLayout?.();
        if (fitPending) delegate.fitToContent?.();
        if (playbackPosition || playbackTrail)
          delegate.setStoryPlaybackPosition?.(playbackPosition, playbackTrail);
        // Initial model, focus and layout can all move the camera. Restore last.
        if (pendingCamera) delegate.restoreCamera?.(pendingCamera);
        pendingCamera = undefined;
      }

      void loadFactory()
        .then((factory) => {
          try {
            attach(factory.create(root));
          } catch (error) {
            // Loading succeeded, but constructing the renderer or replaying
            // buffered startup state failed. Report this separately so a
            // blank spatial surface never hides a projection/runtime error.
            options.onError?.(error);
          }
        })
        .catch(() => {
          // loadFactory already reports loader failures through onError; an
          // unavailable optional renderer must not create an unhandled
          // rejection during application startup.
        });

      return Object.freeze({
        setModel(next: unknown): void {
          hasModel = true;
          model = next;
          delegate?.setModel(next);
        },
        setStoryRoutes(next: readonly StoryRoute[]): void {
          routes = next;
          delegate?.setStoryRoutes?.(next);
        },
        fitStoryRoutes(): void {
          delegate?.fitStoryRoutes?.();
        },
        setStoryPlaybackPosition(
          position: StoryPlaybackCamera | null,
          trail?: StoryPlaybackTrail | null,
        ): void {
          playbackPosition = position;
          playbackTrail = trail ?? null;
          delegate?.setStoryPlaybackPosition?.(position, playbackTrail);
        },
        restoreCamera(camera: RestoredCamera): void {
          if (delegate) delegate.restoreCamera?.(camera);
          else pendingCamera = { ...camera };
        },
        getCamera(): WorldCameraState | undefined {
          return delegate?.getCamera?.();
        },
        setWindow(next: unknown): void {
          hasWindow = true;
          viewport = next;
          delegate?.setWindow(next);
        },
        previewWindow(next: unknown): void {
          delegate?.previewWindow?.(next);
        },
        setFocus(next: string | number | null, framing?: WorldFocusFraming): void {
          hasFocus = true;
          focus = next;
          focusFraming = framing;
          if (next !== null) {
            fitPending = false;
            pendingCamera = undefined;
          }
          delegate?.setFocus(next, framing);
        },
        setSelection(next: ApplicationSelection | null): void {
          selection = next;
          delegate?.setSelection?.(next);
        },
        setEmphasis(next: ApplicationSelection | null): void {
          emphasis = next;
          delegate?.setEmphasis?.(next);
        },
        setPicked(ids: readonly string[]): void {
          pickedIds = ids;
          delegate?.setPicked?.(ids);
        },
        setPresentationMode(active: boolean): void {
          hasPresentationMode = true;
          presentationMode = active;
          delegate?.setPresentationMode?.(active);
        },
        hasContext(): boolean {
          return delegate?.hasContext?.() ?? false;
        },
        fitToContent(): void {
          if (delegate) delegate.fitToContent?.();
          else {
            fitPending = true;
            pendingCamera = undefined;
          }
        },
        fitContext(): boolean {
          return delegate?.fitContext?.() ?? false;
        },
        zoomContext(): boolean {
          return delegate?.zoomContext?.() ?? false;
        },
        refreshLayout(): void {
          refreshPending = true;
          delegate?.refreshLayout?.();
        },
        destroy(): void {
          if (destroyed) return;
          destroyed = true;
          delegate?.destroy?.();
          delegate = null;
        },
      });
    },
  });
}
