import { announce } from "@ui-sdk/core";
import "@ui-sdk/web/combobox";
import type { UiComboboxElement } from "@ui-sdk/web/combobox";
import { css, html, LitElement, nothing } from "lit";

import { describeSelection } from "./composer-announcements.ts";
import { type ComposerStatus, describeComposerStatus } from "./composer-async.ts";
import { toggleSelection } from "./listbox-navigation.ts";

export interface ComposerOption {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
  readonly color?: string;
  readonly iconLabel?: string;
  readonly disabled?: boolean;
  readonly keywords?: readonly string[];
}

export class ReusableComposerElement extends LitElement {
  static override properties = {
    value: { type: String },
    placeholder: { type: String },
    disabled: { type: Boolean, reflect: true },
    multiple: { type: Boolean, reflect: true },
    selectOnSpace: { type: Boolean, attribute: "select-on-space" },
    wheelSelection: { type: Boolean, attribute: "wheel-selection" },
    filter: { type: String },
    status: { type: String, reflect: true },
    statusMessage: { type: String, attribute: "status-message" },
    suggestions: { attribute: false },
    selected: { attribute: false },
  };

  static override styles = css`
    :host { display:block; min-inline-size:0; color:var(--composer-ink, CanvasText); font:inherit }
    .field {
      display:flex; align-items:center; gap:.3rem; min-block-size:var(--composer-target-size,44px);
      box-sizing:border-box; padding:.25rem .42rem; overflow-x:auto; overscroll-behavior-inline:contain;
      border:1px solid var(--composer-border,color-mix(in srgb,CanvasText 22%,Canvas));
      border-radius:var(--composer-radius,.58rem); background:var(--composer-surface,Canvas);
      scroll-snap-type:inline proximity;
    }
    .field:focus-within { border-color:var(--composer-focus,Highlight); outline:2px solid color-mix(in srgb,var(--composer-focus,Highlight) 35%,transparent); outline-offset:-2px }
    :host([disabled]) .field { opacity:.6; cursor:not-allowed }
    .chip {
      --chip-size:var(--size-chip-m, 2rem); display:inline-flex; flex:0 0 auto; align-items:center; gap:.25rem; min-block-size:var(--chip-size);
      max-inline-size:min(16rem,65%); box-sizing:border-box; padding-inline-start:calc((var(--chip-size) - .62rem) / 2 - 1px); overflow:hidden;
      border:1px solid color-mix(in srgb,var(--chip-accent,CanvasText) 34%,transparent);
      border-radius:999px; background:color-mix(in srgb,var(--chip-accent,CanvasText) 8%,Canvas);
      font-size:.78em; font-weight:650; white-space:nowrap; scroll-snap-align:center;
    }
    .chip-label { overflow:hidden; text-overflow:ellipsis }
    .chip button {
      display:grid; flex:0 0 auto; place-items:center; inline-size:var(--chip-size); min-block-size:calc(var(--chip-size) - 2px); padding:0;
      border:0; background:transparent; color:inherit; cursor:pointer;
    }
    .chip button:focus-visible { outline:2px solid var(--composer-focus,Highlight); outline-offset:-2px; border-radius:999px }
    .chip svg { inline-size:.95em; block-size:.95em; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round }
    .swatch { flex:0 0 auto; inline-size:.62rem; block-size:.62rem; border-radius:50%; background:var(--item-accent,currentColor) }
    input { flex:1 1 8rem; min-inline-size:5rem; min-block-size:34px; padding:0 .28rem; border:0; outline:0; background:transparent; color:inherit; font:inherit }
    .popup {
      box-sizing:border-box; inline-size:min(var(--anchor-width,100%),100dvw - 1rem); max-block-size:min(var(--composer-list-max-height,18rem),var(--available-height,55dvh));
      margin:0; padding:0; overflow-y:auto; overscroll-behavior:contain; color:inherit;
      border:1px solid var(--composer-border,color-mix(in srgb,CanvasText 22%,Canvas));
      border-radius:var(--composer-radius,.58rem); background:var(--composer-surface,Canvas);
      box-shadow:0 .55rem 1.4rem color-mix(in srgb,CanvasText 14%,transparent); scrollbar-gutter:stable;
    }
    .option {
      position:relative; display:grid; grid-template-columns:1.25rem minmax(0,1fr); gap:.5rem; align-items:center;
      box-sizing:border-box; min-block-size:var(--composer-target-size,44px); padding:.48rem .62rem;
      border-block-end:1px solid color-mix(in srgb,CanvasText 10%,transparent);
      text-align:start; cursor:pointer; --item-accent:var(--composer-focus,Highlight);
    }
    .option[data-highlighted] { background:color-mix(in srgb,var(--item-accent) 9%,var(--composer-surface,Canvas)); outline:0 }
    .option[data-selected]::before { content:""; position:absolute; inset-block:0; inset-inline-start:0; inline-size:3px; background:var(--item-accent) }
    .option[data-disabled] { color:var(--composer-muted,GrayText); cursor:default }
    .mark { display:grid; place-items:center }
    .copy { display:grid; justify-items:start; min-inline-size:0 }
    .label,.detail { overflow:hidden; max-inline-size:100%; text-overflow:ellipsis; white-space:nowrap }
    .label { font-weight:650 }
    .detail,.empty { color:var(--composer-muted,GrayText); font-size:.78em }
    .empty,.status { padding:.72rem }
    .status { border-block-start:1px solid color-mix(in srgb,CanvasText 10%,transparent) }
    .status[data-status="error"] { color:var(--composer-error,var(--composer-muted,GrayText)) }
    @media (pointer:coarse) { .chip { --chip-size:var(--size-chip-l, 2.75rem) } .field,.option { min-block-size:max(48px,var(--composer-target-size,44px)) } }
  `;

  declare value: string;
  declare placeholder: string;
  declare disabled: boolean;
  declare multiple: boolean;
  declare selectOnSpace: boolean;
  declare wheelSelection: boolean;
  /** "local" filters `suggestions` by `value`; "none" trusts the host to have filtered already. */
  declare filter: "local" | "none";
  /** Host-owned loading/error state. Never fabricates options. */
  declare status: ComposerStatus;
  declare statusMessage: string;
  declare suggestions: readonly ComposerOption[];
  declare selected: readonly ComposerOption[];

  constructor() {
    super();
    this.value = "";
    this.placeholder = "Type a command…";
    this.disabled = false;
    this.multiple = false;
    this.selectOnSpace = false;
    this.wheelSelection = true;
    this.filter = "local";
    this.status = "ready";
    this.statusMessage = "";
    this.suggestions = Object.freeze([]);
    this.selected = Object.freeze([]);
  }

  private get options(): readonly ComposerOption[] {
    const query = this.value.trim().toLocaleLowerCase();
    if (this.filter === "none" || !query) return this.suggestions;
    return this.suggestions.filter((option) =>
      [option.label, option.detail ?? "", ...(option.keywords ?? [])]
        .join(" ")
        .toLocaleLowerCase()
        .includes(query),
    );
  }

  private get combobox(): UiComboboxElement | null {
    return this.renderRoot.querySelector<UiComboboxElement>("ui-combobox");
  }

  private readonly describeList = (): string =>
    describeComposerStatus(this.status, this.options.length, this.statusMessage);

  private readonly labelOf = (id: unknown): string =>
    [...this.selected, ...this.suggestions].find((option) => option.id === id)?.label ?? String(id);

  /** The combobox asks; the composer keeps `selected`, so a host can also set it. */
  private onValueChange(event: CustomEvent<{ value: unknown; reason: string }>): void {
    if (event.detail.reason === "escape-key") return;
    const next = [event.detail.value].flat();
    const held = new Set(this.selected.map((option) => option.id));
    const option =
      this.suggestions.find((entry) => next.includes(entry.id) && !held.has(entry.id)) ??
      this.selected.find((entry) => !next.includes(entry.id));
    if (option) this.choose(option);
  }

  private choose(option: ComposerOption): void {
    if (option.disabled) return;
    const toggled = toggleSelection(this.selected, option, this.multiple);
    this.selected = Object.freeze(toggled.selected);
    announce(
      describeSelection(option, {
        multiple: this.multiple,
        selectedCount: this.selected.length,
        removed: toggled.removed,
      }),
    );
    this.dispatchEvent(
      new CustomEvent("composer-selection-change", {
        bubbles: true,
        composed: true,
        detail: Object.freeze({ option, selected: this.selected, source: "user" }),
      }),
    );
  }

  private onQueryChange(event: CustomEvent<{ value: string; reason: string }>): void {
    this.value = event.detail.value;
    if (event.detail.reason !== "input-change") return;
    this.dispatchEvent(
      new CustomEvent("composer-input", {
        bubbles: true,
        composed: true,
        detail: Object.freeze({ value: this.value, source: "user" }),
      }),
    );
  }

  private press(key: string): void {
    this.renderRoot
      .querySelector("input")
      ?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  }

  /** The combobox steps with the arrows only, so Home and End step until they arrive. */
  private highlightEdge(edge: "first" | "last"): void {
    const enabled = this.options.filter((option) => !option.disabled);
    const target = edge === "first" ? enabled[0] : enabled.at(-1);
    const highlighted = () => this.renderRoot.querySelector("[data-highlighted]");
    for (let step = 0; target && step <= enabled.length; step += 1) {
      if (highlighted()?.getAttribute("value") === target.id) return;
      this.press(edge === "first" ? "ArrowUp" : "ArrowDown");
    }
  }

  /** Runs before the combobox sees the key, for the few keys Lūm adds to it. */
  private onKeyDown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    const highlighted = this.renderRoot.querySelector("[data-highlighted]");
    const open = this.combobox?.open ?? false;
    if (event.key === " " && this.multiple && this.selectOnSpace && this.value.trim()) {
      if (!highlighted) return;
      event.preventDefault();
      event.stopPropagation();
      this.press("Enter");
    } else if ((event.key === "Home" || event.key === "End") && open && highlighted) {
      event.preventDefault();
      event.stopPropagation();
      this.highlightEdge(event.key === "Home" ? "first" : "last");
    } else if (event.key === "Enter" && !highlighted) {
      event.preventDefault();
      this.dispatchEvent(
        new CustomEvent("composer-commit", {
          bubbles: true,
          composed: true,
          detail: Object.freeze({ value: this.value, selected: this.selected }),
        }),
      );
    } else if (event.key === "Escape" && !open) {
      // The first Escape closes the list; the next one leaves the composer.
      this.dispatchEvent(new CustomEvent("composer-dismiss", { bubbles: true, composed: true }));
    }
  }

  private onWheel(event: WheelEvent): void {
    const enabled = this.options.filter((option) => !option.disabled);
    if (!this.wheelSelection || enabled.length < 2 || event.deltaY === 0) return;
    if (!this.combobox?.open) return;
    event.preventDefault();
    this.press(event.deltaY > 0 ? "ArrowDown" : "ArrowUp");
  }

  override render() {
    const options = this.options;
    const ids = this.selected.map((option) => option.id);
    return html`
      <ui-combobox
        filter="false" auto-highlight="always" ?multiple=${this.multiple} ?disabled=${this.disabled}
        status=${this.status === "ready" ? "idle" : this.status}
        .itemToLabel=${this.labelOf} .announcement=${this.describeList}
        .value=${this.multiple ? ids : (ids[0] ?? null)} .query=${this.value}
        @valuechange=${this.onValueChange} @querychange=${this.onQueryChange}
      >
        <ui-combobox-chips class="field" part="field" @wheel=${this.onWheel}>
          <slot name="prefix"></slot>
          ${this.selected.map(
            (option) => html`
            <ui-combobox-chip value=${option.id} class="chip" part="chip" style=${option.color ? `--chip-accent:${option.color}` : nothing}>
              ${option.color ? html`<span class="swatch" style=${`--item-accent:${option.color}`} aria-hidden="true"></span>` : nothing}
              <span class="chip-label" dir="auto">${option.label}</span>
              <ui-combobox-chip-remove><button type="button" part="chip-remove" aria-label=${`Remove ${option.label}`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg></button></ui-combobox-chip-remove>
            </ui-combobox-chip>
          `,
          )}
          <ui-combobox-input @keydown=${{ handleEvent: (event: KeyboardEvent) => this.onKeyDown(event), capture: true }}>
            <input part="input" placeholder=${this.placeholder} />
          </ui-combobox-input>
          <slot name="suffix"></slot>
        </ui-combobox-chips>
        <ui-combobox-content class="popup" part="popup" hidden>
          <ui-combobox-list class="listbox" part="listbox">
            ${options.map(
              (option) => html`
              <ui-combobox-item
                class="option" part="option" value=${option.id} label=${option.label}
                ?disabled=${option.disabled} style=${option.color ? `--item-accent:${option.color}` : nothing}
              >
                <span class="mark" aria-hidden="true">${option.iconLabel ?? (option.color ? html`<span class="swatch"></span>` : "")}</span>
                <span class="copy"><span class="label" dir="auto">${option.label}</span>${option.detail ? html`<span class="detail" dir="auto">${option.detail}</span>` : nothing}</span>
              </ui-combobox-item>
            `,
            )}
          </ui-combobox-list>
          ${
            this.status === "ready"
              ? options.length
                ? nothing
                : html`<div class="empty" part="empty">No matching suggestions</div>`
              : html`<div class="status" part="status" data-status=${this.status}>${
                  this.status === "loading"
                    ? "Loading…"
                    : this.statusMessage || "Suggestions failed to load"
                }</div>`
          }
        </ui-combobox-content>
      </ui-combobox>
    `;
  }
}
