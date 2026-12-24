import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "@playwright/test";
import { timelinePreviewSource } from "../../site/timeline-preview-source.ts";

const original = "https://commons.wikimedia.org/wiki/Special:FilePath/Synthetic%20Preview.jpg";
const thumbnail = `${original}?width=128`;

test("only unsigned public Commons FilePath raster previews use a bounded derivative", () => {
  assert.equal(timelinePreviewSource(original), thumbnail);
  assert.equal(
    timelinePreviewSource("https://commons.wikimedia.org/wiki/Special:FilePath/Example.png"),
    "https://commons.wikimedia.org/wiki/Special:FilePath/Example.png?width=128",
  );
  for (const source of [
    "/media/local.jpg",
    "blob:https://example.invalid/a",
    "data:image/png;base64,abc",
    "https://private.example.invalid/wiki/Special:FilePath/Synthetic.jpg",
    "https://commons.wikimedia.org.evil.invalid/wiki/Special:FilePath/Synthetic.jpg",
    "http://commons.wikimedia.org/wiki/Special:FilePath/Synthetic.jpg",
    "https://user@commons.wikimedia.org/wiki/Special:FilePath/Synthetic.jpg",
    `${original}?token=private`,
    `${original}?width=64`,
    `${original}#private`,
    "https://commons.wikimedia.org/wiki/Special:FilePath/Foo%2FBar.jpg",
    "https://commons.wikimedia.org/wiki/Special:FilePath/Foo%5CBar.jpg",
    "https://commons.wikimedia.org/wiki/Special:FilePath/Animated.gif",
    "https://commons.wikimedia.org/wiki/Special:FilePath/Document.pdf",
  ])
    assert.equal(timelinePreviewSource(source), source);
});

test("synthetic browser requests only the preview derivative, preserves original for explicit details", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const seen = [];
    await page.route(`${original}*`, async (route) => {
      seen.push(route.request().url());
      const derivative = new URL(route.request().url()).searchParams.has("width");
      await route.fulfill(
        derivative
          ? { status: 404, body: "synthetic unavailable derivative" }
          : {
              status: 200,
              contentType: "image/svg+xml",
              body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="green"/></svg>',
            },
      );
    });
    await page.setContent('<button id="detail">Open original</button><div id="preview"></div>');
    await page.evaluate(
      ({ original, preview }) => {
        const image = document.createElement("img");
        image.alt = "Decorative synthetic thumbnail";
        image.loading = "lazy";
        image.src = preview;
        const previewHost = document.querySelector("#preview");
        const detail = document.querySelector("#detail");
        if (!previewHost || !detail) throw new Error("Synthetic fixture DOM missing");
        previewHost.append(image);
        detail.addEventListener("click", () => {
          const full = document.createElement("img");
          full.alt = "Original synthetic image";
          full.src = original;
          document.body.append(full);
        });
      },
      { original, preview: timelinePreviewSource(original) },
    );
    await page.locator("#preview img").waitFor();
    await page.waitForFunction(() => {
      const image = document.querySelector("#preview img");
      return image instanceof HTMLImageElement && image.complete;
    });
    assert.deepEqual(seen, [thumbnail], "failed preview never silently fetches full original");
    const fullResponse = page.waitForResponse((response) => response.url() === original);
    await page.locator("#detail").click();
    assert.equal((await fullResponse).status(), 200);
    assert.deepEqual(seen, [thumbnail, original]);
  } finally {
    await browser.close();
  }
});
