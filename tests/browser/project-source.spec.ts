import { expect, type Page, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

const output = "build/master.lum.json";
const project = (title: string) => ({
  version: 4,
  title,
  categories: [{ id: "timeline", name: "Timeline", color: "#64748b" }],
  items: [{ id: "start", kind: "event", start: "2026-01-01", title, categoryId: "timeline" }],
});

async function openSource(page: Page) {
  await page.getByRole("button", { name: "Project actions" }).click();
  await page.getByRole("menuitem", { name: /Project source/ }).click();
  return page.getByRole("dialog", { name: "Project source" });
}

async function expectProject(page: Page, title: string) {
  await page.waitForFunction(
    (name) => Reflect.get(globalThis, "TimelineAgentAPI")?.getProject().title === name,
    title,
  );
}

test("a repository build reloads on startup after its file is replaced", async ({ page }) => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.addInitScript(() => {
    Reflect.set(window, "showDirectoryPicker", () => navigator.storage.getDirectory());
  });
  await page.goto("/lum/");
  async function writeBuild(title: string, replace: boolean) {
    await page.evaluate(
      async ({ file, replace }) => {
        const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("build", {
          create: true,
        });
        if (replace) await folder.removeEntry("master.lum.json");
        const handle = await folder.getFileHandle("master.lum.json", { create: true });
        const writer = await handle.createWritable();
        await writer.write(JSON.stringify(file));
        await writer.close();
      },
      { file: project(title), replace },
    );
  }
  await writeBuild("Repository revision one", false);
  const dialog = await openSource(page);
  await dialog.getByLabel("Project file path inside the folder").fill(output);
  await dialog.getByRole("button", { name: "Choose folder" }).click();
  await expectProject(page, "Repository revision one");
  await expect(dialog).toBeHidden();
  // The folder grant is in IndexedDB. A lost workspace should reopen the same build.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expectProject(page, "Repository revision one");
  await writeBuild("Repository revision two rebuilt", true);
  await page.reload();
  await expectProject(page, "Repository revision two rebuilt");
  await writeBuild("Repository revision three rebuilt", true);
  const recheck = await openSource(page);
  await recheck.getByRole("button", { name: "Check now" }).click();
  await expect(recheck.getByRole("status")).toHaveText("A project update is available.");
  await expectProject(page, "Repository revision two rebuilt");
  await recheck.getByRole("button", { name: "Open update" }).click();
  await expectProject(page, "Repository revision three rebuilt");
});

test("online source updates wait for approval when the workspace has edits", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name.includes("Mobile"))
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  let revision = 1;
  await page.route("**/generated/master.lum.json", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      headers: { ETag: `"${revision}"` },
      body:
        route.request().method() === "HEAD"
          ? undefined
          : JSON.stringify(project(`Online revision ${revision}`)),
    });
  });
  const dialogs: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogs.push(dialog.message());
    await dialog.accept();
  });
  await page.goto("/lum/");
  const settings = await openSource(page);
  await settings.getByLabel("Online project file URL").fill("/generated/master.lum.json");
  await settings.getByRole("button", { name: "Link online file" }).click();
  await expectProject(page, "Online revision 1");
  await expect(settings).toBeHidden();
  dialogs.length = 0;
  revision = 2;
  await page.reload();
  await expectProject(page, "Online revision 2");
  expect(dialogs).toEqual([]);
  await page.evaluate((title) => {
    const api = Reflect.get(globalThis, "TimelineAgentAPI");
    const state = api.getProject();
    api.replaceProject({ ...state, title });
  }, "Local edit");
  await expectProject(page, "Local edit");
  revision = 3;
  await page.reload();
  await expectProject(page, "Local edit");
  await expect(page.getByRole("button", { name: "Project actions" })).toBeVisible();
  const update = await openSource(page);
  await expect(update.getByRole("status")).toHaveText("A project update is available.");
  if (testInfo.project.name === "Mobile Chrome") {
    await page.screenshot({ path: testInfo.outputPath("linked-project-dark.png") });
  }
  await update.getByRole("button", { name: "Open update" }).click();
  await expectProject(page, "Online revision 3");
  expect(dialogs).toHaveLength(1);
});
