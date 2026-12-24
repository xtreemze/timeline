import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(({}, info) =>
  test.skip(info.project.use.hasTouch === true, "Desktop pointer required"),
);

test("a stationary desktop hold picks once and release cannot reopen the reader", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const calls: unknown[] = [];
    Object.defineProperty(globalThis, "lumHapticCalls", { value: calls });
    Object.defineProperty(globalThis, "webkit", {
      configurable: true,
      value: {
        messageHandlers: {
          lumHaptic: {
            postMessage: (body: unknown) => {
              calls.push(body);
              return Promise.resolve(true);
            },
          },
        },
      },
    });
  });
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  await page.locator("#import-json").setInputFiles({
    name: "native-haptics.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 4,
        title: "Native haptics fixture",
        items: Array.from({ length: 12 }, (_, index) => ({
          id: `e${index + 1}`,
          kind: "event",
          start: `2010-${String(index + 1).padStart(2, "0")}-10`,
          title: `Event ${index + 1}`,
        })),
      }),
    ),
  });
  await expect(page.locator("#visible-count")).toHaveText("12 shown");
  await page.locator("#reading-hint-dismiss").click();
  const card = page.locator(".timeline-event-terminal:visible").first();
  const box = await card.boundingBox();
  if (!box) throw new Error("Missing card");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  const picks = () =>
    page.evaluate(() => {
      const root = document.querySelector("#timeline-view") as HTMLElement & {
        ensureTimelineController(): { pickedIds: Set<string> };
      };
      return [...root.ensureTimelineController().pickedIds];
    });
  await expect.poll(picks).toHaveLength(1);
  // Release well beyond the initial suppression window.
  await page.waitForTimeout(1000);
  await page.mouse.up();
  const reader = page.getByRole("complementary", { name: "Event details" });
  await expect(reader).toBeHidden();
  await expect.poll(picks).toHaveLength(1);
  expect(
    await page.evaluate(() => (globalThis as { lumHapticCalls?: unknown[] }).lumHapticCalls),
  ).toEqual([{ version: 1, kind: "long-press" }]);
});
