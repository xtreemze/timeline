import { expect, test } from "@playwright/test";
import { editorRecord } from "./editor-record.ts";

test("IndexedDB ProjectRepository commits atomically and preserves recovery state", async ({
  page,
}) => {
  await page.goto("/lum/");

  const result = await page.evaluate(async () => {
    const moduleUrl = new URL("/persistence/indexeddb-project-repository.ts", window.location.href)
      .href;
    const { createIndexedDbProjectRepository, INDEXED_DB_PROJECT_STORAGE } = await import(
      moduleUrl
    );

    const databaseName = `lum-project-test-${crypto.randomUUID()}`;
    const project = {
      schemaVersion: 3,
      entities: [
        {
          id: "alice",
          type: "person",
          name: "Alice",
          alternateNames: [],
          sourceIds: [],
          attributes: {},
        },
        {
          id: "bob",
          type: "person",
          name: "Bob",
          alternateNames: [],
          sourceIds: [],
          attributes: {},
        },
      ],
      relationships: [
        {
          id: "relationship-1",
          subjectId: "alice",
          objectId: "bob",
          predicate: "warned",
          itemIds: [],
          sourceIds: [],
          confidence: 0.8,
          time: null,
          attributes: {},
        },
      ],
    };

    const firstRepository = createIndexedDbProjectRepository({ databaseName });
    const first = await firstRepository.save({
      projectKey: "case-a",
      expectedRevision: 0,
      savedAt: "2026-09-25T02:30:00.000Z",
      project,
    });

    const reloadedRepository = createIndexedDbProjectRepository({ databaseName });
    const reloaded = await reloadedRepository.load("case-a");

    let staleError = "";
    try {
      await reloadedRepository.save({
        projectKey: "case-a",
        expectedRevision: 0,
        savedAt: "2026-09-25T02:31:00.000Z",
        project,
      });
    } catch (error) {
      staleError = error instanceof Error ? error.name : String(error);
    }

    const second = await reloadedRepository.save({
      projectKey: "case-a",
      expectedRevision: 1,
      savedAt: "2026-09-25T02:32:00.000Z",
      project: {
        ...project,
        entities: [
          ...project.entities,
          {
            id: "carol",
            type: "person",
            name: "Carol",
            alternateNames: [],
            sourceIds: [],
            attributes: {},
          },
        ],
      },
    });
    const checkpoint = await reloadedRepository.recover("case-a");

    await new Promise<void>((resolve, reject) => {
      const openRequest = indexedDB.open(databaseName, INDEXED_DB_PROJECT_STORAGE.version);
      openRequest.onerror = () => reject(openRequest.error);
      openRequest.onsuccess = () => {
        const database = openRequest.result;
        const transaction = database.transaction(
          INDEXED_DB_PROJECT_STORAGE.latestStore,
          "readwrite",
        );
        transaction.objectStore(INDEXED_DB_PROJECT_STORAGE.latestStore).put("{not-json", "case-a");
        transaction.oncomplete = () => {
          database.close();
          resolve();
        };
        transaction.onerror = () => {
          database.close();
          reject(transaction.error);
        };
      };
    });

    let corruptLoadError = "";
    try {
      await reloadedRepository.load("case-a");
    } catch (error) {
      corruptLoadError = error instanceof Error ? error.message : String(error);
    }
    const recoveredAfterCorruption = await reloadedRepository.recover("case-a");

    await new Promise<void>((resolve) => {
      const deletion = indexedDB.deleteDatabase(databaseName);
      deletion.onsuccess = () => resolve();
      deletion.onerror = () => resolve();
      deletion.onblocked = () => resolve();
    });

    return {
      firstRevision: first.revision,
      reloadRevision: reloaded?.revision ?? null,
      staleError,
      secondRevision: second.revision,
      checkpointRevision: checkpoint?.revision ?? null,
      checkpointEntityCount: checkpoint?.project.entities.length ?? null,
      corruptLoadError,
      recoveredRevision: recoveredAfterCorruption?.revision ?? null,
    };
  });

  expect(result).toEqual({
    firstRevision: 1,
    reloadRevision: 1,
    staleError: "ProjectRevisionConflictError",
    secondRevision: 2,
    checkpointRevision: 1,
    checkpointEntityCount: 2,
    corruptLoadError: "Project snapshot is not valid JSON.",
    recoveredRevision: 1,
  });
});

test("failed editor saves remain visible until the next successful write", async ({ page }) => {
  await page.goto("/lum/");
  await expect(page.locator("#timeline-title")).not.toHaveValue("");
  page.on("dialog", (dialog) => dialog.accept());
  await page.evaluate(() => {
    const write = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key !== "timeline:v2") return write.call(this, value, key);
      IDBObjectStore.prototype.put = write;
      throw new DOMException("Full", "QuotaExceededError");
    };
  });
  await page.locator("#load-sample").dispatchEvent("click");
  expect(await page.evaluate(() => Reflect.get(globalThis, "TimelineAgentAPI").whenSaved())).toBe(
    false,
  );
  await expect(page.locator("#status")).toContainText(/unsaved/i);
  await page.locator("#load-sample").dispatchEvent("click");
  expect(await page.evaluate(() => Reflect.get(globalThis, "TimelineAgentAPI").whenSaved())).toBe(
    true,
  );
  await expect(page.locator("#status")).toHaveText("Example timeline loaded.");
  await expect.poll(() => page.evaluate(editorRecord, "latest")).not.toBeNull();
});

test("editor preserves a newer snapshot written by another tab", async ({ page }) => {
  await page.goto("/lum/");
  await expect(page.locator("#timeline-title")).not.toHaveValue("");
  page.on("dialog", (dialog) => dialog.accept());
  const newer = JSON.stringify({ version: 2, title: "Another tab" });
  await page.evaluate((value) => localStorage.setItem("timeline:v2", value), newer);
  await page.locator("#load-sample").dispatchEvent("click");
  expect(await page.evaluate(() => localStorage.getItem("timeline:v2"))).toBe(newer);
  await expect(page.locator("#status")).toContainText(/another tab/i);
});

test("an unreadable snapshot is protected against fallback writes", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("timeline:v2", "{truncated"));
  await page.goto("/lum/");
  await expect(page.locator("#timeline-title")).not.toHaveValue("");
  page.on("dialog", (dialog) => dialog.accept());
  await page.locator("#load-sample").dispatchEvent("click");
  expect(await page.evaluate(() => localStorage.getItem("timeline:v2"))).toBe("{truncated");
  await expect(page.locator("#status")).toContainText(/restore/i);
});

test("legacy editor data migrates once and newer revisions survive reload", async ({ page }) => {
  const legacy = JSON.stringify({
    version: 2,
    title: "Original",
    items: [],
    extensions: { audit: { source: "fixture" } },
  });
  await page.addInitScript((value) => localStorage.setItem("timeline:v2", value), legacy);
  await page.goto("/lum/");
  await expect(page.locator("#timeline-title")).toHaveValue("Original");
  await page.locator("#editor-toggle").dispatchEvent("click");
  const first = await page.evaluate(editorRecord, "latest");
  expect(first).not.toBeNull();
  expect(JSON.parse(first ?? "{}")).toMatchObject({ revision: 1, project: JSON.parse(legacy) });
  await page.evaluate(() => {
    const title = document.querySelector<HTMLInputElement>("#timeline-title");
    if (!title) throw new Error("Missing title");
    for (const value of ["First", "Second", "Final"]) {
      title.value = value;
      title.dispatchEvent(new Event("input"));
    }
  });
  await expect
    .poll(
      async () => JSON.parse((await page.evaluate(editorRecord, "latest")) ?? "{}").project?.title,
    )
    .toBe("Final");
  const latest = JSON.parse((await page.evaluate(editorRecord, "latest")) ?? "{}");
  const previous = JSON.parse((await page.evaluate(editorRecord, "checkpoints")) ?? "{}");
  expect(previous.revision).toBe(latest.revision - 1);
  expect(latest.revision).toBe(2);
  expect(latest.projectKey).toBe("timeline:v2");
  expect(new Date(latest.savedAt).toISOString()).toBe(latest.savedAt);
  expect(previous.project.title).not.toBe("Final");
  expect(await page.evaluate(() => localStorage.getItem("timeline:v2"))).toBe(legacy);
  await page.reload();
  await expect(page.locator("#timeline-title")).toHaveValue("Final");
  expect(JSON.parse((await page.evaluate(editorRecord, "latest")) ?? "{}")).toEqual(latest);
});

test("editor revision rejects a simultaneous competing tab without overwriting the winner", async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  const tabs = [page, other];
  await Promise.all(
    tabs.map(async (tab) => {
      await tab.goto("/lum/");
      await expect(tab.locator("#timeline-title")).not.toHaveValue("");
      await tab.locator("#editor-toggle").dispatchEvent("click");
    }),
  );
  await Promise.all(
    tabs.map((tab, i) =>
      tab.locator("#timeline-title").evaluate((input: HTMLInputElement, value) => {
        input.value = value;
        input.dispatchEvent(new Event("input"));
      }, "Writer " + i),
    ),
  );
  const outcomes = await Promise.all(
    tabs.map((tab) => tab.evaluate(() => Reflect.get(globalThis, "TimelineAgentAPI").whenSaved())),
  );
  expect(outcomes.filter(Boolean)).toHaveLength(1);
  for (const [i, tab] of tabs.entries()) {
    await expect
      .poll(() =>
        tab.evaluate(() => Reflect.get(globalThis, "TimelineAgentAPI").getProject().title),
      )
      .toBe("Writer " + i);
  }
  await expect
    .poll(
      async () =>
        (await Promise.all(tabs.map((tab) => tab.locator("#status").textContent()))).filter(
          (value) => /another tab/i.test(value ?? ""),
        ).length,
    )
    .toBe(1);
  const winner = JSON.parse((await page.evaluate(editorRecord, "latest")) ?? "{}");
  expect(winner.revision).toBe(1);
  expect(winner.project.title).toMatch(/^Writer [01]$/);
  expect(winner.project.title).toBe("Writer " + outcomes.indexOf(true));
  expect(await page.evaluate(editorRecord, "checkpoints")).toBeNull();
});

test("committed editor checkpoint opens for recovery if the latest record is damaged", async ({
  page,
}) => {
  await page.goto("/lum/");
  await expect(page.locator("#timeline-title")).not.toHaveValue("");
  await page.locator("#editor-toggle").dispatchEvent("click");
  await page.locator("#timeline-title").evaluate((input: HTMLInputElement) => {
    input.value = "Recovery";
    input.dispatchEvent(new Event("input"));
  });
  await expect.poll(() => page.evaluate(editorRecord, "latest")).not.toBeNull();
  await page.locator("#timeline-title").evaluate((input: HTMLInputElement) => {
    input.value = "Later";
    input.dispatchEvent(new Event("input"));
  });
  await expect.poll(() => page.evaluate(editorRecord, "checkpoints")).not.toBeNull();
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("lum-editor");
        open.onsuccess = () => {
          const tx = open.result.transaction("latest", "readwrite");
          tx.objectStore("latest").put("{broken", "timeline:v2");
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          open.result.close();
        };
      }),
  );
  await page.reload();
  await expect(page.locator("#timeline-title")).toHaveValue("Recovery");
  await expect(page.locator("#status")).toContainText(/checkpoint/i);
  expect(await page.evaluate(editorRecord, "latest")).toBe("{broken");
});

test("failed legacy editor migration keeps the source available for export", async ({ page }) => {
  const legacy = JSON.stringify({ version: 1, title: "Keep my document", items: [] });
  await page.addInitScript((source) => {
    localStorage.setItem("timeline:v1", source);
    const write = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "timeline:v2") throw new DOMException("Full", "QuotaExceededError");
      return write.call(this, value, key);
    };
  }, legacy);
  await page.goto("/lum/");
  await expect(page.locator("#timeline-title")).toHaveValue("Keep my document");
  await expect(page.locator("#status")).toContainText(/saving is paused/i);
  expect(await page.evaluate(() => localStorage.getItem("timeline:v1"))).toBe(legacy);
  expect(await page.evaluate(editorRecord, "latest")).toBeNull();
});

test("future legacy editor versions are preserved without conversion", async ({ page }) => {
  const future = JSON.stringify({ version: 99, title: "Future document", items: [] });
  await page.addInitScript((source) => localStorage.setItem("timeline:v2", source), future);
  await page.goto("/lum/");
  await expect(page.locator("#status")).toContainText(/saving is paused/i);
  expect(await page.evaluate(editorRecord, "latest")).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("timeline:v2"))).toBe(future);
});
