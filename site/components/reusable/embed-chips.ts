import { css, html, LitElement, nothing, type PropertyValues, unsafeCSS } from "lit";
import { repeat } from "lit/directives/repeat.js";
// biome-ignore lint/correctness/noUnresolvedImports: Vite inline CSS is a default string for the shadow root.
import chipGeometry from "../../design/chip-geometry.css?inline";
import { embedThemeStyles } from "./embed-theme.ts";

export type EmbedChipTone = "neutral" | "positive" | "warning" | "critical" | "unknown";
export interface EmbedChipItem {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
  readonly tone?: EmbedChipTone;
  readonly kind?: "action" | "status";
  readonly disabled?: boolean;
}

/** Host-owned status and selectable filter chips, using Lūm's actual chip geometry. */
export class LuumEmbedChipsElement extends LitElement {
  static properties = {
    items: { attribute: false },
    selectedIds: { attribute: false },
    ariaLabel: { type: String, attribute: "aria-label" },
  };
  static styles = [
    embedThemeStyles,
    unsafeCSS(chipGeometry),
    css`
    :host { display:block; min-inline-size:0; color:var(--_luum-ink); }
    [part="surface"] { display:flex; flex-wrap:wrap; gap:.375rem; align-items:flex-start; min-inline-size:0; }
    .luum-embed-chip {
      --chip-size: max(44px,var(--size-chip-l,2.75rem));
      --chip-lead: 1rem;
      --chip-accent: var(--_luum-accent);
      display:inline-flex; align-items:center; gap:.375rem; flex:none;
      border:1px solid color-mix(in srgb,var(--chip-accent) 45%,var(--_luum-line));
      background:color-mix(in srgb,var(--chip-accent) 10%,var(--_luum-paper));
      color:inherit; font:inherit; font-size:var(--text-sm, .875rem); text-align:start;
      overflow-wrap:anywhere; min-inline-size:0;
    }
    button.luum-embed-chip { cursor:pointer; }
    button.luum-embed-chip:disabled { opacity:.65; cursor:default; }
    button.luum-embed-chip:is(:hover, :focus-visible) { border-color:var(--chip-accent); }
    button.luum-embed-chip:focus-visible { outline:2px solid var(--_luum-focus); outline-offset:-3px; }
    button.luum-embed-chip[aria-pressed="true"] { box-shadow:inset 0 3px 0 var(--chip-accent); }
    [data-tone="positive"] { --chip-accent:var(--luum-embed-positive,var(--_luum-accent)); }
    [data-tone="warning"] { --chip-accent:var(--luum-embed-warning,var(--_luum-line)); }
    [data-tone="critical"] { --chip-accent:var(--luum-embed-critical,var(--_luum-line)); }
    [data-tone="unknown"] { --chip-accent:var(--_luum-muted); }
    .semantic-icon { display:grid; place-items:center; color:var(--chip-accent); }
    .semantic-icon svg { inline-size:100%; block-size:100%; fill:currentColor; }
    [part="copy"] { min-inline-size:0; display:grid; gap:.1rem; }
    [part="detail"] { font-size:var(--text-xs, .75rem); color:var(--_luum-muted); }
  `,
  ];
  declare items: readonly EmbedChipItem[];
  declare selectedIds: readonly string[];
  declare ariaLabel: string;

  constructor() {
    super();
    this.items = [];
    this.selectedIds = [];
    this.ariaLabel = "Chips";
  }

  private current(): readonly EmbedChipItem[] {
    const counts = new Map<string, number>();
    for (const item of this.items) counts.set(item.id, (counts.get(item.id) ?? 0) + 1);
    return this.items.filter((item) => item.id.length > 0 && counts.get(item.id) === 1);
  }

  private toggle(id: string): void {
    const item = this.current().find((candidate) => candidate.id === id);
    if (!(this.isConnected && item) || item.kind === "status" || item.disabled) return;
    const ids = new Set(this.selectedIds);
    const selected = !ids.has(id);
    if (selected) ids.add(id);
    else ids.delete(id);
    this.selectedIds = Object.freeze([...ids]);
    this.dispatchEvent(
      new CustomEvent("luum-embed-chip-toggle", {
        bubbles: true,
        composed: true,
        detail: Object.freeze({ id, selected }),
      }),
    );
  }

  protected override update(changed: PropertyValues<this>): void {
    const focused = changed.has("items") ? this.shadowRoot?.activeElement : null;
    super.update(changed);
    if (
      focused instanceof HTMLButtonElement &&
      focused.isConnected &&
      this.ownerDocument.activeElement === this.ownerDocument.body
    )
      focused.focus({ preventScroll: true });
  }

  private content(item: EmbedChipItem, selected: boolean) {
    return html`<span class="semantic-icon" aria-hidden="true">
      <svg viewBox="0 0 16 16">${selected ? html`<path d="M2 8l4 4 8-8-2-2-6 7-2-2z"></path>` : html`<circle cx="8" cy="8" r="4"></circle>`}</svg>
      </span><span part="copy"><strong>${item.label}</strong>${item.detail ? html`<span part="detail">${item.detail}</span>` : nothing}</span>`;
  }

  protected override render() {
    const selected = new Set(this.selectedIds);
    return html`<div part="surface" role="group" aria-label=${this.ariaLabel}>
      ${repeat(
        this.current(),
        (item) => item.id,
        (item) =>
          item.kind === "status"
            ? html`<span class="luum-embed-chip" part="chip" data-tone=${item.tone ?? "neutral"}>${this.content(item, false)}</span>`
            : html`<button class="luum-embed-chip" part="chip" type="button" value=${item.id} ?disabled=${item.disabled ?? false}
          aria-pressed=${String(selected.has(item.id))} data-tone=${item.tone ?? "neutral"} @click=${() => this.toggle(item.id)}>${this.content(item, selected.has(item.id))}</button>`,
      )}
      </div>`;
  }
}
