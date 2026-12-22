import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "vite-plus/test";

const workflow = (name) => readFileSync(`.github/workflows/${name}.yml`, "utf8");
test("all CI lanes gate both publication paths", () => {
  const ci = workflow("timeline-view");
  assert.doesNotMatch(ci, /paths:/);
  const [lanes, delivery] = ci.split("\n  certified:\n");
  assert.ok(delivery);
  const dependencies = delivery.match(/needs: \[(.+)\]/)[1].split(", ");
  assert.deepEqual(
    dependencies,
    Array.from(lanes.split("jobs:\n")[1].matchAll(/^ {2}([\w-]+):$/gm), (m) => m[1]),
  );
  assert.match(delivery, /all\(\.\[\]; .result == "success"\)/);
  for (const name of ["pages", "release-embed"]) {
    assert.match(workflow(name), /on:\n {2}workflow_call:\n\n/);
  }
  assert.match(lanes, /package-sdk:\n {4}uses: .*release-embed.yml/);
  assert.match(delivery, /publish:\n {4}needs: certified[\s\S]*uses: .*pages.yml/);
  assert.match(delivery, /sdk:\n {4}needs: certified[\s\S]*bash scripts\/publish-sdk.sh/);
  assert.equal(
    delivery.split("if: github.event_name == 'push' && github.ref == 'refs/heads/main'").length,
    3,
  );
});

test("actions are immutable and cleanup cannot delete other runs", () => {
  for (const file of readdirSync(".github/workflows")) {
    const source = workflow(file.replace(/\.yml$/, ""));
    for (const [, ref] of source.matchAll(/uses: (\S+@\S+)/g)) assert.match(ref, /@[a-f0-9]{40}$/);
    assert.doesNotMatch(source, /actions: write|--method DELETE|pnpm dlx/);
  }
});

test("the actual certification command rejects incomplete or unsuccessful results", () => {
  const ci = workflow("timeline-view");
  const count = ci
    .split("\n  certified:\n")[1]
    .match(/needs: \[(.+)\]/)[1]
    .split(", ").length;
  const command = ci.match(/jq -e .*<<<"\$RESULTS"/)[0];
  const results = Object.fromEntries(
    Array.from({ length: count }, (_, i) => [i, { result: "success" }]),
  );
  const passes = () =>
    spawnSync("bash", ["-c", command], {
      env: { ...process.env, RESULTS: JSON.stringify(results) },
    }).status === 0;
  assert.ok(passes());
  for (const result of ["failure", "cancelled", "skipped"]) {
    results[0] = { result };
    assert.equal(passes(), false);
  }
  Reflect.deleteProperty(results, 0);
  assert.equal(passes(), false);
});

test("SDK archives are built independently and loaded before artifact upload", () => {
  const sdk = workflow("release-embed");
  assert.match(
    sdk,
    /vp build --config vite.embed.config.ts[\s\S]*unzip -q[\s\S]*node scripts\/smoke-sdk.mjs[\s\S]*uses: actions\/upload-artifact/,
  );
});

test("both bundle guards accept standalone scripts and reject missing chunks", () => {
  for (const name of ["pages", "release-embed"]) {
    const guard = workflow(name).match(/if grep -Eq (.+) dist[^ ]+; then/)[1];
    for (const [source, expected] of [
      ["export const value = 1", 1],
      ["import x from './missing.js'", 0],
      ['import("../missing.js")', 0],
      ['import "./missing.js"', 0],
    ]) {
      const result = spawnSync("bash", ["-c", "grep -Eq " + guard], { input: source });
      assert.equal(result.status, expected, result.stderr.toString() || source);
    }
  }
});
