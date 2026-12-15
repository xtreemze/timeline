/**
 * Publish a lightweight factory synchronously; load deck.gl/luma.gl only when
 * the world view is instantiated. The timeline remains usable if rendering fails.
 */
import { createDeferredSpatialViewFactory } from "./deferred-spatial-view.ts";

const lazyWorldView = createDeferredSpatialViewFactory(
  async () => {
    const [{ loadRealDeckWorldBindings }, { registerTimelineWorldView }] = await Promise.all([
      import("./world/deck-world-bindings.ts"),
      import("./world/world-view-registration.ts"),
    ]);
    return registerTimelineWorldView(await loadRealDeckWorldBindings());
  },
  {
    onError(error) {
      console.error("Failed to initialize the deck.gl world view.", error);
    },
  },
);

Reflect.set(globalThis, "TimelineWorldView", lazyWorldView);
