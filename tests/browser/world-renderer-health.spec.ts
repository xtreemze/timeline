import { expect, test } from "@playwright/test";

test("unavailable graphics report an honest degraded world and leave chronology usable", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      value(this: HTMLCanvasElement, type: string, ...args: unknown[]) {
        if (/^(?:experimental-)?webgl2?$/.test(type)) return null;
        return Reflect.apply(original, this, [type, ...args]);
      },
    });
  });
  await page.goto("/lum/");
  const world = page.locator(".temporal-graph-canvas").first();
  await expect(world).toHaveAttribute("data-world-renderer-state", "failed");
  await expect(world.getByRole("alert")).toContainText("Graphics unavailable");
  await expect(world.getByRole("status")).not.toContainText(/entities visible/);
  await expect(page.locator("#timeline-surface")).toBeVisible();
  // The navigation uses the same canonical projection, not a second renderer/model.
  const outline = world.getByRole("navigation", { name: "World objects" });
  const entity = outline.locator("h2", { hasText: "Entities" })
    .locator("xpath=following-sibling::ul[1]//button").first();
  await world.getByRole("button", { name: "Browse world objects" }).click();
  await expect(outline).toBeVisible();
  await entity.click();
  await expect(entity).toHaveAttribute("aria-pressed", "true");
  await expect(world).toHaveAttribute("data-world-renderer-state", "failed");
});

test("a lost WebGL context does not leave the renderer reporting ready", async ({ page }) => {
  await page.goto("/lum/");
  const world = page.locator(".temporal-graph-canvas").first();
  await expect(world).toHaveAttribute("data-world-renderer", "webgl");
  await expect(world).toHaveAttribute("data-world-renderer-state", "ready");
  await expect(world.getByRole("status")).toContainText(/World view: [1-9]/);
  await world.locator("canvas").first().evaluate((element) => {
    if (!(element instanceof HTMLCanvasElement)) throw new Error("Missing canvas");
    const extension = element.getContext("webgl2")?.getExtension("WEBGL_lose_context");
    if (!extension) throw new Error("Context-loss certification requires WEBGL_lose_context");
    extension.loseContext();
  });
  await expect(world).toHaveAttribute("data-world-renderer-state", "failed");
  await expect(world.getByRole("alert")).toContainText("Graphics unavailable");
  await expect(world.getByRole("status")).not.toContainText(/entities visible/);
  await expect(page.locator("#timeline-surface")).toBeVisible();
});
