import { readFile } from "node:fs/promises";

const FILES = [
  "../../site/timeline-view.ts",
  "../../site/timeline-view/constants.ts",
  "../../site/timeline-view/types.ts",
  "../../site/timeline-view/helpers.ts",
];

/** The timeline view's source, whole: the controller plus the modules split out of it. */
export async function readTimelineViewSource() {
  const parts = await Promise.all(
    FILES.map((file) => readFile(new URL(file, import.meta.url), "utf8")),
  );
  return parts.join("\n");
}
