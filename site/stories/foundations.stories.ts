import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";

const roles = [
  ["paper", "ink"],
  ["paper-2", "ink"],
  ["panel", "ink"],
  ["paper", "muted"],
  ["paper", "accent"],
  ["paper", "danger"],
  ["paper", "focus"],
  ["paper", "story"],
] as const;

const meta: Meta = { title: "Foundations/Tokens" };
export default meta;

/** Each swatch pairs a text role with a surface; switch the toolbar theme to check both schemes. */
export const ColourPairs: StoryObj = {
  render: () => html`
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      ${roles.map(
        ([surface, text]) => html`
          <div
            class="rounded-lum border border-line p-4"
            style="background: var(--${surface}); color: var(--${text})"
          >
            <strong>${text}</strong> on ${surface}
            <p class="m-0 text-sm">Weave the threads. Explore the continuum.</p>
          </div>
        `,
      )}
    </div>
  `,
};

/** Touch targets stay at least 44px; focus ring uses the focus token. */
export const TouchTargets: StoryObj = {
  render: () => html`
    <div class="flex flex-wrap gap-3">
      <button
        class="min-h-11 min-w-11 rounded-lum border border-line-strong bg-panel px-4 text-ink focus-visible:outline-2 focus-visible:outline-focus"
      >
        Secondary
      </button>
      <button class="min-h-11 min-w-11 rounded-lum bg-accent px-4 text-paper">Primary</button>
    </div>
  `,
};
