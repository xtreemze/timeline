import { expect, test } from "@playwright/test";

const marks = "[data-test-precision]";

for (const scheme of ["light", "dark"] as const) {
  for (const density of [1, 2]) {
    test.describe(`precision fill ${scheme}, ${density}×`, () => {
      test.use({ colorScheme: scheme, deviceScaleFactor: density });
      test("uses shared fine hatches without changing duration marks or high-contrast shapes", async ({
        page,
      }) => {
        await page.goto("/lum/");
        await page.evaluate(() => {
          const root = document.createElement("div");
          root.className = "timeline-view is-landscape";
          root.dataset.testPatterns = "";

          const relation = document.createElement("div");
          relation.className = "timeline-relation-segment";
          relation.dataset.testPrecision = "";
          relation.dataset.railKind = "precision-window";

          const track = document.createElement("div");
          track.className = "timeline-range-track";

          const moment = document.createElement("div");
          moment.className = "timeline-moment-tick";
          moment.dataset.testPrecision = "";
          moment.dataset.momentKind = "precision-window";

          const interval = document.createElement("div");
          interval.className = "timeline-moment-tick";
          interval.dataset.testInterval = "";
          interval.dataset.momentKind = "interval";

          track.append(moment, interval);
          root.append(relation, track);
          document.body.append(root);
        });

        const pattern = page.locator("[data-test-patterns]");
        const precision = pattern.locator(marks);
        let first = "";
        for (const orientation of ["landscape", "portrait"]) {
          await pattern.evaluate((root, mode) => {
            root.classList.remove("is-landscape", "is-portrait");
            root.classList.add(`is-${mode}`);
          }, orientation);
          for (const mark of await precision.all()) {
            await expect(mark).toHaveCSS("outline-style", "dashed");
            await expect(mark).toHaveCSS(
              "background-image",
              density === 1
                ? / 0px, .+ 1px, .+ 1px, .+ 5px\)$/
                : / 0px, .+ 0\.75px, .+ 0\.75px, .+ 5px\)$/,
            );
          }
          await expect(pattern.locator("[data-test-interval]")).toHaveCSS(
            "background-image",
            "none",
          );
          const second = await precision
            .first()
            .evaluate((el) => getComputedStyle(el).backgroundImage);
          if (first) expect(second).toBe(first);
          first = second;
        }

        await page.emulateMedia({ forcedColors: "active" });
        for (const mark of await precision.all()) {
          await expect(mark).toHaveCSS("background-image", "none");
          await expect(mark).toHaveCSS("outline-style", "dashed");
        }
      });
    });
  }
}
