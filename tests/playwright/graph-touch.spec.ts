import { expect, test } from "@playwright/test";
import { touchscreen } from "../support/touch-gestures.ts";

interface TouchGraphFixture {
  pick(x: number, y: number): string | null;
  reflow(): void;
  destroy(): void;
}

declare global {
  interface Window {
    __touchNodeGraph?: TouchGraphFixture;
  }
}

test("long-press touch keeps the deck.gl structure node attached through every move and reflow", async ({
  page,
}, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch, "touch-only graph interaction contract");
  await page.goto("/lum/");
  await page.evaluate(async () => {
    const structureUrl = "/world/deck-structure-surface.ts";
    const runtimeUrl = "/world/deck-world-runtime.ts";
    const bindingsUrl = "/world/deck-world-bindings.ts";
    const [{ DeckStructureSurface }, { createDeckWorldRuntime }, { realDeckWorldBindings }] =
      await Promise.all([import(structureUrl), import(runtimeUrl), import(bindingsUrl)]);
    const fixture = document.createElement("div");
    fixture.id = "touch-node-drag-fixture";
    Object.assign(fixture.style, {
      position: "fixed",
      inset: "0 auto auto 0",
      width: "min(360px, 100vw)",
      height: "min(320px, 100vh)",
      zIndex: "2147483647",
      touchAction: "none",
      background: "var(--paper)",
      color: "var(--ink)",
    });
    document.body.append(fixture);
    const runtime = createDeckWorldRuntime(realDeckWorldBindings);
    let deck: ReturnType<typeof runtime.createDeck>;
    const surface = new DeckStructureSurface(
      fixture,
      {
        ...runtime,
        createDeck(props: Parameters<typeof runtime.createDeck>[0]) {
          deck = runtime.createDeck(props);
          return deck;
        },
      },
      () => {},
    );
    const projection = (x: number, y: number) => ({
      nodes: [
        { id: "touch-node", label: "Touch node", kind: "person" },
        { id: "left-peer", label: "Left peer", kind: "person" },
        { id: "right-peer", label: "Right peer", kind: "organization" },
      ],
      edges: [],
      positions: new Map([
        ["touch-node", { x, y }],
        ["left-peer", { x: -55, y: -42 }],
        ["right-peer", { x: 55, y: 42 }],
      ]),
    });
    surface.setProjection(projection(0, 0));
    window.__touchNodeGraph = {
      pick(x, y) {
        const picked = deck.pickObject({ x, y, radius: 2, layerIds: ["lum-world-entity-icons"] });
        return picked?.object?.id ?? null;
      },
      reflow() {
        surface.transitionProjection(projection(100, -90));
      },
      destroy() {
        surface.destroy();
        fixture.remove();
      },
    };
  });

  const fixture = page.locator("#touch-node-drag-fixture");
  await expect(fixture).toHaveAttribute("data-world-renderer", "webgl");
  const box = await fixture.boundingBox();
  if (!box) throw new Error("Missing deck.gl chart fixture");
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const pick = (p: { x: number; y: number }) =>
    page.evaluate(({ x, y }) => window.__touchNodeGraph?.pick(x, y), {
      x: p.x - box.x,
      y: p.y - box.y,
    });
  await expect.poll(() => pick(start)).toBe("touch-node");
  await expect.poll(() => pick({ x: start.x + 55, y: start.y + 42 })).toBe("right-peer");
  const before = await fixture.getAttribute("data-structure-camera");
  if (!before) throw new Error("Missing structure camera");
  const finger = await touchscreen(page);
  await finger.move([start]);
  await expect(fixture).toHaveAttribute("data-world-touch-drag", "active");
  const first = { x: start.x + 54, y: start.y + 24 };
  await finger.move([first]);
  await expect.poll(() => pick(first)).toBe("touch-node");
  // The held node takes priority when the pointer enters a neighboring marker.
  await expect.poll(() => pick({ x: start.x + 101, y: start.y + 42 })).toBe("right-peer");
  // A hierarchy update while the contact is held must not move the marker.
  await page.evaluate(() => window.__touchNodeGraph?.reflow());
  await expect.poll(() => pick(first)).toBe("touch-node");
  const second = { x: start.x - 55, y: start.y + 42 };
  await finger.move([second]);
  await expect.poll(() => pick(second)).toBe("touch-node");
  await expect.poll(() => pick(first)).not.toBe("touch-node");
  await expect(fixture).toHaveAttribute("data-structure-camera", before);
  await finger.end();
  await expect(fixture).not.toHaveAttribute("data-world-touch-drag");
  await expect.poll(() => pick(second)).toBe("touch-node");
  await testInfo.attach("final-drag-position", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
  await page.evaluate(() => {
    window.__touchNodeGraph?.destroy();
    delete window.__touchNodeGraph;
  });
});
