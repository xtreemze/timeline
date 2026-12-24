import { expect, test } from "@playwright/test";
import { touchscreen } from "../support/touch-gestures.ts";

test.use({ storageState: { cookies: [], origins: [] } });

const project = {
  version: 4,
  title: "Calendar boundary fixture",
  categories: [{ id: "c", name: "Fiction", color: "#7C3AED" }],
  items: [
    { id: "a", kind: "event", start: "2010-09-02", title: "Survey", categoryId: "c" },
    {
      id: "b",
      kind: "range",
      start: "2010-09-03",
      end: "2010-09-05",
      title: "Review",
      categoryId: "c",
    },
  ],
};

for (const colorScheme of ["light", "dark"] as const) {
  for (const orientation of ["horizontal", "vertical"] as const) {
    test.describe(`${colorScheme} ${orientation}`, () => {
      test.use({
        colorScheme,
        viewport:
          orientation === "horizontal" ? { width: 844, height: 390 } : { width: 390, height: 800 },
      });
      test("calendar fields stay anchored and roll without repeated context", async ({
        page,
      }, testInfo) => {
        page.on("dialog", (dialog) => dialog.accept());
        await page.goto("/lum/");
        await page.waitForFunction(
          () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
        );
        await page.locator("#import-json").setInputFiles({
          name: "calendar.lum.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify(project)),
        });
        const hint = page.getByRole("button", { name: "Got it" });
        if (await hint.isVisible()) await hint.click();
        const status = page.locator("#status.visible");
        await expect(status).toContainText("Imported 2 items");
        const toast = await status.boundingBox();
        const footer = await page.locator(".app-footer-bar").boundingBox();
        expect(toast).not.toBeNull();
        expect(footer).not.toBeNull();
        if (!toast || !footer) throw new Error("Missing notification or workspace footer");
        expect(toast.y + toast.height).toBeLessThanOrEqual(footer.y);
        const heading = await page.locator(".timeline-project-heading").boundingBox();
        expect(heading).not.toBeNull();
        if (heading) expect(toast.y).toBeGreaterThanOrEqual(heading.y + heading.height);
        const coveredDateFields = await page.locator(".timeline-viewport-date-current").evaluateAll(
          (fields, box) =>
            fields
              .filter((field) => {
                if (!field.textContent?.trim()) return false;
                const r = field.getBoundingClientRect();
                return (
                  r.width > 0 &&
                  r.height > 0 &&
                  r.left < box.x + box.width &&
                  r.right > box.x &&
                  r.top < box.y + box.height &&
                  r.bottom > box.y
                );
              })
              .map((field) => field.textContent),
          toast,
        );
        expect(coveredDateFields).toEqual([]);
        if (colorScheme === "dark")
          await page.screenshot({
            path: testInfo.outputPath("status-above-footer-dark-phone.png"),
          });
        const move = async (start: number, end: number) =>
          page.evaluate(
            ({ start, end, orientation }) => {
              const root = document.querySelector("#timeline-view") as HTMLElement & {
                ensureTimelineController(): {
                  setOrientation(value: string, options: { persist: boolean }): void;
                  viewport: { start: number; end: number };
                  render(): void;
                  commitInteraction(): void;
                };
              };
              const controller = root.ensureTimelineController();
              controller.setOrientation(orientation, { persist: false });
              controller.viewport = { start, end };
              controller.render();
              controller.commitInteraction();
              const slot = document.querySelector(
                '[data-date-edge="right"] [data-date-unit="day"] [data-date-current]',
              );
              return (
                slot
                  ?.getAnimations()
                  .map((a) =>
                    (a.effect as KeyframeEffect).getKeyframes().map((f) => f.transform),
                  ) ?? []
              );
            },
            { start, end, orientation },
          );
        const utc = (month: number, day: number) => Date.UTC(2010, month, day);
        await move(utc(8, 1), utc(8, 6));
        const date = page.locator(".timeline-viewport-dates");
        await expect(date).toBeVisible();
        const left = date.locator('[data-date-edge="left"]');
        const right = date.locator('[data-date-edge="right"]');
        const field = (edge: typeof left, unit: string) =>
          edge.locator(`[data-date-unit="${unit}"] [data-date-current]`);
        await expect(field(left, "day")).toHaveText("1");
        await expect(field(left, "month")).toHaveText("");
        await expect(field(left, "year")).toHaveText("");
        await expect(field(right, "day")).toHaveText("6");
        await expect(field(right, "month")).toHaveText("SEP");
        await expect(field(right, "year")).toHaveText("2010");
        await expect(page.locator(".timeline-context-label, .timeline-month-accent")).toHaveCount(
          0,
        );
        const read = () =>
          page.evaluate(() => {
            const rect = (selector: string) => {
              const el = document.querySelector(selector);
              if (!el) throw new Error(selector);
              const r = el.getBoundingClientRect();
              return {
                x: r.x,
                y: r.y,
                right: r.right,
                bottom: r.bottom,
                width: r.width,
                height: r.height,
              };
            };
            return {
              surface: rect("#timeline-surface"),
              heading: rect(".timeline-project-heading"),
              left: rect('[data-date-edge="left"]'),
              right: rect('[data-date-edge="right"]'),
              leftDay: rect('[data-date-edge="left"] [data-date-unit="day"]'),
              rightDay: rect('[data-date-edge="right"] [data-date-unit="day"]'),
            };
          });
        const initial = await read();
        const horizontal = orientation === "horizontal";
        expect(
          Math.abs(
            horizontal ? initial.left.x - initial.surface.x : initial.left.y - initial.surface.y,
          ),
        ).toBeLessThan(horizontal ? 20 : 80);
        if (!horizontal) expect(initial.left.y).toBeGreaterThanOrEqual(initial.heading.bottom);
        expect(
          Math.abs(
            horizontal
              ? initial.surface.right - initial.right.right
              : initial.surface.bottom - initial.right.bottom,
          ),
        ).toBeLessThan(20);
        expect(horizontal ? initial.left.right : initial.left.bottom).toBeLessThanOrEqual(
          horizontal ? initial.right.x : initial.right.y,
        );
        // Two-character days must not resize either slot or displace its anchor.
        const forward = await move(utc(8, 10), utc(8, 15));
        expect(forward.flat()).toContain("translateY(100%)");
        await expect(field(left, "day")).toHaveText("10");
        await expect(field(right, "day")).toHaveText("15");
        const next = await read();
        expect(
          Math.abs(
            (horizontal ? initial.left.x : initial.left.y) -
              (horizontal ? next.left.x : next.left.y),
          ),
        ).toBeLessThan(1);
        expect(
          Math.abs(
            (horizontal ? initial.right.right : initial.right.bottom) -
              (horizontal ? next.right.right : next.right.bottom),
          ),
        ).toBeLessThan(1);
        expect(
          Math.abs(
            (horizontal ? initial.rightDay.width : initial.rightDay.height) -
              (horizontal ? next.rightDay.width : next.rightDay.height),
          ),
        ).toBeLessThan(1);
        const rollover = await move(utc(8, 29), utc(9, 4));
        expect(rollover.flat()).toContain("translateY(100%)");
        await expect(field(left, "month")).toHaveText("SEP");
        await expect(field(left, "year")).toHaveText("");
        await expect(field(right, "month")).toHaveText("OCT");
        await expect
          .poll(() => date.locator(".timeline-viewport-date-outgoing:visible").count())
          .toBe(0);
        if (colorScheme === "dark")
          await page.screenshot({ path: testInfo.outputPath("anchored-date-dark-phone.png") });
        const backward = await move(utc(8, 10), utc(8, 15));
        expect(backward.flat()).toContain("translateY(-100%)");
        await page.emulateMedia({ reducedMotion: "reduce" });
        const noMotion = await move(utc(8, 1), utc(8, 6));
        expect(noMotion).toEqual([]);
      });
    });
  }
}

for (const orientation of ["horizontal", "vertical"] as const) {
  test(`visible calendar boundaries give one user-owned detent (${orientation})`, async ({
    page,
  }, testInfo) => {
    await page.addInitScript(() => {
      const pulses: unknown[] = [];
      Object.defineProperty(globalThis, "__dateHaptics", { value: pulses });
      Object.defineProperty(Navigator.prototype, "vibrate", {
        configurable: true,
        value: (pattern: unknown) => {
          pulses.push(pattern);
          return true;
        },
      });
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto("/lum/");
    await page.waitForFunction(
      () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
    );
    await page.locator("#import-json").setInputFiles({
      name: "calendar.lum.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(project)),
    });
    const hint = page.getByRole("button", { name: "Got it" });
    if (await hint.isVisible()) await hint.click();
    const datePulses = () =>
      page.evaluate(
        () =>
          (globalThis as { __dateHaptics?: unknown[] }).__dateHaptics?.filter(
            (pulse) => pulse === 4,
          ).length ?? 0,
      );
    const move = async (hour: number) =>
      page.evaluate(
        ({ orientation, hour }) => {
          const root = document.querySelector("#timeline-view") as HTMLElement & {
            ensureTimelineController(): {
              setOrientation(value: string, options: { persist: boolean }): void;
              viewport: { start: number; end: number };
              commitInteraction(): void;
            };
          };
          const controller = root.ensureTimelineController();
          controller.setOrientation(orientation, { persist: false });
          controller.viewport = {
            start: Date.UTC(2010, 8, 1, hour),
            end: Date.UTC(2010, 8, 6, hour),
          };
          controller.commitInteraction();
        },
        { orientation, hour },
      );
    const day = (edge: string) =>
      page.locator(`[data-date-edge="${edge}"] [data-date-unit="day"] [data-date-current]`);
    await move(4);
    await expect(day("left")).toHaveText("1");
    await expect(day("right")).toHaveText("6");
    expect(await datePulses()).toBe(0);
    const surface = page.locator(".timeline-surface");
    await surface.focus();
    const key = orientation === "horizontal" ? "ArrowRight" : "ArrowDown";
    await page.keyboard.press(key);
    await expect(day("left")).toHaveText("1");
    await expect(day("right")).toHaveText("6");
    expect(await datePulses()).toBe(0);
    await page.keyboard.press(key);
    await expect(day("left")).toHaveText("2");
    await expect(day("right")).toHaveText("7");
    await expect.poll(datePulses).toBe(1);
    // Programmatic restoration of different dates is deliberately silent.
    await move(12);
    await expect(day("left")).toHaveText("1");
    expect(await datePulses()).toBe(1);
    await page.waitForTimeout(160);
    const start = await surface.evaluate((element, horizontal) => {
      const rect = element.getBoundingClientRect();
      for (const cross of [0.8, 0.7, 0.9, 0.2, 0.3]) {
        const x = rect.x + rect.width * (horizontal ? 0.65 : cross);
        const y = rect.y + rect.height * (horizontal ? cross : 0.65);
        const hit = document.elementFromPoint(x, y);
        if (hit && element.contains(hit) && !hit.closest("button, a, input"))
          return { x, y, length: horizontal ? rect.width : rect.height };
      }
      return null;
    }, orientation === "horizontal");
    if (!start) throw new Error("No trusted background pan point.");
    const horizontal = orientation === "horizontal";
    const finger = testInfo.project.use.hasTouch ? await touchscreen(page) : null;
    if (finger) await finger.move([start]);
    else {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
    }
    const moveBy = async (delta: number) => {
      const point = {
        x: start.x - (horizontal ? delta : 0),
        y: start.y - (horizontal ? 0 : delta),
      };
      if (finger) await finger.move([point]);
      else await page.mouse.move(point.x, point.y);
    };
    // Cross the real 12px touch slop before reaching a calendar boundary.
    await moveBy(16);
    await expect(day("left")).toHaveText("1");
    expect(await datePulses()).toBe(1);
    await moveBy(start.length * 0.25);
    await expect(day("left")).not.toHaveText("1");
    await expect.poll(datePulses).toBe(2);
    if (finger) await finger.end();
    else await page.mouse.up();
    await expect
      .poll(() => page.locator("#timeline-view").getAttribute("data-scene-state"))
      .not.toBe("interacting");
    expect(await datePulses()).toBe(2);
  });
}
