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
      await page.screenshot({ path: testInfo.outputPath("fantasy-map.png") });
      await toggle.click();
      await expect(canvas).toHaveAttribute("data-world-renderer", "webgl");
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
