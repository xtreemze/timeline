import { expect, test } from "@playwright/test";

const composer = "component-lab-async-composer";

interface TestHost extends HTMLElement {
  suggestions: readonly { id: string; label: string }[];
  selected: unknown[];
  value: string;
  updateComplete: Promise<boolean>;
}

test.beforeEach(async ({ page }) => {
  await page.goto("/component-lab.html");
});

test("a slow stale response never replaces a newer result", async ({ page }) => {
  const input = page.locator(`${composer} input`);
  await input.focus();
  await input.pressSequentially("a"); // slow (250ms)
  await input.pressSequentially("d"); // fast, supersedes
  const options = page.locator(`${composer} [role="option"]`);
  await expect(options).toHaveCount(2); // Ada Lovelace, Adjacency matrix
  await page.waitForTimeout(400); // past the slow response
  await expect(options).toHaveCount(2);
  await expect(input).toBeFocused();
});

test("loading and error are states, not options", async ({ page }) => {
  const input = page.locator(`${composer} input`);
  await input.focus();
  await input.pressSequentially("e");
  await expect(page.locator(`${composer} [part="status"]`)).toHaveText("Loading…");
  await expect(page.locator(`${composer} [role="option"]`)).toHaveCount(0);
  await input.fill("error");
  await input.dispatchEvent("input");
  await expect(page.locator(`${composer} [part="status"]`)).toHaveText("Lab provider failed");
  await expect(page.locator(`${composer} [role="option"]`)).toHaveCount(0);
});

test("active option is retained by id and activedescendant always resolves", async ({ page }) => {
  const input = page.locator(`${composer} input`);
  await input.focus();
  await input.pressSequentially("ad");
  const options = page.locator(`${composer} [role="option"]`);
  await expect(options).toHaveCount(2);
  await input.press("ArrowDown"); // Adjacency matrix
  const activeBefore = await input.getAttribute("aria-activedescendant");
  expect(activeBefore).toBeTruthy();
  await expect(page.locator(`${composer} #${activeBefore}`)).toHaveText(/Adjacency matrix/);
  // Host pushes a reordered, longer list while focus stays in the input.
  await page.evaluate((tag) => {
    const host = document.querySelector<TestHost>(tag);
    if (!host) throw new Error("composer missing");
    host.suggestions = [
      { id: "new", label: "Newly arrived" },
      ...host.suggestions.slice().reverse(),
    ];
  }, composer);
  await expect(options).toHaveCount(3);
  const active = await input.getAttribute("aria-activedescendant");
  await expect(page.locator(`${composer} #${active}`)).toHaveText(/Adjacency matrix/);
  await expect(input).toBeFocused();
  // Removing the active option moves to the nearest enabled one.
  await page.evaluate((tag) => {
    const host = document.querySelector<TestHost>(tag);
    if (!host) throw new Error("composer missing");
    host.suggestions = host.suggestions.filter((option) => option.id !== "adjacency-matrix");
  }, composer);
  await expect(options).toHaveCount(2);
  const moved = await input.getAttribute("aria-activedescendant");
  expect(moved).toBeTruthy();
  await expect(page.locator(`${composer} #${moved}`)).toBeVisible();
});

test("programmatic selected and value changes emit no user events", async ({ page }) => {
  const emitted = await page.evaluate(async (tag) => {
    const host = document.querySelector<TestHost>(tag);
    if (!host) throw new Error("composer missing");
    let count = 0;
    host.addEventListener("composer-input", () => count++);
    host.addEventListener("composer-selection-change", () => count++);
    host.selected = [{ id: "x", label: "Injected" }];
    host.value = "inj";
    await host.updateComplete;
    return count;
  }, composer);
  expect(emitted).toBe(0);
  await expect(page.locator(`${composer} .chip`)).toHaveText("Injected");
});
