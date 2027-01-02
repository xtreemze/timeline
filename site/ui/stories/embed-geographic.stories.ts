import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";
import "../../embed-geographic-entry.ts";
import type {
  GeographicBasemapShape,
  GeographicReplayModel,
  GeographicReplayView,
} from "../../../src/projection/geographic-replay.ts";

const model: GeographicReplayModel = {
  layers: [
    { id: "nearby", label: "Nearby services" },
    { id: "region", label: "Regional stations" },
  ],
  features: [
    {
      id: "bus",
      layerId: "nearby",
      label: "Sample bus",
      kind: "bus",
      geometry: null,
      observationKind: "position",
      maxAgeMs: 1000,
    },
    {
      id: "bike",
      layerId: "nearby",
      label: "Sample bicycle station",
      kind: "bike-station",
      geometry: { type: "Point", coordinates: [0, 0.003] },
      observationKind: "count",
      maxAgeMs: 1000,
    },
    {
      id: "rail",
      layerId: "region",
      label: "Sample railway station",
      kind: "rail-station",
      extent: "regional",
      geometry: { type: "Point", coordinates: [0.02, 0.02] },
    },
  ],
  observations: [
    {
      id: "p",
      featureId: "bus",
      kind: "position",
      observedAt: 1000,
      receivedAt: 1100,
      position: [0.003, 0],
    },
    { id: "c", featureId: "bike", kind: "count", observedAt: 1000, receivedAt: 1100, count: null },
  ],
};
const basemap: readonly GeographicBasemapShape[] = [
  {
    extents: ["nearby", "regional"],
    kind: "road",
    geometry: {
      type: "LineString",
      coordinates: [
        [-0.01, -0.01],
        [0.01, 0.01],
      ],
    },
  },
];
const view: GeographicReplayView = {
  mode: "history",
  at: 1200,
  range: { start: 0, end: 3000 },
  visibleLayerIds: ["nearby", "region"],
  extent: "nearby",
};
const meta: Meta = {
  title: "Components/Embed geographic",
  render: ({ at, extent }) =>
    html`<luum-embed-geographic aria-label="Synthetic geographic observations" .model=${model} .view=${{ ...view, at, extent }} .basemap=${basemap} basemap-attribution="Synthetic example"></luum-embed-geographic>`,
  args: { at: view.at, extent: view.extent },
};
export default meta;
export const Default: StoryObj = {};
export const Stale: StoryObj = { args: { at: 2500 } };
export const Regional: StoryObj = { args: { extent: "regional" } };
export const Empty: StoryObj = {
  render: () => html`<luum-embed-geographic aria-label="Empty sample"></luum-embed-geographic>`,
};
