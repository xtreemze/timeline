import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] }, colorScheme: "dark" });

const project = {
  version: 4,
  title: "Viewer search fixture",
  categories: [{ id: "c", name: "Test", color: "#7C3AED" }],
  items: [
    { id: "arrival", kind: "event", start: "2012-07-10", title: "Harbor arrival", categoryId: "c" },
  ],
  stories: [],
  entities: [
    { id: "pilot", type: "person", name: "Álvaro Marín", alternateNames: ["The Navigator"] },
    { id: "station", type: "organization", name: "North Station" },
  ],
  relationships: [
    {
      id: "route",
      subjectId: "pilot",
      objectId: "station",
      predicate: "contacts",
      itemIds: ["arrival"],
    },
  ],
};

test("Browse finds local nodes and edges without opening the editor", async ({ page }, info) => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.locator("#import-json").setInputFiles({
    name: "viewer-search.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator("#visible-count")).toHaveText("1 shown");
  const shell = page.locator("#app-shell");
  await expect(shell).toHaveAttribute("data-reading", "true");
  await page.getByRole("button", { name: "Browse timeline", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Search nodes and edges" });
  await expect(search).toBeVisible();
  await search.fill("zzzzzzzz");
  await expect(
    page.getByRole("status").filter({ hasText: "No matching nodes or edges in this project." }),
  ).toBeVisible();
  await expect(page.locator("#visible-count")).toHaveText("1 shown");

  await search.fill("alvrao");
  const node = page.getByRole("button", { name: /Álvaro Marín.*Node/ });
  await expect(node).toBeVisible();
  await search.press("Enter");
  await expect(node).toHaveAttribute("aria-current", "true");

  await search.fill("navigtor");
  await expect(node).toBeVisible();
  await search.fill("contatcs north stat");
  const edge = page.getByRole("button", { name: /Álvaro Marín contacts North Station.*Edge/ });
  await edge.click();
  await expect(edge).toHaveAttribute("aria-current", "true");
  await expect(shell).toHaveAttribute("data-composer-open", "false");
  await expect(page.locator("#control-panel")).toBeHidden();
  if (info.project.name === "Mobile Chrome") {
    await page.screenshot({ path: info.outputPath("viewer-search-dark-phone.png") });
  }
  await page.getByRole("button", { name: "View Harbor arrival", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Event details" })).toBeVisible();
  await expect(page.locator("#occurrence-reader-title")).toHaveText("Harbor arrival");
  await expect(page.locator("#occurrence-reader-edit")).toBeHidden();
  await expect(shell).toHaveAttribute("data-composer-open", "false");

  await page.locator("#occurrence-reader-close").click();
  await page.locator("#import-json").setInputFiles({
    name: "second-project.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ ...project, title: "Second project", entities: [], relationships: [] }),
    ),
  });
  await expect(page.locator("#timeline-title")).toHaveValue("Second project");
  await expect(page.locator("#viewer-graph-results li")).toHaveCount(0);
  await page.getByRole("button", { name: "Browse timeline", exact: true }).click();
  await expect(search).toHaveValue("");
  await search.fill("alvaro");
  await expect(page.locator("#viewer-graph-status")).toHaveText(
    "No matching nodes or edges in this project.",
  );
});
