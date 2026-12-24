import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import * as contract from "../site/hosted/attachment-contract.mjs";

const sourceSha = "a".repeat(64);
const previewSha = "b".repeat(64);
const scope = {
  projectKey: "synthetic-project",
  revision: 3,
  digest: "c".repeat(64),
  sourceId: "source-1",
  artifactId: "artifact-1",
  originalSha256: sourceSha,
};
const original = {
  id: "original-1",
  role: "original",
  sha256: sourceSha,
  mimeType: "image/jxl",
  bytes: 100,
};
const preview = {
  id: "view-1",
  role: "preview",
  sha256: previewSha,
  mimeType: "image/png",
  bytes: 200,
  derivedFrom: sourceSha,
};
const manifest = { ...scope, representations: [original, preview] };

test("original and derivative keep independent byte identities; unknown JXL decoding uses available preview", () => {
  assert.equal(
    contract.resolveAttachment({ scope, manifest, purpose: "download" }).representation.id,
    "original-1",
  );
  assert.equal(
    contract.resolveAttachment({
      scope,
      manifest,
      purpose: "view",
      supportedImageTypes: ["image/jxl"],
    }).representation.id,
    "original-1",
  );
  assert.equal(
    contract.resolveAttachment({ scope, manifest, purpose: "view" }).representation.id,
    "view-1",
  );
  assert.equal(
    contract.resolveAttachment({
      scope,
      manifest: { ...manifest, representations: [original] },
      purpose: "view",
    }).status,
    "unsupported",
  );
});
test("missing manifest is unknown, mismatch and invalid derivation are rejected instead of becoming successful source resolution", () => {
  assert.equal(
    contract.resolveAttachment({ scope, manifest: null, purpose: "download" }).status,
    "unknown",
  );
  assert.equal(
    contract.resolveAttachment({
      scope,
      manifest: { ...manifest, revision: 4 },
      purpose: "download",
    }).status,
    "invalid",
  );
  assert.equal(
    contract.resolveAttachment({
      scope,
      manifest: {
        ...manifest,
        representations: [original, { ...preview, derivedFrom: previewSha }],
      },
      purpose: "view",
    }).status,
    "invalid",
  );
  assert.equal(
    contract.resolveAttachment({
      scope,
      manifest: { ...manifest, representations: [{ ...original, sha256: previewSha }, preview] },
      purpose: "download",
    }).status,
    "invalid",
  );
});
test("byte fetch plan is same origin, bounded, revision and byte bound, with no credential URL or persistent cache", () => {
  const resolved = contract.resolveAttachment({ scope, manifest, purpose: "download" });
  const plan = contract.planAttachmentRange({
    appOrigin: "https://example.test",
    scope,
    representation: resolved.representation,
    start: 5,
    end: 9,
  });
  assert.equal(
    plan.url,
    "https://example.test/v1/projects/synthetic-project/attachments/artifact-1/original-1?revision=3",
  );
  assert.deepEqual(plan.headers, { Range: "bytes=5-9", "If-Match": `"sha256-${sourceSha}"` });
  assert.equal(plan.cache, "no-store");
  assert.equal(plan.redirect, "error");
  assert.throws(() =>
    contract.planAttachmentRange({
      appOrigin: "http://example.test",
      scope,
      representation: original,
      start: 5,
      end: 9,
    }),
  );
  assert.throws(() =>
    contract.planAttachmentRange({
      appOrigin: "https://example.test",
      scope,
      representation: { ...original, id: "../unsafe" },
      start: 5,
      end: 9,
    }),
  );
  assert.throws(() =>
    contract.planAttachmentRange({
      appOrigin: "https://example.test",
      scope,
      representation: original,
      start: 9,
      end: 100,
    }),
  );
});
test("range response must match exact immutable identity and range before buffering", () => {
  const plan = contract.planAttachmentRange({
    appOrigin: "https://example.test",
    scope,
    representation: original,
    start: 5,
    end: 9,
  });
  const headers = new Headers({
    "content-range": "bytes 5-9/100",
    "content-length": "5",
    "content-type": "image/jxl",
    etag: `"sha256-${sourceSha}"`,
    "cache-control": "private, no-store",
    "x-lum-revision-digest": scope.digest,
  });
  assert.equal(contract.acceptAttachmentRange({ plan, status: 206, headers, byteLength: 5 }), true);
  assert.equal(
    contract.acceptAttachmentRange({ plan, status: 200, headers, byteLength: 5 }),
    false,
  );
  assert.equal(
    contract.acceptAttachmentRange({ plan, status: 206, headers, byteLength: 6 }),
    false,
  );
  headers.set("etag", `"sha256-${previewSha}"`);
  assert.equal(
    contract.acceptAttachmentRange({ plan, status: 206, headers, byteLength: 5 }),
    false,
  );
});

test("playback and peaks remain separate derivatives of a fixed original", () => {
  const mediaOriginal = { ...original, mimeType: "video/quicktime" };
  const playable = { ...preview, id: "playback-1", role: "playback", mimeType: "video/mp4" };
  const peaks = {
    ...preview,
    id: "peaks-1",
    role: "waveform",
    mimeType: "application/json",
    sha256: "d".repeat(64),
  };
  const mediaManifest = { ...manifest, representations: [mediaOriginal, playable, peaks] };
  assert.equal(
    contract.resolveAttachment({
      scope,
      manifest: mediaManifest,
      purpose: "view",
      supportedMediaTypes: ["video/mp4"],
    }).representation.role,
    "playback",
  );
  assert.equal(
    contract.resolveAttachment({ scope, manifest: mediaManifest, purpose: "view" }).status,
    "unsupported",
  );
  assert.equal(
    contract.resolveAttachment({ scope, manifest: mediaManifest, purpose: "waveform" })
      .representation.role,
    "waveform",
  );
  assert.equal(
    contract.resolveAttachment({ scope, manifest: mediaManifest, purpose: "download" })
      .representation.sha256,
    sourceSha,
  );
});

test("response may not silently change revision, encoding or caching policy, and a range must stay bounded", () => {
  const plan = contract.planAttachmentRange({
    appOrigin: "https://example.test",
    scope,
    representation: original,
    start: 0,
    end: 9,
  });
  const headers = new Headers({
    "content-range": "bytes 0-9/100",
    "content-length": "10",
    "content-type": "image/jxl",
    etag: `"sha256-${sourceSha}"`,
    "cache-control": "private, no-store",
    "x-lum-revision-digest": scope.digest,
  });
  assert.equal(
    contract.acceptAttachmentRange({ plan, status: 206, headers, byteLength: 10 }),
    true,
  );
  headers.set("x-lum-revision-digest", previewSha);
  assert.equal(
    contract.acceptAttachmentRange({ plan, status: 206, headers, byteLength: 10 }),
    false,
  );
  headers.set("x-lum-revision-digest", scope.digest);
  headers.set("content-encoding", "gzip");
  assert.equal(
    contract.acceptAttachmentRange({ plan, status: 206, headers, byteLength: 10 }),
    false,
  );
  headers.delete("content-encoding");
  headers.set("cache-control", "private, max-age=60");
  assert.equal(
    contract.acceptAttachmentRange({ plan, status: 206, headers, byteLength: 10 }),
    false,
  );
  assert.throws(() =>
    contract.planAttachmentRange({
      appOrigin: "https://example.test",
      scope,
      representation: { ...original, bytes: 2 ** 22 },
      start: 0,
      end: 2 ** 20,
    }),
  );
});

test("server metadata cannot introduce provider URL, credentials or opaque unknown fields into resolution", () => {
  const resolved = contract.resolveAttachment({
    scope,
    manifest: {
      ...manifest,
      representations: [
        {
          ...original,
          url: "https://example.invalid/object?token=synthetic",
          storagePath: "opaque",
          credential: "not-a-real-credential",
        },
        preview,
      ],
    },
    purpose: "download",
  });
  assert.equal(resolved.status, "resolved");
  assert.deepEqual(Object.keys(resolved.representation).sort(), [
    "bytes",
    "id",
    "mimeType",
    "role",
    "sha256",
  ]);
});
