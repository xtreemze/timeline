import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { combineSelectedProjectFiles } from "../site/module-selection.ts";
import { createProjectModule } from "../src/application/project-module.ts";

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
    file(
      "entities.module.lum.json",
      createProjectModule({ ...base, collection: "entities", records: [entity] }),
    ),
    file(
      "relationships.module.lum.json",
      createProjectModule({ ...base, collection: "relationships", records: [] }),
    ),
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

test("a manifest selected with its parts and media opens as one project", async () => {
  const { bundleProject } = await import("../src/application/project-bundle.ts");
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHb1TxAAAAABJRU5ErkJggg==";
  const source = { title: "Legacy", items: [{ id: "a", media: [{ src: png }] }] };
  const bundle = await bundleProject(JSON.stringify(source), "family");
  const selection = [...bundle.files].map(
    ([name, bytes]) =>
      new File([bytes], name.split("/").pop(), { type: "application/octet-stream" }),
  );
  const combined = await combineSelectedProjectFiles(selection);
  assert.deepEqual(JSON.parse(await combined.text()), source);
});

test("a manifest without its media files says which are missing", async () => {
  const { bundleProject } = await import("../src/application/project-bundle.ts");
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHb1TxAAAAABJRU5ErkJggg==";
  const bundle = await bundleProject(JSON.stringify({ items: [{ media: [{ src: png }] }] }), "f");
  const onlyText = [...bundle.files]
    .filter(([name]) => !name.startsWith("media/"))
    .map(([name, bytes]) => new File([bytes], name));
  await assert.rejects(combineSelectedProjectFiles(onlyText), /missing/i);
});

test("single-file selection does not decode a portable project's binary parts as text", async () => {
  const project = file("project.lum", "LUMPACK1");
  project.text = async () => {
    throw new Error("must not read the entire file");
  };
  assert.equal(await combineSelectedProjectFiles([project]), project);
});
