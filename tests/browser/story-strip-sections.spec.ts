import { expect, type Page, test } from "@playwright/test";

const graph = { layout: "generations", entityIds: ["a", "b"], descent: ["owns"] };
const project = {
  version: 4,
  title: "Channel survey",
  categories: [{ id: "c", name: "Survey", color: "#2563EB" }],
  entities: ["a", "b"].map((id) => ({ id, type: "organization", name: "Team " + id })),
  relationships: [{ id: "r", subjectId: "a", objectId: "b", predicate: "owns", itemIds: ["e"] }],
  items: [{ id: "e", kind: "event", start: "2000-01-01", title: "Launch", categoryId: "c" }],
  stories: [
    { id: "one", title: "Story: First survey", itemIds: ["e"] },
    { id: "two", title: "Journey: Passage", itemIds: ["e"] },
    { id: "three", title: "Organization: West", itemIds: ["e"], extensions: { graph } },
    { id: "four", title: "Structure: East", itemIds: ["e"], extensions: { graph } },
    {
      id: "five",
      title: "Compare teams",
      itemIds: ["e"],
      extensions: { graph, comparisonPreset: true },
    },
    { id: "six", title: "Journey through records", itemIds: ["e"] },
    { id: "seven", title: "An organization: notes", itemIds: ["e"] },
  ],
};

test.use({ storageState: { cookies: [], origins: [] } });
for (const colorScheme of ["light", "dark"] as const) {
  test(`scroll track and chips distinguish four sections in ${colorScheme}`, async ({
    page,
  }, info) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto("/lum/");
    await page.waitForFunction(
      () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
    );
    await page.locator("#import-json").setInputFiles({
      name: "survey.lum.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(project)),
    });
    const strip = page.locator("#story-strip");
    await expect(strip.getByRole("button", { name: "Guide", exact: true })).toBeVisible();
    await expect(strip.getByRole("group", { name: "Journeys" }).getByRole("button")).toHaveText([
      "Passage",
      "Journey through records",
    ]);
    await expect(strip.getByRole("group", { name: "Stories" }).getByRole("button")).toHaveText([
      "First survey",
      "An organization: notes",
    ]);
    const structures = strip.getByRole("group", { name: "Structures" });
    await expect(structures.getByRole("button")).toHaveText(["West", "East"]);
    await expect(strip.getByText("Compare teams")).toHaveCount(0);
    const sections = await strip.locator(".story-strip-group").evaluateAll((groups) =>
      groups.map((group) => {
        const chip = group.querySelector("button");
        const icon = chip?.querySelector("svg[aria-hidden=true]");
        if (!chip || !icon) throw new Error("Missing section icon");
        return {
          icon: icon.innerHTML,
          tint: getComputedStyle(chip).backgroundColor,
          width: getComputedStyle(group).borderBottomWidth,
          stroke: getComputedStyle(icon).color,
        };
      }),
    );
    expect(sections).toHaveLength(4);
    for (const key of ["icon", "tint", "stroke"] as const) {
      expect(new Set(sections.map((section) => section[key])).size).toBe(4);
    }
    for (const section of sections) {
      expect(section.width).toBe("0px");
    }
    const scrollbar = page.getByRole("scrollbar", { name: "Scroll display views" });
    await expect(scrollbar).toBeVisible();
    await expect(scrollbar.locator(".story-strip-scroll-segment")).toHaveCount(4);
    expect(
      await scrollbar
        .locator(".story-strip-scroll-segment")
        .evaluateAll((segments) =>
          segments.map((segment) => getComputedStyle(segment).backgroundColor),
        ),
    ).toEqual(sections.map((section) => section.stroke));
    expect(
      await scrollbar.evaluate((element) => {
        const rail = document.getElementById("story-strip")?.getBoundingClientRect();
        const track = element.getBoundingClientRect();
        const heading = element.closest(".timeline-project-heading")?.getBoundingClientRect();
        return Boolean(
          rail && heading && track.top >= rail.bottom - 0.5 && track.bottom <= heading.bottom,
        );
      }),
    ).toBe(true);
    expect(
      await strip.evaluate((element) => {
        const heading = element.closest(".timeline-project-heading")?.getBoundingClientRect();
        const rect = element.getBoundingClientRect();
        return heading && rect.bottom <= heading.bottom && rect.top >= heading.top;
      }),
    ).toBe(true);
    const east = structures.getByRole("button", { name: "East" });
    await east.scrollIntoViewIfNeeded();
    await east.click();
    await expect(east).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({ path: info.outputPath("sections-" + colorScheme + ".png") });
    await east.click();
    await expect(east).toHaveAttribute("aria-pressed", "false");
  });
}

async function openOverflow(page: Page) {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  const longStories = project.stories.flatMap((story, index) =>
    Array.from({ length: 4 }, (_, n) => ({
      ...story,
      id: story.id + "-" + n,
      title: story.title + " survey section " + (index + 1) + "." + (n + 1),
    })),
  );
  await page.locator("#import-json").setInputFiles({
    name: "wide-survey.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ ...project, stories: longStories })),
  });
  const strip = page.locator("#story-strip");
  await expect(strip.getByRole("button", { name: "Guide", exact: true })).toBeVisible();
  expect(await strip.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  return strip;
}

async function measure(page: Page) {
  return page.evaluate(() => {
    const rail = document.getElementById("story-strip");
    const bar = document.getElementById("story-strip-scrollbar");
    const thumb = bar?.querySelector(".story-strip-scroll-thumb");
    if (!rail || !bar || !thumb) throw new Error("Missing scrollbar geometry");
    const rect = bar.getBoundingClientRect();
    const thumbRect = thumb.getBoundingClientRect();
    const rtl = getComputedStyle(rail).direction === "rtl";
    const scroll = Math.abs(rail.scrollLeft);
    const groups = [...rail.querySelectorAll(".story-strip-group")].map((group) => {
      const box = group.getBoundingClientRect();
      return {
        label: group.getAttribute("aria-label") ?? "Guide",
        start: rtl ? -box.right : box.left,
        end: rtl ? -box.left : box.right,
      };
    });
    const firstGroup = groups[0];
    const last = groups.at(-1);
    if (!firstGroup || !last) throw new Error("Missing section geometry");
    const first = firstGroup.start;
    const total = last.end - first;
    const expected = groups.map((group, i) => {
      const previous = groups[i - 1];
      const next = groups[i + 1];
      const left = previous ? (previous.end + group.start) / 2 : first;
      const right = next ? (group.end + next.start) / 2 : group.end;
      return (right - left) / total;
    });
    const segments = [...bar.querySelectorAll(".story-strip-scroll-segment")].map((segment) => ({
      label: segment.getAttribute("data-section"),
      fraction: segment.getBoundingClientRect().width / rect.width,
      color: getComputedStyle(segment).backgroundColor,
    }));
    return {
      rtl,
      scroll,
      max: rail.scrollWidth - rail.clientWidth,
      width: thumbRect.width / rect.width,
      expectedWidth: rail.clientWidth / rail.scrollWidth,
      start: (rtl ? rect.right - thumbRect.right : thumbRect.left - rect.left) / rect.width,
      expectedStart: scroll / rail.scrollWidth,
      groups: groups.map((group) => group.label),
      expected,
      segments,
    };
  });
}

async function assertGeometry(page: Page) {
  await expect
    .poll(async () => {
      const m = await measure(page);
      return Math.max(
        Math.abs(m.width - m.expectedWidth),
        Math.abs(m.start - m.expectedStart),
        ...m.segments.map((seg, i) => {
          const expected = m.expected[i];
          return expected === undefined ? Infinity : Math.abs(seg.fraction - expected);
        }),
      );
    })
    .toBeLessThan(0.012);
  const m = await measure(page);
  expect(m.segments.map((segment) => segment.label)).toEqual(m.groups);
  expect(new Set(m.segments.map((segment) => segment.color)).size).toBe(4);
  return m;
}

test("actual track shows every section and its thumb follows native scroll, drag, keyboard and resize", async ({
  page,
}) => {
  const strip = await openOverflow(page);
  const bar = page.getByRole("scrollbar", { name: "Scroll display views" });
  await expect(bar).toBeVisible();
  await expect(bar).toHaveAttribute("aria-controls", "story-strip");
  await expect(bar).toHaveAttribute("aria-orientation", "horizontal");
  await expect(bar).toHaveAttribute("aria-valuenow", "0");
  const headingBefore = await page.locator(".timeline-project-heading").boundingBox();
  const world = page.locator(".temporal-graph-canvas canvas").first();
  await expect(world).toBeVisible();
  const worldBefore = await world.boundingBox();
  const first = await assertGeometry(page);
  expect(first.scroll).toBe(0);
  const railRect = await strip.boundingBox();
  if (!railRect) throw new Error("Missing native rail bounds");
  const session = await page.context().newCDPSession(page);
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
    const y = railRect.y + railRect.height / 2;
    const start = railRect.x + railRect.width * 0.85;
    const end = railRect.x + railRect.width * 0.15;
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
  } else {
    await page.mouse.move(railRect.x + railRect.width / 2, railRect.y + railRect.height / 2);
    await page.mouse.wheel(250, 0);
  }
  await expect.poll(async () => (await measure(page)).scroll).toBeGreaterThan(0);
  await assertGeometry(page);
  await bar.focus();
  await bar.press("Home");
  await expect(bar).toHaveAttribute("aria-valuenow", "0");
  const box = await bar.boundingBox();
  if (!box) throw new Error("Missing track bounds");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
    await page.touchscreen.tap(x, y);
  } else {
    await page.mouse.click(x, y);
  }
  await expect
    .poll(async () => {
      const m = await measure(page);
      return m.scroll / m.max;
    })
    .toBeGreaterThan(0.35);
  await assertGeometry(page);
  // Drag the actual viewport thumb rather than moving the underlying rail by script.
  const thumb = await bar.locator(".story-strip-scroll-thumb").boundingBox();
  if (!thumb) throw new Error("Missing thumb bounds");
  const from = thumb.x + thumb.width / 2;
  const to = box.x + box.width * 0.9;
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: from, y }],
    });
    for (let n = 1; n <= 6; n++) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: from + ((to - from) * n) / 6, y }],
      });
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.move(from, y);
    await page.mouse.down();
    await page.mouse.move(to, y, { steps: 6 });
    await page.mouse.up();
  }
  await expect
    .poll(async () => {
      const m = await measure(page);
      return m.scroll / m.max;
    })
    .toBeGreaterThan(0.7);
  await assertGeometry(page);
  await bar.press("End");
  await expect(bar).toHaveAttribute("aria-valuenow", "100");
  const end = await assertGeometry(page);
  expect(end.scroll).toBeCloseTo(end.max, 0);
  const headingAfter = await page.locator(".timeline-project-heading").boundingBox();
  expect(headingAfter).toEqual(headingBefore);
  expect(await world.boundingBox()).toEqual(worldBefore);
  // Existing theme tokens update the actual bar without rebuilding the rail.
  const colorsBefore = (await measure(page)).segments.map((seg) => seg.color);
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await expect
    .poll(async () => (await measure(page)).segments.map((seg) => seg.color))
    .not.toEqual(colorsBefore);
  await assertGeometry(page);
  await strip.evaluate((element) => {
    const rows = element.querySelectorAll(".story-strip-group");
    const last = rows[rows.length - 1];
    if (!last) throw new Error("Missing section to reorder");
    element.prepend(last);
  });
  await expect.poll(async () => (await measure(page)).segments[0]?.label).toBe("Journeys");
  await assertGeometry(page);
  await page.setViewportSize({ width: 900, height: 700 });
  await assertGeometry(page);
  await page.locator("html").evaluate((element) => element.setAttribute("dir", "rtl"));
  await bar.focus();
  await bar.press("Home");
  await expect(bar).toHaveAttribute("aria-valuenow", "0");
  await expect.poll(async () => (await measure(page)).rtl).toBe(true);
  await assertGeometry(page);
  await bar.press("End");
  await expect(bar).toHaveAttribute("aria-valuenow", "100");
  await assertGeometry(page);
  await session.detach();
});

test("no-overflow track still shows visible types with one full thumb and no fake scroll focus", async ({
  page,
}) => {
  const strip = await openOverflow(page);
  await page.setViewportSize({ width: 1600, height: 900 });
  await strip.evaluate((element) => {
    const groups = element.querySelectorAll(".story-strip-group");
    for (const group of groups) {
      const buttons = [...group.querySelectorAll("button")];
      for (const button of buttons.slice(1)) button.remove();
      const label = buttons[0]?.lastChild;
      if (label?.nodeType === Node.TEXT_NODE) label.textContent = "One";
    }
  });
  const bar = page.getByRole("scrollbar", { name: "Scroll display views" });
  await expect
    .poll(() => strip.evaluate((element) => element.scrollWidth - element.clientWidth))
    .toBe(0);
  await expect(bar).toHaveAttribute("aria-disabled", "true");
  await expect(bar).toHaveAttribute("tabindex", "-1");
  await expect(bar).toHaveAttribute("aria-valuenow", "0");
  const m = await assertGeometry(page);
  expect(m.width).toBeCloseTo(1, 2);
});
