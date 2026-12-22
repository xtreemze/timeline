import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import { normalizeHostedWorkspace } from "../site/hosted-account-entry.ts";

test("private workspace addresses allow only secure origins or the exact hosted entry", () => {
  for (const value of [
    "https://workspace.example",
    "  https://workspace.example/  ",
    "https://workspace.example/hosted/",
  ]) {
    assert.equal(normalizeHostedWorkspace(value), "https://workspace.example/hosted/");
  }
  assert.equal(
    normalizeHostedWorkspace("https://127.0.0.1:19543/hosted/"),
    "https://127.0.0.1:19543/hosted/",
  );
  for (const value of [
    "http://workspace.example",
    "https://workspace.example/hosted",
    "https://workspace.example/HOSTED/",
    "https://workspace.example/hosted/interactive/lum/",
    "https://workspace.example/elsewhere/../hosted/",
    "https://workspace.example/%68osted/",
    "https://workspace.example/hosted/?",
    "https://workspace.example/hosted/#",
    "https://workspace.example/hosted/#fragment",
    "https://account:password@workspace.example/hosted/",
    "https://@workspace.example/hosted/",
    "https://workspace.example\\@different.example/",
    "https://workspace.example:65536/",
    "//workspace.example/",
    "javascript:alert(1)",
  ]) {
    assert.equal(normalizeHostedWorkspace(value), null, value);
  }
});
