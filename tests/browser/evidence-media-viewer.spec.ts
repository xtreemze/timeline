import { expect, type Locator, type Page, test } from "@playwright/test";

test.use({ colorScheme: "dark" });

// A deterministic, public synthetic two-page PDF, including different page sizes.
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

async function manipulate(page: Page, viewport: Locator, media: Locator, touch: boolean) {
  await viewport.scrollIntoViewIfNeeded();
  const bounds = await viewport.boundingBox();
  if (!bounds) throw new Error("Missing viewport");
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  const radius = Math.min(bounds.width, bounds.height) / 8;
  const zoom = () =>
    media.evaluate((el) => Number((el as HTMLElement).style.getPropertyValue("--media-zoom")));
  // Pan along the fitted dimension: a square image in a wide landscape
  // viewport may not overflow horizontally even when enlarged.
  const aspect = await media.evaluate((el) =>
    el instanceof HTMLImageElement
      ? el.naturalWidth / el.naturalHeight
      : (el as HTMLCanvasElement).width / (el as HTMLCanvasElement).height,
  );
  const axis = aspect >= bounds.width / bounds.height ? "x" : "y";
  const pan = () =>
    media.evaluate(
      (el, axis) =>
        Number.parseFloat((el as HTMLElement).style.getPropertyValue(`--media-pan-${axis}`)),
      axis,
    );
  const targetX = x + (axis === "x" ? radius : 0);
  const targetY = y + (axis === "y" ? radius : 0);
  if (touch) {
    const session = await page.context().newCDPSession(page);
    const points = (distance: number) => [
      { x: x - distance, y, id: 1 },
      { x: x + distance, y, id: 2 },
    ];
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: points(radius / 2),
    });
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: points(radius * 1.5),
    });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(zoom).toBeGreaterThan(2);
    const before = await pan();
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y, id: 1 }],
    });
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: targetX, y: targetY, id: 1 }],
    });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(pan).toBeGreaterThan(before);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y, id: 1 }],
    });
    await session.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await session.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, -800);
    await expect.poll(zoom).toBeGreaterThan(2);
    const before = await pan();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(targetX, targetY, { steps: 4 });
    await page.mouse.up();
    await expect.poll(pan).toBeGreaterThan(before);
  }
  await viewport.press("0");
  await expect.poll(zoom).toBe(1);
  await expect.poll(pan).toBe(0);
}

test("PDF viewer provides bounded page navigation and direct manipulation", async ({
  page,
  hasTouch,
}) => {
  await page.route("**/viewer-fixture.pdf", (route) =>
    route.fulfill({ contentType: "application/pdf", body: testPdf() }),
  );
  await page.goto("/component-lab.html");
  const viewer = page.locator("component-lab-media-viewer");
  await viewer.evaluate((element) => {
    element.setAttribute("kind", "pdf");
    element.setAttribute("src", "/viewer-fixture.pdf");
  });
  await expect(viewer.getByRole("button", { name: "Previous page" })).toBeDisabled();
  await expect(viewer.getByRole("spinbutton", { name: "Page number" })).toHaveValue("1");
  const canvas = viewer.locator("canvas");
  await expect(canvas).toBeVisible();
  await viewer.getByRole("button", { name: "Next page" }).click();
  await expect(viewer.getByRole("spinbutton", { name: "Page number" })).toHaveValue("2");
  await expect(viewer.getByRole("button", { name: "Next page" })).toBeDisabled();
  await expect
    .poll(() => canvas.evaluate((el: HTMLCanvasElement) => el.width > el.height))
    .toBe(true);
  const viewport = viewer.locator('[part="viewport"]');
  await viewport.scrollIntoViewIfNeeded();
  await viewport.press("+");
  await expect(viewer.locator('[part="zoom-level"]')).not.toHaveText("100%");
  await viewport.press("0");
  await expect(viewer.locator('[part="zoom-level"]')).toHaveText("100%");
  await manipulate(page, viewport, canvas, hasTouch);
});

test("reading-mode evidence opens in an isolated interactive viewer", async ({
  page,
  hasTouch,
}, testInfo) => {
  await page.route("**/viewer-fixture.pdf", (route) =>
    route.fulfill({ contentType: "application/pdf", body: testPdf() }),
  );
  await page.goto("/lum/");
  await page.evaluate(() => localStorage.removeItem("lum:editing"));
  await page.reload();
  await page.waitForFunction(() =>
    Boolean((globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI),
  );
  page.on("dialog", (dialog) => dialog.accept());
  const image =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lAoAAAAASUVORK5CYII=";
  await page.locator("#import-json").setInputFiles({
    name: "viewer.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 4,
        title: "Viewer test",
        categories: [{ id: "c", name: "Documents", color: "#64748b" }],
        items: [
          {
            id: "e1",
            kind: "event",
            title: "Document received",
            start: "2020-01-01",
            categoryId: "c",
            evidenceIds: ["pdf"],
            media: [{ src: image, alt: "Illustration" }],
          },
          { id: "e2", kind: "event", title: "Other event", start: "2021-01-01", categoryId: "c" },
        ],
        evidence: [
          {
            id: "pdf",
            type: "pdf",
            title: "Two-page document",
            url: new URL("/viewer-fixture.pdf", page.url()).href,
          },
        ],
      }),
    ),
  });
  await expect(page.locator("#visible-count")).toHaveText("2 shown");
  await page
    .locator('.timeline-event-terminal[data-id="e1"]')
    .first()
    .evaluate((el: HTMLButtonElement) => el.click());
  const reader = page.getByRole("complementary", { name: "Event details" });
  await reader.getByRole("button", { name: "Enlarge: Illustration" }).click();
  const dialog = page.getByRole("dialog", { name: "Illustration" });
  await expect(dialog).toBeVisible();
  const viewport = dialog.locator('[part="viewport"]');
  await viewport.press("+");
  await expect(dialog.locator('[part="zoom-level"]')).toHaveText("125%");
  await viewport.press("ArrowRight");
  await viewport.press("0");
  await manipulate(page, viewport, dialog.locator("img"), hasTouch);
  await dialog.getByRole("button", { name: "Close viewer" }).click();
  await expect(dialog).toBeHidden();
  await expect(reader.getByRole("heading", { level: 2 })).toHaveText("Document received");
  await reader.getByRole("button", { name: "Two-page document" }).click();
  const pdfDialog = page.getByRole("dialog", { name: "Two-page document" });
  await expect(pdfDialog).toBeVisible();
  await expect(pdfDialog.getByRole("button", { name: "Next page" })).toBeEnabled();
  await pdfDialog.getByRole("button", { name: "Next page" }).click();
  await expect(pdfDialog.getByRole("spinbutton", { name: "Page number" })).toHaveValue("2");
  await expect(pdfDialog.locator("canvas")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("evidence-viewer.png") });
  await pdfDialog.getByRole("button", { name: "Close viewer" }).click();
  await expect(reader.getByRole("heading", { level: 2 })).toHaveText("Document received");
});

test("the occurrence media deck can open a PDF without navigating away", async ({ page }) => {
  await page.route("**/viewer-fixture.pdf", (route) =>
    route.fulfill({ contentType: "application/pdf", body: testPdf() }),
  );
  await page.goto("/component-lab.html");
  await page.addStyleTag({ url: "/timeline-view.css" });
  await page.addStyleTag({ url: "/styles.css" });
  await page.evaluate(async () => {
    const pdf = await fetch("/viewer-fixture.pdf").then((response) => response.blob());
    const deck = document.createElement("luum-occurrence-deck") as HTMLElement & {
      setDeck(input: unknown): void;
    };
    deck.style.cssText = "position:relative;width:300px;height:250px";
    document.body.append(deck);
    deck.setDeck({
      occurrenceId: "pdf-test",
      frames: [
        { kind: "pdf", blob: pdf, alt: "Scanned document" },
        { kind: "context", body: "Event context" },
      ],
    });
  });
  const deck = page.locator("luum-occurrence-deck").last();
  await deck.getByRole("button", { name: "Open PDF" }).click();
  const dialog = page.getByRole("dialog", { name: "Scanned document" });
  await expect(dialog.getByRole("button", { name: "Next page" })).toBeEnabled();
  await expect(dialog.getByRole("link", { name: "Download" })).toHaveAttribute("href", /^blob:/);
  const number = dialog.getByRole("spinbutton", { name: "Page number" });
  await number.fill("2");
  await number.press("Enter");
  await expect(dialog.getByRole("button", { name: "Next page" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Close viewer" }).click();
  await expect(deck).toHaveAttribute("data-active-kind", "pdf");
  await deck.getByRole("button", { name: "Next frame" }).click();
  await expect(deck).toHaveAttribute("data-active-kind", "context");
});

test("PDF raster buffers are released after copying and after detaching the viewer", async ({
  page,
}) => {
  await page.route("**/viewer-fixture.pdf", (route) =>
    route.fulfill({ contentType: "application/pdf", body: testPdf() }),
  );
  // Retain a diagnostic reference to the scratch canvas passed to the displayed
  // canvas, so the test observes explicit release rather than GC timing.
  await page.addInitScript(() => {
    const drawImage = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (
      this: CanvasRenderingContext2D,
      ...args: unknown[]
    ) {
      if (this.canvas.getAttribute("part") === "page" && args[0] instanceof HTMLCanvasElement) {
        Reflect.set(this.canvas, "testScratch", args[0]);
      }
      Reflect.apply(drawImage, this, args);
    };
  });
  await page.goto("/component-lab.html");
  const viewer = page.locator("component-lab-media-viewer");
  await viewer.evaluate((element) => {
    element.setAttribute("kind", "pdf");
    element.setAttribute("src", "/viewer-fixture.pdf");
  });
  const canvas = viewer.locator("canvas");
  await expect(canvas).toBeVisible();
  await expect
    .poll(() =>
      canvas.evaluate((el: HTMLCanvasElement) => {
        const scratch = Reflect.get(el, "testScratch");
        return scratch ? [scratch.width, scratch.height] : null;
      }),
    )
    .toEqual([0, 0]);
  const handle = await canvas.elementHandle();
  if (!handle) throw new Error("Missing PDF canvas");
  await viewer.evaluate((element) => {
    Reflect.set(document.body, "detachedViewer", element);
    element.remove();
  });
  expect(
    await handle.evaluate((el) => {
      if (!(el instanceof HTMLCanvasElement)) throw new Error("Missing PDF canvas");
      return [el.width, el.height];
    }),
  ).toEqual([0, 0]);
  await page.evaluate(() => {
    const detachedViewer = Reflect.get(document.body, "detachedViewer");
    document.body.append(detachedViewer);
    Reflect.deleteProperty(document.body, "detachedViewer");
  });
  await expect(viewer.locator("canvas")).toBeVisible();
  await expect
    .poll(() => viewer.locator("canvas").evaluate((el: HTMLCanvasElement) => el.width))
    .toBeGreaterThan(0);
  await handle.dispose();
});
