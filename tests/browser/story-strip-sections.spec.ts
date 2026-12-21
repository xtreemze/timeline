import { expect, test } from "@playwright/test";

const graph = { layout: "generations", entityIds: ["a", "b"], descent: ["owns"] };
const project = {
  version: 4,
  title: "Channel survey",
  categories: [{ id: "c", name: "Survey", color: "#2563EB" }],
  entities: ["a", "b"].map((id) => ({ id, type: "organization", name: "Team " + id })),
  relationships: [{ id: "r", subjectId: "a", objectId: "b", predicate: "owns", itemIds: ["e"] }],
  items: [{ id: "e", kind: "event", start: "2000-01-01", title: "Launch", categoryId: "c" }],
  stories: [
    { id: "one", title: "Story: First survey", itemIds: ["e"] },
    { id: "two", title: "Journey: Passage", itemIds: ["e"] },
    { id: "three", title: "Organization: West", itemIds: ["e"], extensions: { graph } },
    { id: "four", title: "Structure: East", itemIds: ["e"], extensions: { graph } },
    {
      id: "five",
      title: "Compare teams",
      itemIds: ["e"],
      extensions: { graph, comparisonPreset: true },
    },
    { id: "six", title: "Journey through records", itemIds: ["e"] },
    { id: "seven", title: "An organization: notes", itemIds: ["e"] },
  ],
};

test.use({ storageState: { cookies: [], origins: [] } });
for (const colorScheme of ["light", "dark"] as const) {
  test(`scroll track and chips distinguish four sections in ${colorScheme}`, async ({
    page,
  }, info) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto("/lum/");
    await page.waitForFunction(
      () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
    );
    await page.locator("#import-json").setInputFiles({
      name: "survey.lum.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(project)),
    });
    const strip = page.locator("#story-strip");
    await expect(strip.getByRole("button", { name: "Guide", exact: true })).toBeVisible();
    await expect(strip.getByRole("group", { name: "Journeys" }).getByRole("button")).toHaveText([
      "Passage",
      "Journey through records",
    ]);
    await expect(strip.getByRole("group", { name: "Stories" }).getByRole("button")).toHaveText([
      "First survey",
      "An organization: notes",
    ]);
    const structures = strip.getByRole("group", { name: "Structures" });
    await expect(structures.getByRole("button")).toHaveText(["West", "East"]);
    await expect(strip.getByText("Compare teams")).toHaveCount(0);
    const sections = await strip.locator(".story-strip-group").evaluateAll((groups) =>
      groups.map((group) => {
        const chip = group.querySelector("button");
        const icon = chip?.querySelector("svg[aria-hidden=true]");
        if (!chip || !icon) throw new Error("Missing section icon");
        return {
          icon: icon.innerHTML,
          tint: getComputedStyle(chip).backgroundColor,
          track: getComputedStyle(group).borderBottomColor,
          width: getComputedStyle(group).borderBottomWidth,
          stroke: getComputedStyle(icon).color,
        };
      }),
    );
    expect(sections).toHaveLength(4);
    for (const key of ["icon", "tint", "track"] as const) {
      expect(new Set(sections.map((section) => section[key])).size).toBe(4);
    }
    for (const section of sections) {
      expect(section.width).not.toBe("0px");
      expect(section.track).toBe(section.stroke);
    }
    expect(
      await strip.evaluate((element) => {
        const heading = element.closest(".timeline-project-heading")?.getBoundingClientRect();
        const rect = element.getBoundingClientRect();
        return heading && rect.bottom <= heading.bottom && rect.top >= heading.top;
      }),
    ).toBe(true);
    const east = structures.getByRole("button", { name: "East" });
    await east.scrollIntoViewIfNeeded();
    await east.click();
    await expect(east).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({ path: info.outputPath("sections-" + colorScheme + ".png") });
    await east.click();
    await expect(east).toHaveAttribute("aria-pressed", "false");
  });
}
