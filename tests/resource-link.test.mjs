import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  formatResourceLink,
  parseResourceLink,
  projectKeyOf,
  resolveResourceLink,
} from "../src/application/resource-link.ts";

const ref = { project: "sample-family-master", kind: "occurrence", id: "EV-0007" };

test("one reference has three equivalent forms that parse back to it", () => {
  const logical = formatResourceLink(ref);
  assert.equal(logical, "lum://project/sample-family-master/occurrence/EV-0007");
  assert.equal(
    formatResourceLink(ref, "protocol"),
    "web+lum://project/sample-family-master/occurrence/EV-0007",
  );
  const https = formatResourceLink(
    ref,
    "https",
    "https://xtreemze.github.io/timeline/lum/?x=1#old",
  );
  assert.equal(
    https,
    "https://xtreemze.github.io/timeline/lum/?x=1#/r/sample-family-master/occurrence/EV-0007",
  );
  for (const text of [logical, formatResourceLink(ref, "protocol"), https]) {
    assert.deepEqual(parseResourceLink(text), ref);
  }
});

test("ids with spaces, slashes and accents survive a round trip", () => {
  const odd = { project: "case file", kind: "entity", id: "Luis/Mora ñ" };
  for (const form of ["logical", "protocol", "https"]) {
    assert.deepEqual(parseResourceLink(formatResourceLink(odd, form, "https://x.test/app")), odd);
  }
});

test("a project link has no kind or id, and bad links are rejected", () => {
  assert.equal(formatResourceLink({ project: "p", kind: "project", id: "" }), "lum://project/p");
  assert.deepEqual(parseResourceLink("lum://project/p"), { project: "p", kind: "project", id: "" });
  for (const bad of [
    "",
    "https://example.com/",
    "lum://project/p/occurrence",
    "lum://project/p/nothing/x",
    "lum://project/p/project/x",
    "lum://project//occurrence/x",
    "x#/r/p/a/b/c",
  ]) {
    assert.equal(parseResourceLink(bad), null, bad);
  }
  assert.throws(() => formatResourceLink({ project: "", kind: "entity", id: "a" }), /project key/);
  assert.throws(() => formatResourceLink({ project: "p", kind: "entity", id: "" }), /needs an id/);
});

const stable = (key, extra = {}) => ({
  title: "Case",
  extensions: { lumProject: { projectKey: key } },
  entities: [{ id: "ana", name: "Ana" }],
  items: [{ id: "EV-1", title: "Report filed" }],
  evidence: [{ id: "S-1", title: "Court record" }],
  stories: [{ id: "st-1", title: "Escort" }],
  ...extra,
});

test("project identity is persisted, never derived from the title", () => {
  assert.equal(projectKeyOf({ title: "Case" }), null);
  assert.equal(projectKeyOf({ title: "Case", projectKey: "" }), null);
  assert.equal(
    projectKeyOf({ projectKey: "sample-family-master", title: "x" }),
    "sample-family-master",
  );
  assert.equal(projectKeyOf(stable("kept-key")), "kept-key");
});

test("same title does not make two projects resolve each other's links", () => {
  const a = stable("case-a");
  const b = stable("case-b");
  const ref = { project: "case-a", kind: "occurrence", id: "EV-1" };
  assert.equal(resolveResourceLink(ref, projectKeyOf(a), a).status, "found");
  assert.equal(resolveResourceLink(ref, projectKeyOf(b), b).status, "project-mismatch");
});

test("renaming a project keeps its links valid", () => {
  const renamed = stable("case-a", { title: "A completely different title" });
  const ref = { project: "case-a", kind: "entity", id: "ana" };
  assert.equal(resolveResourceLink(ref, projectKeyOf(renamed), renamed).status, "found");
});

test("a project without persisted identity cannot open or mint links", () => {
  const legacy = { title: "Case", items: [{ id: "EV-1", title: "x" }] };
  const result = resolveResourceLink(
    { project: "case", kind: "occurrence", id: "EV-1" },
    projectKeyOf(legacy),
    legacy,
  );
  assert.equal(result.status, "no-project-identity");
});

test("resolution is explicit about stale links and every supported kind", () => {
  const project = stable("case");
  const open = projectKeyOf(project);
  assert.deepEqual(
    resolveResourceLink({ project: "case", kind: "occurrence", id: "EV-1" }, open, project),
    {
      status: "found",
      ref: { project: "case", kind: "occurrence", id: "EV-1" },
      label: "Report filed",
    },
  );
  for (const [kind, id] of [
    ["source", "S-1"],
    ["story", "st-1"],
    ["entity", "ana"],
  ]) {
    assert.equal(
      resolveResourceLink({ project: "case", kind, id }, open, project).status,
      "found",
      kind,
    );
  }
  assert.equal(
    resolveResourceLink({ project: "case", kind: "entity", id: "nobody" }, open, project).status,
    "missing-resource",
  );
  const other = resolveResourceLink({ project: "other", kind: "entity", id: "ana" }, open, project);
  assert.deepEqual(other.status === "project-mismatch" && other.openProject, "case");
});

test("an imported canonical project resolves by canonical collections too", () => {
  const canonical = {
    projectKey: "canon",
    occurrences: [{ id: "O-1", title: "Meeting" }],
    sources: [{ id: "S-9", title: "Memo" }],
  };
  assert.equal(
    resolveResourceLink({ project: "canon", kind: "occurrence", id: "O-1" }, "canon", canonical)
      .status,
    "found",
  );
});
