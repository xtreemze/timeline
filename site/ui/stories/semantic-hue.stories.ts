import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";

import { SemanticHueElement } from "../../components/reusable/semantic-hue.ts";

if (!customElements.get("story-semantic-hue")) {
  customElements.define("story-semantic-hue", class extends SemanticHueElement {});
}

const meta: Meta = {
  title: "Components/Semantic hue",
  args: { value: 220, label: "Category hue", disabled: false },
  render: ({ value, label, disabled }) =>
    html`<story-semantic-hue .value=${value} .label=${label} ?disabled=${disabled}></story-semantic-hue>`,
};
export default meta;

export const Default: StoryObj = {};
export const Disabled: StoryObj = { args: { disabled: true } };
