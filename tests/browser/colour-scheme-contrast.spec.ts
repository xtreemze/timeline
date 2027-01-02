import { expect, type Page, test } from "@playwright/test";

// QA gate: every piece of reading-mode text keeps WCAG AA contrast against its
// own background, in both the light and the dark colour scheme. New panels get
// checked automatically because the audit walks every visible text element in
// the reader's chrome rather than a list of known selectors.
test.use({ storageState: { cookies: [], origins: [] } });

const project = {
  version: 4,
  title: "Contrast fixture",
  categories: [{ id: "fraud", name: "Orchard property fraud", color: "#7C3AED" }],
  items: [
    {
      id: "e1",
      kind: "event",
      start: "2012-07-10",
      title: "49 property donations in 45 days",
      description: "Charged conduct.\n\nDate note: shown as a point at its start.",
      categoryId: "fraud",
      tags: [{ label: "Fraud" }, { label: "State or court record states it" }],
    },
    { id: "e2", kind: "event", start: "2012-08-25", title: "Second event", categoryId: "fraud" },
  ],
  stories: [
    { id: "s1", title: "Master chronology", itemIds: ["e1", "e2"] },
    { id: "s2", title: "Fraud", itemIds: ["e1"] },
  ],
  entities: [
    { id: "mp", type: "organization", name: "Ministerio Público" },
    { id: "acc", type: "person", name: "The accused" },
  ],
  relationships: [
    { id: "r1", subjectId: "mp", objectId: "acc", predicate: "charges", itemIds: ["e1"] },
  ],
};

interface Finding {
  readonly text: string;
  readonly ratio: number;
  readonly required: number;
  readonly color: string;
  readonly background: string;
}

/** Text elements inside the reading chrome whose contrast falls below WCAG AA. */
function auditContrast(page: Page, rootSelector: string): Promise<Finding[]> {
  return page.evaluate((selector) => {
    const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!probe) throw new Error("No 2D canvas.");
    const rgba = (css: string): [number, number, number, number] => {
      probe.clearRect(0, 0, 1, 1);
      probe.fillStyle = "#000";
      probe.fillStyle = css;
      probe.fillRect(0, 0, 1, 1);
      const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
      if (r === undefined || g === undefined || b === undefined)
        throw new Error("Missing RGB sample.");
      const alpha = /rgba?\([^)]*,\s*([\d.]+)\)|\/\s*([\d.]+)\)/.exec(css);
      const a = alpha ? Number(alpha[1] ?? alpha[2]) : css === "transparent" ? 0 : 1;
      return [r, g, b, a];
    };
    const luminance = ([r, g, b]: readonly [number, number, number, number]) => {
      const linear = (channel: number) => {
        const value = channel / 255;
        return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    };
    const backgroundOf = (element: Element): string => {
      for (let node: Element | null = element; node; node = node.parentElement) {
        const background = getComputedStyle(node).backgroundColor;
        if (rgba(background)[3] >= 0.5) return background;
      }
      return getComputedStyle(document.body).backgroundColor;
    };
    const findings: Finding[] = [];
    for (const root of document.querySelectorAll(selector)) {
      for (const element of [root, ...root.querySelectorAll("*")]) {
        const ownText = [...element.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent?.trim() ?? "")
          .join(" ")
          .trim();
        if (!ownText) continue;
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        if (rect.width <= 1 || rect.height <= 1 || style.visibility === "hidden") continue;
        if (Number(style.opacity) === 0 || element.closest("[hidden], :disabled")) continue;
        const background = backgroundOf(element);
        const fg = luminance(rgba(style.color));
        const bg = luminance(rgba(background));
        const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
        const size = Number.parseFloat(style.fontSize);
        const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
        const required = large ? 3 : 4.5;
        if (ratio < required) {
          findings.push({
            text: ownText.slice(0, 40),
            ratio: Math.round(ratio * 100) / 100,
            required,
            color: style.color,
            background,
          });
        }
      }
    }
    return findings;
  }, rootSelector);
}

const READING_CHROME = [
  "#hosted-reader",
  ".timeline-project-heading",
  ".timeline-viewport-dates",
  "#reading-hint",
  "#status.visible",
  "#occurrence-reader",
  ".media-explorer",
  ".app-tool-dock",
  "#project-menu",
  "#hosted-account-dialog",
  ".app-browser-panel",
  ".viewer-graph-search",
  "#guide-panel",
  "#timeline-playback-progress",
  "#journey-routes",
  ".timeline-cluster-members",
  ".world-renderer-notice",
  "luum-embed-geographic",
  "luum-embed-chips",
].join(", ");

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} scheme`, () => {
    test.use({ colorScheme });

    test("reading chrome text meets WCAG AA contrast", async ({ page, isMobile }, testInfo) => {
      page.on("dialog", (dialog) => dialog.accept());
      await page.goto("/lum/");
      await page.waitForFunction(
        () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
      );
      await page.locator("#import-json").setInputFiles({
        name: "contrast.lum.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(project)),
      });
      await expect(page.locator("#visible-count")).toHaveText("2 shown");
      expect(await auditContrast(page, READING_CHROME)).toEqual([]);

      await page.getByRole("button", { name: "Project actions" }).click();
      await expect(page.getByRole("menu", { name: "Project actions" })).toBeVisible();
      expect(await auditContrast(page, READING_CHROME)).toEqual([]);
      await page.getByRole("menuitem", { name: "Account" }).click();
      const account = page.getByRole("dialog", { name: "Account" });
      await expect(account).toBeVisible();
      expect(await auditContrast(page, READING_CHROME)).toEqual([]);
      await account.getByRole("button", { name: "Close" }).click();

      await page.getByRole("button", { name: "Browse timeline", exact: true }).click();
      await expect(page.locator(".app-browser-panel")).toBeVisible();
      await page.getByRole("searchbox", { name: "Search nodes and edges" }).fill("publico");
      await expect(page.locator("#viewer-graph-results li").first()).toBeVisible();
      expect(await auditContrast(page, READING_CHROME)).toEqual([]);
      await page.locator("#timeline-browser-close").click();

      await page.locator("#story-strip").getByRole("button", { name: "Master chronology" }).click();
      await page.getByRole("button", { name: "Play slideshow" }).click();
      const progress = page.locator("#timeline-playback-progress");
      await expect(progress).toBeVisible();
      await expect(page.locator("#reading-hint")).toBeHidden();
      const notice = await page
        .locator("#status.visible")
        .boundingBox({ timeout: 500 })
        .catch(() => null);
      const playback = await progress.boundingBox();
      if (notice && playback) expect(notice.y).toBeGreaterThanOrEqual(playback.y + playback.height);
      expect(await auditContrast(page, READING_CHROME)).toEqual([]);
      if (isMobile) await page.screenshot({ path: testInfo.outputPath("playback-contrast.png") });
      await page.getByRole("button", { name: "Exit story", exact: true }).click();
      await expect(progress).toBeHidden();

      await page
        .locator(".timeline-event-terminal[data-id='e1']")
        .first()
        .evaluate((button: HTMLButtonElement) => button.click());
      await expect(page.getByRole("complementary", { name: "Event details" })).toBeVisible();
      expect(await auditContrast(page, READING_CHROME)).toEqual([]);
      if (isMobile)
        await page.screenshot({ path: testInfo.outputPath("event-detail-contrast.png") });
    });
  });
}
