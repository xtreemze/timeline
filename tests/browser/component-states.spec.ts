import { expect, type Locator, type Page, test } from "@playwright/test";

type Option = { id: string; label: string; detail?: string; color?: string; disabled?: boolean };
type Composer = HTMLElement & {
  suggestions: readonly Option[];
  selected: readonly Option[];
  multiple: boolean;
};

const option = (id: string, label: string): Option => ({
  id,
  label,
  detail: "Place",
  color: "oklch(62% 0.14 150)",
});
const LONG =
  "Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft and its successors";

test.beforeEach(async ({ page }) => {
  await page.goto("/component-lab.html");
  await page.waitForFunction(() => customElements.get("component-lab-composer"));
});

/** Replaces the lab with one composer in a host of the given width. */
async function mountComposer(
  page: Page,
  setup: { width: string; dir?: string; suggestions: Option[]; selected?: Option[] },
): Promise<Locator> {
  await page.evaluate(({ width, dir, suggestions, selected }) => {
    const host = document.createElement("div");
    host.id = "host";
    host.style.inlineSize = width;
    if (dir) host.dir = dir;
    const composer = document.createElement("component-lab-composer") as Composer;
    composer.multiple = true;
    composer.suggestions = suggestions;
    composer.selected = selected ?? [];
    host.append(composer);
    document.body.replaceChildren(host);
  }, setup);
  return page.locator("#host component-lab-composer");
}

const box = async (locator: Locator) => {
  const found = await locator.boundingBox();
  if (!found) throw new Error("Expected a visible element");
  return found;
};

for (const [name, width] of [
  ["a 240px sidebar", "240px"],
  ["a very wide host", "2400px"],
] as const) {
  test(`composer stays inside ${name}, with long names and chips`, async ({ page }) => {
    const composer = await mountComposer(page, {
      width,
      suggestions: [option("long", LONG), option("short", "Oslo")],
      selected: [option("kept", LONG), option("kept-2", "Bergen")],
    });
    const host = await box(page.locator("#host"));
    const field = await box(composer.locator("[part='field']"));
    expect(field.width).toBeCloseTo(host.width, 0);
    // A chip never fills the field, so its remove button and the input stay reachable.
    const chip = await box(composer.locator("[part='chip']").first());
    expect(chip.width).toBeLessThanOrEqual(field.width * 0.75);

    const input = composer.locator("input");
    await input.focus();
    await input.press("ArrowDown");
    const popup = composer.locator("[part='popup']");
    await expect(popup).toBeVisible();
    const list = await box(popup);
    const viewport = page.viewportSize();
    expect(list.x).toBeGreaterThanOrEqual(0);
    if (viewport) expect(list.x + list.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(await popup.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  });
}

test("composer mirrors in a right-to-left host", async ({ page }) => {
  const composer = await mountComposer(page, {
    width: "320px",
    dir: "rtl",
    suggestions: [option("cairo", "القاهرة Cairo 1922"), option("oslo", "Oslo")],
    selected: [option("cairo", "القاهرة Cairo 1922")],
  });
  const chip = composer.locator("[part='chip']").first();
  const swatch = await box(chip.locator(".swatch"));
  const remove = await box(chip.locator("[part='chip-remove']"));
  expect(swatch.x).toBeGreaterThan(remove.x);
  // The dot sits at the centre of the chip's rounded starting end.
  const end = await box(chip);
  const gap = end.x + end.width - (swatch.x + swatch.width / 2);
  expect(Math.abs(gap - end.height / 2)).toBeLessThanOrEqual(0.5);
  const input = await box(composer.locator("input"));
  expect(input.x).toBeLessThan((await box(chip)).x);

  await composer.locator("input").focus();
  await composer.locator("input").press("ArrowDown");
  // The mark on a selected option sits on the side where its text starts.
  const selected = composer.locator("[part='option'][data-selected]");
  await expect(selected).toBeVisible();
  const mark = await selected.evaluate((element) => {
    const style = getComputedStyle(element, "::before");
    return { left: style.left, right: style.right, width: style.width };
  });
  expect(mark).toMatchObject({ right: "0px", width: "3px" });
  // Latin and Arabic text both start from the right-hand side, beside the dot.
  const label = await box(selected.locator(".label"));
  const detail = await box(selected.locator(".detail"));
  expect(detail.x + detail.width).toBeCloseTo(label.x + label.width, 0);
  // Every option with a colour shows its dot.
  expect((await box(selected.locator(".swatch"))).width).toBeGreaterThan(5);
});

test("composer follows the page when the colour scheme changes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  const composer = await mountComposer(page, { width: "320px", suggestions: [option("a", "A")] });
  const background = () =>
    composer.locator("[part='field']").evaluate((field) => getComputedStyle(field).backgroundColor);
  const light = await background();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(background).not.toBe(light);
});

test("composer keeps a large result set inside the screen and reachable by keyboard", async ({
  page,
}) => {
  const composer = await mountComposer(page, {
    width: "320px",
    suggestions: Array.from({ length: 500 }, (_, index) => option(`p${index}`, `Place ${index}`)),
  });
  const input = composer.locator("input");
  await input.focus();
  await input.press("ArrowDown");
  const popup = composer.locator("[part='popup']");
  await expect(popup).toBeVisible();
  const list = await box(popup);
  const viewport = page.viewportSize();
  if (viewport) expect(list.y + list.height).toBeLessThanOrEqual(viewport.height);
  await input.press("End");
  await expect(composer.locator("[data-highlighted]")).toHaveText(/Place 499/);
  await expect(composer.locator("[data-highlighted]")).toBeInViewport();
});

test("a disabled composer keeps its chips readable and its controls inert", async ({ page }) => {
  const composer = await mountComposer(page, {
    width: "320px",
    suggestions: [option("a", "Oslo")],
    selected: [option("a", "Oslo")],
  });
  await composer.evaluate((element) => element.setAttribute("disabled", ""));
  await expect(composer.locator("input")).toBeDisabled();
  await expect(composer.locator("[part='chip-remove']")).toBeDisabled();
  await expect(composer.locator("[part='chip']")).toHaveText(/Oslo/);
});

for (const [name, count] of [
  ["empty", 0],
  ["one", 1],
  ["dense", 200],
] as const) {
  for (const width of ["240px", "min(900px, 100vw - 2rem)"]) {
    test(`embedded timeline holds ${name} items in ${width}`, async ({ page }) => {
      await page.evaluate(
        ({ count, width, long }) => {
          const host = document.createElement("div");
          host.id = "host";
          host.style.cssText = `inline-size:${width};block-size:400px;overflow:auto`;
          const timeline = document.createElement("luum-embed-timeline") as HTMLElement & {
            items: unknown[];
          };
          timeline.items = Array.from({ length: count }, (_, index) => ({
            id: `i${index}`,
            label: index ? `Item ${index}` : long,
            timeLabel: String(1800 + index),
          }));
          host.append(timeline);
          document.body.replaceChildren(host);
        },
        { count, width, long: LONG },
      );
      const timeline = page.locator("#host luum-embed-timeline");
      const items = timeline.locator("[part~='item']");
      await expect(items).toHaveCount(count);
      const host = page.locator("#host");
      expect(await host.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
      if (!count) {
        await expect(timeline.locator("[part='empty']")).toBeVisible();
        return;
      }
      const first = items.first();
      expect(await first.evaluate((item) => item.scrollWidth - item.clientWidth)).toBe(0);
      await items.last().scrollIntoViewIfNeeded();
      await items.last().click();
      await expect(items.last()).toHaveAttribute("aria-current", "true");
      await expect(items.last()).toBeInViewport();

      // A split view that narrows the host must not push the timeline out of it.
      await host.evaluate((element) => {
        element.style.inlineSize = "200px";
      });
      expect(await host.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
    });
  }
}

for (const width of ["240px", "360px"]) {
  test(`embedded graph keeps every node inside ${width}`, async ({ page }) => {
    await page.evaluate(
      ({ width, long }) => {
        const host = document.createElement("div");
        host.id = "host";
        host.style.inlineSize = width;
        const graph = document.createElement("luum-embed-graph") as HTMLElement & {
          nodes: unknown[];
        };
        graph.nodes = [
          { id: "a", label: long, position: { x: 4, y: 50 } },
          { id: "b", label: "Oslo", position: { x: 50, y: 3 } },
          { id: "c", label: "Bergen", detail: "City", position: { x: 97, y: 50 } },
        ];
        host.append(graph);
        document.body.replaceChildren(host);
      },
      { width, long: LONG },
    );
    const surface = await box(page.locator("#host [part='surface']"));
    const nodes = page.locator("#host [part='node']");
    await expect(nodes).toHaveCount(3);
    for (const node of await nodes.all()) {
      const { x, y, width: wide } = await box(node);
      expect(x).toBeGreaterThanOrEqual(surface.x);
      expect(y).toBeGreaterThanOrEqual(surface.y);
      expect(x + wide).toBeLessThanOrEqual(surface.x + surface.width);
      expect(await node.evaluate((item) => item.scrollWidth - item.clientWidth)).toBe(0);
    }
  });
}

test("an embedded graph without nodes says so", async ({ page }) => {
  await page.evaluate(() => {
    document.body.replaceChildren(document.createElement("luum-embed-graph"));
  });
  await expect(page.locator("luum-embed-graph [part='empty']")).toBeVisible();
});

test("motion stops when the person asks for less of it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("luum-embed-timeline [part~='item']").nth(1).click();
  const running = await page.evaluate(
    () => document.getAnimations().filter((animation) => animation.playState === "running").length,
  );
  expect(running).toBe(0);
});
