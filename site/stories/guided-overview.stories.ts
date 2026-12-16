import type { Meta, StoryObj } from "@storybook/web-components-vite";

import { planGuideRoutes, planGuidedOverview } from "../../src/application/guided-overview.ts";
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
const input = {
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
};
const plan = planGuidedOverview(input);
const routes = planGuideRoutes(input, plan);
const labels = Object.fromEntries(
  occurrences.map((o) => [o.id, { title: o.title, when: o.time.start.value as string }]),
);

const meta: Meta = {
  title: "Components/Guided overview",
  args: { currentIndex: null, heading: "Overview" },
  render: ({ currentIndex, heading }) => {
    const element = document.createElement("story-guided-overview") as GuidedOverviewElement;
    element.plan = plan;
    element.routes = routes;
    element.addEventListener("guide-route", (event) => {
      const id = (event as CustomEvent<{ id: string | null }>).detail.id;
      element.activeRoute = routes.find((route) => route.id === id) ?? null;
      element.routeIndex = 0;
    });
    element.addEventListener("guide-focus", (event) => {
      const { index, routeId } = (event as CustomEvent<{ index: number; routeId?: string }>).detail;
      if (routeId) element.routeIndex = index;
      else element.currentIndex = index;
    });
    element.labels = labels;
    element.heading = heading;
    element.currentIndex = currentIndex;
    return element;
  },
};
export default meta;

export const Start: StoryObj = {};
export const MidPath: StoryObj = { args: { currentIndex: 2 } };
