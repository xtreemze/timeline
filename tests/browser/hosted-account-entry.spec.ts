import { expect, test } from "@playwright/test";

const workspace = "https://private-workspace.example/hosted/";

test("public Account launches only an explicitly chosen private workspace", async ({
  page,
  context,
  isMobile,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: isMobile ? "dark" : "light" });
  let launches = 0;
  await context.route("https://private-workspace.example/**", (route) => {
    launches++;
    return route.fulfill({ contentType: "text/html", body: "<title>Private workspace</title>" });
  });
  const open = async () => {
    await page.getByRole("button", { name: "Project actions" }).click();
    await expect(page.getByRole("menuitem", { name: "Load example" })).toBeVisible();
    await page.getByRole("menuitem", { name: "Account" }).click();
  };
  await page.goto("/lum/");
  await open();
  const account = page.getByRole("dialog", { name: "Account" });
  const input = account.getByRole("textbox", { name: "Private workspace address" });
  const submit = account.getByRole("button", { name: "Open private workspace" });
  await expect(account).toBeVisible();
  expect(launches).toBe(0);
  await input.fill("https://private-workspace.example/hosted/?project=private");
  await submit.click();
  await expect(account.getByRole("alert")).toBeVisible();
  expect(launches).toBe(0);
  await input.fill("https://private-workspace.example");
  await account.getByRole("checkbox", { name: "Remember this address on this device" }).check();
  if (isMobile) await page.screenshot({ path: testInfo.outputPath("account-dark.png") });
  const [popup] = await Promise.all([context.waitForEvent("page"), submit.click()]);
  await popup.waitForURL(workspace);
  expect(await popup.evaluate(() => window.opener)).toBe(null);
  expect(launches).toBe(1);
  await popup.close();
  await page.reload();
  await open();
  await expect(input).toHaveValue(workspace);
  expect(launches).toBe(1);
  await account.getByRole("button", { name: "Forget address" }).click();
  await expect(input).toHaveValue("");
  await account.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("button", { name: "Project actions" })).toBeFocused();
});

test("the public account launcher stays hidden when Lūm is embedded", async ({ page }) => {
  await page.route("**/account-iframe-parent", (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: '<iframe title="Embedded Lūm" src="/lum/"></iframe>',
    }),
  );
  await page.goto("/account-iframe-parent");
  const frame = page.frameLocator('iframe[title="Embedded Lūm"]');
  await expect
    .poll(() => frame.locator("body").evaluate(() => "TimelineAgentAPI" in globalThis))
    .toBe(true);
  await expect(frame.locator("#hosted-account-group")).toHaveAttribute("hidden", "");
  await expect(frame.locator("#hosted-account-dialog")).toBeHidden();
  await expect(frame.locator("#workspace-account-open")).toBeHidden();
  await expect(frame.locator("#workspace-account-status")).toHaveText("Embedded project");
});

test("full-width footer declares local project status and uses the existing account dialog", async ({
  page,
  context,
  isMobile,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: isMobile ? "dark" : "light" });
  let launches = 0;
  await context.route("https://private-workspace.example/**", (route) => {
    launches++;
    return route.fulfill({ contentType: "text/html", body: "<title>Private workspace</title>" });
  });
  await page.addInitScript((address) => {
    localStorage.removeItem("lum:editing");
    localStorage.setItem("lum:hosted-workspace-address:v1", address);
  }, workspace);
  await page.goto("/lum/");
  const dock = page.getByRole("navigation", { name: "Workspace controls" });
  await expect(dock).toBeVisible();
  const geometry = () =>
    dock.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const view = element.querySelector("#timeline-view-controls");
      const account = element.querySelector("#workspace-account-slot");
      const viewRect = view?.getBoundingClientRect();
      const accountRect = account?.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        width: rect.width,
        height: rect.height,
        viewport: window.innerWidth,
        scrollWidth: element.scrollWidth,
        viewRight: viewRect?.right ?? 0,
        viewClient: view?.clientWidth ?? 0,
        viewScroll: view?.scrollWidth ?? 0,
        accountLeft: accountRect?.left ?? 0,
        accountRight: accountRect?.right ?? 0,
      };
    });
  const baseline = await geometry();
  expect(baseline.left).toBeGreaterThanOrEqual(-1);
  expect(baseline.right).toBeLessThanOrEqual(baseline.viewport + 1);
  expect(baseline.width).toBeCloseTo(baseline.viewport, 0);
  expect(baseline.height).toBeLessThanOrEqual(56);
  // A remembered HTTPS workspace address is not a login or a connection.
  const account = dock.getByRole("button", {
    name: "Local project, open private workspace account",
  });
  await expect(account).toBeVisible();
  const status = dock.locator("#workspace-account-status");
  await expect(status).toHaveText("Local project");
  await expect(status).toBeVisible();
  await expect(status).toHaveAttribute(
    "aria-label",
    "Local project, no online workspace connected",
  );
  const initial = await geometry();
  // Desktop's reading view must own the real remaining footer width, not the
  // old 320px composer column with an empty third column beside it.
  if (initial.viewport >= 700) expect(initial.viewRight).toBeGreaterThanOrEqual(initial.right - 8);

  expect(launches).toBe(0);
  const world = page.locator(".temporal-graph-canvas canvas").first();
  await expect(world).toBeVisible();
  const before = await world.boundingBox();
  if (initial.scrollWidth <= initial.width + 1 && initial.viewScroll <= initial.viewClient + 1) {
    // When the commands fit, the account occupies the genuine trailing space.
    expect(initial.viewRight - initial.accountRight).toBeLessThanOrEqual(8);
  }
  if (
    initial.viewport < 700 &&
    initial.scrollWidth > initial.width + 1 &&
    (await page.evaluate(() => navigator.maxTouchPoints > 0))
  ) {
    const box = await dock.boundingBox();
    if (!box) throw new Error("Missing footer swipe geometry");
    const start = box.x + box.width * 0.8;
    const end = box.x + box.width * 0.15;
    const y = box.y + 2;
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: start, y }],
    });
    for (let n = 1; n <= 6; n++) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: start + ((end - start) * n) / 6, y }],
      });
      await page.waitForTimeout(20);
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => dock.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
    await session.detach();
  }
  await account.scrollIntoViewIfNeeded();
  const visible = await geometry();
  expect(visible.accountLeft).toBeGreaterThanOrEqual(visible.left - 1);
  expect(visible.accountRight).toBeLessThanOrEqual(visible.right + 1);
  expect(visible.width).toBeCloseTo(initial.width, 0);
  expect(visible.height).toBeCloseTo(initial.height, 0);
  expect(await world.boundingBox()).toEqual(before);
  expect(
    await account.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const label = element.parentElement
        ?.querySelector("#workspace-account-status")
        ?.getBoundingClientRect();
      const icon = element.querySelector(".semantic-icon")?.getBoundingClientRect();
      return Boolean(
        label &&
          icon &&
          Math.abs(rect.width - rect.height) <= 1 &&
          Math.abs(icon.x + icon.width / 2 - (rect.x + rect.width / 2)) <= 0.75 &&
          Math.abs(icon.y + icon.height / 2 - (rect.y + rect.height / 2)) <= 0.75 &&
          label.right <= rect.left + 1,
      );
    }),
  ).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("footer-account.png") });
  await account.click();
  const dialog = page.getByRole("dialog", { name: "Account" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Private workspace address" })).toHaveValue(
    workspace,
  );
  expect(launches).toBe(0);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(account).toBeFocused();
  await expect(status).toHaveText("Local project");
  await account.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(account).toBeFocused();
});
