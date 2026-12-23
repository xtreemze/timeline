import { expect, type Locator, type Page, test } from "@playwright/test";

/**
 * On every chip the leading icon's centre is the centre of the round left end:
 * half the chip's height from the left, and half from the top.
 */
async function leadOffset(chip: Locator) {
  return chip.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const icon = element.querySelector(
      ":scope > .semantic-icon, :scope > .swatch, :scope > .input-token-icon > svg",
    );
    const radius = box.height / 2;
    if (icon) {
      const lead = icon.getBoundingClientRect();
      return {
        x: Math.abs(lead.left + lead.width / 2 - box.left - radius),
        y: Math.abs(lead.top + lead.height / 2 - box.top - radius),
        round: Number.parseFloat(getComputedStyle(element).borderTopLeftRadius) >= radius - 0.5,
      };
    }
    // The category dot is a pseudo-element, so read where its box was laid out.
    const chipStyle = getComputedStyle(element);
    const dot = getComputedStyle(element, "::before");
    const x =
      Number.parseFloat(chipStyle.borderLeftWidth) +
      Number.parseFloat(chipStyle.paddingLeft) +
      Number.parseFloat(dot.width) / 2;
    const y =
      Number.parseFloat(chipStyle.borderTopWidth) +
      Number.parseFloat(dot.marginTop) +
      Number.parseFloat(dot.height) / 2;
    return {
      x: Math.abs(x - radius),
      y: Math.abs(y - radius),
      round: Number.parseFloat(chipStyle.borderTopLeftRadius) >= radius - 0.5,
    };
  });
}

async function expectCentred(chip: Locator, name: string) {
  await expect(chip, name).toBeVisible();
  const offset = await leadOffset(chip);
  expect(offset.x, `${name}: across`).toBeLessThanOrEqual(0.75);
  expect(offset.y, `${name}: down`).toBeLessThanOrEqual(0.75);
  expect(offset.round, `${name}: round left end`).toBe(true);
}

async function open(page: Page) {
  await page.goto("/lum/");
  await expect(page.locator(".timeline-event-terminal:visible").first()).toBeVisible();
}

// A first visit opens in reading mode, where a tap shows the event reader.
test.use({ storageState: { cookies: [], origins: [] } });

test("chips in the title bar and the panels centre their icon in the round end", async ({
  page,
}) => {
  await open(page);
  await expectCentred(page.locator(".story-strip-guide"), "guide");
  await expectCentred(page.locator(".story-strip-group .story-strip-chip").first(), "story");

  await page
    .locator('.timeline-event-terminal[data-id="pigs-leave-home"]')
    .evaluate((button: HTMLButtonElement) => button.click());
  const precision = page.locator(".occurrence-reader-precision");
  await expectCentred(precision, "precision");
  for (const size of ["24px", "36px", "52px"]) {
    await precision.evaluate((chip, value) => {
      chip.style.setProperty("--chip-size", value);
    }, size);
    await expectCentred(precision, `precision at ${size}`);
  }
});

test("tags and categories in the timeline browser centre their icon", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("lum:editing", "on"));
  await open(page);
  await page.locator("#timeline-browser-toggle").click();
  await page.locator("#timeline-list .timeline-category-group").first().click();
  await expectCentred(page.locator("#timeline-list .event-tag:visible").first(), "tag");
  await expectCentred(page.locator("#timeline-list .category:visible").first(), "category");
});

test("the map's back chip centres its icon", async ({ page }) => {
  await open(page);
  const back = page.locator(".world-group-back");
  await back.evaluate((chip) => chip.removeAttribute("hidden"));
  await expectCentred(back, "back to the group");
});

test("composer chips centre their colour dot", async ({ page }) => {
  await page.goto("/component-lab.html");
  const composer = page.locator("component-lab-composer");
  await composer.getByRole("combobox").fill("Ada");
  await composer.getByRole("option", { name: /Ada Lovelace/ }).click();
  await expectCentred(composer.locator('[part="chip"]'), "composer chip");
});

test("timeline cards keep the picture and its badge icon centred", async ({ page }) => {
  await open(page);
  const offsets = await page.evaluate(() => {
    const result: { name: string; x: number; y: number }[] = [];
    const add = (name: string, inner: Element | null, outer: Element | null) => {
      if (!(inner && outer)) return;
      const a = inner.getBoundingClientRect();
      const b = outer.getBoundingClientRect();
      if (!(a.width && b.width)) return;
      result.push({
        name,
        x: Math.abs(a.left + a.width / 2 - b.left - b.width / 2),
        y: Math.abs(a.top + a.height / 2 - b.top - b.height / 2),
      });
    };
    for (const card of document.querySelectorAll(".timeline-event:not([hidden])")) {
      const art = card.querySelector(".timeline-event-art");
      add("picture", card.querySelector(".timeline-event-art-image"), art);
      for (const badge of card.querySelectorAll(
        ".timeline-event-icon-badge, .timeline-cluster-icon-badge",
      )) {
        add("badge icon", badge.querySelector("svg"), badge);
      }
      for (const picture of card.querySelectorAll(".timeline-cluster-image")) {
        add("group picture", picture, picture.parentElement);
      }
    }
    return result;
  });
  expect(offsets.some((offset) => offset.name === "picture")).toBe(true);
  expect(offsets.some((offset) => offset.name === "badge icon")).toBe(true);
  expect(offsets.filter((offset) => offset.x > 0.75 || offset.y > 0.75)).toEqual([]);
});

test("the event composer's word chips centre their icon and stay under the typed text", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("lum:editing", "on"));
  await open(page);
  const composer = page.locator("#occurrence-composer");
  await composer.locator(".compact").click();
  const input = composer.getByRole("combobox");
  await input.fill('@alice meets @bob at "Old Town Hall" on 2026-09-29');
  // The suggestion buttons use Lūm's typeface, not the browser's default for buttons.
  const face = (locator: Locator) => locator.evaluate((node) => getComputedStyle(node).fontFamily);
  await expect(composer.locator(".option").first()).toBeVisible();
  expect(await face(composer.locator(".option").first())).toBe(await face(page.locator("body")));
  const chips = composer.locator(".input-token");
  await expect(chips).toHaveCount(5);
  for (const [index, chip] of (await chips.all()).entries()) {
    await expectCentred(chip, `word chip ${index}`);
  }
  // Neighbouring chips never touch, and the last chip's text sits where the input draws it.
  const layout = await composer.locator(".input-shell").evaluate((shell) => {
    const field = shell.querySelector("input");
    const content = shell.querySelector(".input-decoration-content");
    if (!(field && content)) throw new Error("composer input layers missing");
    const boxes = [...shell.querySelectorAll(".input-token")].map((chip) =>
      chip.getBoundingClientRect(),
    );
    const style = getComputedStyle(field);
    const probe = document.createElement("span");
    probe.style.cssText = `position:absolute;white-space:pre;font:${style.font};word-spacing:${style.wordSpacing}`;
    shell.append(probe);
    const last = [...shell.querySelectorAll(".input-token-text")].at(-1);
    if (!last) throw new Error("no word chips");
    probe.textContent = field.value.slice(0, field.value.lastIndexOf(last.textContent ?? ""));
    const typed = probe.getBoundingClientRect().width;
    probe.remove();
    return {
      gaps: boxes.slice(1).map((box, index) => box.left - (boxes[index]?.right ?? 0)),
      drift: Math.abs(
        last.getBoundingClientRect().left - content.getBoundingClientRect().left - typed,
      ),
    };
  });
  expect(Math.min(...layout.gaps)).toBeGreaterThan(0);
  expect(layout.drift).toBeLessThan(1);
});
