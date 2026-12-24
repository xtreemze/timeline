/**
 * Opens an evidence source: a stored file in the media explorer or a new tab, its URL, or the
 * timeline item it supports.
 */

import { openMediaExplorer } from "./components/media-explorer.ts";
import type { TimelineState } from "./timeline-state/types.ts";

type EvidenceSourceRecord = TimelineState["evidence"][number];

export function evidenceFileKind(file: { type?: string; name?: string } | null | undefined) {
  if (!file) return null;
  const mime = String(file.type || "").toLowerCase();
  const name = "name" in file ? String(file.name || "").toLowerCase() : "";
  if (mime === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  if (mime.startsWith("image/") || /\.(?:png|jpe?g|webp|gif|avif)$/i.test(name)) return "image";
  if (mime.startsWith("audio/") || /\.(?:mp3|m4a|aac|wav|ogg|oga|flac|opus)$/i.test(name))
    return "audio";
  if (mime.startsWith("video/") || /\.(?:mp4|webm|ogv|mov|m4v)$/i.test(name)) return "video";
  return null;
}

export interface EvidenceSourceDependencies {
  readonly getBlob: (blobKey: string) => Promise<Blob | null | undefined>;
  readonly showStatus: (message: string) => void;
  readonly findLinkedItem: () => { id: string; title?: string } | undefined;
  readonly focusLinkedItem: (item: { id: string; title?: string }) => void;
}

export async function openEvidenceSource(
  record: EvidenceSourceRecord,
  page: number | undefined,
  deps: EvidenceSourceDependencies,
): Promise<void> {
  const { getBlob, showStatus } = deps;
  if (record.file?.blobKey) {
    try {
      const blob = await getBlob(record.file.blobKey);
      if (!blob) {
        showStatus("The local evidence file is not available in this browser.");
        return;
      }
      const kind = evidenceFileKind({
        type: record.file.mimeType || blob.type,
        name: record.file.name,
      });
      if (kind === "pdf" || kind === "image") {
        openMediaExplorer({
          kind,
          blob,
          title: record.title,
          fileName: record.file.name,
          ...(page ? { initialPage: page } : {}),
        });
        return;
      }
      const url = URL.createObjectURL(blob);
      const locator = page && record.file.mimeType === "application/pdf" ? `#page=${page}` : "";
      window.open(url + locator, "_blank", "noopener,noreferrer");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return;
    } catch (error) {
      console.warn("Could not open local evidence:", error);
      showStatus("Could not open the local evidence file.");
      return;
    }
  }
  if (record.url) {
    const kind =
      record.type === "pdf" || record.type === "image"
        ? record.type
        : evidenceFileKind({ name: new URL(record.url).pathname });
    if (kind === "pdf" || kind === "image") {
      const fragmentPage = Number(
        new URLSearchParams(new URL(record.url).hash.slice(1)).get("page"),
      );
      const initialPage = page ?? fragmentPage;
      openMediaExplorer({
        kind,
        src: record.url,
        title: record.title,
        ...(kind === "pdf" && Number.isSafeInteger(initialPage) && initialPage > 0
          ? { initialPage }
          : {}),
      });
      return;
    }
    window.open(record.url, "_blank", "noopener,noreferrer");
    return;
  }
  const linkedItem = deps.findLinkedItem();
  if (linkedItem) {
    deps.focusLinkedItem(linkedItem);
    showStatus(`Focused ${linkedItem.title || linkedItem.id} for source ${record.title}.`);
    return;
  }
  showStatus(`Source ${record.title} has metadata only; no local file or URL is available.`);
}
