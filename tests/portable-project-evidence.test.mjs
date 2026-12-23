import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import {
  collectPortableEvidenceEntries,
  reconcilePortableEvidence,
} from "../site/portable-project-evidence.ts";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

function asset(sha256, sourceIds, name = `${sha256.slice(0, 4)}.png`, type = "image/png") {
  return { sha256, name, sourceIds, blob: new Blob(["x"], { type }) };
}

test("export collects each stored evidence file once and remembers every referencing source", async () => {
  const blobs = new Map([["k1", new Blob(["one"])]]);
  const entries = await collectPortableEvidenceEntries(
    [
      { id: "src-1", file: { blobKey: "k1", name: "scan.pdf" } },
      { id: "src-2", file: { blobKey: "k1", name: "scan.pdf" } },
      { id: "src-3" },
    ],
    async (key) => blobs.get(key),
  );
  assert.equal(entries.size, 1);
  assert.deepEqual(entries.get("k1")?.sourceIds, ["src-1", "src-2"]);
  assert.equal(entries.get("k1")?.name, "scan.pdf");
});

test("export refuses to package evidence whose file is missing from the browser", async () => {
  await assert.rejects(
    collectPortableEvidenceEntries([{ id: "src-1", file: { blobKey: "gone" } }], async () => null),
    /evidence file for src-1 is missing/,
  );
});

test("import attaches packaged files to their sources and adds records for unreferenced files", () => {
  const imported = { evidence: [{ id: "src-1", title: "Report", type: "document" }] };
  const { records, blobs } = reconcilePortableEvidence(imported, {
    project: imported,
    assets: [asset(SHA_A, ["src-1"]), asset(SHA_B, [], "photo.png")],
  });
  assert.equal(records.get("src-1")?.file?.blobKey, `evidence:sha256:${SHA_A}`);
  assert.equal(records.get(`portable-${SHA_B}`)?.type, "image");
  assert.deepEqual([...blobs.keys()].sort(), [
    `evidence:sha256:${SHA_A}`,
    `evidence:sha256:${SHA_B}`,
  ]);
});

test("import rejects assets that reference unknown sources or mismatch a recorded checksum", () => {
  const imported = {
    evidence: [
      {
        id: "src-1",
        title: "Report",
        type: "document",
        file: {
          blobKey: `evidence:sha256:${SHA_A}`,
          name: "r.pdf",
          size: 1,
          mimeType: "application/pdf",
          sha256: SHA_A,
        },
      },
    ],
  };
  assert.throws(
    () =>
      reconcilePortableEvidence(imported, { project: imported, assets: [asset(SHA_B, ["nope"])] }),
    /unknown evidence source \(nope\)/,
  );
  assert.throws(
    () =>
      reconcilePortableEvidence(imported, { project: imported, assets: [asset(SHA_B, ["src-1"])] }),
    /checksum mismatch for src-1/,
  );
});
