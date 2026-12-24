/**
 * Synthetic-only proposed attachment transport contract. Not wired to a live
 * route, authentication session, renderer or browser cache.
 * A validated descriptor is metadata, not proof of bytes or evidence custody.
 */
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SHA = /^[a-f0-9]{64}$/;
const IMAGE = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/avif",
  "image/jxl",
  "image/gif",
]);
const PLAYBACK = new Set([
  "audio/mpeg",
  "audio/mp4",
  "audio/ogg",
  "audio/wav",
  "audio/flac",
  "video/mp4",
  "video/webm",
]);
const MAX_CHUNK_BYTES = 1024 * 1024;
const PURPOSE_ROLES = Object.freeze({
  view: new Set(["original", "preview", "playback"]),
  download: new Set(["original"]),
  waveform: new Set(["waveform"]),
});

function validScope(scope) {
  return (
    !!scope &&
    [scope.projectKey, scope.sourceId, scope.artifactId].every(
      (id) => typeof id === "string" && ID.test(id),
    ) &&
    Number.isSafeInteger(scope.revision) &&
    scope.revision > 0 &&
    SHA.test(scope.digest) &&
    SHA.test(scope.originalSha256)
  );
}

function validRepresentation(representation, scope) {
  if (
    !representation ||
    typeof representation.id !== "string" ||
    !ID.test(representation.id) ||
    !SHA.test(representation.sha256) ||
    !Number.isSafeInteger(representation.bytes) ||
    representation.bytes <= 0 ||
    typeof representation.mimeType !== "string" ||
    !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(representation.mimeType)
  )
    return false;
  if (representation.role === "original") {
    return representation.sha256 === scope.originalSha256 && representation.derivedFrom == null;
  }
  if (
    representation.derivedFrom !== scope.originalSha256 ||
    representation.sha256 === scope.originalSha256
  )
    return false;
  if (representation.role === "preview")
    return IMAGE.has(representation.mimeType) && representation.mimeType !== "image/jxl";
  if (representation.role === "playback") return PLAYBACK.has(representation.mimeType);
  if (representation.role === "waveform") return representation.mimeType === "application/json";
  return false;
}

function validGrants(grants, representations) {
  if (!grants || typeof grants !== "object" || Object.keys(grants).length !== 3) return false;
  const byId = new Map(representations.map((entry) => [entry.id, entry]));
  return Object.entries(PURPOSE_ROLES).every(([purpose, roles]) => {
    if (!Object.hasOwn(grants, purpose)) return false;
    const ids = grants[purpose];
    return (
      Array.isArray(ids) &&
      ids.length <= representations.length &&
      new Set(ids).size === ids.length &&
      ids.every((id) => typeof id === "string" && roles.has(byId.get(id)?.role))
    );
  });
}

function viewable(representation, supportedTypes) {
  // A positive image decode or media canPlayType test is evidence for a
  // capability, not a UA string, file extension or assumption.
  return (
    representation.mimeType === "application/pdf" ||
    ((IMAGE.has(representation.mimeType) || PLAYBACK.has(representation.mimeType)) &&
      supportedTypes.includes(representation.mimeType))
  );
}

export function resolveAttachment({
  scope,
  manifest,
  purpose,
  supportedImageTypes = [],
  supportedMediaTypes = [],
}) {
  if (!validScope(scope) || typeof purpose !== "string" || !Object.hasOwn(PURPOSE_ROLES, purpose))
    return { status: "invalid" };
  if (manifest == null) return { status: "unknown" };
  if (
    !validScope(manifest) ||
    ["projectKey", "sourceId", "artifactId", "revision", "digest", "originalSha256"].some(
      (key) => manifest[key] !== scope[key],
    ) ||
    !Array.isArray(manifest.representations) ||
    manifest.representations.length > 32 ||
    manifest.representations.some((entry) => !validRepresentation(entry, scope)) ||
    new Set(manifest.representations.map((entry) => entry.id)).size !==
      manifest.representations.length ||
    !validGrants(manifest.grants, manifest.representations)
  )
    return { status: "invalid" };
  const originals = manifest.representations.filter((entry) => entry.role === "original");
  if (originals.length > 1) return { status: "invalid" };
  // The trusted gateway supplies only metadata the current session may see.
  // Presence of a descriptor is NOT permission to request its bytes. Grants
  // are per-purpose routing hints; the gateway remains the authorization owner.
  const permittedIds = new Set(manifest.grants[purpose]);
  const permitted = manifest.representations.filter((entry) => permittedIds.has(entry.id));
  if (permitted.length === 0) return { status: "denied" };
  const original = permitted.find((entry) => entry.role === "original");
  const supported = [...supportedImageTypes, ...supportedMediaTypes];
  let selected;
  if (purpose === "download") selected = original;
  if (purpose === "waveform") selected = permitted.find((entry) => entry.role === "waveform");
  if (purpose === "view") {
    selected =
      original && viewable(original, supported)
        ? original
        : permitted.find(
            (entry) =>
              (entry.role === "preview" || entry.role === "playback") &&
              // PNG is the required baseline fallback; other derivatives need a positive capability.
              (entry.mimeType === "image/png" || viewable(entry, supported)),
          );
  }
  if (!selected) return { status: "unsupported" };
  // Project only allowed metadata. Never carry transport URLs, tokens, storage paths, or unknown fields.
  const { id, role, sha256, mimeType, bytes, derivedFrom } = selected;
  return {
    status: "resolved",
    representation: Object.freeze({
      id,
      role,
      sha256,
      mimeType,
      bytes,
      ...(derivedFrom ? { derivedFrom } : {}),
    }),
  };
}

export function planAttachmentRange({ appOrigin, scope, representation, start, end }) {
  const origin = new URL(appOrigin);
  if (
    origin.protocol !== "https:" ||
    appOrigin !== origin.origin ||
    !validScope(scope) ||
    !validRepresentation(representation, scope) ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end < start ||
    end >= representation.bytes ||
    end - start + 1 > MAX_CHUNK_BYTES
  )
    throw new Error("Invalid attachment range plan.");
  return Object.freeze({
    url: `${origin.origin}/v1/projects/${scope.projectKey}/attachments/${scope.artifactId}/${representation.id}?revision=${scope.revision}`,
    headers: Object.freeze({
      Range: `bytes=${start}-${end}`,
      "If-Match": `"sha256-${representation.sha256}"`,
    }),
    cache: "no-store",
    redirect: "error",
    expected: Object.freeze({
      start,
      end,
      size: representation.bytes,
      mimeType: representation.mimeType,
      sha256: representation.sha256,
      revisionDigest: scope.digest,
    }),
  });
}

/** Check metadata and measured chunk length. Does NOT verify a full-file SHA-256. */
export function acceptAttachmentRange({ plan, status, headers, byteLength }) {
  const expected = plan.expected;
  const length = expected.end - expected.start + 1;
  return (
    status === 206 &&
    byteLength === length &&
    headers.get("content-range") === `bytes ${expected.start}-${expected.end}/${expected.size}` &&
    headers.get("content-length") === String(length) &&
    headers.get("content-type") === expected.mimeType &&
    headers.get("etag") === plan.headers["If-Match"] &&
    headers.get("x-lum-revision-digest") === expected.revisionDigest &&
    [null, "identity"].includes(headers.get("content-encoding")) &&
    headers
      .get("cache-control")
      ?.split(",")
      .some((part) => part.trim().toLowerCase() === "no-store") === true
  );
}
