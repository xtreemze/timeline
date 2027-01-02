import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";
import "../../embed-entry.ts";
import type { EmbedChipItem } from "../../components/reusable/embed-chips.ts";

const items: readonly EmbedChipItem[] = [
  { id: "transport", label: "Transport", detail: "4 observations", tone: "positive" },
  { id: "weather", label: "Weather", detail: "Missing sample", tone: "unknown" },
  { id: "water", label: "Water", kind: "status", detail: "Normal", tone: "positive" },
  { id: "energy", label: "Energy", detail: "Unavailable", disabled: true, tone: "warning" },
];
const meta: Meta = {
  title: "Components/Embed chips",
  render: ({ selectedIds }) =>
    html`<luum-embed-chips aria-label="Sample filters and status" .items=${items} .selectedIds=${selectedIds}></luum-embed-chips>`,
  args: { selectedIds: ["transport"] },
};
export default meta;
export const Default: StoryObj = {};
export const NothingSelected: StoryObj = { args: { selectedIds: [] } };
export const Empty: StoryObj = {
  render: () => html`<luum-embed-chips aria-label="Empty sample" .items=${[]}></luum-embed-chips>`,
};
