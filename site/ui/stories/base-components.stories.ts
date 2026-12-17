import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";

const meta: Meta = { title: "Components/Base controls" };
export default meta;

/** Real application classes from site/design/components.css, token-only. */
export const Buttons: StoryObj = {
  render: () => html`
    <div class="flex flex-wrap gap-2">
      <button class="button primary">Primary</button>
      <button class="button secondary">Secondary</button>
      <button class="button ghost">Ghost</button>
      <button class="button danger">Danger</button>
      <button class="button primary" disabled>Disabled</button>
    </div>
  `,
};

export const Field: StoryObj = {
  render: () => html`
    <div class="max-w-sm">
      <label class="field">
        Title
        <input type="text" value="Founding meeting" />
        <small>Short, no verbs in names.</small>
      </label>
      <label class="field">
        Notes
        <textarea>Sample text</textarea>
      </label>
    </div>
  `,
};

export const Tabs: StoryObj = {
  render: () => html`
    <div class="tabs" role="tablist">
      <button class="tab is-active" role="tab" aria-selected="true">Timeline</button>
      <button class="tab" role="tab" aria-selected="false">Graph</button>
      <button class="tab" role="tab" aria-selected="false">Map</button>
    </div>
  `,
};
