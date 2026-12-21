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
  await expect(frame.locator("#hosted-account-dialog")).not.toHaveAttribute("open", "");
});
