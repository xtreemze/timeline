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
    let account = null;
    let resumeSso = false;
    let accountToken = "fixture-token";
    let revisionReads = 0;
    const snapshotReads = [];
    let latest = snap;
    const updatedDoc = structuredClone(doc);
    updatedDoc.project.stories[0].title = "Updated fixture case";
    const updated = {
      ...snap,
      revision: 2,
      document: updatedDoc,
      digest: await documentDigest(updatedDoc),
    };
    const otherDoc = { ...structuredClone(doc), projectKey: "another-fixture-case" };
    otherDoc.project.stories[0].title = "Other account fixture";
    const other = {
      ...snap,
      projectKey: otherDoc.projectKey,
      document: otherDoc,
      digest: await documentDigest(otherDoc),
    };

    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const p = url.pathname;
      if (p.startsWith("/v1/")) {
        requests++;
        expect(route.request().headers().authorization).toBe("Bearer " + accountToken);
        if (deniedStatus) return route.fulfill({ status: deniedStatus, json: {} });
        if (p === "/v1/projects")
          return account
            ? route.fulfill({ json: account })
            : route.fulfill({ status: 404, json: {} });
        if (p === "/v1/projects/last-opened") throw new Error("Remote preference write");
        if (p === "/v1/default-project")
          return route.fulfill({ json: { projectKey: doc.projectKey } });
        const candidate = p.includes(other.projectKey) ? other : latest;
        if (p.endsWith("/revision")) {
          revisionReads++;
          const { document, ...meta } = candidate;
          return route.fulfill({ json: meta });
        }
        expect(p).toBe("/v1/projects/" + candidate.projectKey + "/snapshot");
        if (account) {
          expect(
            account.projects.some((project) => project.projectKey === candidate.projectKey),
          ).toBe(true);
          snapshotReads.push(candidate.projectKey);
        }
        return route.fulfill({ json: candidate });
      }
      if (p === "/hosted/vendor/keycloak.js")
        return route.fulfill({
          contentType: "text/javascript",
          body: `
      export default class {
        async init(options){if(options.onLoad!=="check-sso")throw new Error("Missing session discovery");this.authenticated=${resumeSso}||location.hash==="#code=synthetic";this.token=${JSON.stringify(accountToken)};return this.authenticated}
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
    await expect(frame.locator("#workspace-account-open")).toBeHidden();
    await expect(frame.locator("#workspace-account-status")).toHaveText("Private workspace");
    await expect(frame.locator("#workspace-account-status")).toHaveAccessibleName(
      "Verified private workspace, read-only snapshot",
    );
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
    // First-time choice stays in this browser as an opaque account-bound identifier.
    deniedStatus = 0;
    account = {
      projects: [
        { projectKey: doc.projectKey, resumeId: "a".repeat(64) },
        { projectKey: other.projectKey, resumeId: "b".repeat(64) },
      ],
    };
    await page.goto(origin + "/hosted/");
    await page.locator("#sign-in").click();
    await expect(page.getByRole("combobox", { name: "Saved projects" })).toBeVisible();
    await page.getByRole("combobox", { name: "Saved projects" }).selectOption(doc.projectKey);
    await page.getByRole("button", { name: "Open project" }).click();
    await expect(frame.getByRole("button", { name: "Fixture case", exact: true })).toBeVisible();
    expect(snapshotReads).toEqual([doc.projectKey]);
    await page.bringToFront();
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect.poll(() => revisionReads).toBeGreaterThan(0);
    expect(snapshotReads).toEqual([doc.projectKey]);

    // Opening the installed app on its manifest launch URL and browser reload both recheck the account.
    resumeSso = true;
    const manifest = await page.evaluate(() =>
      fetch("./manifest.webmanifest").then((response) => response.json()),
    );
    expect(manifest.start_url).toBe("/hosted/");
    await page.goto(origin + manifest.start_url);
    await expect(frame.getByRole("button", { name: "Fixture case", exact: true })).toBeVisible();
    await frame.getByRole("button", { name: "Fixture case", exact: true }).click();
    await frame.locator("#project-menu-toggle").click();
    await frame.locator("#copy-view-link").click();
    await expect(page).toHaveURL(/#\/interactive\/1\//);
    const oldSharedLink = page.url();
    latest = updated;
    await page.reload();
    await expect(
      frame.getByRole("button", { name: "Updated fixture case", exact: true }),
    ).toBeVisible();
    expect(snapshotReads).toEqual([doc.projectKey, doc.projectKey, doc.projectKey]);
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(doc.projectKey);

    // Foreground rechecks use only revision metadata when the digest is unchanged.
    const previousChecks = revisionReads;
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect.poll(() => revisionReads).toBeGreaterThan(previousChecks);
    expect(snapshotReads).toHaveLength(3);
    await page.goto(origin + "/hosted/?fresh=1");
    await page.goto(oldSharedLink);
    await expect(page.getByRole("status")).toContainText("does not match");
    await expect(page.locator("#interactive-reader")).toHaveCount(0);

    // Even when the next account is granted the same project, the previous choice cannot resume.
    account = {
      projects: [
        { projectKey: doc.projectKey, resumeId: "d".repeat(64) },
        { projectKey: other.projectKey, resumeId: "c".repeat(64) },
      ],
    };
    accountToken = "second-fixture-token";
    await page.goto(origin + "/hosted/");
    await expect(page.getByRole("status")).toContainText("Choose a saved project");
    await expect(page.locator("#interactive-reader")).toHaveCount(0);
    expect(
      await page.evaluate(() => localStorage.getItem("lum:hosted:device-resume:v1")),
    ).toBeNull();

    // A single project can still be opened from the new account’s authorized catalog.
    account = { projects: [{ projectKey: other.projectKey, resumeId: "c".repeat(64) }] };
    accountToken = "second-fixture-token";
    await page.goto(origin + "/hosted/");
    await expect(
      frame.getByRole("button", { name: "Other account fixture", exact: true }),
    ).toBeVisible();
    expect(snapshotReads.at(-1)).toBe(other.projectKey);
    deniedStatus = 404;
    await page.evaluate(() => window.checkAccess());
    await expect(page.locator("#interactive-reader")).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Saved projects" })).toHaveCount(0);
    await page.close();
  }
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
