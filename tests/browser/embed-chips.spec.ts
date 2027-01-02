import { expect, test } from "@playwright/test";

test("ordinary embed offers canonical Lūm chips without optional geography", async ({ page }) => {
  await page.route("/embed-chip-fixture.html", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><luum-embed-chips></luum-embed-chips><script type="module" src="/embed-entry.ts"></script>',
    }),
  );
  await page.goto("/embed-chip-fixture.html");
  await page.evaluate(() => customElements.whenDefined("luum-embed-timeline"));
  expect(await page.evaluate(() => Boolean(customElements.get("luum-embed-chips")))).toBe(true);
  expect(await page.evaluate(() => Boolean(customElements.get("luum-embed-geographic")))).toBe(
    false,
  );
});

import type { LuumEmbedChipsElement } from "../../site/components/reusable/embed-chips.ts";
import type { LuumEmbedTimelineElement } from "../../site/components/reusable/embed-timeline.ts";

for (const colorScheme of ["light", "dark"] as const) {
  test(`shared chip geometry, native selection and independent statistics timeline: ${colorScheme}`, async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.route("/embed-chip-stats.html", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
      <style>@media(prefers-color-scheme:dark){body{--luum-embed-paper:#202124;--luum-embed-panel:#36383b;--luum-embed-ink:#f3f5f7;--luum-embed-muted:#c4c7cc;--luum-embed-line:#a7aab0;--luum-embed-accent:#7eeec4;--luum-embed-focus:#7eeec4;--luum-embed-shadow:none}}</style>
      <luum-embed-chips></luum-embed-chips><luum-embed-timeline></luum-embed-timeline><output hidden>[]</output><script type="module" src="/embed-entry.ts"></script>`,
      }),
    );
    await page.goto("/embed-chip-stats.html");
    await page.evaluate(async () => {
      await customElements.whenDefined("luum-embed-chips");
      const chips = document.querySelector<LuumEmbedChipsElement>("luum-embed-chips");
      const timeline = document.querySelector<LuumEmbedTimelineElement>("luum-embed-timeline");
      const output = document.querySelector("output");
      if (!chips || !timeline || !output) throw new Error("Missing independent embed");
      chips.items = [
        { id: "sample", label: "Samples", kind: "action", tone: "neutral" },
        { id: "daily", label: "Daily", kind: "action", tone: "positive" },
        { id: "unknown", label: "Sensor unknown", kind: "status", tone: "unknown" },
        { id: "unsupported", label: "Unavailable", kind: "action", disabled: true },
      ];
      timeline.items = [
        { id: "s1", label: "7 samples", timeLabel: "Day one" },
        { id: "s2", label: "9 samples", timeLabel: "Day two" },
      ];
      const events: unknown[] = [];
      chips.addEventListener("luum-embed-chip-toggle", (event) => {
        const detail = (event as CustomEvent).detail;
        events.push(detail);
        output.textContent = JSON.stringify(events);
        if (detail.id === "daily") timeline.selectedId = detail.selected ? "s2" : "s1";
      });
      await chips.updateComplete;
      await timeline.updateComplete;
    });
    const chips = page.locator("luum-embed-chips"),
      timeline = page.locator("luum-embed-timeline");
    const daily = chips.getByRole("button", { name: "Daily" });
    await expect(daily).toHaveCSS("font-size", "14px");
    const ink = colorScheme === "dark" ? "rgb(243, 245, 247)" : "rgb(33, 29, 20)";
    await expect(daily).toHaveCSS("color", ink);
    // Host typography tokens override standalone defaults without changing hit geometry.
    await chips.evaluate((el) => el.style.setProperty("--text-sm", "16px"));
    await expect(daily).toHaveCSS("font-size", "16px");
    await chips.evaluate((el) => el.style.removeProperty("--text-sm"));
    await expect(daily).toHaveCSS("font-size", "14px");
    await expect(chips.getByRole("button", { name: "Unavailable" })).toBeDisabled();
    await expect(chips.getByRole("button", { name: "Sensor unknown" })).toHaveCount(0);
    if (testInfo.project.use.hasTouch) await daily.tap();
    else await daily.press("Space");
    await expect(daily).toHaveAttribute("aria-pressed", "true");
    await expect(timeline.getByRole("button", { name: "Day two 9 samples" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(
      await daily.evaluate((element) => {
        const b = element.getBoundingClientRect(),
          icon = element.querySelector(".semantic-icon");
        if (!icon) throw new Error("Missing canonical leading icon");
        const i = icon.getBoundingClientRect(),
          radius = b.height / 2;
        return [
          b.height,
          Math.abs(i.left + i.width / 2 - b.left - radius),
          Math.abs(i.top + i.height / 2 - b.top - radius),
          parseFloat(getComputedStyle(element).borderTopLeftRadius) >= radius - 0.5,
        ];
      }),
    ).toEqual([44, 0, 0, true]);
    await daily.focus();
    await chips.evaluate(async (element: LuumEmbedChipsElement) => {
      const item = element.items.find((i) => i.id === "daily");
      if (!item) throw new Error("Missing retained chip");
      element.items = [
        { ...item, label: "Daily totals" },
        ...element.items.filter((i) => i.id !== "daily"),
      ];
      element.selectedIds = ["daily", "sample"];
      await element.updateComplete;
    });
    const updated = chips.getByRole("button", { name: "Daily totals" });
    await expect(updated).toBeFocused();
    await expect(updated).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("output")).toHaveText('[{"id":"daily","selected":true}]');
    await chips.evaluate(async (element: LuumEmbedChipsElement) => {
      const stale = element.shadowRoot?.querySelector<HTMLButtonElement>('[value="daily"]');
      if (!stale) throw new Error("Missing earlier chip");
      element.items = element.items.filter((i) => i.id !== "daily");
      element.selectedIds = ["sample"];
      stale.click();
      await element.updateComplete;
    });
    await expect(updated).toHaveCount(0);
    await expect(page.locator("output")).toHaveText('[{"id":"daily","selected":true}]');
    await expect(chips.getByRole("button", { name: "Samples" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await chips.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(
      true,
    );
    await page.screenshot({
      path: testInfo.outputPath(`chips-${colorScheme}.png`),
      fullPage: true,
    });
    await expect(page.locator("luum-embed-geographic")).toHaveCount(0);
  });
}
