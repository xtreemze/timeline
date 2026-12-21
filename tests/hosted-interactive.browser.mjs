// Run after the production build and npm ci in site/hosted. All network traffic is intercepted.

import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, expect } from "@playwright/test";
import { documentDigest } from "../site/hosted/hosted-client.mjs";

function canonicalEnvelopeFixture() {
  return {
    $schema: "https://xtreemze.github.io/timeline/schemas/lum-project-v1.schema.json",
    format: "lum-project",
    interchangeVersion: 1,
    schemaVersion: 3,
    projectKey: "fixture-case",
    revision: 4,
    savedAt: "2026-12-12T10:00:00.000Z",
    project: {
      schemaVersion: 3,
      entities: [
        {
          id: "ent-a",
          type: "person",
          name: "Ana",
          alternateNames: [],
          sourceIds: [],
          attributes: {},
        },
        {
          id: "ent-b",
          type: "organization",
          name: "Agency",
          alternateNames: [],
          sourceIds: [],
          attributes: {},
        },
      ],
      relationships: [
        {
          id: "rel-notice",
          subjectId: "ent-b",
          predicate: "notified",
          objectId: "ent-a",
          time: { type: "instant", start: { value: "2026-03-02", precision: "day" }, end: null },
          itemIds: [],
          sourceIds: ["src-letter"],
          confidence: null,
          attributes: { description: "Agency sent a notice.", categoryId: "notice" },
        },
      ],
      occurrences: [
        {
          id: "occ-meeting",
          title: "Meeting held",
          time: {
            type: "interval",
            start: { value: "2026-03-01", precision: "day" },
            end: { value: "2026-03-03", precision: "day" },
          },
          participantContexts: [{ entityId: "ent-a" }, { entityId: "ent-b" }],
          relationshipIds: [],
          sourceIds: ["src-letter"],
          confidence: 0.5,
          attributes: { description: "Two-day meeting.", categoryId: "notice" },
        },
      ],
      places: [],
      sources: [
        {
          id: "src-letter",
          title: "Letter",
          kind: "official-record",
          sourceName: "Agency",
          attributes: {},
        },
      ],
      categories: [{ id: "notice", name: "Notices", color: "#2563EB", attributes: {} }],
      stories: [
        {
          id: "story-case",
          title: "Fixture case",
          description: "Synthetic fixture.",
          occurrenceIds: ["occ-meeting", "rel-notice"],
          placeIds: [],
          attributes: {},
        },
      ],
    },
  };
}
const origin = "https://app.example.test";
const doc = canonicalEnvelopeFixture();
const meeting = doc.project.occurrences[0];
doc.project.occurrences.push({
  ...meeting,
  id: "occ-review",
  title: "Record reviewed",
  time: { type: "instant", start: { value: "2026-03-08", precision: "day" }, end: null },
});
const notice = doc.project.relationships[0];
doc.project.relationships.push(
  { ...notice, id: "rel-documents", predicate: "documents", itemIds: ["occ-meeting"] },
  {
    ...notice,
    id: "rel-corroborates",
    predicate: "corroborates",
    itemIds: ["occ-meeting", "occ-review"],
  },
);
const snap = {
  projectKey: doc.projectKey,
  revision: 1,
  savedAt: doc.savedAt,
  document: doc,
  digest: await documentDigest(doc),
};
const dir = await mkdtemp(join(tmpdir(), "lum-integration-"));
const csp = (await readFile("infra/local/Caddyfile", "utf8")).match(
  /header @renderer Content-Security-Policy "([^"]+)"/,
)[1];
const browser = await chromium.launch();
try {
  execFileSync(process.execPath, ["site/hosted/prepare.mjs", "--out", dir], {
    env: {
      ...process.env,
      LUM_APP_ORIGIN: origin,
      LUM_OIDC_ISSUER: "https://identity.example.test/realms/lum",
      LUM_INTERACTIVE_DIST: resolve("dist"),
    },
  });
  for (const [width, height] of [
    [1366, 850],
    [390, 844],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      isMobile: width === 390,
      hasTouch: width === 390,
      reducedMotion: "reduce",
      colorScheme: "dark",
    });
    page.setDefaultTimeout(15000);
    let requests = 0;
    let deniedStatus = 0;
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const p = url.pathname;
      if (p.startsWith("/v1/")) {
        requests++;
        expect(route.request().headers().authorization).toBe("Bearer fixture-token");
        if (deniedStatus) return route.fulfill({ status: deniedStatus, json: {} });
        if (p === "/v1/default-project")
          return route.fulfill({ json: { projectKey: doc.projectKey } });
        expect(p).toBe("/v1/projects/" + doc.projectKey + "/snapshot");
        return route.fulfill({ json: snap });
      }
      if (p === "/hosted/vendor/keycloak.js")
        return route.fulfill({
          contentType: "text/javascript",
          body: `
      export default class {
        async init(){this.authenticated=location.hash==="#code=synthetic";this.token="fixture-token";return this.authenticated}
        async login(){location.replace("/hosted/?callback=1#code=synthetic")}
        async updateToken(){}
        async logout(){this.authenticated=false}
        async clearToken(){this.authenticated=false}
      }`,
        });
      if (!p.startsWith("/hosted/")) return route.abort();
      const file = p.slice(8) + (p.endsWith("/") ? "index.html" : "");
      return route
        .fulfill({
          path: join(dir, file),
          headers: file.endsWith("lum/index.html") ? { "content-security-policy": csp } : {},
        })
        .catch(() => route.abort());
    });
    page.on("pageerror", (e) => console.error(e.message));
    await page.addInitScript(() => {
      const interval = window.setInterval;
      window.setInterval = (callback, delay, ...args) => {
        if (window === window.top && delay === 60000) window.checkAccess = callback;
        return interval(callback, delay, ...args);
      };
      const open = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (name, ...args) {
        if (name === "lum-editor") window.editorAccessed = true;
        return open.call(this, name, ...args);
      };
    });
    await page.goto(origin + "/hosted/");
    expect(requests).toBe(0);
    await page.locator("#sign-in").click();
    const frame = page.frameLocator("#interactive-reader");
    await expect(frame.locator("#story-strip")).toBeVisible();
    const browse = frame.getByRole("button", { name: "Browse timeline", exact: true });
    await expect(frame.locator("#app-shell")).toHaveAttribute("data-reading", "true");
    await browse.click();
    const search = frame.getByRole("searchbox", { name: "Search nodes and edges" });
    const readOnly = frame.locator("#app-shell");
    const openEvent = frame.locator("#viewer-graph-open-event");
    const beforeSearchRequests = requests;
    await search.fill("agnecy");
    await expect(frame.getByRole("button", { name: /^Agency.*Node/ })).toBeVisible();
    await search.fill("corrobroates");
    const ambiguous = frame.getByRole("button", { name: /Agency corroborates Ana.*Edge/ });
    await ambiguous.click();
    await expect(ambiguous).toHaveAttribute("aria-current", "true");
    await expect(openEvent).toBeHidden();
    await search.fill("docuemnts");
    await frame.getByRole("button", { name: /Agency documents Ana.*Edge/ }).click();
    await expect(readOnly).toHaveAttribute("data-composer-open", "false");
    await expect(frame.locator("#control-panel")).toBeHidden();
    await expect(openEvent).toHaveText("View Meeting held");
    await openEvent.click();
    await expect(frame.locator("#occurrence-reader-title")).toHaveText("Meeting held");
    await expect(frame.locator("#occurrence-reader-edit")).toBeHidden();
    await frame.locator("#occurrence-reader-close").click();
    expect(requests).toBe(beforeSearchRequests);
    await frame.getByRole("button", { name: "Fixture case", exact: true }).click();
    await frame.locator("#story-next").click();
    await expect(frame.locator("#story-focus-position")).toHaveText("2 / 2");
    await frame.locator("#project-menu-toggle").click();
    await frame.locator("#copy-view-link").click();
    await expect(page).toHaveURL(/#\/interactive\/1\//);
    const link = page.url();
    expect(link).not.toContain(doc.projectKey);
    expect(link).not.toContain("fixture-token");
    await page.goto(origin + "/hosted/");
    await page.goto(link);
    await page.locator("#sign-in").click();
    await expect(frame.locator("#story-focus-position")).toHaveText("2 / 2");
    expect(await page.evaluate(() => localStorage.getItem("timeline:v2"))).toBeNull();
    expect(await frame.locator("body").evaluate(() => Boolean(window.editorAccessed))).toBe(false);
    await page.locator("#sign-out").click();
    await expect(page.locator("#interactive-reader")).toHaveCount(0);
    for (const code of [401, 404]) {
      await page.goto(link);
      await page.locator("#sign-in").click();
      await expect(frame.locator("#story-focus-position")).toHaveText("2 / 2");
      await browse.click();
      await expect(search).toHaveValue("");
      await expect(frame.locator("#viewer-graph-results li")).toHaveCount(0);
      await frame.locator("#timeline-browser-close").click();
      deniedStatus = code;
      await page.evaluate(() => window.checkAccess());
      await expect(page.locator("#interactive-reader")).toHaveCount(0);
      await expect(page.locator("#project-key")).toHaveValue("");
      await expect(page.locator("#central-key")).toBeEmpty();
      expect(new URL(page.url()).hash).toBe("");
      if (code === 401) {
        await expect(page.locator("#sign-in")).toBeVisible();
        await expect(page.locator("#sign-in")).toBeEnabled();
      } else {
        await expect(page.locator("#sign-out")).toBeVisible();
        await page.locator("#sign-out").click();
      }
      deniedStatus = 0;
    }
    await page.goto(link.replace(snap.digest, "0".repeat(64)));
    await page.locator("#sign-in").click();
    await expect(page.getByRole("status")).toContainText("does not match");
    await expect(page.locator("#interactive-reader")).toHaveCount(0);
    await page.locator("#sign-out").click();
    deniedStatus = 404;
    await page.goto(link);
    await page.locator("#sign-in").click();
    await expect(page.getByRole("status")).toContainText(
      /not found|not available|not permitted|unavailable/i,
    );
    await expect(page.locator("#interactive-reader")).toHaveCount(0);
    await page.close();
  }
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
