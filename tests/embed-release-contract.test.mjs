import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

test("embed entry is a versioned, framework-neutral public custom-element surface", async () => {
  const [entry, declarations, docs, config] = await Promise.all([
    readFile(new URL("../site/embed-entry.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/embed-public.d.ts", import.meta.url), "utf8"),
    readFile(new URL("../docs/EMBEDDING.md", import.meta.url), "utf8"),
    readFile(new URL("../vite.config.ts", import.meta.url), "utf8"),
  ]);

  assert.match(entry, /LUUM_EMBED_VERSION\s*=\s*"0\.6\.7"/);
  assert.match(entry, /customElements\.define\("luum-embed-timeline"/);
  assert.match(entry, /customElements\.define\("luum-embed-graph"/);
  assert.match(config, /embed\/luum-embed\.js/);
  assert.match(declarations, /interface EmbedTimelineItem/);
  assert.match(declarations, /interface EmbedGraphNode/);
  assert.match(declarations, /interface LuumEmbedSelectDetail/);
  assert.match(docs, /Lūm project remains the source of truth/);
  assert.match(docs, /must never be written back as geographic or temporal evidence/);
});

test("public embed declaration agrees with independently versioned project-site kit", async () => {
  const [entry, declarations] = await Promise.all([
    readFile(new URL("../site/project-site-entry.ts", import.meta.url), "utf8"),
    readFile(new URL("../site/embed-public.d.ts", import.meta.url), "utf8"),
  ]);
  const runtime = entry.match(/PROJECT_SITE_KIT_VERSION\s*=\s*"([^"]+)"/)?.[1];
  const declared = declarations.match(/PROJECT_SITE_KIT_VERSION:\s*"([^"]+)"/)?.[1];
  assert.ok(runtime, "missing runtime project-site version");
  assert.equal(
    declared,
    runtime,
    "embed declaration must report the project-site kit version, not the Lūm release",
  );
});

test("geography and canonical chip geometry have independent opt-in SDK contracts", async () => {
  const [
    entry,
    declarations,
    optional,
    geographicTypes,
    config,
    release,
    shared,
    canonical,
    chips,
  ] = await Promise.all(
    [
      "../site/embed-entry.ts",
      "../site/embed-public.d.ts",
      "../site/embed-geographic-entry.ts",
      "../site/embed-geographic-public.d.ts",
      "../vite.embed-geographic.config.ts",
      "../.github/workflows/release-embed.yml",
      "../site/design/chip-geometry.css",
      "../site/design/components.css",
      "../site/components/reusable/embed-chips.ts",
    ].map((path) => readFile(new URL(path, import.meta.url), "utf8")),
  );
  assert.doesNotMatch(entry, /leaflet|embed-geographic/);
  assert.match(entry, /customElements\.define\("luum-embed-chips"/);
  assert.match(declarations, /interface EmbedChipItem/);
  assert.match(optional, /customElements\.define\("luum-embed-geographic"/);
  assert.match(geographicTypes, /GeographicReplayObservation/);
  assert.match(config, /luum-embed-geographic\.js/);
  assert.match(release, /luum-embed-geographic\.js/);
  assert.match(release, /luum-embed-geographic\.d\.ts/);
  assert.match(shared, /\.story-strip-chip/);
  assert.match(shared, /\.luum-embed-chip/);
  assert.match(shared, /--chip-inset/);
  assert.match(canonical, /@import "\.\/chip-geometry\.css"/);
  assert.match(chips, /chip-geometry\.css\?inline/);
});
