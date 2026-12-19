import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

test("highlight reel normalizes synthesized stills and transition intermediates without retiming captured motion", async () => {
  const source = await readFile(
    new URL("../scripts/render-e2e-highlight.mjs", import.meta.url),
    "utf8",
  );

  assert.match(
    source,
    /\[\$\{index\}:v\]fps=\$\{reelProfile\.fps\},settb=AVTB,setpts=PTS-STARTPTS/,
  );
  assert.match(source, /"-fps_mode",\s*"passthrough"/);
  assert.match(source, /animatedWebpArgs/);
  assert.match(source, /verifyMeasuredCapture/);
  const webpEncoder = await readFile(
    new URL("../scripts/lib/animated-webp.mjs", import.meta.url),
    "utf8",
  );
  assert.match(webpEncoder, /libwebp_anim/);

  const still =
    source.match(/if \(segment\.mediaMode === "static"\) \{[\s\S]*?continue;\s*\}/)?.[0] ?? "";
  assert.match(still, /"-loop",\s*"1",\s*"-framerate",\s*reelProfile\.fps/);
  assert.match(still, /fps=\$\{reelProfile\.fps\}/);
  const normalizationCount = (source.match(/fps=\$\{reelProfile\.fps\}/g) ?? []).length;
  assert.equal(
    normalizationCount,
    2,
    "only generated stills and the transition graph normalize cadence",
  );
});
