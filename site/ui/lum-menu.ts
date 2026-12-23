import { menu } from "@ui-sdk/core/menu";
import { createParts, wrappedButton, wrappedChild } from "@ui-sdk/web";

/**
 * Lūm's menus: the UI SDK supplies placement, roles, focus, arrow keys, typeahead and dismissal;
 * the host supplies classes. `lum-menu-item` wraps a native button or link, so click listeners and
 * `hidden` stay on that element.
 */
createParts(menu, {
  root: { tag: "lum-menu", display: "contents", api: ["close", "isOpen"] },
  trigger: { tag: "lum-menu-trigger", target: wrappedButton, display: "contents" },
  content: "lum-menu-content",
  item: {
    tag: "lum-menu-item",
    target: wrappedChild("button, a"),
    display: "contents",
    defaults: { closeOnSelect: true },
  },
  group: { tag: "lum-menu-group", display: "block" },
});

export interface LumMenuElement extends HTMLElement {
  readonly api: { close(): boolean; isOpen(): boolean };
}

/** Calls `listener` whenever the menu starts to open or close. */
export function onMenuOpenChange(root: HTMLElement, listener: (open: boolean) => void): void {
  root.addEventListener("openchange", (event) => {
    if (event.target !== root || !(event instanceof CustomEvent)) return;
    listener(Boolean((event.detail as { value: boolean }).value));
  });
}
