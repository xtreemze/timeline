import { expect, test } from "@playwright/test";
import type { LuumEmbedGraphElement } from "../../site/components/reusable/embed-graph.ts";
import { mountMultiFloorEmbed } from "./fixtures/multi-floor-embed.ts";

const selection = (id: string) => ({
  detail: { kind: "graph", id },
  bubbles: true,
  composed: true,
});

test("native keyboard activation selects canonical IDs once and host writes stay silent", async ({
  page,
}) => {
  const { graph, list, log } = await mountMultiFloorEmbed(page);
  const lobby = graph.getByRole("button", { name: "Lobby Ground floor" });
  const firstLanding = graph.getByRole("button", { name: "Landing First floor" });
  const secondLanding = graph.getByRole("button", { name: "Landing Second floor" });

  await page.keyboard.press("Tab");
  await expect(lobby).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(lobby).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Space");
  await expect(log).toHaveText(JSON.stringify([selection("room:lobby")]));
  await expect(list.getByRole("button", { name: "Lobby Ground floor" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await list.getByRole("button", { name: "Landing First floor" }).press("Enter");
  await expect(firstLanding).toHaveAttribute("aria-pressed", "true");
  await expect(secondLanding).toHaveAttribute("aria-pressed", "false");
  await expect(log).toHaveText(JSON.stringify([selection("room:lobby")]));

  await secondLanding.press("Space");
  await expect(secondLanding).toHaveAttribute("aria-pressed", "true");
  await expect(firstLanding).toHaveAttribute("aria-pressed", "false");
  await expect(log).toHaveText(
    JSON.stringify([selection("room:lobby"), selection("room:landing-2")]),
  );
});

test("rapid activations and newer host updates do not race scoped motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const { graph, log } = await mountMultiFloorEmbed(page);

  const result = await graph.evaluate(async (element: LuumEmbedGraphElement) => {
    const surface = element.shadowRoot?.querySelector('[part="surface"]');
    const [lobby, lift] =
      element.shadowRoot?.querySelectorAll<HTMLButtonElement>('[part="node"]') ?? [];
    if (!(surface && lobby && lift)) throw new Error("Missing graph or ground-floor buttons");
    const pending: (() => Promise<void>)[] = [];
    Object.defineProperty(surface, "startViewTransition", {
      value: (update: () => void | Promise<void>) => {
        const callback = Promise.withResolvers<void>();
        pending.push(async () => callback.resolve(Promise.resolve().then(update)));
        return {
          ready: Promise.resolve(),
          updateCallbackDone: callback.promise,
          finished: new Promise(() => {}),
        };
      },
    });

    lobby.click();
    lobby.click();
    lift.click();
    const immediateSelection = element.selectedId;
    element.selectedId = "room:landing-1";
    element.nodes = element.nodes.filter((node) => node.id !== "opening:lift-0");
    element.selectedId = "room:landing-2";

    // Let Lit schedule its update, then release the callback while motion is still in progress.
    await Promise.resolve();
    for (const release of pending.toReversed()) await release();
    await element.updateComplete;
    const afterCallback = element.selectedId;
    element.selectedId = "room:studio";
    await element.updateComplete;
    return { immediateSelection, afterCallback, transitions: pending.length };
  });

  expect(result).toEqual({
    immediateSelection: "opening:lift-0",
    afterCallback: "room:landing-2",
    transitions: 1,
  });
  await expect(graph.getByRole("button", { name: "Studio Second floor" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(graph.getByRole("button", { name: "Lift Ground floor" })).toHaveCount(0);
  await expect(log).toHaveText(
    JSON.stringify([selection("room:lobby"), selection("opening:lift-0")]),
  );
});

test("stale host IDs stay silent and a removed node cannot emit from the previous render", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { graph, log } = await mountMultiFloorEmbed(page);
  await graph.evaluate(async (element: LuumEmbedGraphElement) => {
    const lobby = element.shadowRoot?.querySelector<HTMLButtonElement>('[part="node"]');
    if (!lobby) throw new Error("Missing lobby button");
    element.selectedId = "opening:deleted";
    element.nodes = element.nodes.slice(1);
    lobby.click();
    await element.updateComplete;
  });
  await expect(graph).toHaveJSProperty("selectedId", "opening:deleted");
  await expect(graph.getByRole("button", { pressed: true })).toHaveCount(0);
  await expect(graph.locator('[part="edge"]')).toHaveCount(3);
  await expect(log).toHaveText("[]");

  await graph.evaluate((element: LuumEmbedGraphElement) => {
    element.selectedId = "room:landing-1";
    element.nodes = element.nodes.filter((node) => node.id !== "room:landing-1");
  });
  await expect(graph).toHaveJSProperty("selectedId", "room:landing-1");
  await expect(graph.getByRole("button", { pressed: true })).toHaveCount(0);
  await expect(graph.locator('[part="edge"]')).toHaveCount(2);
  await expect(graph.locator('[part="edge-label"]')).toHaveText(["Lift", "Blocked door"]);
  await expect(log).toHaveText("[]");
});

test("keyboard focus follows a surviving ID across replacement, reorder and resize", async ({
  page,
}) => {
  const { graph, log } = await mountMultiFloorEmbed(page);
  const landing = graph.getByRole("button", { name: "Landing Second floor" });
  await landing.focus();
  await graph.evaluate((element: LuumEmbedGraphElement) => {
    const landing = element.nodes.find((node) => node.id === "room:landing-2");
    if (!landing) throw new Error("Missing second-floor landing");
    element.selectedId = landing.id;
    element.nodes = [
      { ...landing, detail: "Second floor updated" },
      ...element.nodes.filter((node) => node !== landing && node.id !== "room:lobby"),
    ];
  });
  const updated = graph.getByRole("button", { name: "Landing Second floor updated" });
  await expect(updated).toBeFocused();
  await expect(updated).toHaveAttribute("aria-pressed", "true");

  await graph.evaluate((element) => {
    element.style.inlineSize = "300px";
  });
  const surface = graph.locator('[part="surface"]');
  await expect(surface).toHaveCSS("width", "296px");
  await expect
    .poll(async () => {
      const box = await surface.boundingBox();
      return (
        box &&
        graph.getByRole("button").evaluateAll(
          (buttons, bounds) =>
            buttons.every((button) => {
              const rect = button.getBoundingClientRect();
              return rect.left >= bounds.x && rect.right <= bounds.x + bounds.width;
            }),
          box,
        )
      );
    })
    .toBe(true);
  await expect(updated).toBeFocused();
  await updated.press("Enter");
  await expect(log).toHaveText("[]");
});

test("reduced motion bypasses scoped animation and keeps native selection", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { graph, log } = await mountMultiFloorEmbed(page);
  await graph.evaluate((element) => {
    const surface = element.shadowRoot?.querySelector('[part="surface"]');
    if (!surface) throw new Error("Missing graph surface");
    Object.defineProperty(surface, "startViewTransition", {
      value: () => {
        throw new Error("Reduced motion must bypass scoped transitions");
      },
    });
  });
  const studio = graph.getByRole("button", { name: "Studio Second floor" });
  await studio.press("Space");
  await expect(studio).toBeFocused();
  await expect(studio).toHaveAttribute("aria-pressed", "true");
  await expect(log).toHaveText(JSON.stringify([selection("room:studio")]));
});

test("touch taps (including a second tap on the same node) emit one selection", async ({
  page,
}, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch, "Requires a touch context");
  const { graph, list, log } = await mountMultiFloorEmbed(page);
  const lift = graph.getByRole("button", { name: "Lift First floor" });
  await lift.tap();
  await expect(lift).toHaveAttribute("aria-pressed", "true");
  await lift.tap();
  await expect(log).toHaveText(JSON.stringify([selection("opening:lift-1")]));
  await expect(list.getByRole("button", { name: "Lift First floor" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(graph.getByRole("button", { name: "Lift Ground floor" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});
