import { expect, type Page, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

const project = {
  version: 4,
  title: "Edit request fixture",
  categories: [{ id: "c", name: "Category", color: "#7C3AED" }],
  items: [
    { id: "e1", kind: "event", start: "2012-07-10", title: "First event", categoryId: "c" },
    { id: "e2", kind: "event", start: "2012-08-25", title: "Second event", categoryId: "c" },
  ],
  stories: [{ id: "s1", title: "Chronology", itemIds: ["e1", "e2"] }],
  entities: [],
  relationships: [],
};

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} scheme`, () => {
    test.use({ colorScheme });
    test("suggest a change builds an agent prompt", async ({ page }, info) => {
      page.on("dialog", (dialog) => dialog.accept());
      await page.goto("/lum/");
      await page.waitForFunction(
        () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
      );
      await page.locator("#import-json").setInputFiles({
        name: "fixture.lum.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(project)),
      });
      await expect(page.locator("#visible-count")).toHaveText("2 shown");
      await page
        .locator(".timeline-event-terminal[data-id='e1']")
        .first()
        .evaluate((button: HTMLButtonElement) => button.click());
      await expect(page.getByRole("button", { name: "Suggest change" })).toBeVisible();
      // Every reader footer control stays on screen on this device.
      const footer = await page
        .locator(".occurrence-reader-footer > button")
        .evaluateAll((buttons) =>
          buttons.map((button) => {
            const box = button.getBoundingClientRect();
            return { id: button.id, left: box.left, right: box.right };
          }),
        );
      const viewport = page.viewportSize()?.width ?? 0;
      for (const control of footer) {
        expect(control.left, control.id).toBeGreaterThanOrEqual(0);
        expect(control.right, control.id).toBeLessThanOrEqual(viewport);
      }
      await page.getByRole("button", { name: "Suggest change" }).click();

      const sheet = page.locator("#edit-request-sheet");
      const note = sheet.locator("textarea[name=note]");
      await note.pressSequentially("Date should be the 11th, see [E1].");
      await note.press("ArrowLeft");
      await page.keyboard.insertText(" for details");
      await expect(note).toHaveValue("Date should be the 11th, see [E1] for details.");
      await sheet.locator("input[type=file]").setInputFiles({
        name: "scan.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("evidence"),
      });
      await sheet.getByRole("button", { name: "Prepare prompt" }).click();
      const prompt = sheet.getByLabel("Prompt for the agent");
      await expect(prompt).toContainText("LUM-EDIT-REQUEST v1");
      await expect(prompt).toContainText('e1 "First event" 2012-07-10');
      await expect(prompt).toContainText("Date should be the 11th, see [E1] for details.");
      await expect(prompt).toContainText("E1 scan.txt text/plain 8B sha256:");

      // Contrast of everything inside the sheet's shadow root, against the panel it sits on.
      const low = await sheet.evaluate((host) => {
        const root = host.shadowRoot as ShadowRoot;
        const probe = document
          .createElement("canvas")
          .getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
        const rgb = (css: string): [number, number, number] => {
          probe.clearRect(0, 0, 1, 1);
          probe.fillStyle = "#000";
          probe.fillStyle = css;
          probe.fillRect(0, 0, 1, 1);
          const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
          if (r === undefined || g === undefined || b === undefined) throw new Error("Missing RGB sample.");
          return [r, g, b];
        };
        const lum = ([r, g, b]: readonly [number, number, number]) => {
          const linear = (v: number) =>
            v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
          return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
        };
        const bgOf = (el: Element): string => {
          for (let n: Element | null = el; n; n = n.parentElement) {
            const b = getComputedStyle(n).backgroundColor;
            if (!/rgba\(.*,\s*0\)|transparent/.test(b)) return b;
          }
          return "rgb(255,255,255)";
        };
        const bad: string[] = [];
        for (const el of root.querySelectorAll(".sheet *")) {
          const own = [...el.childNodes]
            .filter((n) => n.nodeType === 3)
            .map((n) => n.textContent?.trim())
            .join("");
          if (!own) continue;
          const style = getComputedStyle(el);
          const a = lum(rgb(style.color));
          const b = lum(rgb(bgOf(el)));
          const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          if (ratio < 4.5) bad.push(`${own.slice(0, 30)} ${ratio.toFixed(2)}`);
        }
        return bad;
      });
      expect(low).toEqual([]);
      await page.screenshot({
        path: `/tmp/edit-request-${colorScheme}-${info.project.name.replace(/ /g, "-")}.png`,
      });
    });
  });
}

test("targets collect across selections, can be removed, and feed the prompt", async ({ page }) => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  await page.locator("#import-json").setInputFiles({
    name: "fixture.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
  const sheet = page.locator("#edit-request-sheet");
  for (const id of ["e1", "e2"]) {
    await page
      .locator(`.timeline-event-terminal[data-id='${id}']`)
      .first()
      .evaluate((button: HTMLButtonElement) => button.click());
    await page.getByRole("button", { name: "Suggest change" }).click();
    await sheet.getByRole("button", { name: "Close" }).click();
  }
  await page
    .locator("#suggest-change-toggle")
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect(sheet.getByRole("list", { name: "About" }).getByRole("listitem")).toHaveCount(2);
  await sheet.getByRole("button", { name: /^Remove occurrence e1/ }).click();
  await expect(sheet.getByRole("list", { name: "About" }).getByRole("listitem")).toHaveCount(1);
  await sheet.locator("textarea[name=note]").fill("Check the title.");
  await sheet.getByRole("button", { name: "Prepare prompt" }).click();
  const prompt = sheet.getByLabel("Prompt for the agent");
  await expect(prompt).toContainText("occurrence e2");
  await expect(prompt).not.toContainText("occurrence e1 ");
});

test("targets do not leak across projects and stale ones are dropped", async ({ page }) => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  const load = async (fixture: unknown, shown: string) => {
    await page.locator("#import-json").setInputFiles({
      name: "fixture.lum.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(fixture)),
    });
    await expect(page.locator("#visible-count")).toHaveText(shown);
  };
  const chips = (sheet: ReturnType<Page["locator"]>) =>
    sheet.getByRole("list", { name: "About" }).getByRole("listitem");
  const sheet = page.locator("#edit-request-sheet");
  await load(project, "2 shown");
  await page
    .locator(".timeline-event-terminal[data-id='e1']")
    .first()
    .evaluate((button: HTMLButtonElement) => button.click());
  await page.getByRole("button", { name: "Suggest change" }).click();
  await expect(chips(sheet)).toHaveCount(1);
  await sheet.getByRole("button", { name: "Close" }).click();

  // Same project, e1 removed: the stale target is dropped and the editor is told.
  await load(
    {
      ...project,
      items: [project.items[1]],
      stories: [{ id: "s1", title: "Chronology", itemIds: ["e2"] }],
    },
    "1 shown",
  );
  await page
    .locator("#suggest-change-toggle")
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect(chips(sheet)).toHaveCount(0);
  await expect(sheet).toContainText("no longer in the project");
  await sheet.getByRole("button", { name: "Close" }).click();

  // Another project starts empty.
  await load({ ...project, title: "Another project" }, "2 shown");
  await page
    .locator("#suggest-change-toggle")
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect(chips(sheet)).toHaveCount(0);
  await sheet.getByRole("button", { name: "Close" }).click();

  // A prepared request is finished: reopening starts with nothing.
  await page
    .locator(".timeline-event-terminal[data-id='e2']")
    .first()
    .evaluate((button: HTMLButtonElement) => button.click());
  await page.getByRole("button", { name: "Suggest change" }).click();
  await expect(chips(sheet)).toHaveCount(1);
  await sheet.locator("textarea[name=note]").fill("Fix.");
  await sheet.getByRole("button", { name: "Prepare prompt" }).click();
  await sheet.getByRole("button", { name: "Close" }).click();
  await page
    .locator("#suggest-change-toggle")
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect(chips(sheet)).toHaveCount(0);
});

test("suggestions accept spaces and native dictation text during story navigation", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  await page.locator("#import-json").setInputFiles({
    name: "fixture.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
  await page.getByRole("group", { name: "Stories", exact: true })
    .getByRole("button", { name: "Chronology", exact: true }).click();
  await page.locator("#suggest-change-toggle").evaluate((button: HTMLButtonElement) => button.click());
  const sheet = page.locator("#edit-request-sheet");
  const note = sheet.locator("textarea[name=note]");
  const suggestions = sheet.locator("textarea[name=suggestions]");
  const playback = page.locator("#timeline-auto-toggle");
  await expect(playback).toHaveAttribute("aria-pressed", "false");
  await note.pressSequentially("Please correct this date");
  await expect(note).toHaveValue("Please correct this date");
  await expect(playback).toHaveAttribute("aria-pressed", "false");
  // Platform dictation inserts text via the native editing pipeline, without
  // requiring one keyboard event per character.
  await note.focus();
  const composingEscape = await note.evaluate((field) => field.dispatchEvent(new KeyboardEvent("keydown", {
    key: "Escape", isComposing: true, bubbles: true, composed: true, cancelable: true,
  })));
  expect(composingEscape).toBe(true);
  await expect(sheet).toBeVisible();
  await page.keyboard.insertText(" with the original record.");
  await expect(note).toHaveValue("Please correct this date with the original record.");
  await suggestions.pressSequentially("Change the title");
  await suggestions.press("Enter");
  await page.keyboard.insertText("Add a source reference");
  await expect(suggestions).toHaveValue("Change the title\nAdd a source reference");
  await suggestions.press("ArrowLeft");
  await page.keyboard.insertText("!");
  await expect(suggestions).toHaveValue("Change the title\nAdd a source referenc!e");
  await expect(playback).toHaveAttribute("aria-pressed", "false");
  await sheet.getByRole("button", { name: "Prepare prompt" }).click();
  const prompt = sheet.getByLabel("Prompt for the agent");
  await expect(prompt).toContainText("Please correct this date with the original record.");
  await expect(prompt).toContainText("Add a source referenc!e");
});
