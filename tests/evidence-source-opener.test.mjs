import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import { evidenceFileKind, openEvidenceSource } from "../site/evidence-source-opener.ts";

function harness({ linked } = {}) {
  const statuses = [];
  const focused = [];
  return {
    statuses,
    focused,
    deps: {
      getBlob: async () => null,
      showStatus: (message) => statuses.push(message),
      findLinkedItem: () => linked,
      focusLinkedItem: (item) => focused.push(item.id),
    },
  };
}

test("evidence file kind comes from the MIME type or the file extension", () => {
  assert.equal(evidenceFileKind({ type: "application/pdf" }), "pdf");
  assert.equal(evidenceFileKind({ name: "Photo.JPEG" }), "image");
  assert.equal(evidenceFileKind({ name: "call.m4a" }), "audio");
  assert.equal(evidenceFileKind({ type: "video/mp4" }), "video");
  assert.equal(evidenceFileKind({ name: "notes.txt" }), null);
  assert.equal(evidenceFileKind(null), null);
});

test("a stored file that is missing from this browser is reported, not opened", async () => {
  const { statuses, deps } = harness();
  await openEvidenceSource(
    { id: "s", title: "Scan", file: { blobKey: "k", name: "s.pdf" } },
    undefined,
    deps,
  );
  assert.deepEqual(statuses, ["The local evidence file is not available in this browser."]);
});

test("a metadata-only source focuses the item it supports, else says it has no file", async () => {
  const linked = harness({ linked: { id: "e1", title: "Arrival" } });
  await openEvidenceSource({ id: "s", title: "Report" }, undefined, linked.deps);
  assert.deepEqual(linked.focused, ["e1"]);
  assert.deepEqual(linked.statuses, ["Focused Arrival for source Report."]);

  const bare = harness();
  await openEvidenceSource({ id: "s", title: "Report" }, undefined, bare.deps);
  assert.deepEqual(bare.statuses, [
    "Source Report has metadata only; no local file or URL is available.",
  ]);
});
