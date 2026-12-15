/**
 * Stable links to canonical Lūm resources (docs/RESOURCE-LINKS.md, version 1).
 *
 * A link names a project key, a resource kind and the canonical record id, and nothing
 * else: no file path, DOM id, camera, route or layout state. Three equivalent forms:
 *
 *   lum://project/<project>/<kind>/<id>            logical form, for Markdown and tools
 *   web+lum://project/<project>/<kind>/<id>        the form browsers can register a handler for
 *   <app-url>#/r/<project>/<kind>/<id>             HTTPS form: needs no protocol registration
 *                                                  and no server routing (the hash is never sent)
 */

export const RESOURCE_LINK_VERSION = 1;
export const RESOURCE_KINDS = Object.freeze([
  "project",
  "entity",
  "occurrence",
  "relationship",
  "place",
  "source",
  "story",
] as const);

export type ResourceKind = (typeof RESOURCE_KINDS)[number];

export interface ResourceRef {
  readonly project: string;
  readonly kind: ResourceKind;
  /** Empty for kind `project`. */
  readonly id: string;
}

export type ResourceLinkForm = "logical" | "protocol" | "https";

const KIND_SET: ReadonlySet<string> = new Set(RESOURCE_KINDS);

function encode(segment: string): string {
  return encodeURIComponent(segment);
}

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

/** Canonical path after the scheme or hash: `<project>[/<kind>/<id>]`. */
function path(ref: ResourceRef): string {
  const base = encode(ref.project);
  return ref.kind === "project" ? base : `${base}/${ref.kind}/${encode(ref.id)}`;
}

function validate(ref: ResourceRef): void {
  if (!ref.project) throw new Error("A resource link needs a project key.");
  if (!KIND_SET.has(ref.kind)) throw new Error(`Unknown resource kind "${ref.kind}".`);
  if (ref.kind !== "project" && !ref.id) throw new Error(`A ${ref.kind} link needs an id.`);
}

export function formatResourceLink(
  ref: ResourceRef,
  form: ResourceLinkForm = "logical",
  appUrl = "",
): string {
  validate(ref);
  if (form === "logical") return `lum://project/${path(ref)}`;
  if (form === "protocol") return `web+lum://project/${path(ref)}`;
  const base = appUrl.split("#")[0] ?? "";
  return `${base}#/r/${path(ref)}`;
}

/** Parse all three forms. Returns null when the text is not a resource link. */
export function parseResourceLink(text: string): ResourceRef | null {
  const trimmed = text.trim();
  let rest: string | null = null;
  const scheme = /^(?:web\+lum|lum):\/\/project\/(.+)$/.exec(trimmed);
  if (scheme) rest = scheme[1] ?? null;
  else {
    const hash = trimmed.indexOf("#/r/");
    if (hash >= 0) rest = trimmed.slice(hash + 4);
  }
  if (!rest) return null;
  const parts =
    rest
      .split("?")[0]
      ?.split("/")
      .filter((part) => part.length > 0) ?? [];
  if (parts.length !== 1 && parts.length !== 3) return null;
  const project = decode(parts[0] ?? "");
  if (!project) return null;
  if (parts.length === 1) return { project, kind: "project", id: "" };
  const kind = parts[1] ?? "";
  const id = decode(parts[2] ?? "");
  if (!KIND_SET.has(kind) || kind === "project" || !id) return null;
  return { project, kind: kind as ResourceKind, id };
}

export type ResourceResolution =
  | { readonly status: "found"; readonly ref: ResourceRef; readonly label: string }
  | { readonly status: "project-mismatch"; readonly ref: ResourceRef; readonly openProject: string }
  | { readonly status: "missing-resource"; readonly ref: ResourceRef }
  | { readonly status: "no-project-identity"; readonly ref: ResourceRef };

const COLLECTION: Readonly<Record<Exclude<ResourceKind, "project">, readonly string[]>> = {
  entity: ["entities"],
  occurrence: ["occurrences", "items"],
  relationship: ["relationships"],
  place: ["places"],
  source: ["sources", "evidence"],
  story: ["stories"],
};

/**
 * Decide what a link points at in the open project. Never throws: a stale link is an explicit,
 * recoverable state (`project-mismatch`, `missing-resource`), never a silent redirect.
 */
export function resolveResourceLink(
  ref: ResourceRef,
  openProjectKey: string | null,
  project: object,
): ResourceResolution {
  if (openProjectKey === null) return { status: "no-project-identity", ref };
  if (ref.project !== openProjectKey) {
    return { status: "project-mismatch", ref, openProject: openProjectKey };
  }
  const fields = project as Readonly<Record<string, unknown>>;
  if (ref.kind === "project")
    return { status: "found", ref, label: String(fields["title"] ?? ref.project) };
  for (const key of COLLECTION[ref.kind]) {
    const records = fields[key];
    if (!Array.isArray(records)) continue;
    const record = records.find(
      (entry) => entry && typeof entry === "object" && (entry as { id?: unknown }).id === ref.id,
    ) as { name?: unknown; title?: unknown } | undefined;
    if (record)
      return { status: "found", ref, label: String(record.name ?? record.title ?? ref.id) };
  }
  return { status: "missing-resource", ref };
}

/**
 * The persisted project key, or null when the project has none. A key is never derived from the
 * title: two projects can share a title and a rename must not break links.
 */
export function projectKeyOf(source: object): string | null {
  const project = source as Readonly<Record<string, unknown>>;
  const extensions = project["extensions"] as { lumProject?: { projectKey?: unknown } } | undefined;
  const explicit = extensions?.lumProject?.projectKey ?? project["projectKey"];
  return typeof explicit === "string" && explicit ? explicit : null;
}
