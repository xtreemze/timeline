import { expect, test } from "@playwright/test";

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
      await page.getByRole("button", { name: "Suggest change" }).click();

      const sheet = page.locator("#edit-request-sheet");
      await sheet.locator("textarea[name=note]").fill("Date should be the 11th, see [E1].");
      await sheet.locator("input[type=file]").setInputFiles({
        name: "scan.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("evidence"),
      });
      await sheet.getByRole("button", { name: "Prepare prompt" }).click();
      const prompt = sheet.getByLabel("Prompt for the agent");
      await expect(prompt).toContainText("LUM-EDIT-REQUEST v1");
      await expect(prompt).toContainText('e1 "First event" 2012-07-10');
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
