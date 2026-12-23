import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";

import "../../embed-entry.ts";

const items = [
  { id: "a", label: "Founded", timeLabel: "1998", detail: "Neutral sample event." },
  { id: "b", label: "Expanded", timeLabel: "2004", detail: "Neutral sample event." },
  { id: "c", label: "Merged", timeLabel: "2011", detail: "Neutral sample event." },
];

const meta: Meta = {
  title: "Components/Embed timeline",
  render: ({ selectedId }) =>
    html`<luum-embed-timeline
      aria-label="Sample timeline"
      .items=${items}
      selected-id=${selectedId}
    ></luum-embed-timeline>`,
  args: { selectedId: "b" },
};
export default meta;

export const Default: StoryObj = {};
export const NothingSelected: StoryObj = { args: { selectedId: "" } };
export const Empty: StoryObj = {
  render: () =>
    html`<luum-embed-timeline aria-label="Empty sample" .items=${[]}></luum-embed-timeline>`,
};
