import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  formatResourceLink,
  parseResourceLink,
  projectKeyOf,
  resolveResourceLink,
} from "../src/application/resource-link.ts";

const ref = { project: "velasco-family-master", kind: "occurrence", id: "EV-0022" };

test("one reference has three equivalent forms that parse back to it", () => {
  const logical = formatResourceLink(ref);
  assert.equal(logical, "lum://project/velasco-family-master/occurrence/EV-0022");
  assert.equal(
    formatResourceLink(ref, "protocol"),
    "web+lum://project/velasco-family-master/occurrence/EV-0022",
  );
  const https = formatResourceLink(
    ref,
    "https",
    "https://xtreemze.github.io/timeline/lum/?x=1#old",
  );
  assert.equal(
    https,
    "https://xtreemze.github.io/timeline/lum/?x=1#/r/velasco-family-master/occurrence/EV-0022",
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

test("resolution is explicit about stale links", () => {
  const project = {
    title: "Case",
    entities: [{ id: "ana", name: "Ana" }],
    items: [{ id: "EV-1", title: "Report filed" }],
    evidence: [{ id: "S-1", title: "Court record" }],
  };
  const open = projectKeyOf(project);
  assert.equal(open, "case");
  assert.deepEqual(
    resolveResourceLink({ project: "case", kind: "occurrence", id: "EV-1" }, open, project),
    {
      status: "found",
      ref: { project: "case", kind: "occurrence", id: "EV-1" },
      label: "Report filed",
    },
  );
  assert.equal(
    resolveResourceLink({ project: "case", kind: "source", id: "S-1" }, open, project).status,
    "found",
  );
  assert.equal(
    resolveResourceLink({ project: "case", kind: "entity", id: "nobody" }, open, project).status,
    "missing-resource",
  );
  const other = resolveResourceLink({ project: "other", kind: "entity", id: "ana" }, open, project);
  assert.deepEqual(other.status === "project-mismatch" && other.openProject, "case");
  assert.equal(
    projectKeyOf({ projectKey: "velasco-family-master", title: "x" }),
    "velasco-family-master",
  );
  assert.equal(
    projectKeyOf({ title: "x", extensions: { lumProject: { projectKey: "kept-key" } } }),
    "kept-key",
  );
});
