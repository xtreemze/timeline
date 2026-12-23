import { expect, type Page, test } from "@playwright/test";

// Dense chronologies on a phone: every card a reader can see must be legible,
// so visible cards may not cover one another. Cards that do not fit become a
// cluster; cards for events outside the visible time window stay hidden.
test.use({ storageState: { cookies: [], origins: [] } });

const titles = [
  "Prosecutor's request to police for protection",
  "Instrument 702 filed with the court",
  "Prosecutor asks unit chief for a report",
  "Killing reported in the national press",
  "Complaint lodged with the human rights office",
  "Witness statement recorded at the station",
];
const items = Array.from({ length: 36 }, (_, index) => ({
  id: `e${index + 1}`,
  kind: "event",
  start: new Date(Date.UTC(2012, 0, 1 + index * 5)).toISOString().slice(0, 10),
  title: titles[index % titles.length],
}));

async function openFixture(page: Page) {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/lum/");
  await page.waitForFunction(
    () => typeof (globalThis as { TimelineAgentAPI?: unknown }).TimelineAgentAPI === "object",
  );
  await page.locator("#import-json").setInputFiles({
    name: "dense.lum.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 4, title: "Dense fixture", items })),
  });
  await expect(page.locator("#visible-count")).toContainText("shown");
}

test("visible timeline cards never cover one another", async ({ page }) => {
  await openFixture(page);
  await page.waitForTimeout(600);
  const overlaps = await page.evaluate(() => {
    const viewport = { width: innerWidth, height: innerHeight };
    const cards = [...document.querySelectorAll<HTMLElement>(".timeline-event-terminal")]
      .filter((card) => {
        if (!card.offsetParent) return false;
        const style = getComputedStyle(card);
        const event = card.closest<HTMLElement>(".timeline-event");
        const opacity = Number(style.opacity) * Number(event ? getComputedStyle(event).opacity : 1);
        if (style.visibility === "hidden" || opacity < 0.05) return false;
        const rect = card.getBoundingClientRect();
        return (
          rect.right > 0 &&
          rect.left < viewport.width &&
          rect.bottom > 0 &&
          rect.top < viewport.height
        );
      })
      .map((card) => ({
        id: card.dataset.id ?? card.dataset.clusterId ?? "?",
        rect: card.getBoundingClientRect(),
      }));
    const found: string[] = [];
    for (const [index, left] of cards.entries()) {
      for (const right of cards.slice(index + 1)) {
        const x =
          Math.min(left.rect.right, right.rect.right) - Math.max(left.rect.left, right.rect.left);
        const y =
          Math.min(left.rect.bottom, right.rect.bottom) - Math.max(left.rect.top, right.rect.top);
        if (x > 4 && y > 4) found.push(`${left.id}/${right.id}`);
      }
    }
    return found;
  });
  expect(overlaps).toEqual([]);
});

test("cards for events outside the visible time window stay hidden", async ({ page }) => {
  await openFixture(page);
  await expect(page.locator(".timeline-event.is-buffered").first()).toBeAttached();
  const shown = () =>
    page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          ".timeline-event.is-buffered .timeline-event-terminal",
        ),
      ]
        .filter((card) => {
          const style = getComputedStyle(card);
          return style.visibility !== "hidden" && Number(style.opacity) > 0.05;
        })
        .map((card) => card.dataset.id),
    );
  // Cards fade, so allow the short transition to finish.
  await expect.poll(shown).toEqual([]);
});
