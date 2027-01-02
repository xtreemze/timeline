import { expect, type Page } from "@playwright/test";
import type {
  EmbedGraphEdge,
  EmbedGraphNode,
  LuumEmbedGraphElement,
} from "../../../site/components/reusable/embed-graph.ts";

const nodes = [
  { id: "room:lobby", label: "Lobby", detail: "Ground floor", position: { x: 0, y: 17 } },
  { id: "opening:lift-0", label: "Lift", detail: "Ground floor", position: { x: 100, y: 17 } },
  { id: "room:landing-1", label: "Landing", detail: "First floor", position: { x: 0, y: 50 } },
  { id: "opening:lift-1", label: "Lift", detail: "First floor", position: { x: 100, y: 50 } },
  { id: "room:landing-2", label: "Landing", detail: "Second floor", position: { x: 0, y: 83 } },
  { id: "room:studio", label: "Studio", detail: "Second floor", position: { x: 100, y: 83 } },
] as const satisfies readonly EmbedGraphNode[];

const edges = [
  { id: "stairs:0-1", sourceId: "room:lobby", targetId: "room:landing-1", label: "Stairs" },
  { id: "stairs:1-2", sourceId: "room:landing-1", targetId: "room:landing-2", label: "Stairs" },
  { id: "lift:0-1", sourceId: "opening:lift-0", targetId: "opening:lift-1", label: "Lift" },
  {
    id: "opening:studio-door",
    sourceId: "room:landing-2",
    targetId: "room:studio",
    label: "Blocked door",
  },
] as const satisfies readonly EmbedGraphEdge[];

export async function mountMultiFloorEmbed(page: Page) {
  const path = "/embed-graph-fixture.html";
  await page.route(path, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>:root { color-scheme: light dark }</style>
        <main>
          <luum-embed-graph aria-label="Building route"></luum-embed-graph>
          <ol aria-label="Route stops"></ol>
          <output hidden>[]</output>
        </main>
        <script type="module" src="/embed-entry.ts"></script>`,
    }),
  );
  await page.goto(path);
  await page.evaluate(
    async ({ nodes, edges }) => {
      await customElements.whenDefined("luum-embed-graph");
      const graph = document.querySelector<LuumEmbedGraphElement>("luum-embed-graph");
      const list = document.querySelector("ol");
      const log = document.querySelector("output");
      const host = document.querySelector("main");
      if (!(graph && list && log && host)) throw new Error("Missing embed fixture elements");
      const events: unknown[] = [];

      const selectInHost = (id: string) => {
        graph.selectedId = id;
        for (const button of list.querySelectorAll("button")) {
          button.setAttribute("aria-pressed", String(button.value === id));
        }
      };

      graph.nodes = Object.freeze(nodes.map((node) => Object.freeze(node)));
      graph.edges = Object.freeze(edges.map((edge) => Object.freeze(edge)));
      for (const node of graph.nodes) {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.textContent = `${node.label} ${node.detail}`;
        button.value = node.id;
        button.setAttribute("aria-pressed", "false");
        button.addEventListener("click", () => selectInHost(button.value));
        item.append(button);
        list.append(item);
      }

      host.addEventListener("luum-embed-select", (event) => {
        if (!(event instanceof CustomEvent)) return;
        events.push({ detail: event.detail, bubbles: event.bubbles, composed: event.composed });
        log.textContent = JSON.stringify(events);
        selectInHost(event.detail.id);
      });
      await graph.updateComplete;
    },
    { nodes, edges },
  );

  const graph = page.locator("luum-embed-graph");
  await expect(graph.getByRole("button")).toHaveCount(nodes.length);
  return {
    graph,
    list: page.getByRole("list", { name: "Route stops" }),
    log: page.locator("output"),
  };
}
