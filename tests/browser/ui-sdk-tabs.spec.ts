import { expect, type Locator, type Page, test } from "@playwright/test";

const pageErrors: string[] = [];

test.beforeEach(async ({ page }) => {
  pageErrors.length = 0;
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.addInitScript(() => localStorage.setItem("lum:editing", "on"));
  await page.goto("/lum/");
  await expect(page.locator("#project-menu-toggle")).toBeVisible();
});

test.afterEach(() => expect(pageErrors).toEqual([]));

/** The WAI-ARIA tabs pattern: arrows wrap, Home and End jump, one tab stop, one linked panel. */
async function expectTabsPattern(page: Page, list: Locator, names: readonly string[]) {
  const tab = (name: string) => list.getByRole("tab", { name, exact: true });
  const [first = "", second = ""] = names;
  const last = names.at(-1) ?? "";
  await expect(list).toHaveAttribute("role", "tablist");
  await tab(first).focus();
  const steps = [
    ["ArrowRight", second],
    ["End", last],
    ["ArrowRight", first],
    ["ArrowLeft", last],
    ["Home", first],
  ] as const;
  for (const [key, name] of steps) {
    await page.keyboard.press(key);
    await expect(tab(name)).toBeFocused();
    await expect(tab(name)).toHaveAttribute("aria-selected", "true");
    await expect(list.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
    const panelId = await tab(name).getAttribute("aria-controls");
    const panel = page.locator(`[id="${panelId}"]`);
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAttribute("role", "tabpanel");
    await expect(panel).toHaveAccessibleName(name);
  }
}

test("editor tabs follow the tabs pattern", async ({ page }) => {
  await page.locator("#editor-toggle").click();
  const list = page.locator("#control-panel [role=tablist]");
  await expect(list).toBeVisible();
  await expectTabsPattern(page, list, ["Items", "Stories", "Categories", "Graph"]);
  await expect(page.locator("#control-panel [role=tabpanel]:visible")).toHaveCount(1);

  await list.getByRole("tab", { name: "Graph" }).click();
  await expect(page.locator("#panel-graph")).toBeVisible();
  await expect(page.locator("#editor-surface-title")).toHaveText("Edit graph data");
});

test("investigation tabs follow the tabs pattern", async ({ page }) => {
  await page.locator("#investigation-workspace-toggle").click();
  const list = page.getByRole("tablist", { name: "Investigation views" });
  await expect(list).toBeVisible();
  await expect(list.getByRole("tab", { name: "Matrix" })).toBeFocused();
  await expectTabsPattern(page, list, [
    "Matrix",
    "Review",
    "Enquiries",
    "Assumptions",
    "Quality",
    "Indicators",
  ]);
});

test("example scenario tabs follow the tabs pattern and share one stage", async ({ page }) => {
  await page.goto("/");
  const list = page.getByRole("tablist", { name: "Example scenarios" });
  await expect(list).toBeVisible();
  await expectTabsPattern(page, list, [
    "Historical research",
    "Incident review",
    "Fiction continuity",
    "Decision archaeology",
  ]);
  await list.getByRole("tab", { name: "Fiction continuity" }).click();
  await expect(page.locator("[data-example-stage]")).toHaveAccessibleName("Fiction continuity");
});
