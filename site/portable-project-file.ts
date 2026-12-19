import { normalizeRecords, sha256Blob } from "./evidence-store.ts";

// A portable .lum file holds one bounded JSON header followed by uncompressed Blob parts.
// The reader slices individual parts so it does not allocate a single buffer for all exhibits.
const MAGIC = "LUMPACK1";
const PREFIX_BYTES = MAGIC.length + 4;
const MAX_HEADER_BYTES = 16_000_000;
const MAX_ASSETS = 4096;
const MAX_ASSET_BYTES = 100 * 1024 ** 2;
const MAX_FILE_BYTES = 2 * 1024 ** 3;
export const PORTABLE_PROJECT_MIME = "application/vnd.lum.project";
const decoder = new TextDecoder("utf-8", { fatal: true });
const encoder = new TextEncoder();
const digestPattern = /^[a-f0-9]{64}$/;
const previewMime =
  /^(?:application\/pdf|image\/(?:png|jpeg|webp|gif|avif|tiff)|audio\/(?:mpeg|wav|ogg|mp4|flac|aac|webm)|video\/(?:mp4|webm|ogg|quicktime))$/;

interface PortableAssetInput {
  readonly blob: Blob;
  readonly name: string;
  readonly sourceIds: readonly string[];
}

interface PortableAsset extends PortableAssetInput {
  readonly sha256: string;
}

function assetMime(mime: string): string {
  return previewMime.test(mime) ? mime : "application/octet-stream";
}

// Package checksums protect the bytes in the envelope, not their binding to a
// previously identified source. A valid envelope must not overwrite that identity.
export function assertPortableSourceChecksum(
  record: ReturnType<typeof normalizeRecords>[number],
  sha256: string,
): void {
  const existing = record.file?.sha256;
  const keyDigest = record.file?.blobKey
    .match(/^evidence:sha256:([a-f0-9]{64})$/i)?.[1]
    ?.toLowerCase();
  if ((existing && existing !== sha256) || (keyDigest && keyDigest !== sha256)) {
    throw new Error(`Evidence source checksum mismatch for ${record.id}.`);
  }
}

function validateRecordedSources(project: unknown, assets: readonly PortableAsset[]): void {
  if (!project || typeof project !== "object" || !("evidence" in project)) return;
  const records = new Map(normalizeRecords(project.evidence).map((record) => [record.id, record]));
  for (const asset of assets) {
    for (const id of asset.sourceIds) {
      const record = records.get(id);
      if (record) assertPortableSourceChecksum(record, asset.sha256);
    }
  }
}

export async function createPortableProjectFile(
  project: unknown,
  assets: readonly PortableAssetInput[],
): Promise<Blob> {
  const unique = new Map<string, PortableAsset>();
  const assignedSources = new Map<string, string>();
  for (const asset of assets) {
    if (asset.blob.size > MAX_ASSET_BYTES)
      throw new Error("An evidence file exceeds the 100 MiB package limit.");
    const sha256 = await sha256Blob(asset.blob);
    for (const id of asset.sourceIds) {
      const previous = assignedSources.get(id);
      if (previous && previous !== sha256)
        throw new Error("A portable evidence source is assigned to different bytes.");
      assignedSources.set(id, sha256);
    }
    const first = unique.get(sha256);
    unique.set(
      sha256,
      first
        ? { ...first, sourceIds: [...new Set([...first.sourceIds, ...asset.sourceIds])] }
        : { ...asset, sha256, sourceIds: [...new Set(asset.sourceIds)] },
    );
  }
  const entries = [...unique.values()];
  validateRecordedSources(project, entries);
  const header = encoder.encode(
    JSON.stringify({
      project,
      assets: entries.map(({ blob, name, sha256, sourceIds }) => ({
        name,
        sha256,
        sourceIds,
        bytes: blob.size,
        mimeType: assetMime(blob.type),
      })),
    }),
  );
  if (header.length > MAX_HEADER_BYTES || entries.length > MAX_ASSETS)
    throw new Error("The portable project index is too large.");
  const prefix = new Uint8Array(PREFIX_BYTES);
  prefix.set(encoder.encode(MAGIC));
  new DataView(prefix.buffer).setUint32(MAGIC.length, header.length);
  const file = new Blob([prefix, header, ...entries.map((asset) => asset.blob)], {
    type: PORTABLE_PROJECT_MIME,
  });
  if (file.size > MAX_FILE_BYTES)
    throw new Error("The portable project exceeds the 2 GiB file limit.");
  return file;
}

export async function readPortableProjectFile(
  file: Blob,
): Promise<{ project: Record<string, unknown>; assets: PortableAsset[] } | null> {
  const prefix = new Uint8Array(await file.slice(0, PREFIX_BYTES).arrayBuffer());
  if (String.fromCharCode(...prefix.slice(0, MAGIC.length)) !== MAGIC) return null;
  if (prefix.length !== PREFIX_BYTES || file.size > MAX_FILE_BYTES)
    throw new Error("Invalid portable project length.");
  const headerLength = new DataView(prefix.buffer).getUint32(MAGIC.length);
  let offset = PREFIX_BYTES + headerLength;
  if (headerLength > MAX_HEADER_BYTES || offset > file.size)
    throw new Error("Invalid portable project header length.");
  const header = JSON.parse(decoder.decode(await file.slice(PREFIX_BYTES, offset).arrayBuffer()));
  if (
    !header?.project ||
    typeof header.project !== "object" ||
    Array.isArray(header.project) ||
    !Array.isArray(header.assets) ||
    header.assets.length > MAX_ASSETS
  ) {
    throw new Error("Invalid portable project index.");
  }
  const assets: PortableAsset[] = [];
  const digests = new Set<string>();
  const assignedSources = new Set<string>();
  for (const asset of header.assets) {
    if (
      !asset ||
      typeof asset.name !== "string" ||
      asset.name.length > 260 ||
      typeof asset.sha256 !== "string" ||
      !digestPattern.test(asset.sha256) ||
      digests.has(asset.sha256) ||
      typeof asset.mimeType !== "string" ||
      !Array.isArray(asset.sourceIds) ||
      !Number.isSafeInteger(asset.bytes) ||
      asset.bytes < 0 ||
      asset.bytes > MAX_ASSET_BYTES
    ) {
      throw new Error("Invalid portable evidence entry.");
    }
    for (const id of asset.sourceIds) {
      if (typeof id !== "string" || !id || id.length > 120 || assignedSources.has(id)) {
        throw new Error("Invalid or repeated portable evidence source ID.");
      }
      assignedSources.add(id);
    }
    digests.add(asset.sha256);
    if (offset + asset.bytes > file.size) throw new Error("Invalid portable evidence length.");
    const blob = file.slice(offset, offset + asset.bytes, assetMime(asset.mimeType));
    offset += asset.bytes;
    if ((await sha256Blob(blob)) !== asset.sha256)
      throw new Error(`Evidence checksum mismatch for ${asset.name}.`);
    assets.push({ blob, name: asset.name, sha256: asset.sha256, sourceIds: asset.sourceIds });
  }
  if (offset !== file.size) throw new Error("Invalid portable project payload length.");
  validateRecordedSources(header.project, assets);
  return { project: header.project, assets };
}
