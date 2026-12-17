import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";

import { ReusableEditRequestSheetElement } from "../../components/reusable/edit-request-sheet.ts";

if (!customElements.get("story-edit-request-sheet")) {
  customElements.define(
    "story-edit-request-sheet",
    class extends ReusableEditRequestSheetElement {},
  );
}

const meta: Meta = {
  title: "Components/Edit request sheet",
  parameters: { layout: "fullscreen" },
  render: ({ result }) =>
    html`<story-edit-request-sheet
      open
      .targets=${["occurrence EV-1", "entity p-example"]}
      .result=${result}
      bundle-json="{}"
    ></story-edit-request-sheet>`,
};
export default meta;

export const Form: StoryObj = { args: { result: "" } };
export const WithPrompt: StoryObj = {
  args: {
    result: "EDIT-REQUEST v1\nproject: example rev 1\nintent: correct\ntargets:\n  occurrence EV-1",
  },
};
