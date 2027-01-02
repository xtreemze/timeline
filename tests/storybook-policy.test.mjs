import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

// Public, domain-neutral components. Each must be documented by a story.
const CATALOGUED = {
  composer: "composer",
  "semantic-hue": "semantic-hue",
  "media-viewer": "media-viewer",
  "edit-request-sheet": "edit-request-sheet",
  "embed-timeline": "embed-timeline",
  "embed-graph": "embed-graph",
  "embed-chips": "embed-chips",
  "embed-geographic": "embed-geographic",
  "guided-overview": "guided-overview",
};

test("every catalogued reusable component has a story", async () => {
  const stories = await readdir(new URL("../site/ui/stories/", import.meta.url));
  for (const name of Object.values(CATALOGUED)) {
    assert.ok(stories.includes(`${name}.stories.ts`), `missing site/ui/stories/${name}.stories.ts`);
  }
  assert.ok(stories.includes("foundations.stories.ts"), "missing foundations story for tokens");
});

test("every reusable component file is catalogued or explicitly exempt", async () => {
  const exempt = new Set([
    "capability-host",
    "composer-announcements",
    "composer-async",
    "listbox-navigation",
    "embed-theme",
    "imperative-surface",
    "project-site-motion",
    "retained-timeline",
  ]);
  const files = (await readdir(new URL("../site/components/reusable/", import.meta.url)))
    .filter((file) => file.endsWith(".ts"))
    .map((file) => file.replace(/\.ts$/, ""));
  for (const file of files) {
    assert.ok(file in CATALOGUED || exempt.has(file), `${file} needs a story or an exemption`);
  }
});

test("storybook loads the app styles, tokens and a light/dark switch", async () => {
  const main = await read(".storybook/main.ts");
  const preview = await read(".storybook/preview.ts");
  assert.match(main, /web-components-vite/);
  assert.match(main, /tailwindcss\(\)/);
  assert.match(main, /addon-a11y/);
  assert.match(preview, /styles\.css/);
  assert.match(preview, /data-theme/);
  assert.match(preview, /viewport/);
});

test("package scripts expose storybook dev, build and test", async () => {
  const { scripts } = JSON.parse(await read("package.json"));
  assert.match(scripts.storybook, /storybook dev/);
  assert.match(scripts["build:storybook"], /storybook build/);
  assert.match(scripts["check:design"], /build-design-tokens\.mjs --check/);
});

test("design system documentation covers tokens, Tailwind, components and QA", async () => {
  const doc = await read("docs/DESIGN-SYSTEM.md");
  for (const heading of ["Tokens", "Tailwind", "Components", "Storybook", "Quality gates"]) {
    assert.match(doc, new RegExp(`^#+ .*${heading}`, "m"), `missing ${heading} section`);
  }
});
