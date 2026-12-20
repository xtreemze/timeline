import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

import { buildTokenCss } from "../scripts/build-design-tokens.mjs";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("precision hatches share fine strokes, a readable low-density default, and a forced-colors cue", async () => {
  const tokens = JSON.parse(await read("site/design/tokens.json"));
  const css = await read("site/timeline-view.css");
  assert.equal(tokens.size["precision-hatch-stroke"], "1px");
  assert.equal(tokens.size["precision-hatch-stroke-hires"], "0.75px");
  assert.equal(tokens.size["precision-hatch-period"], "5px");
  assert.match(buildTokenCss(tokens), /--size-precision-hatch-period: 5px;/);
  assert.match(css, /@media \(min-resolution: 2dppx\)\s*\{/);
  assert.match(css, /var\(--size-precision-hatch-stroke-hires\)/);
  assert.match(css, /var\(--size-precision-hatch-period\)/);
  assert.match(css, /@media \(forced-colors: active\)\s*\{[^}]*CanvasText/s);
  for (const kind of ["rail", "moment"]) {
    assert.match(
      css,
      new RegExp(
        `\\[data-${kind}-kind="precision-window"\\][^{]*\\{[^}]*outline(?:-style)?:[^;}]*dashed`,
      ),
    );
  }
});
