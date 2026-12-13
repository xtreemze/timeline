import assert from "node:assert/strict";
import test from "node:test";

import { createProjectModule } from "../src/application/project-module.ts";
import { combineSelectedProjectFiles } from "../site/module-selection.ts";

const base = { projectKey: "pick", storyId: "story-pick" };
const entity = {
  id: "alice",
  type: "person",
  name: "Alice",
  alternateNames: [],
  sourceIds: [],
  attributes: {},
};

function file(name, text) {
  return new File([text], name, { type: "application/json" });
}

test("several module files open as one assembled project", async () => {
  const combined = await combineSelectedProjectFiles([
    file("entities.module.lum.json", createProjectModule({ ...base, collection: "entities", records: [entity] })),
    file("relationships.module.lum.json", createProjectModule({ ...base, collection: "relationships", records: [] })),
  ]);
  assert.equal(combined.name, "pick.lum.json");
  const project = JSON.parse(await combined.text());
  assert.equal(project.project.entities[0].id, "alice");
});

test("a single ordinary project file passes through untouched", async () => {
  const only = file("case.lum.json", '{"items":[]}');
  assert.equal(await combineSelectedProjectFiles([only]), only);
});

test("an incomplete module selection explains what is wrong", async () => {
  const dup = createProjectModule({ ...base, collection: "entities", records: [] });
  await assert.rejects(
    combineSelectedProjectFiles([file("a.module.lum.json", dup), file("b.module.lum.json", dup)]),
    /duplicate module/i,
  );
});

test("the app lets people pick module files together", async () => {
  const { readFile } = await import("node:fs/promises");
  const html = await readFile(new URL("../site/lum/index.html", import.meta.url), "utf8");
  assert.match(html, /<input id="import-json" type="file" multiple/);
  const app = await readFile(new URL("../site/app.ts", import.meta.url), "utf8");
  assert.match(app, /combineSelectedProjectFiles/);
});
