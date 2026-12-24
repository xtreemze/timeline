import { expect, type Page, test } from "@playwright/test";

// A first visit: nothing in storage, so Lūm starts in reading mode.
test.use({ storageState: { cookies: [], origins: [] } });

const project = {
  version: 4,
  title: "Reading fixture",
  categories: [{ id: "violence", name: "Kidnappings, killings and attacks", color: "#B91C1C" }],
  items: [
    {
      id: "e1",
      kind: "event",
      start: "2012-05-04",
      title: "RSU releases Marta at Riverbend",
      description: "Released in a house search; no captures.",
      categoryId: "violence",
      tags: [{ label: "Release" }],
    },
    {
      id: "e2",
      kind: "event",
      start: "2012-06-14",
      title: "Warning call recorded",
      categoryId: "violence",
    },
  ],
  stories: [{ id: "s1", title: "May 2012 rescue", itemIds: ["e1", "e2"] }],
  entities: [
    { id: "rsu", type: "organization", name: "RSU" },
    { id: "marta", type: "person", name: "Marta Almeida Duarte" },
  ],
  places: [
    {
      id: "teg",
      name: "Tegucigalpa",
      geometry: { type: "Point", coordinates: [-87.2, 14.07] },
      crs: "OGC:CRS84",
    },
  ],
  relationships: [
    {
      id: "r1",
      subjectId: "rsu",
      objectId: "marta",
      predicate: "rescues",
      placeId: "teg",
      itemIds: ["e1"],
    },
  ],
};

async function openFixture(page: Page, fixture: unknown = project) {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  await page.locator("#import-json").setInputFiles({
    name: "fixture.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
}

const terminal = (page: Page, id: string) =>
  page.locator(`.timeline-event-terminal[data-id='${id}']`).first();

test("selecting an event opens a compact read-only detail panel", async ({ page }, testInfo) => {
  await openFixture(page);
  await expect(page.locator("#editor-toggle")).toBeHidden();
  await expect(page.locator("#occurrence-composer")).toBeHidden();

  await terminal(page, "e1").evaluate((button: HTMLButtonElement) => button.click());
  const reader = page.getByRole("complementary", { name: "Event details" });
  await expect(reader).toBeVisible();
  await expect(
    reader.getByRole("heading", { name: "RSU releases Marta at Riverbend" }),
  ).toBeVisible();
  await expect(reader).toContainText("4 May 2012 · Tegucigalpa");
  await expect(reader).toContainText("RSU rescues Marta Almeida Duarte");
  await expect(page.locator("[data-composer-open='true']")).toHaveCount(0);

  const chrome = await reader.evaluate((panel) => {
    const header = panel.querySelector(".occurrence-reader-header")?.getBoundingClientRect();
    const footer = panel.querySelector(".occurrence-reader-footer")?.getBoundingClientRect();
    const buttons = [...panel.querySelectorAll(".occurrence-reader-footer button")].map((button) =>
      button.getBoundingClientRect(),
    );
    const title = document.querySelector(".timeline-project-heading")?.getBoundingClientRect();
    const dock = document.querySelector(".app-footer-bar")?.getBoundingClientRect();
    const bounds = panel.getBoundingClientRect();
    return {
      rows: new Set(buttons.map(({ top }) => Math.round(top))).size,
      targets: buttons.map(({ width, height }) => Math.min(width, height)),
      footerHeight: footer?.height ?? 0,
      headerHeight: header?.height ?? 0,
      belowTitle: bounds.top >= (title?.bottom ?? 0),
      aboveDock: bounds.bottom <= (dock?.top ?? window.innerHeight),
    };
  });
  expect(chrome.rows).toBe(1);
  expect(chrome.targets).toHaveLength(5);
  expect(Math.min(...chrome.targets)).toBeGreaterThanOrEqual(44);
  expect(chrome.footerHeight).toBeLessThanOrEqual(56);
  expect(chrome.headerHeight).toBeLessThanOrEqual(64);
  expect(chrome.belowTitle).toBe(true);
  expect(chrome.aboveDock).toBe(true);
  await expect(reader.getByRole("button", { name: "Copy link" })).toBeVisible();
  await expect(reader.getByRole("button", { name: "Edit event" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("event-details.png") });

  await page.goBack();
  await expect(reader).toBeHidden();
  // Back dismisses details while the reader keeps a restorable view bookmark.
  await expect(page).toHaveURL(/\/lum\/#\/view\/1\/[^/]+$/);
  await page.reload();
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
  await expect(reader).toBeHidden();
});

test("Edit event turns editing on and opens the editor for that event", async ({ page }) => {
  await openFixture(page);
  await terminal(page, "e1").evaluate((button: HTMLButtonElement) => button.click());
  await page.getByRole("button", { name: "Edit event" }).click();
  await expect(page.getByRole("complementary", { name: "Event details" })).toBeHidden();
  await expect(page.locator("[data-composer-open='true']")).toHaveCount(1);
  await expect(page.locator("#editor-toggle")).toBeVisible();
});

test("stories are listed in the header without opening search", async ({ page }) => {
  await openFixture(page);
  const strip = page.getByRole("navigation", { name: "Display views" });
  await expect(strip).toBeVisible();
  await strip
    .getByRole("group", { name: "Stories" })
    .getByRole("button", { name: "May 2012 rescue" })
    .click();
  await expect(page.locator("#story-focus-title")).toHaveText("May 2012 rescue");
});

test("arrow keys move through events while the details panel is open", async ({ page }) => {
  await openFixture(page);
  await terminal(page, "e1").evaluate((button: HTMLButtonElement) => button.click());
  const reader = page.getByRole("complementary", { name: "Event details" });
  await expect(reader.getByRole("heading")).toHaveText("RSU releases Marta at Riverbend");
  await page.keyboard.press("ArrowRight");
  await expect(reader.getByRole("heading")).toHaveText("Warning call recorded");
  await page.keyboard.press("ArrowLeft");
  await expect(reader.getByRole("heading")).toHaveText("RSU releases Marta at Riverbend");
});

test("a horizontal swipe on the details panel moves to the next event", async ({ page }) => {
  await openFixture(page);
  await terminal(page, "e1").evaluate((button: HTMLButtonElement) => button.click());
  const reader = page.getByRole("complementary", { name: "Event details" });
  await reader.locator("#occurrence-reader-body").evaluate((body) => {
    const box = body.getBoundingClientRect();
    const y = box.top + box.height / 2;
    const init = { pointerId: 7, pointerType: "touch", isPrimary: true, bubbles: true, clientY: y };
    body.dispatchEvent(new PointerEvent("pointerdown", { ...init, clientX: box.right - 20 }));
    body.dispatchEvent(new PointerEvent("pointerup", { ...init, clientX: box.left + 20 }));
  });
  await expect(reader.getByRole("heading")).toHaveText("Warning call recorded");
});

test("reading mode keeps the toolbar to what a reader needs", async ({ page }) => {
  await openFixture(page);
  await expect(page.getByRole("button", { name: "Arrange relationships" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Settle relationships" })).toBeHidden();
  await expect(page.locator("#timeline-auto-seconds")).toBeVisible();
  await expect(page.getByRole("button", { name: "Zoom timeline out" })).toBeVisible();
  const dock = await page.locator(".app-footer-bar").evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const play = element.querySelector("#timeline-auto-toggle")?.getBoundingClientRect();
    const rate = element.querySelector("#timeline-auto-seconds")?.getBoundingClientRect();
    const actions = element.querySelector(".app-footer-actions")?.getBoundingClientRect();
    return {
      height: bounds.height,
      playbackVisible: Boolean(
        play && rate && play.left >= bounds.left && rate.right <= bounds.right,
      ),
      playbackGap: play && actions ? play.left - actions.right : Infinity,
    };
  });
  expect(dock.height).toBeLessThanOrEqual(56);
  expect(dock.playbackVisible).toBe(true);
  expect(dock.playbackGap).toBeLessThanOrEqual(16);
});

test("a first-visit hint explains how to read, and stays dismissed", async ({ page }) => {
  await openFixture(page);
  const hint = page.getByRole("note", { name: "How to read this timeline" });
  await expect(hint).toBeVisible();
  await hint.getByRole("button", { name: "Got it" }).click();
  await expect(hint).toBeHidden();
  await page.reload();
  await expect(page.locator("#timeline-view")).toBeVisible();
  await expect(hint).toBeHidden();
});

test("event metadata stays compact without hiding tags or source names", async ({
  page,
}, testInfo) => {
  const title = "A deliberately long synthetic archival source title ".repeat(3).trim();
  const url = "https://example.org/citation";
  if (testInfo.project.name === "Mobile Chrome") {
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  }
  await openFixture(page, {
    version: 4,
    title: "Synthetic compact reader",
    categories: [{ id: "c", name: "Meetings", color: "#64748B" }],
    items: [
      {
        id: "e1",
        kind: "range",
        start: "2026-01-01",
        end: "2026-01-03",
        title: "Working session",
        description: "A material event description.",
        categoryId: "c",
        tags: Array.from({ length: 14 }, (_, index) => ({ label: `Project tag ${index + 1}` })),
        evidenceIds: ["web", "local"],
      },
      { id: "e2", kind: "event", start: "2026-01-10", title: "Follow-up", categoryId: "c" },
    ],
    evidence: [
      { id: "web", type: "note", title, url },
      { id: "local", type: "note", title: "Internal entry" },
    ],
  });
  await terminal(page, "e1").evaluate((button: HTMLButtonElement) => button.click());
  const reader = page.getByRole("complementary", { name: "Event details" });
  await expect(reader).toContainText("A material event description.");
  await expect(reader.getByText("Spans a period")).toHaveCount(0);
  const tags = reader.getByRole("list", { name: "Category and tags" });
  await expect(tags.getByRole("listitem")).toHaveCount(15);
  await tags.focus();
  await expect(tags).toBeFocused();
  expect(
    await tags.evaluate((list) => {
      const tops = new Set([...list.children].map((chip) => chip.getBoundingClientRect().top));
      list.scrollLeft = list.scrollWidth;
      return { rows: tops.size, canScroll: list.scrollLeft > 0 };
    }),
  ).toEqual({ rows: 1, canScroll: true });

  await tags.evaluate((list) => {
    list.scrollLeft = 0;
  });
  await tags.press("ArrowRight");
  await expect(reader.getByRole("heading", { name: "Working session" })).toBeVisible();
  await expect.poll(() => tags.evaluate((list) => list.scrollLeft)).toBeGreaterThan(0);
  if (testInfo.project.use.hasTouch) {
    await tags.evaluate((list) => {
      list.scrollLeft = 0;
    });
    const bounds = await tags.boundingBox();
    if (!bounds) throw new Error("Missing tag strip bounds");
    const cdp = await page.context().newCDPSession(page);
    const y = Math.round(bounds.y + 10);
    const x = Math.round(bounds.x + bounds.width - 30);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let step = 1; step <= 6; step += 1) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x - step * 25, y }],
      });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
    await expect(reader.getByRole("heading", { name: "Working session" })).toBeVisible();
    await expect.poll(() => tags.evaluate((list) => list.scrollLeft)).toBeGreaterThan(0);
  }

  const sources = reader.getByRole("list", { name: "Event sources" });
  await expect(sources.getByRole("listitem")).toHaveCount(2);
  const link = sources.getByRole("link", { name: title, exact: true });
  const button = sources.getByRole("button", { name: "Internal entry" });
  await expect(link).toHaveAttribute("href", url);
  await expect(link).toHaveAttribute("title", title);
  expect(
    await link.evaluate((node) => {
      const style = getComputedStyle(node);
      return [
        style.whiteSpace,
        style.textOverflow,
        style.textDecorationLine,
        node.scrollWidth > node.clientWidth,
      ];
    }),
  ).toEqual(["nowrap", "ellipsis", "none", true]);
  expect(
    await button.evaluate((node) => {
      const style = getComputedStyle(node);
      return [style.whiteSpace, style.textOverflow, style.textDecorationLine];
    }),
  ).toEqual(["nowrap", "ellipsis", "none"]);
  if (testInfo.project.name === "Mobile Chrome") {
    await page.screenshot({ path: testInfo.outputPath("compact-event-reader-dark.png") });
  }
});

test("reader presents relationship sources beside the corresponding fact", async ({ page }) => {
  await openFixture(page, {
    version: 4,
    title: "Synthetic provenance fixture",
    categories: [{ id: "c", name: "Meetings", color: "#64748B" }],
    items: [
      {
        id: "e1",
        kind: "event",
        start: "2026-01-01",
        title: "Meeting",
        categoryId: "c",
        evidenceIds: ["event-source"],
      },
      { id: "e2", kind: "event", start: "2026-01-02", title: "Follow-up", categoryId: "c" },
    ],
    entities: [
      { id: "a", type: "person", name: "Alice" },
      { id: "b", type: "person", name: "Bob" },
    ],
    relationships: [
      {
        id: "r-a",
        subjectId: "a",
        objectId: "b",
        predicate: "contacts",
        itemIds: ["e1"],
        sourceIds: ["relationship-source"],
      },
      { id: "r-b", subjectId: "b", objectId: "a", predicate: "meets", itemIds: ["e1"] },
    ],
    evidence: [
      { id: "event-source", type: "note", title: "Event note" },
      { id: "relationship-source", type: "note", title: "Relationship note" },
    ],
  });
  await terminal(page, "e1").evaluate((button: HTMLButtonElement) => button.click());
  const reader = page.getByRole("complementary", { name: "Event details" });
  await expect(reader.locator('[data-relationship-id="r-a"]')).toContainText(
    "Relationship sources: relationship-source",
  );
  await expect(reader.locator('[data-relationship-id="r-b"]')).toContainText(
    "No relationship source attached",
  );
  await expect(reader.getByRole("list", { name: "Event sources" })).toHaveText("Event note");
});

test("readers can open cited PDFs and images from the occurrence", async ({
  page,
  baseURL,
}, testInfo) => {
  if (testInfo.project.name === "Mobile Chrome") {
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  }
  const pdf = new URL("/synthetic-exhibit.pdf#page=2", baseURL);
  const image = new URL("/synthetic-exhibit.png", pdf);
  await openFixture(page, {
    version: 4,
    title: "Synthetic evidence fixture",
    categories: [{ id: "c", name: "Meetings", color: "#64748B" }],
    items: [
      {
        id: "e1",
        kind: "event",
        start: "2026-01-01",
        title: "Meeting",
        categoryId: "c",
        evidenceIds: ["pdf-a", "image-b", "unresolved"],
      },
      { id: "e2", kind: "event", start: "2026-01-02", title: "Follow-up", categoryId: "c" },
    ],
    evidence: [
      { id: "pdf-a", type: "pdf", title: "Filed exhibit", url: pdf.href },
      { id: "image-b", type: "image", title: "Original scan", url: image.href },
      { id: "unresolved", type: "note", title: "Metadata without a file" },
    ],
  });
  await terminal(page, "e1").evaluate((button: HTMLButtonElement) => button.click());
  const citations = page
    .getByRole("complementary", { name: "Event details" })
    .locator(".occurrence-reader-sources");
  await page.route("**/synthetic-exhibit.pdf", (route) =>
    route.fulfill({ contentType: "application/pdf", body: testPdf() }),
  );
  await page.route("**/synthetic-exhibit.png", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC9sAAAAASUVORK5CYII=",
        "base64",
      ),
    }),
  );
  await expect(citations.getByRole("listitem")).toHaveCount(3);
  await citations.getByRole("button", { name: "Filed exhibit" }).click();
  const pdfViewer = page.getByRole("dialog", { name: "Filed exhibit" });
  await expect(pdfViewer.getByRole("img", { name: "Filed exhibit — page 2" })).toBeVisible();
  await pdfViewer.getByRole("button", { name: "Close viewer" }).click();
  await citations.getByRole("button", { name: "Original scan" }).click();
  const imageViewer = page.getByRole("dialog", { name: "Original scan" });
  await expect(imageViewer.getByRole("img", { name: "Original scan" })).toBeVisible();
  await imageViewer.getByRole("button", { name: "Close viewer" }).click();
  await expect(citations.getByRole("button", { name: "Metadata without a file" })).toBeVisible();
  if (testInfo.project.name === "Mobile Chrome") {
    await page.screenshot({ path: testInfo.outputPath("evidence-links-dark.png") });
  }
});

function testPdf(): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 500] /Contents 5 0 R >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 300] /Contents 6 0 R >>",
    "<< /Length 23 >>\nstream\n0 0 1 rg 0 0 50 50 re f\nendstream",
    "<< /Length 23 >>\nstream\n1 0 0 rg 0 0 50 50 re f\nendstream",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("")}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf);
}

test("a single portable project opens and re-exports its embedded evidence", async ({ page }) => {
  const { createPortableProjectFile, readPortableProjectFile } = await import(
    "../../site/portable-project-file"
  );
  const bytes = testPdf().toString("utf8");
  const fixture = {
    version: 4,
    title: "Portable fixture",
    categories: [{ id: "c", name: "Meetings", color: "#64748B" }],
    items: [
      {
        id: "e1",
        kind: "event",
        start: "2026-01-01",
        title: "Meeting",
        categoryId: "c",
        evidenceIds: ["p"],
        extensions: { lumProject: { reviewedEvidence: [{ sourceId: "p", pages: [2] }] } },
      },
    ],
    evidence: [{ id: "p", type: "pdf", title: "Filed exhibit" }],
  };
  const file = await createPortableProjectFile(fixture, [
    { blob: new Blob([bytes], { type: "application/pdf" }), name: "exhibit.pdf", sourceIds: ["p"] },
    {
      blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" }),
      name: "unlinked.jpg",
      sourceIds: [],
    },
  ]);
  let confirmOriginals = false;
  page.on("dialog", (dialog) => {
    if (!confirmOriginals && dialog.message().includes("original evidence files"))
      return dialog.dismiss();
    return dialog.accept();
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data: ShareData) => {
        const file = data.files?.[0];
        if (file) {
          Reflect.set(globalThis, "sharedProject", {
            name: file.name,
            text: await file.text(),
          });
        }
      },
    });
  });
  await page.goto("/lum/");
  await page.waitForFunction(() => typeof Reflect.get(globalThis, "TimelineAgentAPI") === "object");
  await page.locator("#import-json").setInputFiles({
    name: "fixture.lum",
    mimeType: file.type,
    buffer: Buffer.from(await file.arrayBuffer()),
  });
  await expect(page.locator("#visible-count")).toHaveText("1 shown");
  await terminal(page, "e1").evaluate((button: HTMLButtonElement) => button.click());
  const reader = page.getByRole("complementary", { name: "Event details" });
  await reader.getByRole("button", { name: /Filed exhibit/ }).click();
  const viewer = page.getByRole("dialog", { name: "Filed exhibit" });
  await expect(viewer.getByRole("img", { name: "Filed exhibit — page 2" })).toBeVisible();
  expect(
    await viewer
      .getByRole("link", { name: "Download" })
      .evaluate(async (link: HTMLAnchorElement) => (await fetch(link.href)).text()),
  ).toBe(bytes);
  await viewer.getByRole("button", { name: "Close viewer" }).click();
  await reader.getByRole("button", { name: "Close details" }).click();
  await page.locator("#project-menu-toggle").click();
  await page.getByRole("menuitem", { name: "Share project JSON" }).click();
  await page.waitForFunction(() => Boolean(Reflect.get(globalThis, "sharedProject")));
  const shared = await page.evaluate(
    () => Reflect.get(globalThis, "sharedProject") as { name: string; text: string },
  );
  expect(shared.name).toBe("portable-fixture.lum.json");
  expect(JSON.parse(shared.text).title).toBe("Portable fixture");
  expect(shared.text).not.toContain("%PDF-1.4");

  await page.locator("#project-menu-toggle").click();
  await page.getByRole("menuitem", { name: "Save project", exact: true }).click();
  await expect(page.getByText("Portable save cancelled.", { exact: true })).toBeVisible();

  confirmOriginals = true;
  await page.locator("#project-menu-toggle").click();
  const saved = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Save project" }).click();
  const download = await saved;
  expect(download.suggestedFilename()).toBe("portable-fixture.lum");
  const { readFile } = await import("node:fs/promises");
  const downloadPath = await download.path();
  if (!downloadPath) throw new Error("Portable file download is unavailable.");
  const savedBytes = await readFile(downloadPath);
  const roundTrip = await readPortableProjectFile(new Blob([new Uint8Array(savedBytes)]));
  expect(roundTrip?.assets).toHaveLength(2);
  expect(await roundTrip?.assets[0]?.blob.text()).toBe(bytes);
  expect(roundTrip?.assets[0]?.sourceIds).toEqual(["p"]);
});

test("first visit keeps the hint between title and events after phone rotation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/lum/");
  await expect(page.locator("#reading-hint")).toBeVisible();
  for (const [width, height] of [
    [667, 375],
    [568, 320],
    [375, 667],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const hint = document.querySelector("#reading-hint")?.getBoundingClientRect();
            const heading = document
              .querySelector(".timeline-project-heading")
              ?.getBoundingClientRect();
            if (!hint?.height || !heading?.height) return false;
            const events = [...document.querySelectorAll(".timeline-event-terminal")]
              .map((node) => node.getBoundingClientRect())
              .filter((box) => box.width && box.height && box.right > 0 && box.left < innerWidth);
            return (
              hint.top >= heading.bottom &&
              events.length > 0 &&
              events.every(
                (box) => box.top >= hint.bottom || box.right <= hint.left || box.left >= hint.right,
              )
            );
          }),
        { message: `Unobstructed events at ${width} × ${height}` },
      )
      .toBe(true);
  }
});

test("the project title leaves both rows of events readable on short phones", async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await page.goto("/lum/");
  const cards = page.locator(".timeline-event:not(.is-buffered) .timeline-event-terminal:visible");
  await expect(cards.nth(2)).toBeVisible();
  await expect
    .poll(() =>
      cards.evaluateAll((nodes) => {
        const title = document.querySelector(".timeline-project-heading")?.getBoundingClientRect();
        return (
          title &&
          nodes.length >= 3 &&
          nodes.every((node) => {
            const rect = node.getBoundingClientRect();
            return rect.top >= title.bottom && rect.height >= 44;
          })
        );
      }),
    )
    .toBe(true);
});
