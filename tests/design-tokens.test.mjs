import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

import { buildTokenCss, contrastRatio } from "../scripts/build-design-tokens.mjs";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const tokens = JSON.parse(await read("site/design/tokens.json"));

const TEXT_ROLES = ["ink", "muted", "accent", "danger", "success", "focus", "story"];
const SURFACES = ["paper", "paper-2", "panel"];

test("contrastRatio follows WCAG 2.x", () => {
  assert.equal(contrastRatio("#000000", "#ffffff"), 21);
  assert.equal(contrastRatio("#777777", "#777777"), 1);
});

for (const scheme of ["light", "dark"]) {
  test(`every text role meets WCAG AA (4.5:1) on every surface in the ${scheme} scheme`, () => {
    const palette = tokens.color[scheme];
    for (const role of TEXT_ROLES) {
      for (const surface of SURFACES) {
        const ratio = contrastRatio(palette[role], palette[surface]);
        assert.ok(ratio >= 4.5, `${scheme}: ${role} on ${surface} is ${ratio.toFixed(2)}:1`);
      }
    }
  });
}

test("light and dark palettes define the same roles", () => {
  assert.deepEqual(Object.keys(tokens.color.light).sort(), Object.keys(tokens.color.dark).sort());
});

test("generated CSS exposes legacy variables, scheme switching and a Tailwind v4 theme", () => {
  const css = buildTokenCss(tokens);
  assert.match(css, /:root\s*{[^}]*--ink:\s*#171717/s);
  assert.match(css, /@media \(prefers-color-scheme: dark\)\s*{\s*:root\s*{[^}]*--ink:\s*#f1ede7/s);
  assert.match(css, /@theme inline\s*{[^}]*--color-ink:\s*var\(--ink\)/s);
  assert.match(css, /--radius-lum:\s*var\(--radius\)/);
});

test("committed tokens.css is up to date with tokens.json", async () => {
  assert.equal(await read("site/design/tokens.css"), buildTokenCss(tokens));
});

test("styles.css consumes tokens.css instead of redeclaring palette values", async () => {
  const styles = await read("site/styles.css");
  assert.match(styles, /@import "\.\/design\/tokens\.css"/);
  assert.doesNotMatch(styles, /--accent:\s*#b7472a/i);
  assert.doesNotMatch(styles, /--accent:\s*#df7658/i);
});

test("tokens.json carries a data-theme override so Storybook can force a scheme", () => {
  const css = buildTokenCss(tokens);
  assert.match(css, /:root\[data-theme="dark"\]/);
  assert.match(css, /:root\[data-theme="light"\]/);
});

test("state colours and control sizing are tokens", () => {
  for (const scheme of ["light", "dark"]) {
    for (const role of ["hover", "focus-ring", "field-label"]) {
      assert.ok(tokens.color[scheme][role], `${scheme} is missing ${role}`);
    }
  }
  assert.ok(tokens.size.control, "touch control size token");
  assert.ok(Number.parseFloat(tokens.size.control) >= 2.75, "controls are at least 44px");
  const css = buildTokenCss(tokens);
  assert.match(css, /--size-control:\s*2\.75rem/);
  assert.match(css, /--radius-control:/);
  assert.match(css, /--color-hover:\s*var\(--hover\)/);
});

test("field label text meets AA on paper in both schemes", () => {
  for (const scheme of ["light", "dark"]) {
    const ratio = contrastRatio(tokens.color[scheme]["field-label"], tokens.color[scheme].paper);
    assert.ok(ratio >= 4.5, `${scheme}: field-label ${ratio.toFixed(2)}:1`);
  }
});

test("button, tab and field styles live in the tokenised component layer", async () => {
  const components = await read("site/design/components.css");
  const styles = await read("site/styles.css");
  assert.match(styles, /@import "\.\/design\/components\.css"/);
  for (const selector of [".button", ".tab", ".field", ".tabs"]) {
    assert.ok(
      components.includes(`${selector} {`) || components.includes(`${selector},`),
      selector,
    );
    assert.doesNotMatch(
      styles,
      new RegExp(`^${selector.replace(".", "\\.")} \\{`, "m"),
      `${selector} moved`,
    );
  }
  // Components speak in tokens only: no raw colour literals.
  assert.doesNotMatch(components, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
  assert.match(components, /var\(--size-control\)/);
  assert.match(components, /pointer: coarse/);
  assert.match(components, /var\(--focus-ring\)/);
});
