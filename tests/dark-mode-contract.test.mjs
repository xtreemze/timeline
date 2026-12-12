import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("workspace root inherits the active ink token", async () => {
  const css = await readFile(new URL("../site/styles.css", import.meta.url), "utf8");
  assert.match(css, /:root\s*\{[^}]*color:\s*var\(--ink\)/);
  assert.match(css, /\.event-tag\s*\{[^}]*color:\s*var\(--ink\)/);
});

test("standalone composer fallback colors honor light and dark schemes", async () => {
  const source = await readFile(
    new URL("../site/components/occurrence-composer.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /var\(--ink, light-dark\(#191714, #f1ede7\)\)/);
  assert.match(source, /var\(--paper, light-dark\(#fff, #171716\)\)/);
});
