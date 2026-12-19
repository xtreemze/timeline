import assert from "node:assert/strict";
import { test } from "vitest";
import {
  inspectProjectSource,
  projectPath,
  projectUrl,
  startupMayOpen,
} from "../site/project-source.ts";

const origin = "http://127.0.0.1:5173";

test("a repository-relative file stays inside the selected folder", () => {
  assert.deepEqual(projectPath("data/lum/project.lum.json"), ["data", "lum", "project.lum.json"]);
  for (const invalid of [
    "../project.json",
    "data/../project.lum",
    "/project.json",
    "data\\project.json",
    "data//project.json",
    "data/notes.txt",
  ])
    assert.throws(() => projectPath(invalid));
});

test("online sources accept HTTPS and same-origin local deployment URLs", () => {
  assert.equal(
    projectUrl("/generated/project.lum.json", origin).href,
    `${origin}/generated/project.lum.json`,
  );
  assert.equal(
    projectUrl("https://example.test/project.json#anchor", origin).href,
    "https://example.test/project.json",
  );
  for (const invalid of [
    "file:///project.json",
    "https://user:pass@example.test/project.json",
    "http://example.test/project.json",
    "javascript:void(0)",
  ])
    assert.throws(() => projectUrl(invalid, origin));
});

test("startup may replace an empty workspace or its last applied snapshot", () => {
  assert.equal(startupMayOpen(true, null, "new"), true);
  assert.equal(startupMayOpen(false, "same", "same"), true);
  assert.equal(startupMayOpen(false, "old", "edited"), false);
  assert.equal(startupMayOpen(false, null, "unrelated"), false);
});

test("local checks re-resolve the build path after an atomic replacement", async () => {
  let contents = "1";
  let accesses = 0;
  const folder = {
    getDirectoryHandle: async (name) => {
      assert.equal(name, "build");
      return folder;
    },
    getFileHandle: async () => {
      accesses += 1;
      return { getFile: async () => new File([contents], "project.lum.json", { lastModified: 1 }) };
    },
  };
  const source = { kind: "folder", folder, path: "build/project.lum.json" };
  const first = await inspectProjectSource(source, null);
  assert.equal(await first.file.text(), "1");
  assert.equal(await inspectProjectSource(source, first.version), null);
  contents = "2";
  assert.equal(await (await inspectProjectSource(source, first.version)).file.text(), "2");
  assert.equal(accesses, 3);
});

test("online checks skip unchanged versions and avoid sending session credentials", async () => {
  const source = { kind: "url", url: "https://example.test/project.lum.json" };
  const calls = [];
  const fetcher = async (_url, init) => {
    calls.push(init.method);
    assert.equal(init.credentials, "omit");
    assert.equal(init.referrerPolicy, "no-referrer");
    return new Response(init.method === "HEAD" ? null : '{"items":[]}', {
      headers: { ETag: '"abc"' },
    });
  };
  const first = await inspectProjectSource(source, null, fetcher);
  assert.equal(await first.file.text(), '{"items":[]}');
  assert.equal(await inspectProjectSource(source, first.version, fetcher), null);
  assert.deepEqual(calls, ["GET", "HEAD"]);
});

test("online JSON without HTTP validators still detects byte changes", async () => {
  const source = { kind: "url", url: "https://example.test/project.lum.json" };
  let body = '{"title":"one"}';
  const fetcher = async (_url, init) =>
    init.method === "HEAD" ? new Response(null, { status: 405 }) : new Response(body);
  const first = await inspectProjectSource(source, null, fetcher);
  assert.equal(await inspectProjectSource(source, first.version, fetcher), null);
  body = '{"title":"two"}';
  assert.equal(
    await (await inspectProjectSource(source, first.version, fetcher)).file.text(),
    body,
  );
});
