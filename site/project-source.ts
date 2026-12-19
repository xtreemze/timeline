import { sha256Blob } from "./evidence-store.ts";

interface ProjectFolder extends FileSystemDirectoryHandle {
  queryPermission?(options: { mode: "read" }): Promise<PermissionState>;
  requestPermission?(options: { mode: "read" }): Promise<PermissionState>;
}

export type ProjectSource =
  { kind: "folder"; folder: ProjectFolder; path: string } | { kind: "url"; url: string };

export interface LinkedProject {
  source: ProjectSource;
  version: string | null;
  workspace: string | null;
}

export interface ProjectSourceUpdate {
  file: File;
  version: string;
}

const MAX_PORTABLE_BYTES = 2 * 1024 ** 3;
const MAX_JSON_BYTES = 5_000_000;

export function projectPath(path: string): string[] {
  const parts = path.trim().split("/");
  if (
    parts.some((part) => !part || part === "." || part === ".." || /[\\:\0]/.test(part)) ||
    !/\.(?:json|lum|luum)$/i.test(parts.at(-1) ?? "")
  ) {
    throw new Error("Enter a project file path relative to the selected folder.");
  }
  return parts;
}

export function projectUrl(input: string, base: string): URL {
  if (!input.trim()) throw new Error("Enter the URL of a project file.");
  const url = new URL(input.trim(), base);
  if (
    url.username ||
    url.password ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && url.origin === new URL(base).origin))
  ) {
    throw new Error("Use an HTTPS project URL or a file served by this local installation.");
  }
  url.hash = "";
  return url;
}

export function startupMayOpen(empty: boolean, opened: string | null, current: string): boolean {
  return empty || (opened !== null && opened === current);
}

export function supportsProjectFolder(): boolean {
  return typeof Reflect.get(globalThis, "showDirectoryPicker") === "function";
}

export async function chooseProjectFolder(): Promise<ProjectFolder> {
  const picker = Reflect.get(globalThis, "showDirectoryPicker");
  if (typeof picker !== "function")
    throw new Error("Folder access is unavailable in this browser.");
  return (await Reflect.apply(picker, globalThis, [{ mode: "read" }])) as ProjectFolder;
}

export async function requestProjectFolderAccess(folder: ProjectFolder): Promise<void> {
  if (
    folder.requestPermission &&
    (await folder.requestPermission({ mode: "read" })) !== "granted"
  ) {
    throw new Error("Allow read access to check the selected folder.");
  }
}

function httpVersion(headers: Headers): string | null {
  const tag = headers.get("ETag");
  if (tag) return `http:etag:${tag}`;
  const modified = headers.get("Last-Modified");
  return modified ? `http:modified:${modified}:${headers.get("Content-Length") ?? ""}` : null;
}

function fileLimit(name: string): number {
  return name.toLowerCase().endsWith(".lum") ? MAX_PORTABLE_BYTES : MAX_JSON_BYTES;
}

export async function inspectProjectSource(
  source: ProjectSource,
  previous: string | null,
  fetcher: typeof fetch = globalThis.fetch,
  signal?: AbortSignal,
): Promise<ProjectSourceUpdate | null> {
  if (source.kind === "folder") {
    if (
      source.folder.queryPermission &&
      (await source.folder.queryPermission({ mode: "read" })) !== "granted"
    ) {
      throw new Error("Allow folder access to check for project updates.");
    }
    const path = projectPath(source.path);
    const name = path.pop();
    if (!name) throw new Error("Select a project file in the folder.");
    let folder: FileSystemDirectoryHandle = source.folder;
    for (const part of path) folder = await folder.getDirectoryHandle(part);
    const file = await (await folder.getFileHandle(name)).getFile();
    if (file.size > fileLimit(name)) throw new Error("The project file exceeds the import limit.");
    const version =
      file.size <= MAX_JSON_BYTES
        ? `folder:${await sha256Blob(file)}`
        : `folder:${file.lastModified}:${file.size}`;
    return version === previous ? null : { file, version };
  }

  const options = {
    cache: "no-cache",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal,
  } as const;
  if (previous?.startsWith("http:")) {
    const head = await fetcher(source.url, { ...options, method: "HEAD" }).catch(() => null);
    if (head?.ok && httpVersion(head.headers) === previous) return null;
  }
  const response = await fetcher(source.url, { ...options, method: "GET" }).catch(
    (error: unknown) => {
      if (signal?.aborted) throw error;
      throw new Error(
        "Could not reach the online file. Check its URL and whether its server allows cross-origin reads.",
      );
    },
  );
  if (response.status === 304 && previous) return null;
  if (!response.ok) throw new Error(`The project server returned HTTP ${response.status}.`);
  const version = httpVersion(response.headers);
  if (version && version === previous) {
    await response.body?.cancel();
    return null;
  }
  const mediaType = response.headers.get("Content-Type") ?? "";
  if (/^text\/html\b/i.test(mediaType)) {
    await response.body?.cancel();
    throw new Error("Use a direct link to the project file. This URL returned an HTML page.");
  }
  const pathname = new URL(response.url || source.url).pathname;
  const name = pathname.split("/").at(-1) || "project.lum.json";
  const portable = /^application\/vnd\.lum\.project\b(?!\+json)/i.test(mediaType);
  const limit = portable ? MAX_PORTABLE_BYTES : fileLimit(name);
  const reader = response.body?.getReader();
  if (!reader) throw new Error("The online project is empty.");
  const chunks: Blob[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new Error("The project file exceeds the import limit.");
      }
      chunks.push(new Blob([new Uint8Array(value)]));
    }
  } finally {
    reader.releaseLock();
  }
  const file = new File(chunks, name, { type: mediaType });
  const identity = version ?? (await contentVersion(file));
  return identity === previous ? null : { file, version: identity };
}

async function contentVersion(file: File): Promise<string> {
  if (file.size <= MAX_JSON_BYTES) return `sha256:${await sha256Blob(file)}`;
  const blockBytes = 4 * 1024 ** 2;
  const digests: string[] = [];
  for (let offset = 0; offset < file.size; offset += blockBytes) {
    digests.push(await sha256Blob(file.slice(offset, offset + blockBytes)));
  }
  return `sha256-blocks:${await sha256Blob(new Blob(digests))}`;
}

function sourceDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("lum-project-link", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("settings");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readLinkedProject(): Promise<LinkedProject | null | undefined> {
  const db = await sourceDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction("settings").objectStore("settings").get("active");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export async function saveLinkedProject(linked: LinkedProject | null): Promise<void> {
  const db = await sourceDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("settings", "readwrite");
      tx.objectStore("settings").put(linked, "active");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
