/**
 * Evidence handling for portable `.lum` project files: collecting stored evidence blobs on
 * export and reconciling packaged assets with project evidence records on import.
 */

import { TimelineEvidence } from "./evidence-store.ts";
import {
  assertPortableSourceChecksum,
  type readPortableProjectFile,
} from "./portable-project-file.ts";

const evidenceStore = TimelineEvidence;

export type PortableProjectContents = NonNullable<
  Awaited<ReturnType<typeof readPortableProjectFile>>
>;

export interface PortableEvidenceEntry {
  blob: Blob;
  name: string;
  sourceIds: string[];
}

/** Gathers each distinct stored evidence file once, remembering which sources reference it. */
export async function collectPortableEvidenceEntries(
  evidence: ReadonlyArray<{ id: string; file?: { blobKey?: string; name?: string } | null }>,
  getBlob: (blobKey: string) => Promise<Blob | null | undefined>,
): Promise<Map<string, PortableEvidenceEntry>> {
  const entries = new Map<string, { blob: Blob; name: string; sourceIds: string[] }>();
  for (const { id, file } of evidence) {
    if (!file?.blobKey) continue;
    const existing = entries.get(file.blobKey);
    if (existing) {
      existing.sourceIds.push(id);
      continue;
    }
    const blob = await getBlob(file.blobKey);
    if (!blob) throw new Error(`The evidence file for ${id} is missing from this browser.`);
    entries.set(file.blobKey, { blob, name: file.name || id, sourceIds: [id] });
  }
  return entries;
}

/**
 * Matches packaged assets to the imported project's evidence records, returning the updated
 * records and the blobs to store. Throws when an asset conflicts with or references an
 * unknown source.
 */
export function reconcilePortableEvidence(
  imported: { evidence?: unknown },
  portable: PortableProjectContents,
) {
  const records = new Map(
    evidenceStore.normalizeRecords(imported.evidence).map((record) => [record.id, record]),
  );
  const blobs = new Map<string, Blob>();
  for (const asset of portable.assets) {
    const blobKey = `evidence:sha256:${asset.sha256}`;
    blobs.set(blobKey, asset.blob);
    const file = {
      blobKey,
      name: asset.name,
      size: asset.blob.size,
      mimeType: asset.blob.type,
      sha256: asset.sha256,
    };
    if (!asset.sourceIds.length) {
      const id = `portable-${asset.sha256}`;
      if (records.has(id))
        throw new Error("A portable evidence file conflicts with a project source ID.");
      const type = file.mimeType.startsWith("image/")
        ? "image"
        : file.mimeType === "application/pdf"
          ? "pdf"
          : "document";
      const record = evidenceStore.normalizeRecord({
        id,
        title: asset.name || asset.sha256,
        type,
        file,
      });
      if (record) records.set(id, record);
    }
    for (const id of asset.sourceIds) {
      const record = records.get(id);
      if (!record)
        throw new Error(`The portable project references an unknown evidence source (${id}).`);
      assertPortableSourceChecksum(record, asset.sha256);
      records.set(id, { ...record, file });
    }
  }
  return { records, blobs };
}
