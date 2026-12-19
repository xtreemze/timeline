import { expect, test } from "@playwright/test";

const marks = "[data-test-precision]";
const fixture = `
  <div class="timeline-view is-landscape" data-test-patterns>
    <div class="timeline-relation-segment" data-test-precision data-rail-kind="precision-window"></div>
    <div class="timeline-range-track">
      <div class="timeline-moment-tick" data-test-precision data-moment-kind="precision-window"></div>
      <div class="timeline-moment-tick" data-test-interval data-moment-kind="interval"></div>
    </div>
  </div>`;

for (const scheme of ["light", "dark"] as const) {
  for (const density of [1, 2]) {
    test.describe(`precision fill ${scheme}, ${density}×`, () => {
      test.use({ colorScheme: scheme, deviceScaleFactor: density });
      test("uses shared fine hatches without changing duration marks or high-contrast shapes", async ({
        page,
      }) => {
        await page.goto("/lum/");
        await page.evaluate((html) => {
          document.body.insertAdjacentHTML("beforeend", html);
        }, fixture);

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
