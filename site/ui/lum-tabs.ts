import { tabs } from "@ui-sdk/core/tabs";
import { createParts, wrappedButton } from "@ui-sdk/web";

/**
 * Lūm's tabs: the UI SDK supplies roles, arrow keys, Home and End, the single tab stop and the
 * panel links; the host supplies classes. `lum-tab` wraps a native button.
 */
createParts(tabs, {
  root: { tag: "lum-tabs", display: "contents", api: ["select", "focus"] },
  list: { tag: "lum-tabs-list", display: "block" },
  tab: { tag: "lum-tab", target: wrappedButton, display: "contents" },
  panel: { tag: "lum-tabs-panel", display: "block" },
});

export interface LumTabsElement extends HTMLElement {
  readonly api: { select(value: string): boolean; focus(): void };
}

declare global {
  interface HTMLElementTagNameMap {
    "lum-tabs": LumTabsElement;
  }
}

/** Calls `listener` when a person or the page selects another tab. */
export function onTabSelect(root: HTMLElement, listener: (value: string) => void): void {
  root.addEventListener("valuechange", (event) => {
    if (event.target !== root || !(event instanceof CustomEvent)) return;
    const { value } = event.detail as { value: string | null };
    if (value) listener(value);
  });
}
