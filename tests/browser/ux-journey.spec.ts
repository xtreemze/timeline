import { expect, type Locator, type Page, test } from "@playwright/test";

// Verify the control before Playwright has a chance to scroll it into view.
async function reachable(target: Locator) {
  await expect(target).toBeInViewport({ ratio: 1 });
  await expect
    .poll(
      () =>
        target.evaluate((node) => {
          const rect = node.getBoundingClientRect();
          return node.contains(
            document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
          );
        }),
      { message: "The visible control must own its centre hit target" },
    )
    .toBe(true);
}

async function viewport(page: Page, size: { width: number; height: number }) {
  await expect
    .poll(() =>
      page.evaluate(() => ({
        width: innerWidth,
        height: innerHeight,
        overflowX: document.documentElement.scrollWidth - innerWidth,
        overflowY: document.documentElement.scrollHeight - innerHeight,
      })),
    )
    .toEqual({ ...size, overflowX: 0, overflowY: 0 });
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme, storageState: { cookies: [], origins: [] } });
    test("Browse keeps a story usable across rotation and reload", async ({
      page,
      isMobile,
      hasTouch,
    }, info) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const size = page.viewportSize();
      if (!size) throw new Error("Expected an emulated viewport");
      const activate = (control: Locator) => (hasTouch ? control.tap() : control.click());
      const capture = async (name: string) =>
        info.attach(name, { body: await page.screenshot(), contentType: "image/png" });
      await page.goto("/lum/");
      await expect(page.locator("#reading-hint")).toBeVisible();
      await viewport(page, size);
      await capture("first visit");
      const browse = page.getByRole("button", { name: "Browse timeline", exact: true });
      await reachable(browse);
      await activate(browse);
      const sheet = page.locator("#timeline-browser-sheet");
      await expect(sheet).toBeVisible();
      const rotated = isMobile || hasTouch ? { width: size.height, height: size.width } : size;
      await page.setViewportSize(rotated);
      await viewport(page, rotated);
      await reachable(page.locator("#timeline-browser-close"));
      const story = sheet.locator(".browser-story-card").last();
      const title = await story.locator("strong").innerText();
      expect(title.trim()).not.toBe("");
      await activate(story);
      await expect(sheet).toBeHidden();
      await expect(page.locator("#app-shell")).toBeVisible();
      await expect(page.locator("#story-focus-title")).toHaveText(title);
      await expect(page.locator("#occurrence-composer")).not.toHaveAttribute("active", "");
      await page.setViewportSize(size);
      await viewport(page, size);
      const next = page.locator("#story-next");
      await reachable(next);
      await activate(next);
      const position = page.locator("#story-focus-position");
      await expect(position).toHaveText(/^2 \/ \d+$/);
      await expect(page).toHaveURL(/#\/view\/1\//);
      await capture("second step");
      await page.reload();
      await expect(page.locator("#story-focus-title")).toHaveText(title);
      await expect(position).toHaveText(/^2 \/ \d+$/);
      await viewport(page, size);
      await expect(page.locator("#occurrence-composer")).not.toHaveAttribute("active", "");
      expect(errors).toEqual([]);
    });
  });
}
