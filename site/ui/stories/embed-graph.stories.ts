import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";

import "../../embed-entry.ts";

const nodes = [
  { id: "a", label: "Company", position: { x: 50, y: 20 } },
  { id: "b", label: "Subsidiary", position: { x: 25, y: 70 } },
  { id: "c", label: "Partner", position: { x: 75, y: 70 } },
];
const edges = [
  { id: "ab", sourceId: "a", targetId: "b", label: "owns" },
  { id: "ac", sourceId: "a", targetId: "c", label: "partners with" },
];

const meta: Meta = {
  title: "Components/Embed graph",
  render: ({ selectedId }) =>
    html`<luum-embed-graph
      aria-label="Sample relationship graph"
      .nodes=${nodes}
      .edges=${edges}
      selected-id=${selectedId}
    ></luum-embed-graph>`,
  args: { selectedId: "a" },
};
export default meta;

export const Default: StoryObj = {};
export const Empty: StoryObj = {
  render: () => html`<luum-embed-graph aria-label="Empty sample" .nodes=${[]}></luum-embed-graph>`,
};
