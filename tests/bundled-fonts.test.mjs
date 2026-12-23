import assert from "node:assert/strict";
import { access, glob, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { test } from "vite-plus/test";

import { buildTokenCss } from "../scripts/build-design-tokens.mjs";

const site = new URL("../site/", import.meta.url);
const read = (path) => readFile(new URL(path, site), "utf8");
const tokens = JSON.parse(await read("design/tokens.json"));
const faces = await read("design/fonts.css");

test("both typefaces are tokens, for the app and for Tailwind", () => {
  assert.match(tokens.font.ui, /^"Atkinson Hyperlegible Next"/);
  assert.match(tokens.font.figure, /^"Monaspace Krypton Timeline"/);
  const css = buildTokenCss(tokens);
  assert.match(css, /--font-ui: "Atkinson Hyperlegible Next"/);
  assert.match(css, /--font-figure: "Monaspace Krypton Timeline"/);
  assert.match(css, /--font-sans: var\(--font-ui\)/);
  assert.match(css, /--font-mono: var\(--font-figure\)/);
});

test("every font file ships with Lūm and is never fetched from another host", async () => {
  const urls = [...faces.matchAll(/url\("([^"]+)"\)/g)].map((match) => match[1]);
  assert.equal(urls.length, 3);
  for (const url of urls) {
    assert.match(url, /^\.\.\/fonts\//);
    await access(new URL(url, new URL("design/", site)));
  }
  assert.match(await read("fonts/LICENSE-monaspace.txt"), /SIL Open Font License/);
  assert.match(await read("fonts/LICENSE-atkinson-hyperlegible-next.txt"), /SIL Open Font License/);
});

test("stylesheets name typefaces through the font tokens", async () => {
  const own = [
    "design/fonts.css",
    "design/tokens.css",
    "print.css", // print keeps a serif for long reading on paper
    "hosted/workspace.css", // deployed on its own, without the app's files
  ];
  const root = fileURLToPath(site);
  const findings = [];
  for await (const path of glob("**/*.css", { cwd: root })) {
    if (own.includes(path)) continue;
    const css = await readFile(`${root}${path}`, "utf8");
    if (/Monaspace|Inter,|Geist|ui-monospace|@font-face|raw\.githubusercontent/.test(css))
      findings.push(path);
  }
  // Lit components inherit the interface font or read the tokens; embeds use the host's fonts.
  for await (const path of glob("components/**/*.ts", { cwd: root })) {
    if (/\/embed-/.test(path)) continue;
    const text = await readFile(`${root}${path}`, "utf8");
    if (/font[^;]*(?:ui-monospace|system-ui, sans-serif)/.test(text)) findings.push(path);
  }
  assert.deepEqual(findings, []);
});
