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
const manifest = {
  ...scope,
  representations: [original, preview],
  grants: { view: ["original-1", "view-1"], download: ["original-1"], waveform: [] },
};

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
      manifest: {
        ...manifest,
        representations: [original],
        grants: { view: ["original-1"], download: ["original-1"], waveform: [] },
      },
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
  const mediaManifest = {
    ...manifest,
    representations: [mediaOriginal, playable, peaks],
    grants: { view: ["original-1", "playback-1"], download: ["original-1"], waveform: ["peaks-1"] },
  };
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

test("derivative-only manifest omits original descriptor and never requests original bytes", () => {
  const playable = { ...preview, id: "playback-1", role: "playback", mimeType: "video/mp4" };
  const authorized = {
    ...scope,
    representations: [playable],
    grants: { view: ["playback-1"], download: [], waveform: [] },
  };
  const resolved = contract.resolveAttachment({
    scope,
    manifest: authorized,
    purpose: "view",
    supportedMediaTypes: ["video/mp4"],
  });
  assert.equal(resolved.status, "resolved");
  assert.equal(resolved.representation.id, "playback-1");
  assert.equal(
    contract.resolveAttachment({ scope, manifest: authorized, purpose: "download" }).status,
    "denied",
  );
  const plan = contract.planAttachmentRange({
    appOrigin: "https://example.test",
    scope,
    representation: resolved.representation,
    start: 0,
    end: 9,
  });
  assert.equal(
    plan.url,
    "https://example.test/v1/projects/synthetic-project/attachments/artifact-1/playback-1?revision=3",
  );
});

test("original metadata cannot authorize view or download; a playable permitted derivative wins", () => {
  const mediaOriginal = { ...original, mimeType: "video/mp4" };
  const playable = { ...preview, id: "playback-1", role: "playback", mimeType: "video/mp4" };
  const metadataOnly = {
    ...scope,
    representations: [mediaOriginal, playable],
    grants: { view: ["playback-1"], download: [], waveform: [] },
  };
  const result = contract.resolveAttachment({
    scope,
    manifest: metadataOnly,
    purpose: "view",
    supportedMediaTypes: ["video/mp4"],
  });
  assert.equal(result.representation?.id, "playback-1");
  assert.equal(
    contract.resolveAttachment({ scope, manifest: metadataOnly, purpose: "download" }).status,
    "denied",
  );
});

test("manifest permissions fail closed for absent, malformed, duplicate or unbound grants", () => {
  const base = { ...manifest };
  for (const grants of [
    undefined,
    { view: ["unlisted"], download: [], waveform: [] },
    { view: ["original-1", "original-1"], download: [], waveform: [] },
    { view: [], download: ["view-1"], waveform: [] },
    { view: [], download: [], waveform: ["view-1"] },
    { view: ["view-1"], download: [], waveform: [], other: ["original-1"] },
    { view: "view-1", download: [], waveform: [] },
  ]) {
    assert.equal(
      contract.resolveAttachment({
        scope,
        manifest: { ...base, grants },
        purpose: "view",
        supportedImageTypes: ["image/jxl"],
      }).status,
      "invalid",
    );
  }
});

test("valid grants remain purpose-specific and empty authorization is denied rather than unsupported", () => {
  const peaks = {
    ...preview,
    id: "peaks-1",
    role: "waveform",
    mimeType: "application/json",
    sha256: "d".repeat(64),
  };
  const scoped = {
    ...scope,
    representations: [original, preview, peaks],
    grants: { view: ["view-1"], download: [], waveform: ["peaks-1"] },
  };
  assert.equal(
    contract.resolveAttachment({ scope, manifest: scoped, purpose: "view" }).representation.id,
    "view-1",
  );
  assert.equal(
    contract.resolveAttachment({ scope, manifest: scoped, purpose: "waveform" }).representation.id,
    "peaks-1",
  );
  assert.equal(
    contract.resolveAttachment({ scope, manifest: scoped, purpose: "download" }).status,
    "denied",
  );
  const none = { ...scope, representations: [], grants: { view: [], download: [], waveform: [] } };
  assert.equal(
    contract.resolveAttachment({ scope, manifest: none, purpose: "view" }).status,
    "denied",
  );
});

test("permission does not fall back to unsupported or withheld original", () => {
  const descriptor = { ...original, mimeType: "video/mp4" };
  const playable = { ...preview, id: "playback-1", role: "playback", mimeType: "video/webm" };
  const restricted = {
    ...scope,
    representations: [descriptor, playable],
    grants: { view: ["playback-1"], download: [], waveform: [] },
  };
  assert.equal(
    contract.resolveAttachment({
      scope,
      manifest: restricted,
      purpose: "view",
      supportedMediaTypes: ["video/mp4"],
    }).status,
    "unsupported",
  );
  const badLineage = {
    ...restricted,
    representations: [{ ...playable, derivedFrom: previewSha }],
  };
  assert.equal(
    contract.resolveAttachment({
      scope,
      manifest: badLineage,
      purpose: "view",
      supportedMediaTypes: ["video/webm"],
    }).status,
    "invalid",
  );
  const missingHash = { ...scope, originalSha256: undefined };
  assert.equal(
    contract.resolveAttachment({
      scope: missingHash,
      manifest: restricted,
      purpose: "view",
      supportedMediaTypes: ["video/webm"],
    }).status,
    "invalid",
  );
});

test("original-byte view permission does not imply explicit download UI permission", () => {
  const viewOnly = {
    ...scope,
    representations: [original],
    grants: { view: ["original-1"], download: [], waveform: [] },
  };
  assert.equal(
    contract.resolveAttachment({
      scope,
      manifest: viewOnly,
      purpose: "view",
      supportedImageTypes: ["image/jxl"],
    }).representation.id,
    "original-1",
  );
  assert.equal(
    contract.resolveAttachment({ scope, manifest: viewOnly, purpose: "download" }).status,
    "denied",
  );
  const duplicate = {
    ...viewOnly,
    representations: [original, { ...original, id: "other-original" }],
  };
  assert.equal(
    contract.resolveAttachment({
      scope,
      manifest: duplicate,
      purpose: "view",
      supportedImageTypes: ["image/jxl"],
    }).status,
    "invalid",
  );
});
