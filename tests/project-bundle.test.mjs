import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import {
  buildBundleManifest,
  externalizeMedia,
  inlineMedia,
  validateBundleManifest,
  verifyBundleParts,
} from "../src/application/project-bundle.ts";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHb1TxAAAAABJRU5ErkJggg==";
const dataUrl = `data:image/png;base64,${PNG}`;

function doc() {
  return {
    title: "T",
    items: [
      { id: "a", media: [{ src: dataUrl, alt: "one" }] },
      { id: "b", media: [{ src: dataUrl, alt: "same picture" }] },
      { id: "c", note: "data:image is just words here", media: [{ src: "https://example.org/x.png" }] },
    ],
  };
}

test("embedded images move to hashed media files and identical images are stored once", async () => {
  const input = doc();
  const { document, media } = await externalizeMedia(input);
  assert.equal(media.length, 1);
  assert.match(media[0].path, /^media\/[0-9a-f]{64}\.png$/);
  assert.equal(media[0].mime, "image/png");
  assert.ok(media[0].bytes.byteLength > 0);
  assert.equal(document.items[0].media[0].src, `lum-media:${media[0].path}`);
  assert.equal(document.items[1].media[0].src, document.items[0].media[0].src);
  assert.equal(document.items[2].media[0].src, "https://example.org/x.png");
  assert.equal(document.items[2].note, input.items[2].note);
  assert.ok(input.items[0].media[0].src.startsWith("data:"), "input is not mutated");
});

test("inlining restores the original document byte for byte", async () => {
  const input = doc();
  const { document, media } = await externalizeMedia(input);
  const files = new Map(media.map((file) => [file.path, file.bytes]));
  assert.deepEqual(inlineMedia(document, (path) => files.get(path)), input);
});

test("inlining names a missing media file instead of dropping the image", async () => {
  const { document } = await externalizeMedia(doc());
  assert.throws(() => inlineMedia(document, () => undefined), /media\/[0-9a-f]{64}\.png/);
});

test("the manifest lists every part with its size and checksum and detects tampering", async () => {
  const { document, media } = await externalizeMedia(doc());
  const project = new TextEncoder().encode(JSON.stringify(document));
  const manifest = await buildBundleManifest({
    title: "T",
    parts: [
      { role: "project", path: "project.lum.json", bytes: project },
      ...media.map((file) => ({ role: "media", path: file.path, bytes: file.bytes })),
    ],
  });
  assert.equal(manifest.format, "lum-project-manifest");
  assert.deepEqual(manifest.parts.map((part) => part.role), ["project", "media"]);
  assert.equal(validateBundleManifest(manifest).valid, true);

  const files = new Map([["project.lum.json", project], ...media.map((f) => [f.path, f.bytes])]);
  assert.deepEqual(await verifyBundleParts(manifest, (path) => files.get(path)), []);

  files.set("project.lum.json", new TextEncoder().encode("{}"));
  const problems = await verifyBundleParts(manifest, (path) => files.get(path));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /project\.lum\.json.*checksum/i);
});

test("manifest validation rejects path escapes and unknown roles", () => {
  const bad = {
    format: "lum-project-manifest",
    manifestVersion: 1,
    title: "x",
    parts: [
      { role: "project", path: "../secret.json", bytes: 1, sha256: "0".repeat(64) },
      { role: "wat", path: "ok.json", bytes: 1, sha256: "0".repeat(64) },
    ],
  };
  const result = validateBundleManifest(bad);
  assert.equal(result.valid, false);
  assert.equal(result.diagnostics.length, 2);
});

test("a legacy timeline bundles into project + media + manifest and unbundles identically", async () => {
  const { bundleProject, unbundleProject } = await import("../src/application/project-bundle.ts");
  const source = JSON.stringify(doc());
  const bundle = await bundleProject(source, "family");
  const names = [...bundle.files.keys()].sort();
  assert.ok(names.includes("family.lum-manifest.json"));
  assert.ok(names.includes("project.lum.json"));
  assert.equal(names.filter((name) => name.startsWith("media/")).length, 1);
  assert.ok(bundle.files.get("project.lum.json").byteLength < source.length);

  const restored = await unbundleProject(bundle.files, "family.lum-manifest.json");
  assert.deepEqual(JSON.parse(restored), JSON.parse(source));
});

test("a canonical project bundles as modules and unbundles to the same project", async () => {
  const { bundleProject, unbundleProject } = await import("../src/application/project-bundle.ts");
  const { createEmptyProjectInterchange } = await import("../src/application/project-interchange.ts");
  const project = JSON.parse(
    createEmptyProjectInterchange({ projectKey: "canon", savedAt: "2026-09-28T08:55:00.000Z" }),
  );
  project.project.entities = [
    { id: "alice", type: "person", name: "Alice", alternateNames: [], sourceIds: [], attributes: { photo: dataUrl } },
  ];
  const bundle = await bundleProject(JSON.stringify(project), "canon");
  const manifest = JSON.parse(new TextDecoder().decode(bundle.files.get("canon.lum-manifest.json")));
  assert.ok(manifest.parts.some((part) => part.role === "module" && part.collection === "entities"));
  assert.ok(manifest.parts.some((part) => part.role === "media"));

  const restored = JSON.parse(await unbundleProject(bundle.files, "canon.lum-manifest.json"));
  assert.deepEqual(restored.project, project.project);
});

test("unbundling refuses a bundle whose part was edited", async () => {
  const { bundleProject, unbundleProject } = await import("../src/application/project-bundle.ts");
  const bundle = await bundleProject(JSON.stringify(doc()), "family");
  bundle.files.set("project.lum.json", new TextEncoder().encode("{}"));
  await assert.rejects(unbundleProject(bundle.files, "family.lum-manifest.json"), /checksum/i);
});
