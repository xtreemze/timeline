/**
 * Timeline evidence storage and normalization
 * Evidence records, custody chain tracking, blob storage via IndexedDB
 */

const DB_NAME = "timeline-evidence";
const DB_VERSION = 1;
const STORE = "blobs";

const TYPES = Object.freeze([
  "article",
  "pdf",
  "image",
  "audio",
  "video",
  "note",
  "document",
] as const);
const RECORD_CLASSES = Object.freeze(["source", "acquired-copy", "derived-artifact"] as const);
const DIGEST_ALGORITHMS = Object.freeze(["sha-256", "sha-384", "sha-512"] as const);
const CUSTODY_ACTION_TYPES = Object.freeze([
  "identified",
  "collected",
  "acquired",
  "received",
  "transferred",
  "stored",
  "examined",
  "returned",
  "released",
  "disposed",
  "other",
] as const);

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function normalizeSha256(value: unknown): string {
  const digest = text(value, 128).toLowerCase();
  return /^[0-9a-f]{64}$/.test(digest) ? digest : "";
}

function textList(value: unknown, max: number = 120, limit: number = 64): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of Array.isArray(value) ? value : []) {
    const normalized = text(raw, max);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
    if (result.length >= limit) break;
  }
  return result;
}

export function safeUrl(value: unknown): string {
  const source = text(value, 2000);
  if (!source) return "";
  try {
    const url = new URL(source, globalThis.document?.baseURI || "https://example.invalid/");
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

interface Digest {
  algorithm: string;
  value: string;
  encoding?: string;
}

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizeDigest(raw: unknown): Digest | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = objectRecord(raw);
  if (!obj) return null;
  const algorithm = text(obj.algorithm, 40).toLowerCase();
  const value = text(obj.value ?? obj.digest, 2048);
  if (!algorithm || !value) return null;
  const digest: Digest = { algorithm, value };
  const encoding = text(obj.encoding, 24).toLowerCase();
  if (encoding) digest.encoding = encoding;
  return digest;
}

export function normalizeDigests(value: unknown): Digest[] {
  const seen = new Set<string>();
  const digests: Digest[] = [];
  for (const raw of Array.isArray(value) ? value : []) {
    const digest = normalizeDigest(raw);
    if (!digest) continue;
    const key = `${digest.algorithm}${digest.encoding || ""}${digest.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    digests.push(digest);
    if (digests.length >= 16) break;
  }
  return digests;
}

interface Forensic {
  recordClass: string;
  sourceFilename: string;
  sourceLocator: string;
  exhibitNumber: string;
  rootExhibitNumber: string;
  acquiredAt: string;
  acquiredByEntityId: string;
  acquisitionMethod: string;
  acquisitionPlaceEntityId: string;
  sourceItemId: string;
  tool?: { name: string; version: string };
  digests: Digest[];
  derivedFromIds: string[];
}

export function normalizeForensic(raw: unknown): Forensic | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = objectRecord(raw);
  if (!obj) return null;

  const recordClass = RECORD_CLASSES.find((candidate) => candidate === obj.recordClass) ?? "";
  const sourceFilename = text(obj.sourceFilename, 260);
  const sourceLocator = text(obj.sourceLocator, 2000);
  const exhibitNumber = text(obj.exhibitNumber, 160);
  const rootExhibitNumber = text(obj.rootExhibitNumber, 160);
  const acquiredAt = text(obj.acquiredAt, 80);
  const acquiredByEntityId = text(obj.acquiredByEntityId, 120);
  const acquisitionMethod = text(obj.acquisitionMethod, 500);
  const acquisitionPlaceEntityId = text(obj.acquisitionPlaceEntityId, 120);
  const sourceItemId = text(obj.sourceItemId, 120);
  const digests = normalizeDigests(obj.digests);
  const derivedFromIds = textList(obj.derivedFromIds, 120, 64);

  const toolObj = objectRecord(obj.tool);
  const toolName = text(toolObj?.name, 160);
  const toolVersion = text(toolObj?.version, 120);
  const tool = toolName || toolVersion ? { name: toolName, version: toolVersion } : undefined;

  if (
    !recordClass &&
    !sourceFilename &&
    !sourceLocator &&
    !exhibitNumber &&
    !rootExhibitNumber &&
    !acquiredAt &&
    !acquiredByEntityId &&
    !acquisitionMethod &&
    !acquisitionPlaceEntityId &&
    !sourceItemId &&
    !digests.length &&
    !derivedFromIds.length &&
    !tool
  ) {
    return null;
  }

  return {
    recordClass,
    sourceFilename,
    sourceLocator,
    exhibitNumber,
    rootExhibitNumber,
    acquiredAt,
    acquiredByEntityId,
    acquisitionMethod,
    acquisitionPlaceEntityId,
    sourceItemId,
    tool,
    digests,
    derivedFromIds,
  };
}

interface EvidenceExtractionLocator {
  kind: "page" | "image";
  page?: number;
  index?: number;
}

interface EvidenceExtractionSegment {
  id: string;
  locator: EvidenceExtractionLocator;
  method: string;
  text: string;
  confidence: number | null;
}

interface EvidenceExtraction {
  schemaVersion: string;
  status: string;
  mimeType: string;
  generatedAt: string;
  tool: { name: string; version: string };
  segments: EvidenceExtractionSegment[];
  unresolved: Array<{ locator: EvidenceExtractionLocator; reason: string }>;
}

function normalizeExtractionLocator(value: unknown): EvidenceExtractionLocator | null {
  const locator = objectRecord(value);
  if (!locator) return null;
  if (locator.kind === "page") {
    return { kind: "page", page: Math.max(1, Number(locator.page) || 1) };
  }
  if (locator.kind === "image") {
    return { kind: "image", index: Math.max(1, Number(locator.index) || 1) };
  }
  return null;
}

export function normalizeExtraction(raw: unknown): EvidenceExtraction | null {
  const source = objectRecord(raw);
  if (!source) return null;

  const segments = (Array.isArray(source.segments) ? source.segments : [])
    .map((value, index): EvidenceExtractionSegment | null => {
      const segment = objectRecord(value);
      if (!segment) return null;
      const content = text(segment.text, 20_000);
      const locator = normalizeExtractionLocator(segment.locator);
      if (!content || !locator) return null;
      const rawConfidence = segment.confidence;
      const normalizedConfidence =
        rawConfidence === null || rawConfidence === undefined
          ? null
          : Number.isFinite(Number(rawConfidence))
            ? Math.max(0, Math.min(1, Number(rawConfidence)))
            : null;
      return {
        id: text(segment.id, 120) || `segment-${index + 1}`,
        locator,
        method: text(segment.method, 80) || "pdf-text",
        text: content,
        confidence: normalizedConfidence,
      };
    })
    .filter((segment): segment is EvidenceExtractionSegment => Boolean(segment))
    .slice(0, 120);

  const unresolved = (Array.isArray(source.unresolved) ? source.unresolved : [])
    .map((value): { locator: EvidenceExtractionLocator; reason: string } | null => {
      const entry = objectRecord(value);
      if (!entry) return null;
      const locator = normalizeExtractionLocator(entry.locator);
      const reason = text(entry.reason, 500);
      return locator && reason ? { locator, reason } : null;
    })
    .filter((entry): entry is { locator: EvidenceExtractionLocator; reason: string } =>
      Boolean(entry),
    )
    .slice(0, 120);

  if (!segments.length && !unresolved.length) return null;
  const tool = objectRecord(source.tool);
  return {
    schemaVersion: text(source.schemaVersion, 80) || "timeline-evidence-extraction-v1",
    status: text(source.status, 40) || (unresolved.length ? "partial" : "complete"),
    mimeType: text(source.mimeType, 120),
    generatedAt: text(source.generatedAt, 80),
    tool: {
      name: text(tool?.name, 120) || "Timeline Evidence Extraction",
      version: text(tool?.version, 80) || "1",
    },
    segments,
    unresolved,
  };
}

interface EvidenceFile {
  blobKey: string;
  name: string;
  mimeType: string;
  size: number;
  sha256?: string;
}

interface EvidenceRecord {
  id: string;
  type: string;
  title: string;
  sourceName: string;
  url: string;
  note: string;
  publishedAt: string;
  file: EvidenceFile | null;
  forensic?: Forensic;
  extraction?: EvidenceExtraction;
}

export function normalizeRecord(raw: unknown, index: number = 0): EvidenceRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = objectRecord(raw);
  if (!obj) return null;
  const type = TYPES.find((candidate) => candidate === obj.type) ?? "note";
  const id = text(obj.id, 120) || `evidence-${index + 1}`;
  const title = text(obj.title, 180);
  if (!title) return null;
  const record: EvidenceRecord = {
    id,
    type,
    title,
    sourceName: text(obj.sourceName, 160),
    url: safeUrl(obj.url),
    note: text(obj.note, 5000),
    publishedAt: text(obj.publishedAt, 40),
    file: null,
  };
  const fileObj = objectRecord(obj.file);
  if (fileObj) {
    record.file = {
      blobKey: text(fileObj.blobKey, 160) || id,
      name: text(fileObj.name, 260),
      mimeType:
        text(fileObj.mimeType, 120) ||
        (type === "image"
          ? "image/*"
          : type === "audio"
            ? "audio/*"
            : type === "video"
              ? "video/*"
              : "application/pdf"),
      size: Number.isFinite(Number(fileObj.size)) ? Math.max(0, Number(fileObj.size)) : 0,
      ...(normalizeSha256(fileObj.sha256) ? { sha256: normalizeSha256(fileObj.sha256) } : {}),
    };
  }
  const forensic = normalizeForensic(obj.forensic);
  if (forensic) record.forensic = forensic;
  const extraction = normalizeExtraction(obj.extraction);
  if (extraction) record.extraction = extraction;
  return record;
}

export function normalizeRecords(value: unknown): EvidenceRecord[] {
  const source = Array.isArray(value) ? value : [];
  const seen = new Set<string>();
  const records: EvidenceRecord[] = [];
  source.forEach((raw, index) => {
    const record = normalizeRecord(raw, index);
    if (!record || seen.has(record.id)) return;
    seen.add(record.id);
    records.push(record);
  });
  return records;
}

interface CustodyAction {
  id: string;
  actionType: string;
  evidenceIds: string[];
  occurredAt: string;
  fromEntityId: string;
  toEntityId: string;
  placeEntityId: string;
  recorderEntityId: string;
  reason: string;
  note: string;
  sourceEvidenceIds: string[];
}

function normalizeCustodyAction(raw: unknown, index: number = 0): CustodyAction | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = objectRecord(raw);
  if (!obj) return null;
  const evidenceIds = textList(obj.evidenceIds, 120, 64);
  const occurredAt = text(obj.occurredAt, 80);
  if (!evidenceIds.length || !occurredAt) return null;

  const id = text(obj.id, 120) || `custody-${index + 1}`;
  const actionType = text(obj.actionType, 80).toLowerCase() || "other";
  return {
    id,
    actionType,
    evidenceIds,
    occurredAt,
    fromEntityId: text(obj.fromEntityId, 120),
    toEntityId: text(obj.toEntityId, 120),
    placeEntityId: text(obj.placeEntityId, 120),
    recorderEntityId: text(obj.recorderEntityId, 120),
    reason: text(obj.reason, 1000),
    note: text(obj.note, 5000),
    sourceEvidenceIds: textList(obj.sourceEvidenceIds, 120, 32),
  };
}

export function normalizeCustodyActions(value: unknown): CustodyAction[] {
  const seen = new Set<string>();
  const actions: CustodyAction[] = [];
  (Array.isArray(value) ? value : []).forEach((raw, index) => {
    const action = normalizeCustodyAction(raw, index);
    if (!action || seen.has(action.id)) return;
    seen.add(action.id);
    actions.push(action);
  });
  return actions;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error("IndexedDB is unavailable."));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open evidence storage."));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  callback: (store: IDBObjectStore) => T,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const store = transaction.objectStore(STORE);
      let result: T;
      try {
        result = callback(store);
      } catch (error) {
        reject(error);
        return;
      }
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () =>
        reject(transaction.error || new Error("Evidence storage transaction failed."));
      transaction.onabort = () =>
        reject(transaction.error || new Error("Evidence storage transaction aborted."));
    });
  } finally {
    db.close();
  }
}

export async function sha256Blob(blob: Blob): Promise<string> {
  if (!(blob instanceof Blob)) throw new TypeError("Evidence upload must be a Blob.");
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("SHA-256 fingerprinting is unavailable in this browser.");
  const digest = await subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function putBlob(key: string, blob: Blob): Promise<string> {
  if (!(blob instanceof Blob)) throw new TypeError("Evidence upload must be a Blob.");
  await withStore("readwrite", (store) => store.put(blob, key));
  return key;
}

export async function putBlobs(blobs: ReadonlyMap<string, Blob>): Promise<void> {
  await withStore("readwrite", (store) => {
    for (const [key, blob] of blobs) store.put(blob, key);
  });
}

export async function getBlob(key: string): Promise<Blob | null> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error("Could not read evidence file."));
    });
  } finally {
    db.close();
  }
}

export async function deleteBlob(key: string): Promise<void> {
  if (!key) return;
  await withStore("readwrite", (store) => store.delete(key));
}

// Export public API as frozen object for backward compatibility
const TimelineEvidenceObj = {
  TYPES,
  RECORD_CLASSES,
  DIGEST_ALGORITHMS,
  CUSTODY_ACTION_TYPES,
  normalizeDigest,
  normalizeDigests,
  normalizeForensic,
  normalizeExtraction,
  normalizeRecord,
  normalizeRecords,
  normalizeCustodyAction,
  normalizeCustodyActions,
  sha256Blob,
  putBlob,
  putBlobs,
  getBlob,
  deleteBlob,
  safeUrl,
} as const;

export const TimelineEvidence = Object.freeze(TimelineEvidenceObj);
