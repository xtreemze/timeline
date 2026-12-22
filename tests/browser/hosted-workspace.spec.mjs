import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { documentDigest } from "../../site/hosted/hosted-client.mjs";

const origin = "https://lum.example.test";
const issuer = "https://identity.example.test/realms/lum";
const projectKey = "public-fixture";
const document = (label) => ({
  projectKey,
  revision: 1,
  project: { entities: [{ id: "fixture-entity", label }], relationships: [], occurrences: [] },
});
const snapshot = async (revision, content) => ({
  projectKey,
  revision,
  savedAt: "2026-01-01T00:00:00Z",
  document: content,
  digest: await documentDigest(content),
});
// Only UI fixture. Actual private deployment uses the pinned official Keycloak adapter.
const fakeKeycloak = `
export default class {
  authenticated = false;
  async init() { return false; }
  async login() { this.authenticated = true; this.token = "synthetic-token"; }
  async updateToken() {}
  async logout() { this.authenticated = false; this.token = undefined; }
  async clearToken() { this.authenticated = false; this.token = undefined; }
}
`;
const root = new URL("../../site/hosted/", import.meta.url);

async function fixture(
  page,
  { conflict = false, content = document("Original public fixture") } = {},
) {
  const calls = [];
  let central = await snapshot(12, content);
  await page.route(origin + "/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/hosted/") {
      const html = await readFile(new URL("index.html", root), "utf8");
      await route.fulfill({
        contentType: "text/html",
        body: html.replaceAll("%AUTH_ORIGIN%", new URL(issuer).origin),
      });
      return;
    }
    if (pathname === "/hosted/config.json") {
      await route.fulfill({ json: { appOrigin: origin, issuer } });
      return;
    }
    if (pathname === "/hosted/vendor/keycloak.js") {
      await route.fulfill({ contentType: "text/javascript", body: fakeKeycloak });
      return;
    }
    if (
      ["/hosted/workspace.mjs", "/hosted/hosted-client.mjs", "/hosted/workspace.css"].includes(
        pathname,
      )
    ) {
      const body = await readFile(new URL(pathname.split("/").at(-1), root), "utf8");
      await route.fulfill({
        contentType: pathname.endsWith(".css") ? "text/css" : "text/javascript",
        body,
      });
      return;
    }
    if (pathname === "/v1/projects") {
      await route.fulfill({ status: 404, json: {} });
      return;
    }
    if (pathname === "/v1/projects/" + projectKey + "/snapshot") {
      const request = route.request();
      calls.push({
        method: request.method(),
        authorization: request.headers().authorization,
        body: request.postDataJSON(),
      });
      if (request.method() === "PUT") {
        if (conflict) {
          await route.fulfill({ status: 409, json: { error: "revision-conflict" } });
          return;
        }
        central = await snapshot(central.revision + 1, request.postDataJSON().document);
      }
      await route.fulfill({ json: central });
      return;
    }
    await route.abort();
  });
  return calls;
}

for (const colorScheme of ["light", "dark"]) {
  test.describe(colorScheme + " hosted transfer", () => {
    test.use({ colorScheme, storageState: { cookies: [], origins: [] } });
    test("explicit verified download, candidate review and revision-bound publication", async ({
      page,
      isMobile,
    }, testInfo) => {
      const calls = await fixture(page);
      await page.goto(origin + "/hosted/");
      await expect(page.getByRole("status")).toContainText("Sign in");
      await expect(page.getByRole("textbox", { name: "Project key" })).toBeDisabled();
      expect(calls).toHaveLength(0);
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.getByRole("textbox", { name: "Project key" }).fill(projectKey);
      await page.getByRole("button", { name: "Load revision" }).click();
      await expect(page.locator("#central-revision")).toHaveText("12");
      expect(calls[0].authorization).toBe("Bearer synthetic-token");
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Download .lum.json" }).click(),
      ]);
      expect(download.suggestedFilename()).toBe(projectKey + ".r12.lum.json");
      expect(JSON.parse(await readFile(await download.path(), "utf8"))).toEqual(
        document("Original public fixture"),
      );
      const candidate = document("Revised public fixture");
      await page.locator("#project-file").setInputFiles({
        name: "public-fixture.lum.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(candidate)),
      });
      await page.getByRole("button", { name: "Review file" }).click();
      await expect(page.locator("#review-digest")).toHaveText(await documentDigest(candidate));
      await expect(page.getByRole("button", { name: "Publish reviewed revision" })).toBeDisabled();
      expect(calls).toHaveLength(1);
      if (isMobile && colorScheme === "dark") {
        await page.screenshot({
          path: testInfo.outputPath("private-workspace-dark-mobile.png"),
          fullPage: true,
        });
      }
      await page
        .getByRole("checkbox", { name: "I reviewed this document and target revision." })
        .check();
      await page.getByRole("button", { name: "Publish reviewed revision" }).click();
      await expect(page.locator("#central-revision")).toHaveText("13");
      expect(calls[1].body).toEqual({ expectedRevision: 12, document: candidate });
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page.locator("#central")).toBeHidden();
      await expect(page.locator("#hosted-reader")).toBeHidden();
      await expect(page.locator("#reading-entries")).toBeEmpty();
      await expect(page.locator("#central-key")).toBeEmpty();
      await expect(page.getByRole("textbox", { name: "Project key" })).toBeDisabled();
    });

    test("read verified stories in memory and discard the rendered text", async ({
      page,
      isMobile,
    }, testInfo) => {
      const content = document("Fixture");
      content.project.stories = [
        { title: "First story", description: "<img src=x>", occurrenceIds: ["a"] },
      ];
      content.project.occurrences = [{ id: "a", title: "A statement", sourceIds: ["s"] }];
      content.project.sources = [{ id: "s", title: "Public record" }];
      const calls = await fixture(page, { content });
      await page.goto(origin + "/hosted/");
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.getByRole("textbox", { name: "Project key" }).fill(projectKey);
      await page.getByRole("button", { name: "Load revision" }).click();
      const reader = page.locator("#hosted-reader");
      await expect(reader).toContainText("First story");
      await expect(reader).toContainText("<img src=x>");
      await expect(reader.locator("img")).toHaveCount(0);
      await expect(reader).toContainText("Public record");
      if (isMobile && colorScheme === "dark") {
        await reader.screenshot({ path: testInfo.outputPath("reader-dark-mobile.png") });
      }
      await page.getByRole("button", { name: "Next section" }).click();
      await expect(reader).toContainText("All entries");
      await expect(reader).not.toContainText("First story");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.getByRole("button", { name: "Clear preview" }).click();
      await expect(reader).toBeHidden();
      await expect(page.locator("body")).not.toContainText("A statement");
      await expect(page.locator("#project-key")).toBeFocused();
      expect(calls.map((entry) => entry.method)).toEqual(["GET"]);
    });

    test("responsive facts, logical status border and visible text contrast", async ({ page }) => {
      await fixture(page);
      await page.goto(origin + "/hosted/");
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.getByRole("textbox", { name: "Project key" }).fill(projectKey);
      await page.getByRole("button", { name: "Load revision" }).click();
      await expect(page.locator("#central-revision")).toHaveText("12");
      const layout = await page.evaluate(() => {
        const status = document.querySelector("#status");
        const facts = document.querySelector("#central .facts");
        document.documentElement.dir = "rtl";
        const statusStyle = getComputedStyle(status);
        const factsStyle = getComputedStyle(facts);
        function luminance(css) {
          const values = css
            .match(/\d+(?:\.\d+)?/g)
            .slice(0, 3)
            .map(Number);
          const components = values.map((value) => {
            const c = value / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          });
          return components[0] * 0.2126 + components[1] * 0.7152 + components[2] * 0.0722;
        }
        const fg = luminance(statusStyle.color);
        const bg = luminance(getComputedStyle(status.closest("section")).backgroundColor);
        const button = getComputedStyle(document.querySelector("#load"));
        const bfg = luminance(button.color),
          bbg = luminance(button.backgroundColor);
        return {
          inlineStart: parseFloat(statusStyle.borderRightWidth),
          inlineEnd: parseFloat(statusStyle.borderLeftWidth),
          wide: matchMedia("(min-width: 37rem)").matches,
          columns: factsStyle.gridTemplateColumns.split(" ").length,
          statusContrast: (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05),
          buttonContrast: (Math.max(bfg, bbg) + 0.05) / (Math.min(bfg, bbg) + 0.05),
        };
      });
      expect(layout.inlineStart).toBeGreaterThan(layout.inlineEnd);
      expect(layout.columns).toBe(layout.wide ? 2 : 1);
      expect(layout.statusContrast).toBeGreaterThanOrEqual(4.5);
      expect(layout.buttonContrast).toBeGreaterThanOrEqual(4.5);
    });

    test("conflict clears preview and requires a fresh central load", async ({ page }) => {
      const calls = await fixture(page, { conflict: true });
      await page.goto(origin + "/hosted/");
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.getByRole("textbox", { name: "Project key" }).fill(projectKey);
      await page.getByRole("button", { name: "Load revision" }).click();
      await expect(page.locator("#central-revision")).toHaveText("12");
      await page.locator("#project-file").setInputFiles({
        name: "public-fixture.lum.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(document("Other public fixture"))),
      });
      await page.getByRole("button", { name: "Review file" }).click();
      await page
        .getByRole("checkbox", { name: "I reviewed this document and target revision." })
        .check();
      await page.getByRole("button", { name: "Publish reviewed revision" }).click();
      await expect(page.getByRole("status")).toContainText("Revision conflict");
      await expect(page.locator("#central")).toBeHidden();
      await expect(page.locator("#hosted-reader")).toBeHidden();
      await expect(page.locator("#reading-entries")).toBeEmpty();
      expect(calls).toHaveLength(2);
      await expect(page.getByRole("button", { name: "Load revision" })).toBeEnabled();
    });
  });
}

test("reader links survive refresh and a sign-in redirect without granting access", async ({
  page,
}) => {
  const content = document("Fixture");
  content.project.stories = [
    { id: "first", title: "Opening" },
    {
      id: "secret-id",
      title: "Secret story",
      occurrenceIds: ["a", "b", "c", "d", "e", "f"],
    },
  ];
  content.project.occurrences = [{ id: "f", title: "Last record" }];
  const calls = await fixture(page, { content });
  const signIn = () => page.getByRole("button", { name: "Sign in" }).click();
  const load = async () => {
    await page.locator("#project-key").fill(projectKey);
    await page.locator("#load").click();
    await expect(page.locator("#hosted-reader")).toBeVisible();
  };
  await page.goto(origin + "/hosted/");
  await signIn();
  await load();
  await page.locator("#next-section").click();
  await page.locator("#next-page").click();
  await expect(page).toHaveURL(/\/hosted\/#read\/1\/1\/[a-f0-9]{64}$/);
  const link = page.url();
  expect(link).not.toContain(projectKey);
  expect(link).not.toContain("secret-id");
  await page.reload();
  await expect(page.locator("#hosted-reader")).toBeHidden();
  expect(calls).toHaveLength(1);
  await signIn();
  await load();
  await expect(page.locator("#reading-entries")).toContainText("Last record");
  await page.locator("#sign-out").click();
  await expect(page).toHaveURL(origin + "/hosted/");
  const redirect = fakeKeycloak
    .replace(
      "return false;",
      'if (location.hash === "#code=simulation") { this.authenticated = true; this.token = "synthetic-token"; history.replaceState(null, "", "/hosted/"); } return this.authenticated;',
    )
    .replace(
      /async login\(\).*\n/,
      'async login() { location.replace("/hosted/?callback#code=simulation"); }\n',
    );
  await page.route(origin + "/hosted/vendor/keycloak.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: redirect }),
  );
  await page.goto(link);
  await page.reload();
  await signIn();
  await expect(page.locator("#project-key")).toBeEnabled();
  expect(calls).toHaveLength(2);
  await load();
  await expect(page.locator("#reading-entries")).toContainText("Last record");
  await expect(page).toHaveURL(link);
  await page.locator("#clear-preview").click();
  await expect(page).toHaveURL(origin + "/hosted/");
  expect(calls.map((entry) => entry.method)).toEqual(["GET", "GET", "GET"]);
});

const resumeStorage = "lum:hosted:device-resume:v1";
const rememberedId = "a".repeat(64);
const otherId = "b".repeat(64);
const otherKey = "another-fixture";

async function resumeFixture(page) {
  await fixture(page);
  const control = { revisionStatus: 200, snapshotStatus: 200, snapshotReads: 0 };
  const central = await snapshot(12, document("Synthetic resume case"));
  await page.route(origin + "/hosted/config.json", (route) =>
    route.fulfill({ json: { appOrigin: origin, issuer, interactive: true } }),
  );
  await page.route(origin + "/hosted/interactive/lum/", (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>Fixture renderer</title>" }),
  );
  await page.route(origin + "/v1/projects", (route) =>
    route.fulfill({
      json: {
        projects: [
          { projectKey, resumeId: rememberedId },
          { projectKey: otherKey, resumeId: otherId },
        ],
      },
    }),
  );
  await page.route(origin + "/v1/projects/" + projectKey + "/snapshot", (route) => {
    control.snapshotReads++;
    return route.fulfill({ status: control.snapshotStatus, json: central });
  });
  const otherDocument = { ...document("Synthetic second case"), projectKey: otherKey };
  const otherSnapshot = {
    ...central,
    projectKey: otherKey,
    document: otherDocument,
    digest: await documentDigest(otherDocument),
  };
  await page.route(origin + "/v1/projects/" + otherKey + "/snapshot", (route) =>
    route.fulfill({ json: otherSnapshot }),
  );
  await page.route(origin + "/v1/projects/" + projectKey + "/revision", (route) =>
    route.fulfill({
      status: control.revisionStatus,
      json: {
        projectKey,
        revision: central.revision,
        savedAt: central.savedAt,
        digest: central.digest,
      },
    }),
  );
  return control;
}

async function startResumeFixture(page) {
  const control = await resumeFixture(page);
  await page.goto(origin + "/hosted/");
  await page.getByRole("button", { name: "Sign in" }).click();
  return control;
}

async function openSaved(page, key) {
  await page.locator("#saved-project").selectOption(key);
  await page.locator("#open-saved-project").click();
  await expect(page.locator("#central-key")).toHaveText(key);
}

async function storedResume(page) {
  return page.evaluate((key) => localStorage.getItem(key), resumeStorage);
}

test("definitive revision denial forgets the project even if access returns before reload", async ({
  page,
}) => {
  const control = await startResumeFixture(page);
  await openSaved(page, projectKey);
  expect(await storedResume(page)).toBe(rememberedId);

  control.revisionStatus = 404;
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await expect(page.locator("#interactive-reader")).toHaveCount(0);
  expect(await storedResume(page)).toBeNull();

  control.revisionStatus = 200;
  await page.reload();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("status")).toContainText("Choose a saved project");
  expect(control.snapshotReads).toBe(1);
});

test("snapshot denial after catalog discovery forgets only the denied selection", async ({
  page,
}) => {
  const control = await startResumeFixture(page);
  await openSaved(page, projectKey);

  control.snapshotStatus = 403;
  await page.reload();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("status")).toContainText("not permitted for your project grant");
  expect(await storedResume(page)).toBeNull();
});

test("transient revision failure and another tab's newer choice keep the saved selection", async ({
  page,
  context,
}) => {
  const control = await startResumeFixture(page);
  await openSaved(page, projectKey);
  control.revisionStatus = 503;
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await expect(page.locator("#interactive-reader")).toHaveCount(0);
  expect(await storedResume(page)).toBe(rememberedId);

  await page.reload();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("#interactive-reader")).toBeVisible();
  const otherTab = await context.newPage();
  await startResumeFixture(otherTab);
  await otherTab.locator("#back-workspace").click();
  await openSaved(otherTab, otherKey);
  expect(await storedResume(otherTab)).toBe(otherId);

  control.revisionStatus = 403;
  await page.bringToFront();
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await expect(page.locator("#interactive-reader")).toHaveCount(0);
  expect(await storedResume(page)).toBe(otherId);
});
