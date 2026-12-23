import { readdir, readFile } from "node:fs/promises";

const EXTRACTED_VIEWS = [
  "inference-draft-view.ts",
  "project-import-review-view.ts",
  "viewer-graph-search-panel.ts",
];

/** The application orchestrator's source, whole: app.ts plus the modules split out of it. */
export async function readAppSource() {
  const stateDir = new URL("../../site/timeline-state/", import.meta.url);
  const names = (await readdir(stateDir)).filter((name) => name.endsWith(".ts")).sort();
  const parts = await Promise.all([
    readFile(new URL("../../site/app.ts", import.meta.url), "utf8"),
    ...names.map((name) => readFile(new URL(name, stateDir), "utf8")),
    ...EXTRACTED_VIEWS.map((file) =>
      readFile(new URL(`../../site/${file}`, import.meta.url), "utf8"),
    ),
  ]);
  return parts.join("\n");
}
