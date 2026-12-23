import "@ui-sdk/web/dialog";
import { css, html, LitElement, nothing } from "lit";

export interface EditRequestDraft {
  readonly intent: string;
  readonly note: string;
  readonly suggestions: readonly string[];
  readonly files: readonly File[];
}

/**
 * Domain-neutral change-request sheet. Collects what an editor wants changed (kind of change,
 * a note, optional suggestions, evidence files) and emits `request-build`. The host turns
 * that into text and hands it back through `result`; the sheet only shows, copies and
 * downloads it. It knows nothing about the graph, so the same sheet can serve other apps.
 */
export class ReusableEditRequestSheetElement extends LitElement {
  static override properties = {
    open: { type: Boolean, reflect: true },
    heading: { type: String },
    targets: { attribute: false },
    intents: { attribute: false },
    result: { type: String },
    bundleJson: { type: String, attribute: "bundle-json" },
    bundleName: { type: String, attribute: "bundle-name" },
    errors: { attribute: false },
    warnings: { attribute: false },
    files: { state: true },
    copied: { state: true },
  };

  declare open: boolean;
  declare heading: string;
  declare targets: readonly string[];
  declare intents: readonly string[];
  declare result: string;
  declare bundleJson: string;
  declare bundleName: string;
  declare errors: readonly string[];
  declare warnings: readonly string[];
  declare files: readonly File[];
  declare copied: boolean;

  constructor() {
    super();
    this.open = false;
    this.heading = "Suggest a change";
    this.targets = [];
    this.intents = ["correct", "add", "remove", "merge", "annotate", "question"];
    this.result = "";
    this.bundleJson = "";
    this.bundleName = "change-request.json";
    this.errors = [];
    this.warnings = [];
    this.files = [];
    this.copied = false;
  }

  static override styles = css`
    :host { display:none; position:fixed; inset:0; font:inherit; color:var(--ink,CanvasText) }
    :host([open]) { display:block }
    .scrim { position:fixed; inset:0; inline-size:auto; block-size:auto; margin:0; padding:0; border:0; background:color-mix(in srgb,var(--scrim) 45%,transparent) }
    .sheet {
      position:fixed; inset:auto 0 0; margin:0 auto; box-sizing:border-box; inline-size:min(100%,38rem); max-block-size:92dvh; overflow:auto;
      display:grid; gap:.7rem; padding:1rem; border-radius:1rem 1rem 0 0;
      background:var(--panel,Canvas); color:var(--ink,CanvasText); border:1px solid var(--line,GrayText);
      box-shadow:var(--shadow); overscroll-behavior:contain;
    }
    @media (min-width:700px) { .sheet { inset:0; margin:auto; block-size:fit-content; border-radius:1rem } }
    header { display:flex; align-items:center; justify-content:space-between; gap:.5rem }
    h2 { margin:0; font-size:var(--text-md, 1rem) }
    .chips { display:flex; flex-wrap:wrap; gap:.35rem; margin:0; padding:0; list-style:none }
    .chips li { display:inline-flex; align-items:center; gap:.25rem; padding:.2rem .2rem .2rem .55rem; border:1px solid var(--line,GrayText); border-radius:99rem; font-size:var(--text-xs, 0.75rem); color:var(--muted,GrayText) }
    .chips .chip-remove { min-block-size:44px; min-inline-size:44px; padding:0; border:0; background:transparent; color:var(--muted,GrayText) }
    label { display:grid; gap:.25rem; font-size:var(--text-sm, 0.875rem); color:var(--muted,GrayText) }
    select, textarea, input[type=file] {
      font:inherit; color:var(--ink,CanvasText); background:var(--paper,Canvas);
      border:1px solid var(--line-strong,var(--line,GrayText)); border-radius:.5rem; padding:.55rem; box-sizing:border-box; inline-size:100%;
    }
    textarea { min-block-size:5.5rem; resize:vertical }
    button {
      min-block-size:44px; min-inline-size:44px; padding:0 .9rem; font:inherit; cursor:pointer;
      color:var(--ink,CanvasText); background:var(--paper,Canvas); border:1px solid var(--line-strong,var(--line,GrayText)); border-radius:.5rem;
    }
    button.primary { background:var(--accent,Highlight); color:var(--paper,Canvas); border-color:transparent; font-weight:700 }
    button.close { padding:0; border-color:transparent; background:transparent; color:var(--muted,GrayText); font-size:var(--text-lg, 1.25rem); line-height:1 }
    button.close:hover { background:var(--panel,Canvas); color:var(--ink,CanvasText) }
    button:focus-visible, select:focus-visible, textarea:focus-visible { outline:2px solid var(--focus,Highlight); outline-offset:2px }
    .row { display:flex; flex-wrap:wrap; gap:.5rem }
    .files { margin:0; padding:0; list-style:none; display:grid; gap:.3rem }
    .files li { display:flex; justify-content:space-between; align-items:center; gap:.5rem; font-size:var(--text-sm, 0.875rem) }
    .error { color:var(--danger); margin:0; font-size:var(--text-sm, 0.875rem) }
    .warn { color:var(--muted,GrayText); margin:0; font-size:var(--text-sm, 0.875rem) }
    output { display:block; white-space:pre-wrap; word-break:break-word; font:var(--text-xs, 0.75rem)/1.4 var(--font-figure,monospace); max-block-size:14rem; overflow:auto;
      padding:.6rem; border:1px solid var(--line,GrayText); border-radius:.5rem; background:var(--paper-2,var(--paper,Canvas)) }
  `;

  /** Escape, Android's back gesture or a press outside closed the dialog. */
  private readonly onOpenChange = (event: CustomEvent<{ value: boolean }>): void => {
    if (!event.detail.value) this.close();
  };

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new CustomEvent("sheet-close", { bubbles: true, composed: true }));
  }

  private removeTarget(index: number): void {
    this.dispatchEvent(
      new CustomEvent("target-remove", { detail: { index }, bubbles: true, composed: true }),
    );
  }

  private field<T extends HTMLElement>(name: string): T | null {
    return this.renderRoot.querySelector<T>(`[name=${name}]`);
  }

  private build(): void {
    const suggestions = (this.field<HTMLTextAreaElement>("suggestions")?.value ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const detail: EditRequestDraft = {
      intent: this.field<HTMLSelectElement>("intent")?.value ?? "correct",
      note: this.field<HTMLTextAreaElement>("note")?.value ?? "",
      suggestions,
      files: this.files,
    };
    this.copied = false;
    this.dispatchEvent(new CustomEvent("request-build", { detail, bubbles: true, composed: true }));
  }

  private async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.result);
      this.copied = true;
    } catch {
      this.renderRoot.querySelector<HTMLElement>("output")?.focus();
    }
  }

  private download(): void {
    this.dispatchEvent(
      new CustomEvent("bundle-download", {
        detail: { name: this.bundleName, json: this.bundleJson },
        bubbles: true,
        composed: true,
      }),
    );
  }

  override render() {
    return html`
      <ui-dialog .open=${this.open} @openchange=${this.onOpenChange}>
      <ui-dialog-backdrop class="scrim" hidden></ui-dialog-backdrop>
      <ui-dialog-content class="sheet" aria-label=${this.heading} initial-focus="textarea[name=note]" keep-mounted hidden>
        <header>
          <h2>${this.heading}</h2>
          <button type="button" class="close" aria-label="Close" @click=${() => this.close()}>✕</button>
        </header>
        ${
          this.targets.length
            ? html`<ul class="chips" aria-label="About">${this.targets.map(
                (target, index) =>
                  html`<li>${target}<button type="button" class="chip-remove" aria-label=${`Remove ${target}`} @click=${() => this.removeTarget(index)}>✕</button></li>`,
              )}</ul>`
            : html`<p class="warn">Nothing selected, so the request is about the whole project. Select events, nodes or edges, then open this again to add them.</p>`
        }
        <label>Kind of change
          <select name="intent">${this.intents.map((intent) => html`<option value=${intent}>${intent}</option>`)}</select>
        </label>
        <label>What should change, and why
          <textarea name="note" rows="4" inputmode="text" autocapitalize="sentences" spellcheck="true" aria-describedby="dictation-hint"></textarea>
        </label>
        <label>Specific suggestions, one per line (optional)
          <textarea name="suggestions" rows="2" inputmode="text" autocapitalize="sentences" spellcheck="true" aria-describedby="dictation-hint"></textarea>
        </label>
        <p id="dictation-hint" class="warn">Use your device’s voice typing to dictate into either text field.</p>
        <label>Evidence (optional). Refer to it in the text as [E1], [E2]
          <input type="file" multiple @change=${(event: Event) => {
            this.files = Array.from((event.target as HTMLInputElement).files ?? []);
          }} />
        </label>
        ${
          this.files.length
            ? html`<ul class="files">${this.files.map(
                (file, index) => html`<li><span>E${index + 1} ${file.name}</span>
              <button type="button" aria-label=${`Remove ${file.name}`} @click=${() => {
                this.files = this.files.filter((_, at) => at !== index);
              }}>✕</button></li>`,
              )}</ul>`
            : nothing
        }
        ${this.errors.map((message) => html`<p class="error" role="alert">${message}</p>`)}
        ${this.warnings.map((message) => html`<p class="warn">${message}</p>`)}
        <div class="row"><button type="button" class="primary" @click=${() => this.build()}>Prepare prompt</button></div>
        ${
          this.result
            ? html`<output tabindex="0" aria-label="Prompt for the agent">${this.result}</output>
              <div class="row">
                <button type="button" class="primary" @click=${() => void this.copy()}>${this.copied ? "Copied" : "Copy prompt"}</button>
                <button type="button" @click=${() => this.download()}>Download with evidence</button>
              </div>`
            : nothing
        }
      </ui-dialog-content>
      </ui-dialog>
    `;
  }
}
