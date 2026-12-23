/// <reference types="@webgpu/types" />
import { expect, test } from "@playwright/test";
import { entityPixels, graphCanvasBox } from "./world-rendered-pixels.ts";

/**
 * The WorldSurface keeps WebGL2 as the production default while WebGPU remains
 * an explicitly opted-in certification backend via `?renderer=webgpu`.
 * CI enables Vulkan composition; the independent probe reports the adapter
 * actually selected by Chromium.
 */
test.use({
  // The default compositor independently failed WebGPU canvas presentation
  // on this runner (even with Xvfb). Enable Vulkan composition and require a
  // genuine canvas draw, not merely successful device creation.
  channel: "chromium",
  launchOptions: {
    args: [
      "--enable-unsafe-webgpu",
      "--enable-unsafe-swiftshader",
      "--enable-gpu",
      // On macOS, forcing the Linux compositor selects SwiftShader and
      // produces an invalid canvas texture even in the independent probe.
      ...(process.platform === "darwin"
        ? ["--use-angle=metal"]
        : ["--use-angle=vulkan", "--enable-features=Vulkan", "--disable-vulkan-surface"]),
      "--ignore-gpu-blocklist",
    ],
  },
});

test("the browser can render and read back an independent WebGPU canvas", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "Desktop Chrome", "one engine run is enough");
  // An application-free secure-origin page distinguishes browser/driver loss
  // from Lūm's renderer. This remains a mandatory certification, not a skip
  // or permission to accept WebGL when native rendering is requested.
  const url = "/__webgpu-canvas-probe";
  await page.route(`**${url}`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><canvas width="1" height="1"></canvas>',
    }),
  );
  await page.goto(url);
  page.on("console", (message) => console.log(`Independent WebGPU: ${message.text()}`));
  const pixel = await page.evaluate(async () => {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw new Error("No WebGPU adapter");
    console.info(
      `Adapter: ${adapter.info.vendor} ${adapter.info.architecture} ${adapter.info.device}`,
    );
    const device = await adapter.requestDevice();
    device.addEventListener("uncapturederror", (event) => console.error(event.error.message));
    const canvas = document.querySelector("canvas");
    const context = canvas?.getContext("webgpu") as GPUCanvasContext | null | undefined;
    if (!context) throw new Error("No WebGPU canvas context");
    try {
      return await Promise.race([
        (async () => {
          device.pushErrorScope("validation");
          context.configure({
            device,
            format: navigator.gpu.getPreferredCanvasFormat(),
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
          });
          const texture = context.getCurrentTexture();
          const buffer = device.createBuffer({
            size: 256,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          });
          const encoder = device.createCommandEncoder();
          const pass = encoder.beginRenderPass({
            colorAttachments: [
              {
                view: texture.createView(),
                clearValue: { r: 0, g: 1, b: 0, a: 1 },
                loadOp: "clear",
                storeOp: "store",
              },
            ],
          });
          pass.end();
          encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: 256 }, [1, 1, 1]);
          device.queue.submit([encoder.finish()]);
          const validation = await device.popErrorScope();
          if (validation) throw new Error(validation.message);
          await buffer.mapAsync(GPUMapMode.READ);
          const result = Array.from(new Uint8Array(buffer.getMappedRange()).slice(0, 4));
          buffer.unmap();
          buffer.destroy();
          return result;
        })(),
        device.lost.then(({ reason, message }) => {
          throw new Error(`Independent WebGPU canvas device lost (${reason}): ${message}`);
        }),
      ]);
    } finally {
      context.unconfigure();
      device.destroy();
    }
  });
  expect(pixel, "a genuine canvas draw must produce the expected green pixel").toEqual([
    0, 255, 0, 255,
  ]);
});

test("the production world defaults to WebGL2 and renders on WebGPU when opted in", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "Desktop Chrome", "one engine run is enough");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      console.error(`WebGPU browser console: ${message.text()}`);
    }
  });

  // Default production baseline remains WebGL2 while WebGPU parity is certified.
  await page.goto("/lum/");
  await expect(page.locator(".temporal-graph-canvas").first()).toHaveAttribute(
    "data-world-renderer",
    "webgl",
  );
  const baselineBox = await graphCanvasBox(page);
  await expect.poll(async () => (await entityPixels(page, baselineBox)).count).toBeGreaterThan(100);
  await page.screenshot({ path: testInfo.outputPath("webgl-baseline.png"), clip: baselineBox });

  await page.goto("/lum/?renderer=webgpu");
  const container = page.locator(".temporal-graph-canvas").first();
  await expect(container).toHaveAttribute("data-world-renderer", "webgpu");
  await expect(container.locator('[role="status"]')).toContainText(/World view: [1-9]/);

  const box = await graphCanvasBox(page);
  try {
    await expect.poll(async () => (await entityPixels(page, box)).count).toBeGreaterThan(100);
  } finally {
    // Preserve the actual GPU pixels on either outcome so a missing marker,
    // incorrect alpha, or framing mismatch can be distinguished from silence.
    await page.screenshot({ path: testInfo.outputPath("webgpu-native.png"), clip: box });
    console.log("Native WebGPU entity pixels", await entityPixels(page, box));
  }
  await expect(container).toHaveAttribute("data-world-renderer", "webgpu");
  const before = await page.screenshot({ clip: box });
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect
    .poll(async () => Buffer.compare(await page.screenshot({ clip: box }), before) !== 0)
    .toBe(true);
  // Recovery is useful, but it does not certify native WebGPU drawing.
  await expect(container).toHaveAttribute("data-world-renderer", "webgpu");
  await expect(container).not.toHaveAttribute("data-world-renderer-recovery", "webgl");
  expect(errors).toEqual([]);
});

test("a lost experimental WebGPU device recovers via WebGL2 without replacing the project", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "Desktop Chrome", "one engine run is enough");
  await page.addInitScript(() => {
    const request = GPUAdapter.prototype.requestDevice;
    Object.defineProperty(GPUAdapter.prototype, "requestDevice", {
      configurable: true,
      async value(this: GPUAdapter, ...args: Parameters<GPUAdapter["requestDevice"]>) {
        const device = await Reflect.apply(request, this, args);
        document.documentElement.dataset.testWebgpuRequested = "true";
        document.addEventListener("test-webgpu-loss", () => device.destroy(), { once: true });
        return device;
      },
    });
  });
  await page.goto("/lum/?renderer=webgpu");
  await expect(page.locator("html")).toHaveAttribute("data-test-webgpu-requested", "true");
  const world = page.locator(".temporal-graph-canvas").first();
  const outline = world.getByRole("navigation", { name: "World objects" });
  const entity = outline
    .locator("h2", { hasText: "Entities" })
    .locator("xpath=following-sibling::ul[1]//button")
    .first();
  await entity.focus();
  await page.keyboard.press("Enter");
  await expect(entity).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Show whole world" }).click();
  const zoom = page.getByRole("slider", { name: "World zoom level" });
  const beforeZoom = await zoom.inputValue();
  await page.evaluate(() => document.dispatchEvent(new Event("test-webgpu-loss")));
  await expect(world).toHaveAttribute("data-world-renderer", "webgl");
  await expect(world).toHaveAttribute("data-world-renderer-state", "ready");
  await expect(world).toHaveAttribute("data-world-renderer-recovery", "webgl");
  await expect(world.locator("canvas")).toHaveCount(1);
  await expect(entity).toHaveAttribute("aria-pressed", "true");
  await expect(zoom).toHaveValue(beforeZoom);
  // Fit back to the content before requiring readable entity pixels.
  await page.getByRole("button", { name: "Fit to content" }).click();
  const clip = await graphCanvasBox(page);
  await expect.poll(async () => (await entityPixels(page, clip)).count).toBeGreaterThan(100);
  await expect(page.locator("#timeline-surface")).toBeVisible();
  const before = await page.screenshot({ clip });
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect
    .poll(async () => Buffer.compare(await page.screenshot({ clip }), before) !== 0)
    .toBe(true);
});
