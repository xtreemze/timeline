/** A view fragment is a bookmark, never a project, credential or access grant.
 * Bind it to the local record inventory. The inventory is not a secret or an
 * authentication mechanism. A reader must already have the matching file.
 */
export interface ReaderView {
  stories: string[];
  cursor: number;
  focus: string | null;
  moment: string | null;
  periods: boolean;
  guide: null | { edition: "walkthrough" | "chronology"; index: number | null; expanded: boolean };
  window: { start: number; end: number };
  camera?: { longitude: number; latitude: number; zoom: number };
}
export const viewPrefix = "#/view/1/";
const encoder = new TextEncoder();
const maxLength = 8192;

export async function viewKey(inventory: unknown): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(JSON.stringify(["lum-view-v1", inventory])),
  );
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function viewFragment(key: CryptoKey, view: ReaderView): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoder.encode(JSON.stringify(view)),
  );
  if (bytes.byteLength > 6000) throw new Error("Too many selections for a view link");
  const encoded = btoa(String.fromCharCode(...iv, ...new Uint8Array(bytes)));
  return viewPrefix + encoded.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export async function readView(key: CryptoKey, hash: string): Promise<ReaderView | null> {
  if (!hash.startsWith(viewPrefix) || hash.length > maxLength) return null;
  const token = hash.slice(viewPrefix.length);
  if (!/^[A-Za-z0-9_-]+$/.test(token)) return null;
  const bytes = Uint8Array.from(atob(token.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
    c.charCodeAt(0),
  );
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes.slice(0, 12) },
    key,
    bytes.slice(12),
  );
  const v: ReaderView = JSON.parse(new TextDecoder().decode(plain));
  const id = (s: unknown) =>
    s === null || (typeof s === "string" && s.length > 0 && s.length <= 512);
  const position = (n: number) => Number.isSafeInteger(n) && n >= 0;
  const c = v?.camera,
    g = v?.guide,
    w = v?.window;
  if (
    !w ||
    ![w.start, w.end].every((n) => Number.isFinite(n) && Math.abs(n) <= 8.64e15) ||
    w.end <= w.start ||
    !Array.isArray(v.stories) ||
    !v.stories.every((s) => s !== null && id(s)) ||
    new Set(v.stories).size !== v.stories.length ||
    !position(v.cursor) ||
    !id(v.focus) ||
    !id(v.moment) ||
    typeof v.periods !== "boolean" ||
    (g !== null &&
      (!g ||
        v.stories.length ||
        !["walkthrough", "chronology"].includes(g.edition) ||
        !(g.index === null || position(g.index)) ||
        typeof g.expanded !== "boolean")) ||
    (c !== undefined &&
      (!c ||
        ![c.longitude, c.latitude, c.zoom].every(Number.isFinite) ||
        Math.abs(c.longitude) > 540 ||
        Math.abs(c.latitude) > 90 ||
        c.zoom < -10 ||
        c.zoom > 32))
  )
    return null;
  return v;
}
