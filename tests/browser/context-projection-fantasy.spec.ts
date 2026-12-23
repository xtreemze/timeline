import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme });
    test("the fantasy sample switches from Fairy Godmother's hub to map and geographic contexts", async ({
      page,
      isMobile,
    }, testInfo) => {
      test.setTimeout(60_000);
      page.on("dialog", (dialog) => dialog.accept());
      await page.goto("/lum/");
      const sample = await page.evaluate(() =>
        JSON.stringify(Reflect.get(globalThis, "TimelineSampleCase")),
      );
      await page.locator("#import-json").setInputFiles({
        name: "fantasy.lum.json",
        mimeType: "application/json",
        buffer: Buffer.from(sample),
      });
      const focus = async (id: string) =>
        page.locator("#timeline-view").evaluate((root, id) => {
          const timeline = root as HTMLElement & {
            ensureTimelineController(): {
              focusItem(id: string, options: { transition: boolean }): boolean;
            };
          };
          return timeline.ensureTimelineController().focusItem(id, { transition: false });
        }, id);
      // The bundled sample is already on screen, so wait for the import to replace it.
      await expect(page.locator("#status")).toContainText("Imported");
      await expect(page.locator("#visible-count")).not.toHaveText("0 shown");
      await focus("cinderella-coach-created");
      const chart = page.locator("#story-chart");
      const canvas = chart.locator(".story-chart-canvas");
      const toggle = page.locator("#context-projection-toggle");
      await expect(chart).toBeVisible();
      await expect(page.locator("#reading-hint")).toBeHidden();
      await expect(canvas).toHaveAttribute("data-world-renderer", "webgl", { timeout: 15_000 });
      await expect(canvas).toHaveAttribute("data-structure-camera", /zoom/);
      await expect(toggle).toHaveAttribute("aria-label", "Show map view");
      const projectionStack = () =>
        page.evaluate(() => {
          const lens = document.querySelector("#presentation-stage > .graph-lens");
          const timeline = document.querySelector("#timeline-view");
          if (!lens || !timeline) throw new Error("Presentation layers unavailable");
          return {
            graph: Number(getComputedStyle(lens).zIndex),
            timeline: Number(getComputedStyle(timeline).zIndex),
          };
        });
      const structureStack = await projectionStack();
      await chart.evaluate((root) =>
        root.addEventListener("worldselectionchange", (event) =>
          root.setAttribute(
            "data-test-selection",
            JSON.stringify((event as CustomEvent).detail.selection),
          ),
        ),
      );
      const b = await canvas.boundingBox();
      const cam = JSON.parse((await canvas.getAttribute("data-structure-camera")) ?? "null");
      if (!b || !cam) throw new Error("missing structure camera");
      const p = {
        x: b.x + b.width / 2 - cam.target[0] * 2 ** cam.zoom,
        y: b.y + b.height / 2 - cam.target[1] * 2 ** cam.zoom,
      };
      if (isMobile) await page.touchscreen.tap(p.x, p.y);
      else await page.mouse.click(p.x, p.y);
      await expect(chart).toHaveAttribute(
        "data-test-selection",
        '{"kind":"entity","id":"cinderella-fairy"}',
      );
      await page.screenshot({ path: testInfo.outputPath("fantasy-structure.png") });
      await toggle.click();
      await expect(chart).toBeHidden();
      await expect(page.locator(".temporal-graph-canvas")).toHaveAttribute(
        "data-world-renderer",
        "webgl",
      );
      await expect(toggle).toHaveAttribute("aria-label", "Show structure view");
      const mapStack = await projectionStack();
      // A replacement renderer must never change which sibling stacking context
      // owns the world; the timeline remains the foreground in either mode.
      expect(structureStack).toEqual(mapStack);
      expect(structureStack.timeline).toBeGreaterThan(structureStack.graph);
      await page.screenshot({ path: testInfo.outputPath("fantasy-map.png") });
      await toggle.click();
      await expect(canvas).toHaveAttribute("data-world-renderer", "webgl");
      const overflow = await page.evaluate(() => {
        const graph = document.querySelector("#story-chart .story-chart-canvas");
        if (!graph) throw new Error("Structure canvas unavailable");
        const bounds = graph.getBoundingClientRect();
        let overlapping = 0;
        let foreground = 0;
        for (const card of document.querySelectorAll<HTMLElement>(
          ".timeline-event:not(.is-buffered) .timeline-event-terminal",
        )) {
          if (card.offsetParent === null) continue;
          const rect = card.getBoundingClientRect();
          const left = Math.max(bounds.left, rect.left, 0);
          const right = Math.min(bounds.right, rect.right, innerWidth);
          const top = Math.max(bounds.top, rect.top, 0);
          const bottom = Math.min(bounds.bottom, rect.bottom, innerHeight);
          if (right - left < 6 || bottom - top < 6) continue;
          const x = (left + right) / 2;
          const y = (top + bottom) / 2;
          if (!document.elementsFromPoint(x, y).includes(card)) continue;
          overlapping++;
          if (document.elementFromPoint(x, y)?.closest(".timeline-event-terminal")) foreground++;
        }
        return { overlapping, foreground };
      });
      expect(overflow.foreground).toBe(overflow.overlapping);
      // Natural card/canvas overlap varies with the responsive fixture layout.
      // Also put a graph hit target directly underneath an actual, visible
      // timeline card to exercise pointer precedence even without overlap.
      const forcedHit = await page.evaluate(() => {
        const lens = document.querySelector<HTMLElement>("#presentation-stage > .graph-lens");
        if (!lens) throw new Error("Structure lens unavailable");
        const cards = document.querySelectorAll<HTMLElement>(
          ".timeline-event:not(.is-buffered) .timeline-event-terminal",
        );
        const probe = document.createElement("button");
        Object.assign(probe.style, {
          position: "fixed",
          width: "8px",
          height: "8px",
          margin: "0",
          padding: "0",
          pointerEvents: "auto",
        });
        const overflowStyle = lens.style.getPropertyValue("overflow");
        const overflowPriority = lens.style.getPropertyPriority("overflow");
        lens.style.setProperty("overflow", "visible", "important");
        lens.append(probe);
        try {
          for (const card of cards) {
            const rect = card.getBoundingClientRect();
            const x = (Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2;
            const y = (Math.max(0, rect.top) + Math.min(innerHeight, rect.bottom)) / 2;
            if (x < 4 || y < 4 || x >= innerWidth - 4 || y >= innerHeight - 4) continue;
            // Measure the fixed containing block; responsive transforms can
            // shift it away from viewport coordinates.
            probe.style.left = "0px";
            probe.style.top = "0px";
            const origin = probe.getBoundingClientRect();
            probe.style.left = `${x - origin.left - 4}px`;
            probe.style.top = `${y - origin.top - 4}px`;
            const stack = document.elementsFromPoint(x, y);
            if (!stack.includes(probe) || !stack.some((element) => card.contains(element)))
              continue;
            return { overlap: true, cardOnTop: card.contains(stack[0] ?? null) };
          }
          return { overlap: false, cardOnTop: false };
        } finally {
          probe.remove();
          if (overflowStyle) lens.style.setProperty("overflow", overflowStyle, overflowPriority);
          else lens.style.removeProperty("overflow");
        }
      });
      expect(forcedHit).toEqual({ overlap: true, cardOnTop: true });
      await focus("cinderella-first-return");
      await expect(chart).toBeHidden();
      await expect(toggle).toBeHidden();
      await expect(page.locator(".temporal-graph-canvas")).toHaveAttribute(
        "data-world-renderer",
        "webgl",
      );
    });
  });
}
