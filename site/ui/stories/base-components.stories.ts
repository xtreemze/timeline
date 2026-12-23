import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";
import "../lum-menu.ts";
import "../lum-tabs.ts";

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
    <lum-tabs default-value="timeline">
      <lum-tabs-list class="tabs" aria-label="Views">
        <lum-tab value="timeline"><button class="tab" type="button">Timeline</button></lum-tab>
        <lum-tab value="graph"><button class="tab" type="button">Graph</button></lum-tab>
        <lum-tab value="map"><button class="tab" type="button">Map</button></lum-tab>
      </lum-tabs-list>
      <lum-tabs-panel value="timeline">Events in time order.</lum-tabs-panel>
      <lum-tabs-panel value="graph">People and their links.</lum-tabs-panel>
      <lum-tabs-panel value="map">Places on the globe.</lum-tabs-panel>
    </lum-tabs>
  `,
};

export const Menu: StoryObj = {
  render: () => html`
    <lum-menu modal="false">
      <lum-menu-trigger>
        <button class="button secondary" type="button">Project actions</button>
      </lum-menu-trigger>
      <lum-menu-content class="project-menu" side="bottom" align="start" side-offset="8" aria-label="Project actions">
        <lum-menu-item><button class="project-menu-action" type="button"><span>Open project</span></button></lum-menu-item>
        <lum-menu-item><button class="project-menu-action" type="button"><span>Save project</span></button></lum-menu-item>
        <lum-menu-item><button class="project-menu-action is-danger" type="button"><span>Clear project</span></button></lum-menu-item>
      </lum-menu-content>
    </lum-menu>
  `,
};
