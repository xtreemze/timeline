import { readdir, readFile } from "node:fs/promises";

/** The application orchestrator's source, whole: app.ts plus the modules split out of it. */
export async function readAppSource() {
  const stateDir = new URL("../../site/timeline-state/", import.meta.url);
  const names = (await readdir(stateDir)).filter((name) => name.endsWith(".ts")).sort();
  const parts = await Promise.all([
    readFile(new URL("../../site/app.ts", import.meta.url), "utf8"),
    ...names.map((name) => readFile(new URL(name, stateDir), "utf8")),
  ]);
  return parts.join("\n");
}
