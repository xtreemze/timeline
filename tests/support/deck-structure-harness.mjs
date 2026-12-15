import { DeckStructureSurface } from "../../site/world/deck-structure-surface.ts";

export function structureHarness(pickObject = () => null) {
  const events = [];
  const container = Object.assign(new EventTarget(), {
    dataset: {},
    clientWidth: 500,
    clientHeight: 400,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  });
  let props = {};
  let finalizations = 0;
  const runtime = {
    createDeck(initial) {
      props = initial;
      return {
        setProps(next) {
          props = { ...props, ...next };
        },
        redraw() {},
        finalize() {
          finalizations++;
        },
        getViewports: () => [],
        pickObject,
      };
    },
    createOrthographicView: (value) => value,
    createPathLayer: (value) => value,
    createIconLayer: (value) => value,
    createTextLayer: (value) => value,
  };
  const surface = new DeckStructureSurface(container, runtime, (event) => events.push(event));
  return {
    surface,
    container,
    events,
    props: () => props,
    camera: () => JSON.parse(container.dataset.structureCamera),
    layer: (id) => props.layers.find((layer) => layer.id === id),
    finalizations: () => finalizations,
  };
}

export const structureProjection = {
  nodes: [
    { id: "alice", label: "Alice", kind: "person" },
    { id: "bob", label: "Bob", kind: "person" },
  ],
  edges: [
    { id: "rel-1", sourceId: "alice", targetId: "bob", label: "owns", temporalState: "active" },
  ],
  positions: new Map([
    ["alice", { x: 0, y: 0 }],
    ["bob", { x: 0, y: 160 }],
  ]),
};
