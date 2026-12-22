import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";
import type { ComposerOption } from "../../components/reusable/composer.ts";
import { ReusableComposerElement } from "../../components/reusable/composer.ts";

if (!customElements.get("story-composer")) {
  customElements.define("story-composer", class extends ReusableComposerElement {});
}

const suggestions: readonly ComposerOption[] = [
  { id: "ada", label: "Ada Lovelace", detail: "Person", color: "oklch(62% 0.16 320)" },
  { id: "analytical", label: "Analytical Engine", detail: "Object", color: "oklch(62% 0.12 220)" },
  { id: "london", label: "London", detail: "Place", color: "oklch(62% 0.14 150)" },
];

const meta: Meta = {
  title: "Components/Composer",
  args: { placeholder: "Type to search…", multiple: true, disabled: false },
  render: ({ placeholder, multiple, disabled }) =>
    html`<story-composer
      .suggestions=${suggestions}
      placeholder=${placeholder}
      ?multiple=${multiple}
      ?disabled=${disabled}
    ></story-composer>`,
};
export default meta;

export const Multiple: StoryObj = {};
export const Single: StoryObj = { args: { multiple: false } };
export const Disabled: StoryObj = { args: { disabled: true } };

export const Loading: StoryObj = {
  render: () =>
    html`<story-composer .suggestions=${[]} status="loading" filter="none" value="a"></story-composer>`,
};
export const ErrorState: StoryObj = {
  render: () =>
    html`<story-composer .suggestions=${[]} status="error" status-message="Search is offline" filter="none" value="a"></story-composer>`,
};
