/**
 * Mirrors "this panel is shown" onto a `data-shown` attribute.
 *
 * The stylesheet asks `:has(#panel[data-shown])` instead of `:has(#panel:not([hidden]))`.
 * `:not([hidden])` can match any element, so any DOM or `hidden` change anywhere under the
 * anchor (the timeline toggles hundreds per drag) re-evaluates the anchor's whole subtree, up to
 * `html` and `body`. A named attribute only invalidates when that attribute changes. No canonical
 * state lives here: `data-shown` is derived from `hidden` and is never read by script.
 */

export const SHOWN_ATTRIBUTE = "data-shown";

export interface ShownTarget {
  readonly id: string;
  /** Attributes that make the panel count as not shown even when it is not hidden. */
  readonly blockedBy?: readonly string[];
}

/** Every panel the stylesheet tests with `[data-shown]` inside `:has()`. */
export const SHOWN_TARGETS: readonly ShownTarget[] = Object.freeze([
  { id: "timeline-playback-progress" },
  { id: "story-strip" },
  { id: "story-focus", blockedBy: ["data-structure"] },
  { id: "occurrence-reader" },
  { id: "guide-panel" },
  { id: "story-chart" },
  { id: "story-chart-hub" },
]);

interface AttributeHost {
  hasAttribute(name: string): boolean;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

export function syncShownState(element: AttributeHost, blockedBy: readonly string[] = []): void {
  const shown =
    !element.hasAttribute("hidden") && !blockedBy.some((name) => element.hasAttribute(name));
  if (shown === element.hasAttribute(SHOWN_ATTRIBUTE)) return;
  if (shown) element.setAttribute(SHOWN_ATTRIBUTE, "");
  else element.removeAttribute(SHOWN_ATTRIBUTE);
}

type ObserveAttributes = (
  element: never,
  callback: () => void,
  options: { attributeFilter: string[] },
) => () => void;

const observeWithMutationObserver: ObserveAttributes = (element, callback, options) => {
  const observer = new MutationObserver(callback);
  observer.observe(element as Node, { attributes: true, attributeFilter: options.attributeFilter });
  return () => observer.disconnect();
};

/**
 * `el.hidden = x` is the common way these panels are toggled. Syncing in the setter keeps
 * `data-shown` correct in the same task, so code that reads layout right after showing a panel
 * sees the same style it would with `:not([hidden])`. Attribute writes are caught by the observer
 * before the next frame.
 */
function syncOnHiddenProperty(element: HTMLElement, sync: () => void): () => void {
  const descriptor =
    Object.getOwnPropertyDescriptor(element, "hidden") ??
    Object.getOwnPropertyDescriptor(HTMLElement.prototype, "hidden");
  if (!descriptor?.set || !descriptor.get) return () => {};
  const previous = Object.getOwnPropertyDescriptor(element, "hidden");
  const { get, set } = descriptor;
  Object.defineProperty(element, "hidden", {
    configurable: true,
    get: () => get.call(element),
    set: (value) => {
      set.call(element, value);
      sync();
    },
  });
  return () => {
    if (previous) Object.defineProperty(element, "hidden", previous);
    else Reflect.deleteProperty(element, "hidden");
  };
}

export function mirrorShownState(
  doc: { getElementById(id: string): unknown },
  targets: readonly ShownTarget[] = SHOWN_TARGETS,
  observe: ObserveAttributes = observeWithMutationObserver,
): () => void {
  const stops: Array<() => void> = [];
  for (const target of targets) {
    const element = doc.getElementById(target.id) as (AttributeHost & HTMLElement) | null;
    if (!element) continue;
    const blockedBy = target.blockedBy ?? [];
    const sync = () => syncShownState(element, blockedBy);
    sync();
    stops.push(observe(element as never, sync, { attributeFilter: ["hidden", ...blockedBy] }));
    if (typeof HTMLElement !== "undefined" && element instanceof HTMLElement) {
      stops.push(syncOnHiddenProperty(element, sync));
    }
  }
  return () => {
    for (const stop of stops) stop();
  };
}

/**
 * Root-level flags for rules that style `:root` or `body` from what the page contains. A
 * `:root:has(...)` or `body:has(...)` selector is re-evaluated whenever anything under it changes,
 * so these rules read a plain attribute on `<html>` instead, written only when the answer changes.
 */
export interface RootFlag {
  readonly name: string;
  /** Element ids whose attributes feed the flag. */
  readonly watch: readonly string[];
  readonly attributes: readonly string[];
  readonly test: (doc: { getElementById(id: string): unknown }) => boolean;
}

const isShown = (el: unknown): boolean =>
  Boolean(el) && !(el as AttributeHost).hasAttribute("hidden");

export const ROOT_FLAGS: readonly RootFlag[] = Object.freeze([
  {
    name: "data-has-shell",
    watch: [],
    attributes: [],
    test: (doc) => Boolean(doc.getElementById("app-shell")),
  },
  {
    name: "data-strip-shown",
    watch: ["story-strip"],
    attributes: ["hidden"],
    test: (doc) =>
      Boolean(doc.getElementById("app-shell")) && isShown(doc.getElementById("story-strip")),
  },
  {
    name: "data-playback-shown",
    watch: ["timeline-playback-progress"],
    attributes: ["hidden"],
    test: (doc) => isShown(doc.getElementById("timeline-playback-progress")),
  },
  {
    name: "data-title-over-story",
    watch: ["app-shell", "story-focus"],
    attributes: ["hidden", "data-structure", "data-reading"],
    test: (doc) => {
      const shell = doc.getElementById("app-shell") as AttributeHost | null;
      const focus = doc.getElementById("story-focus") as AttributeHost | null;
      return (
        Boolean(shell && focus) &&
        (shell as AttributeHost & { getAttribute(n: string): string | null }).getAttribute(
          "data-reading",
        ) === "false" &&
        isShown(focus) &&
        !(focus as AttributeHost).hasAttribute("data-structure")
      );
    },
  },
]);

export function mirrorRootFlags(
  doc: { getElementById(id: string): unknown; documentElement: AttributeHost },
  flags: readonly RootFlag[] = ROOT_FLAGS,
  observe: ObserveAttributes = observeWithMutationObserver,
): () => void {
  const stops: Array<() => void> = [];
  for (const flag of flags) {
    const sync = () => {
      const on = flag.test(doc);
      if (on === doc.documentElement.hasAttribute(flag.name)) return;
      if (on) doc.documentElement.setAttribute(flag.name, "");
      else doc.documentElement.removeAttribute(flag.name);
    };
    sync();
    for (const id of flag.watch) {
      const element = doc.getElementById(id);
      if (!element) continue;
      stops.push(observe(element as never, sync, { attributeFilter: [...flag.attributes] }));
      if (typeof HTMLElement !== "undefined" && element instanceof HTMLElement) {
        stops.push(syncOnHiddenProperty(element, sync));
      }
    }
  }
  return () => {
    for (const stop of stops) stop();
  };
}
