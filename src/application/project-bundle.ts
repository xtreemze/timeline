import { validateProjectInterchange } from "./project-interchange.ts";
import {
  assembleProjectModules,
  formatProjectModule,
  splitProjectIntoModules,
} from "./project-module.ts";

/**
 * Lūm project bundles: a manifest plus the project part(s) and externalized media.
 * Everything here is JSON-level and format-agnostic, so it works for legacy timeline
 * files and canonical project/module files alike.
 */

export const LUM_BUNDLE_MANIFEST_FORMAT = "lum-project-manifest";
export const LUM_BUNDLE_MANIFEST_VERSION = 1;
export const LUM_BUNDLE_MANIFEST_FILE_EXTENSION = ".lum-manifest.json";
export const LUM_MEDIA_REFERENCE_PREFIX = "lum-media:";

export type BundlePartRole = "project" | "module" | "media";
const ROLES: ReadonlySet<string> = new Set<BundlePartRole>(["project", "module", "media"]);
const EXTENSION_BY_MIME: Readonly<Record<string, string>> = Object.freeze({
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/svg+xml": "svg",
});
const MIME_BY_EXTENSION = new Map(Object.entries(EXTENSION_BY_MIME).map(([m, e]) => [e, m]));
const DATA_URL = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i;

export interface ExternalMedia {
  readonly path: string;
  readonly mime: string;
  readonly bytes: Uint8Array;
}

export interface BundlePart {
  readonly role: BundlePartRole;
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly collection?: string;
}

export interface BundleManifest {
  readonly format: typeof LUM_BUNDLE_MANIFEST_FORMAT;
  readonly manifestVersion: typeof LUM_BUNDLE_MANIFEST_VERSION;
  readonly title: string;
  readonly parts: readonly BundlePart[];
}

export interface BundleDiagnostic {
  readonly path: string;
  readonly message: string;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function decodeBase64(text: string): Uint8Array {
  const binary = atob(text.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

function mapStrings(value: unknown, visit: (text: string) => string): unknown {
  if (typeof value === "string") return visit(value);
  if (Array.isArray(value)) return value.map((entry) => mapStrings(entry, visit));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
        key,
        mapStrings(entry, visit),
      ]),
    );
  }
  return value;
}

function collectStrings(value: unknown, into: Set<string>): void {
  if (typeof value === "string") {
    if (DATA_URL.test(value)) into.add(value);
  } else if (Array.isArray(value)) {
    for (const entry of value) collectStrings(entry, into);
  } else if (value && typeof value === "object") {
    for (const entry of Object.values(value as Record<string, unknown>)) {
      collectStrings(entry, into);
    }
  }
}

/** Replaces every embedded image data URL with a `lum-media:` reference to a hashed file. */
export async function externalizeMedia(
  document: unknown,
): Promise<{ readonly document: unknown; readonly media: readonly ExternalMedia[] }> {
  const urls = new Set<string>();
  collectStrings(document, urls);
  const references = new Map<string, string>();
  const media: ExternalMedia[] = [];
  for (const url of urls) {
    const match = DATA_URL.exec(url);
    if (!match) continue;
    const mime = (match[1] as string).toLowerCase();
    const extension = EXTENSION_BY_MIME[mime];
    if (!extension) continue;
    const bytes = decodeBase64(match[2] as string);
    const path = `media/${await sha256Hex(bytes)}.${extension}`;
    references.set(url, `${LUM_MEDIA_REFERENCE_PREFIX}${path}`);
    if (!media.some((file) => file.path === path)) media.push({ path, mime, bytes });
  }
  return {
    document: mapStrings(document, (text) => references.get(text) ?? text),
    media: Object.freeze(media),
  };
}

/** Inverse of `externalizeMedia`; throws naming any media file that cannot be found. */
export function inlineMedia(
  document: unknown,
  resolve: (path: string) => Uint8Array | undefined,
): unknown {
  return mapStrings(document, (text) => {
    if (!text.startsWith(LUM_MEDIA_REFERENCE_PREFIX)) return text;
    const path = text.slice(LUM_MEDIA_REFERENCE_PREFIX.length);
    const bytes = resolve(path);
    if (!bytes) throw new Error(`Bundle is missing media file ${path}.`);
    const mime = MIME_BY_EXTENSION.get(path.slice(path.lastIndexOf(".") + 1)) ?? "image/png";
    return `data:${mime};base64,${encodeBase64(bytes)}`;
  });
}

export async function buildBundleManifest(options: {
  readonly title: string;
  readonly parts: readonly {
    readonly role: BundlePartRole;
    readonly path: string;
    readonly bytes: Uint8Array;
    readonly collection?: string;
  }[];
}): Promise<BundleManifest> {
  const parts: BundlePart[] = [];
  for (const part of options.parts) {
    parts.push({
      role: part.role,
      path: part.path,
      ...(part.collection ? { collection: part.collection } : {}),
      bytes: part.bytes.byteLength,
      sha256: await sha256Hex(part.bytes),
    });
  }
  return {
    format: LUM_BUNDLE_MANIFEST_FORMAT,
    manifestVersion: LUM_BUNDLE_MANIFEST_VERSION,
    title: options.title,
    parts,
  };
}

function safePath(path: unknown): path is string {
  return (
    typeof path === "string" &&
    path.length > 0 &&
    !path.startsWith("/") &&
    !path.includes("\\") &&
    !path.split("/").some((segment) => segment === ".." || segment === "." || segment === "")
  );
}

export function validateBundleManifest(
  value: unknown,
): { readonly valid: boolean; readonly diagnostics: readonly BundleDiagnostic[] } {
  const diagnostics: BundleDiagnostic[] = [];
  const manifest = value as Partial<BundleManifest> | null;
  if (
    !manifest ||
    manifest.format !== LUM_BUNDLE_MANIFEST_FORMAT ||
    manifest.manifestVersion !== LUM_BUNDLE_MANIFEST_VERSION ||
    !Array.isArray(manifest.parts)
  ) {
    return { valid: false, diagnostics: [{ path: "/", message: "Not a Lūm bundle manifest." }] };
  }
  manifest.parts.forEach((part, index) => {
    const at = `/parts/${index}`;
    if (!ROLES.has(part?.role)) diagnostics.push({ path: `${at}/role`, message: "Unknown role." });
    if (!safePath(part?.path)) {
      diagnostics.push({ path: `${at}/path`, message: "Path must be relative and stay inside the bundle." });
    }
    if (typeof part?.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(part.sha256)) {
      diagnostics.push({ path: `${at}/sha256`, message: "Checksum must be 64 hex characters." });
    }
  });
  return { valid: diagnostics.length === 0, diagnostics };
}

/** Returns one message per part that is missing or whose bytes no longer match the manifest. */
export async function verifyBundleParts(
  manifest: BundleManifest,
  resolve: (path: string) => Uint8Array | undefined,
): Promise<readonly string[]> {
  const problems: string[] = [];
  for (const part of manifest.parts) {
    const bytes = resolve(part.path);
    if (!bytes) {
      problems.push(`${part.path} is listed in the manifest but missing.`);
    } else if ((await sha256Hex(bytes)) !== part.sha256) {
      problems.push(`${part.path} does not match its checksum; it was changed after bundling.`);
    }
  }
  return problems;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface ProjectBundle {
  readonly manifestName: string;
  readonly files: Map<string, Uint8Array>;
}

/** Splits one project document into manifest, reviewable parts and hashed media files. */
export async function bundleProject(serialized: string, name: string): Promise<ProjectBundle> {
  const manifestName = `${name}${LUM_BUNDLE_MANIFEST_FILE_EXTENSION}`;
  const parts: { role: BundlePartRole; path: string; bytes: Uint8Array; collection?: string }[] =
    [];
  const media = new Map<string, Uint8Array>();
  const keep = async (document: unknown): Promise<string> => {
    const extracted = await externalizeMedia(document);
    for (const file of extracted.media) media.set(file.path, file.bytes);
    return JSON.stringify(extracted.document);
  };

  const canonical = validateProjectInterchange(serialized).valid;
  if (canonical) {
    for (const module of splitProjectIntoModules(serialized)) {
      const text = formatProjectModule(await keep(JSON.parse(module.serialized)));
      parts.push({
        role: "module",
        path: module.fileName,
        collection: module.collection,
        bytes: encoder.encode(text),
      });
    }
  } else {
    parts.push({
      role: "project",
      path: "project.lum.json",
      bytes: encoder.encode(await keep(JSON.parse(serialized))),
    });
  }
  const title = String((JSON.parse(serialized) as { title?: unknown }).title ?? name);
  const manifest = await buildBundleManifest({
    title,
    parts: [
      ...parts,
      ...[...media].map(([path, bytes]) => ({ role: "media" as const, path, bytes })),
    ],
  });
  const files = new Map<string, Uint8Array>([
    [manifestName, encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`)],
    ...parts.map((part) => [part.path, part.bytes] as const),
    ...media,
  ]);
  return { manifestName, files };
}

/** Verifies checksums, restores embedded media and returns the original single-document project. */
export async function unbundleProject(
  files: ReadonlyMap<string, Uint8Array>,
  manifestName: string,
): Promise<string> {
  const manifestBytes = files.get(manifestName);
  if (!manifestBytes) throw new Error(`Bundle manifest ${manifestName} was not provided.`);
  const manifest = JSON.parse(decoder.decode(manifestBytes)) as BundleManifest;
  const validation = validateBundleManifest(manifest);
  if (!validation.valid) {
    throw new Error(validation.diagnostics.map((item) => `${item.path}: ${item.message}`).join(" "));
  }
  const resolve = (path: string) => files.get(path);
  const problems = await verifyBundleParts(manifest, resolve);
  if (problems.length > 0) throw new Error(problems.join(" "));

  const restore = (part: BundlePart): string =>
    JSON.stringify(inlineMedia(JSON.parse(decoder.decode(resolve(part.path))), resolve));
  const modules = manifest.parts.filter((part) => part.role === "module");
  if (modules.length > 0) {
    return assembleProjectModules(modules.map(restore), { savedAt: new Date().toISOString() })
      .serialized;
  }
  const project = manifest.parts.find((part) => part.role === "project");
  if (!project) throw new Error("Bundle has no project or module part.");
  return restore(project);
}
