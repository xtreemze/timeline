import assert from "node:assert/strict";
import { test } from "vitest";
import {
  createPortableProjectFile,
  readPortableProjectFile,
} from "../site/portable-project-file.ts";

const pdf = new Blob(["%PDF-1.4 fixture"], { type: "application/pdf" });
const image = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0x01])], { type: "image/jpeg" });
const project = { items: [{ id: "event", evidenceIds: ["registered-pdf", "photo"] }] };
const assets = [
  { blob: pdf, name: "exhibit.pdf", sourceIds: ["registered-pdf"] },
  { blob: image, name: "image.jpg", sourceIds: ["photo", "other-citation"] },
];

test("one portable file preserves project references and original PDF and image bytes", async () => {
  const file = await createPortableProjectFile(project, assets);
  const opened = await readPortableProjectFile(file);
  assert.deepEqual(opened.project, project);
  assert.equal(opened.assets.length, 2);
  for (const [index, item] of opened.assets.entries()) {
    assert.deepEqual(item.sourceIds, assets[index].sourceIds);
    assert.equal(item.blob.type, assets[index].blob.type);
    assert.deepEqual(await item.blob.bytes(), await assets[index].blob.bytes());
  }
  assert.equal(await readPortableProjectFile(new Blob([JSON.stringify(project)])), null);
});

test("a damaged wrapped file fails integrity checks before it can be opened", async () => {
  const file = await createPortableProjectFile(project, assets);
  const changed = new Blob([file.slice(0, -1), new Uint8Array([0x00])]);
  await assert.rejects(readPortableProjectFile(changed), /checksum/);
  await assert.rejects(readPortableProjectFile(file.slice(0, -1)), /length/);
});

test("a package cannot silently substitute bytes for an already hashed evidence record", async () => {
  const valid = await createPortableProjectFile(project, assets);
  const bytes = new Uint8Array(await valid.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const headerLength = view.getUint32(8);
  const original = JSON.parse(new TextDecoder().decode(bytes.slice(12, 12 + headerLength)));
  original.project.evidence = [
    {
      id: "registered-pdf",
      type: "pdf",
      title: "Previously hashed exhibit",
      file: { name: "original.pdf", sha256: "a".repeat(64), size: pdf.size },
    },
  ];
  // Construct independently checksum-valid asset bytes with a conflicting source digest.
  const header = new TextEncoder().encode(JSON.stringify(original));
  const prefix = bytes.slice(0, 12);
  new DataView(prefix.buffer).setUint32(8, header.length);
  const substituted = new Blob([prefix, header, bytes.slice(12 + headerLength)]);
  await assert.rejects(readPortableProjectFile(substituted), /source.*checksum|checksum.*source/i);
  await assert.rejects(
    createPortableProjectFile(original.project, assets),
    /source.*checksum|checksum.*source/i,
  );
});

test("matching recorded evidence digests survive a portable round trip", async () => {
  const initial = await readPortableProjectFile(await createPortableProjectFile(project, assets));
  const recorded = {
    ...project,
    evidence: [
      {
        id: "registered-pdf",
        title: "Previously hashed exhibit",
        type: "pdf",
        file: { sha256: initial.assets[0].sha256, size: pdf.size, name: "original.pdf" },
      },
    ],
  };
  const opened = await readPortableProjectFile(await createPortableProjectFile(recorded, assets));
  assert.deepEqual(opened.project, recorded);
  assert.equal(opened.assets[0].sha256, recorded.evidence[0].file.sha256);
});

test("the writer rejects a source assigned to different evidence bytes", async () => {
  await assert.rejects(
    createPortableProjectFile(project, [
      assets[0],
      { ...assets[1], sourceIds: ["registered-pdf"] },
    ]),
    /repeated.*source|source.*different/i,
  );
  const sameBytes = await createPortableProjectFile(project, [assets[0], assets[0]]);
  assert.deepEqual((await readPortableProjectFile(sameBytes)).assets[0].sourceIds, [
    "registered-pdf",
  ]);
});
