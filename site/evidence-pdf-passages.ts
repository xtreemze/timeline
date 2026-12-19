import { type normalizeRecord, sha256Blob } from "./evidence-store.ts";

type Evidence = NonNullable<ReturnType<typeof normalizeRecord>>;
type StageInput = {
  scope: { projectKey: string; revision: number; digest: string };
  evidence: Evidence;
  original: Blob | null;
};

const digestPattern = /^[a-f0-9]{64}$/;
const keyPattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const methods = new Set(["pdf-text", "text-detector", "language-model-vision"]);

function pageNumber(locator: { kind: string; page?: number }): number {
  const page = locator.page;
  if (locator.kind !== "page" || page === undefined || !Number.isSafeInteger(page) || page < 1) {
    throw new Error("PDF passage locator is invalid.");
  }
  return page;
}

/** Local, explicitly selected candidate projection. This is not a hosted authorization check. */
export async function stagePdfPassages({ scope, evidence, original }: StageInput) {
  const { projectKey, revision, digest } = scope;
  if (
    !keyPattern.test(projectKey) ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    !digestPattern.test(digest)
  ) {
    throw new Error("PDF passage scope is invalid.");
  }
  const { id: evidenceId, file, extraction } = evidence;
  if (
    evidence.type !== "pdf" ||
    !evidenceId ||
    file?.mimeType !== "application/pdf" ||
    !file.sha256 ||
    !digestPattern.test(file.sha256)
  ) {
    throw new Error("A fingerprinted PDF evidence record is required.");
  }
  if (!original) throw new Error("PDF original unavailable.");
  if (original.size !== file.size || (await sha256Blob(original)) !== file.sha256) {
    throw new Error("PDF original digest mismatch.");
  }
  if (
    !extraction ||
    extraction.schemaVersion !== "timeline-evidence-extraction-v1" ||
    extraction.mimeType !== "application/pdf" ||
    !["complete", "partial", "empty"].includes(extraction.status) ||
    extraction.tool.name !== "Timeline Evidence Extraction" ||
    extraction.tool.version !== "2" ||
    !extraction.generatedAt ||
    extraction.segments.length > 120 ||
    extraction.unresolved.length > 120
  ) {
    throw new Error("PDF extraction is unavailable or invalid.");
  }

  const pages = new Set<number>();
  const segmentIds = new Set<string>();
  const takePage = (locator: { kind: string; page?: number }) => {
    const page = pageNumber(locator);
    if (pages.has(page)) throw new Error("PDF extraction contains an ambiguous page.");
    pages.add(page);
    return { kind: "page" as const, page };
  };
  const shared = { projectKey, revision, digest, evidenceId, fileSha256: file.sha256 };
  const passages = extraction.segments.map((segment) => {
    if (
      !segment.id ||
      segmentIds.has(segment.id) ||
      !segment.text.trim() ||
      segment.text.length > 20_000 ||
      !methods.has(segment.method)
    ) {
      throw new Error("PDF extraction contains an invalid segment.");
    }
    segmentIds.add(segment.id);
    return {
      locator: takePage(segment.locator),
      text: segment.text,
      provenance: {
        ...shared,
        segmentId: segment.id,
        method: segment.method,
        tool: { name: extraction.tool.name, version: extraction.tool.version },
        generatedAt: extraction.generatedAt,
      },
    };
  });
  const unresolved = extraction.unresolved.map(({ locator, reason }) => ({
    locator: takePage(locator),
    reason,
  }));
  const status = passages.length ? (unresolved.length ? "partial" : "complete") : "empty";
  if (extraction.status !== status || !pages.size) {
    throw new Error("PDF extraction completeness is inconsistent.");
  }
  passages.sort((a, b) => a.locator.page - b.locator.page);
  unresolved.sort((a, b) => a.locator.page - b.locator.page);
  return { status, passages, unresolved };
}
