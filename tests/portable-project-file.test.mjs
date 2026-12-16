import assert from "node:assert/strict";
import { test } from "vitest";
import { createPortableProjectFile, readPortableProjectFile } from "../site/portable-project-file.ts";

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
