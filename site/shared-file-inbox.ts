/**
 * Files an Android share sheet hands to the installed app arrive as a POST that the
 * service worker parks in a cache. The app drains that cache once on start-up.
 */
const INBOX_CACHE = "lum-shared-inbox";

export interface SharedInboxCaches {
  open(name: string): Promise<{
    keys(): Promise<readonly { url: string }[]>;
    match(request: unknown): Promise<Response | undefined>;
    delete(request: unknown): Promise<boolean>;
  }>;
}

export async function drainSharedProjectFiles(
  storage: SharedInboxCaches = caches as unknown as SharedInboxCaches,
): Promise<File[]> {
  const inbox = await storage.open(INBOX_CACHE);
  const files: File[] = [];
  for (const request of await inbox.keys()) {
    const response = await inbox.match(request);
    await inbox.delete(request);
    if (!response) continue;
    const name = decodeURIComponent(response.headers.get("x-lum-filename") ?? "shared.lum.json");
    files.push(new File([await response.arrayBuffer()], name, { type: "application/json" }));
  }
  return files;
}
