import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import { DeckWorldSurface } from "../site/world/deck-world-surface.ts";
import {
  createProjectedWorldInstance,
  createWorldProjection,
} from "../src/projection/world-projection.ts";

function runtime() {
  return {
    createGlobeView: (props) => ({ props }),
    createScatterplotLayer: (props) => ({ props }),
    createPathLayer: (props) => ({ props }),
    createDeck: () => ({
      setProps() {},
      pickObject: () => null,
      getViewports: () => [],
      redraw() {},
      finalize() {},
    }),
  };
}

function places(count) {
  return createWorldProjection({
    instances: Array.from({ length: count }, (_, index) =>
      createProjectedWorldInstance({
        id: `e-${index}::o`,
        canonicalId: `e-${index}`,
        occurrenceId: "o",
        geographicAnchors: [
          { placeId: `p-${index}`, longitude: index % 90, latitude: (index * 7) % 60, influence: 1 },
        ],
        temporalWeight: 1,
        visualWeight: 1,
        retained: false,
      }),
    ),
    edges: [],
  });
}

test("viewport size is measured on resize, not on every frame (no forced reflow)", () => {
  const observers = [];
  globalThis.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe() {}
    disconnect() {}
  };
  let reads = 0;
  const container = {
    get clientWidth() {
      reads += 1;
      return 400;
    },
    get clientHeight() {
      reads += 1;
      return 800;
    },
  };
  try {
    const surface = new DeckWorldSurface(container, runtime());
    surface.setProjection(places(40));
    const afterSetup = reads;
    for (let step = 0; step < 20; step += 1) {
      surface.setCamera({ longitude: step, latitude: 20, zoom: 2 + step / 10, bearing: 0, pitch: 0 });
    }
    surface.setProjection(places(41));
    assert.ok(reads - afterSetup <= 2, `${reads - afterSetup} layout reads after setup`);
    assert.ok(reads <= 4, `${reads} layout reads in total`);
    surface.destroy();
  } finally {
    // biome-ignore lint/performance/noDelete: restore the global for other suites
    delete globalThis.ResizeObserver;
  }
});
