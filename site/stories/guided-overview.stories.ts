import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";

import { planGuidedOverview } from "../../src/application/guided-overview.ts";
import { GuidedOverviewElement } from "../components/reusable/guided-overview.ts";

if (!customElements.get("story-guided-overview")) {
  customElements.define("story-guided-overview", class extends GuidedOverviewElement {});
}

// Fictional lighthouse restoration; no real case data belongs in this public repo.
const at = (value: string) => ({ type: "instant", start: { value, precision: "day" }, end: null });
const occurrences = [
  ["l1", "1998-04-02", "Survey finds cracked lantern room", 4],
  ["l2", "1999-09-14", "Harbour board votes to fund repairs", 3],
  ["l3", "2002-05-20", "Scaffold raised around the tower", 2],
  ["l4", "2004-11-03", "Original lens returns from storage", 5],
  ["l5", "2007-06-21", "Relit for the midsummer festival", 5],
].map(([id, date, title, significance]) => ({
  id,
  title,
  time: at(date as string),
  sourceIds: [],
  attributes: { significance },
}));
const plan = planGuidedOverview({
  occurrences,
  stories: [
    {
      id: "decay",
      title: "Decline",
      description: "How the damage was found and funded.",
      occurrenceIds: ["l1", "l2"],
    },
    {
      id: "work",
      title: "Restoration",
      description: "Scaffold, lens and relighting.",
      occurrenceIds: ["l3", "l4", "l5"],
    },
  ],
});
const labels = Object.fromEntries(
  occurrences.map((o) => [o.id, { title: o.title, when: o.time.start.value as string }]),
);

const meta: Meta = {
  title: "Components/Guided overview",
  args: { currentEventId: null, heading: "Overview" },
  render: ({ currentEventId, heading }) =>
    html`<story-guided-overview .plan=${plan} .labels=${labels} .heading=${heading} current-event-id=${currentEventId ?? ""}></story-guided-overview>`,
};
export default meta;

export const Start: StoryObj = {};
export const MidPath: StoryObj = { args: { currentEventId: "l3" } };
