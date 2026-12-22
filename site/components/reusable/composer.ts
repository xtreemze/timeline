import { announce } from "@ui-sdk/core";
import { css, html, LitElement, nothing } from "lit";

import { describeSelection } from "./composer-announcements.ts";
import {
  type ComposerStatus,
  describeComposerStatus,
  reconcileActiveIndex,
} from "./composer-async.ts";

export interface ComposerOption {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
  readonly color?: string;
  readonly iconLabel?: string;
  readonly disabled?: boolean;
  readonly keywords?: readonly string[];
}

let composerInstanceSequence = 0;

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
    activeIndex: { state: true },
  };

  static override styles = css`
    :host { display:block; min-inline-size:0; color:var(--composer-ink, CanvasText); font:inherit }
    .control { position:relative; min-inline-size:0 }
    .field {
      display:flex; align-items:center; gap:.3rem; min-block-size:var(--composer-target-size,44px);
      box-sizing:border-box; padding:.25rem .42rem; overflow-x:auto; overscroll-behavior-inline:contain;
      border:1px solid var(--composer-border,color-mix(in srgb,CanvasText 22%,Canvas));
      border-radius:var(--composer-radius,.58rem); background:var(--composer-surface,Canvas);
      scroll-snap-type:inline proximity;
    }
    .field:focus-within { border-color:var(--composer-focus,Highlight); outline:2px solid color-mix(in srgb,var(--composer-focus,Highlight) 35%,transparent); outline-offset:-2px }
    .chip {
      display:inline-flex; flex:0 0 auto; align-items:center; gap:.25rem; min-block-size:28px;
      max-inline-size:min(16rem,65cqi); box-sizing:border-box; padding:.18rem .48rem; overflow:hidden;
      border:1px solid color-mix(in srgb,var(--chip-accent,CanvasText) 34%,transparent);
      border-radius:999px; background:color-mix(in srgb,var(--chip-accent,CanvasText) 8%,Canvas);
      font-size:.78em; font-weight:650; text-overflow:ellipsis; white-space:nowrap; scroll-snap-align:center;
    }
    .swatch { flex:0 0 auto; inline-size:.62rem; block-size:.62rem; border-radius:50%; background:var(--item-accent,currentColor) }
    input { flex:1 1 8rem; min-inline-size:5rem; min-block-size:34px; padding:0 .28rem; border:0; outline:0; background:transparent; color:inherit; font:inherit }
    .listbox {
      position:absolute; z-index:var(--composer-list-z,20); inset-inline:0; inset-block-start:calc(100% + .32rem);
      display:grid; max-block-size:min(var(--composer-list-max-height,18rem),55dvh); overflow-y:auto;
      overscroll-behavior:contain; border:1px solid var(--composer-border,color-mix(in srgb,CanvasText 22%,Canvas));
      border-radius:var(--composer-radius,.58rem); background:var(--composer-surface,Canvas);
      box-shadow:0 .55rem 1.4rem color-mix(in srgb,CanvasText 14%,transparent); scrollbar-gutter:stable;
    }
    .option {
      appearance:none; display:grid; grid-template-columns:auto minmax(0,1fr); gap:.5rem; align-items:center;
      min-block-size:var(--composer-target-size,44px); padding:.48rem .62rem; border:0;
      border-block-end:1px solid color-mix(in srgb,CanvasText 10%,transparent); background:transparent;
      color:inherit; font:inherit; text-align:start; cursor:pointer; --item-accent:var(--composer-focus,Highlight);
    }
    .option:is([data-active="true"],:hover,:focus-visible) { background:color-mix(in srgb,var(--item-accent) 9%,var(--composer-surface,Canvas)); outline:0 }
    .option[aria-selected="true"] { box-shadow:inset 3px 0 0 var(--item-accent) }
    .copy { display:grid; min-inline-size:0 }
    .label,.detail { overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
    .label { font-weight:650 }
    .detail,.empty { color:var(--composer-muted,GrayText); font-size:.78em }
    .empty,.status { padding:.72rem }
    .status { border-block-start:1px solid color-mix(in srgb,CanvasText 10%,transparent) }
    .status[data-status="error"] { color:var(--composer-error,var(--composer-muted,GrayText)) }
    @media (pointer:coarse) { .field,.option { min-block-size:max(48px,var(--composer-target-size,44px)) } }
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
  declare activeIndex: number;

  private lastActiveId: string | undefined;
  private announceArmed = false;
  private announceTimer: ReturnType<typeof setTimeout> | undefined;
  private lastAnnouncement = "";

  private readonly instanceId = `composer-${++composerInstanceSequence}`;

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
    this.activeIndex = 0;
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

  private get enabledOptions(): readonly ComposerOption[] {
    return this.options.filter((option) => !option.disabled);
  }

  private optionDomId(index: number): string {
    return `${this.instanceId}-option-${index}`;
  }

  private get listboxDomId(): string {
    return `${this.instanceId}-listbox`;
  }

  private isSelected(id: string): boolean {
    return this.selected.some((option) => option.id === id);
  }

  private move(delta: number): void {
    const options = this.options;
    if (!options.length) return;

    for (let offset = 1; offset <= options.length; offset += 1) {
      const candidate = (this.activeIndex + delta * offset + options.length * 2) % options.length;
      if (!options[candidate]?.disabled) {
        this.activeIndex = candidate;
        return;
      }
    }
  }

  private choose(option: ComposerOption): void {
    if (option.disabled) return;
    const exists = this.isSelected(option.id);
    this.selected = Object.freeze(
      this.multiple
        ? exists
          ? this.selected.filter((entry) => entry.id !== option.id)
          : [...this.selected, option]
        : [option],
    );
    this.value = this.multiple ? "" : option.label;
    this.activeIndex = 0;
    this.lastActiveId = undefined;
    clearTimeout(this.announceTimer);
    announce(
      describeSelection(option, {
        multiple: this.multiple,
        selectedCount: this.selected.length,
        removed: exists,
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

  private onInput(event: InputEvent): void {
    const input = event.currentTarget;
    if (!(input instanceof HTMLInputElement)) return;
    this.value = input.value;
    this.activeIndex = 0;
    this.lastActiveId = undefined;
    this.announceArmed = true;
    this.scheduleAnnouncement();
    this.dispatchEvent(
      new CustomEvent("composer-input", {
        bubbles: true,
        composed: true,
        detail: Object.freeze({ value: this.value, source: "user" }),
      }),
    );
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.isComposing) return;

    const options = this.options;
    const activeOption = options[this.activeIndex];
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      this.move(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Home" && options.length) {
      event.preventDefault();
      this.activeIndex = options.findIndex((option) => !option.disabled);
      if (this.activeIndex < 0) this.activeIndex = 0;
    } else if (event.key === "End" && options.length) {
      event.preventDefault();
      const reverseIndex = [...options].reverse().findIndex((option) => !option.disabled);
      this.activeIndex = reverseIndex < 0 ? 0 : options.length - 1 - reverseIndex;
    } else if (
      event.key === " " &&
      this.multiple &&
      this.selectOnSpace &&
      this.value.trim() &&
      activeOption
    ) {
      event.preventDefault();
      this.choose(activeOption);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (activeOption) this.choose(activeOption);
      else
        this.dispatchEvent(
          new CustomEvent("composer-commit", {
            bubbles: true,
            composed: true,
            detail: Object.freeze({ value: this.value, selected: this.selected }),
          }),
        );
    } else if (event.key === "Escape") {
      event.preventDefault();
      this.dispatchEvent(new CustomEvent("composer-dismiss", { bubbles: true, composed: true }));
    }
  }

  private onWheel(event: WheelEvent): void {
    if (!this.wheelSelection || this.enabledOptions.length < 2 || event.deltaY === 0) return;
    event.preventDefault();
    this.move(event.deltaY > 0 ? 1 : -1);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    clearTimeout(this.announceTimer);
    this.announceTimer = undefined;
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    // Host-pushed results (including streaming) keep the active option by id instead of
    // snapping back to the first row; user typing resets `lastActiveId` in `onInput`.
    if (changed.has("suggestions") || (changed.has("value") && this.lastActiveId !== undefined)) {
      this.activeIndex = reconcileActiveIndex(this.options, this.lastActiveId, this.activeIndex);
    }
  }

  private scheduleAnnouncement(): void {
    clearTimeout(this.announceTimer);
    this.announceTimer = setTimeout(() => {
      const message = describeComposerStatus(this.status, this.options.length, this.statusMessage);
      if (message === this.lastAnnouncement) return;
      this.lastAnnouncement = message;
      announce(message);
    }, 400);
  }

  protected override updated(changed: Map<PropertyKey, unknown>): void {
    const options = this.options;
    const count = options.length;
    this.activeIndex = count ? Math.max(0, Math.min(this.activeIndex, count - 1)) : 0;
    if (options[this.activeIndex]?.disabled) this.move(1);
    const current = options[this.activeIndex];
    this.lastActiveId = current && !current.disabled ? current.id : undefined;
    if (
      this.announceArmed &&
      (changed.has("status") || changed.has("suggestions") || changed.has("statusMessage"))
    ) {
      this.scheduleAnnouncement();
    }
    this.renderRoot
      .querySelector<HTMLElement>('.option[data-active="true"]')
      ?.scrollIntoView({ block: "center", inline: "nearest" });
  }

  override render() {
    const options = this.options;
    const active = options[this.activeIndex];
    const activeId = active && !active.disabled ? this.optionDomId(this.activeIndex) : nothing;
    return html`
      <div class="control" part="control" data-status=${this.status}>
        <div class="field" part="field" @wheel=${this.onWheel}>
          <slot name="prefix"></slot>
          ${this.selected.map(
            (option) => html`
            <span class="chip" part="chip" style=${option.color ? `--chip-accent:${option.color}` : nothing}>
              ${option.color ? html`<span class="swatch" style=${`--item-accent:${option.color}`} aria-hidden="true"></span>` : nothing}
              <span>${option.label}</span>
            </span>
          `,
          )}
          <input
            part="input" .value=${this.value} placeholder=${this.placeholder} ?disabled=${this.disabled}
            role="combobox" aria-autocomplete="list" aria-expanded=${String(!this.disabled && options.length > 0)}
            aria-controls=${this.listboxDomId} aria-activedescendant=${activeId}
            @input=${this.onInput} @keydown=${this.onKeyDown}
          />
          <slot name="suffix"></slot>
        </div>
        ${
          !this.disabled && (this.value.length > 0 || options.length > 0 || this.status !== "ready")
            ? html`
          <div id=${this.listboxDomId} class="listbox" part="listbox" role="listbox" aria-multiselectable=${String(this.multiple)} aria-busy=${String(this.status === "loading")}>
            ${
              options.length
                ? options.map(
                    (option, index) => html`
              <button
                id=${this.optionDomId(index)} class="option" part="option" type="button" role="option"
                data-active=${String(index === this.activeIndex && !option.disabled)} aria-selected=${String(this.isSelected(option.id))}
                ?disabled=${option.disabled} style=${option.color ? `--item-accent:${option.color}` : nothing}
                @pointerenter=${() => {
                  if (!option.disabled) this.activeIndex = index;
                }} @click=${() => this.choose(option)}
              >
                <span aria-hidden="true">${option.iconLabel ?? (option.color ? html`<span class="swatch"></span>` : "")}</span>
                <span class="copy"><span class="label">${option.label}</span>${option.detail ? html`<span class="detail">${option.detail}</span>` : nothing}</span>
              </button>
            `,
                  )
                : this.status === "ready"
                  ? html`<div class="empty" part="empty">No matching suggestions</div>`
                  : nothing
            }
            ${
              this.status === "ready"
                ? nothing
                : html`<div class="status" part="status" data-status=${this.status}>${
                    this.status === "loading"
                      ? "Loading…"
                      : this.statusMessage || "Suggestions failed to load"
                  }</div>`
            }
          </div>
        `
            : nothing
        }
      </div>
    `;
  }
}
