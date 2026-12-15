import { readFile } from "node:fs/promises";
import path from "node:path";
import { splitIntoFragments } from "../../src/application/source-fragments.ts";

/**
 * Host-side retrieval: the stored text of each project source is read from
 * `<directory>/<sourceId>.txt` (or `.md`). Only sources the project declares are read, and an id
 * that would leave the directory is ignored.
 */
export async function retrieveSourceFragments(directory, sources) {
  const root = path.resolve(directory);
  const fragments = [];
  for (const source of sources) {
    const id = source?.id;
    if (typeof id !== "string" || !id || id !== path.basename(id)) continue;
    for (const extension of [".txt", ".md"]) {
      const file = path.join(root, `${id}${extension}`);
      if (path.dirname(file) !== root) continue;
      let body;
      try {
        body = await readFile(file, "utf8");
      } catch {
        continue;
      }
      fragments.push(...splitIntoFragments(id, body));
      break;
    }
  }
  return fragments;
}
