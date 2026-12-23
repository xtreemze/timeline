import { announce } from "@ui-sdk/core";
import { css, html, LitElement, nothing } from "lit";

import { type GuidedOverview, guideNeighbour } from "../../../src/application/guided-overview.ts";

export interface GuideEventLabel {
  readonly title: string;
  /** Short date text, already formatted for the reader. */
  readonly when: string;
}

export interface GuideFocusDetail {
  readonly chapterId: string;
  readonly eventId: string;
  /** Waypoint index on the path; the identity of the step, since an event can lead two chapters. */
  readonly index: number;
}

const year = (ms: number): string => String(new Date(ms).getUTCFullYear());
const yearsOf = (from: number, to: number): string =>
  year(from) === year(to) ? year(from) : `${year(from)}–${year(to)}`;

/**
 * Domain-neutral guided overview: chapters on one shared time axis, plus a stepper that walks
 * the lead events from start to end. It owns no project state. The host passes a plan from
 * `planGuidedOverview`, labels for the lead events and the focused event id, and reacts to
 * `guide-focus` and `guide-close`. Touch targets are 44px; nothing depends on hover.
 */
export class GuidedOverviewElement extends LitElement {
  static override properties = {
    plan: { attribute: false },
    labels: { attribute: false },
    currentIndex: { type: Number, attribute: "current-index", reflect: true },
    heading: {},
    chaptersOpen: { type: Boolean, attribute: "chapters-open", reflect: true },
    activeRecord: { attribute: false },
    editionLabel: { attribute: false },
    routeLabels: { attribute: false },
  };

  declare plan: GuidedOverview | null;
  declare labels: Readonly<Record<string, GuideEventLabel>>;
  declare currentIndex: number | null;
  declare heading: string;
  declare chaptersOpen: boolean;
  declare activeRecord: { eventId: string; momentId?: string } | null;
  declare editionLabel: string;
  declare routeLabels: readonly string[];

  constructor() {
    super();
    this.plan = null;
    this.labels = {};
    this.currentIndex = null;
    this.heading = "Overview";
    this.chaptersOpen = true;
    this.activeRecord = null;
    this.editionLabel = "";
    this.routeLabels = [];
  }

  static override styles = css`
    :host {
      display: flex;
      flex-direction: column;
      min-block-size: 0;
      color: var(--ink);
      background: var(--panel);
      border: 1px solid var(--line);
      border-radius: var(--radius-lum, 0.75rem);
      font: 400 var(--text-sm, 0.875rem)/1.35 var(--font-ui, system-ui);
      container-type: inline-size;
    }
    header, footer { display: flex; align-items: center; gap: 0.25rem; padding: 0.25rem 0.5rem; flex-shrink: 0; }
    header { justify-content: space-between; border-bottom: 1px solid var(--line); }
    h2 { margin: 0; font-size: var(--text-md, 1rem); }
    .totals { margin: 0; color: var(--muted); font-variant-numeric: tabular-nums; }
    ol[hidden] { display: none; }
    ol { display: grid; gap: 0.5rem; margin: 0; padding: 0.5rem; list-style: none; min-block-size: 0; overflow-y: auto; overscroll-behavior: contain; }
    @container (min-width: 40rem) { ol { grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr)); } }
    button {
      min-block-size: 44px; min-inline-size: 44px; padding: 0.4rem 0.75rem;
      color: var(--ink); background: var(--paper-2); border: 1px solid var(--line-strong);
      border-radius: 0.5rem; font: inherit; cursor: pointer; touch-action: manipulation;
    }
    button:disabled { color: var(--muted); cursor: default; }
    button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    button.edition { flex: 0 0 auto; white-space: nowrap; }
    .chapter { display: grid; gap: 0.25rem; inline-size: 100%; text-align: start; }
    .chapter[aria-current="true"] { border-color: var(--story); box-shadow: inset 3px 0 0 var(--story); }
    .chapter strong { font-weight: 700; }
    .meta { color: var(--muted); font-variant-numeric: tabular-nums; }
    .summary { color: var(--ink); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .axis { position: relative; block-size: 6px; background: var(--line); border-radius: 3px; }
    .axis i { position: absolute; inset-block: 0; background: var(--story); border-radius: 3px; min-inline-size: 3px; }
    footer { flex-wrap: wrap; }
    ol:not([hidden]) + footer { border-top: 1px solid var(--line); }
    footer button { flex: 0 0 auto; padding: 0.25rem; display: grid; place-items: center; }
    .step-text { flex: 1 1 100%; order: -1; min-inline-size: 0; }
    .position { margin-inline-start: auto; }
    @container (min-width: 32rem) {
      footer { flex-wrap: nowrap; }
      .step-text { flex: 1 1 auto; order: 0; }
    }
    .step-text strong, .step-text span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: normal; }
    .step-text span { color: var(--muted); }
    .position { color: var(--muted); font-variant-numeric: tabular-nums; }
    .stop-caption { margin: 0; padding: 0 0.75rem 0.25rem; }
    .stop-tools { display: flex; align-items: start; gap: 0.5rem; padding: 0 0.5rem 0.25rem; overflow: auto; }
    .stop-tools details { flex: 1 1 auto; min-inline-size: 0; }
    .stop-tools summary { min-block-size: 44px; align-content: center; cursor: pointer; }
    .stop-tools summary:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
    .stop-records { display: flex; flex-wrap: wrap; gap: 0.25rem; padding-block-end: 0.25rem; }
    .stop-records button[aria-pressed="true"] { border-color: var(--story); box-shadow: inset 0 -2px var(--story); }
    .short-caption, .compact-label { display: none; }
    .route-labels { margin: 0.25rem 0; padding-inline-start: 1.5rem; }
    /* The workspace overlay is only as tall as the short landscape World.
       Keep all 44px navigation targets on one reachable row, not below the clip. */
    @media (orientation: landscape) and (max-height: 500px) {
      :host(.guide-panel) header > div { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.25rem; }
      :host(.guide-panel) footer { flex-wrap: nowrap; }
      :host(.guide-panel) .step-text { flex: 1 1 0; order: 0; }
      :host(.guide-panel) .step-text strong, :host(.guide-panel) .step-text span { white-space: nowrap; }
    }
    @media (max-height: 500px) {
      .stop-caption, .regular-label { display: none; }
      .compact-label { display: inline; }
      .short-caption { display: block; margin: 0 0 0.25rem; }
    }
  `;

  private emitFocus(chapterId: string, eventId: string, index: number): void {
    // Once the reader is on the path, fold the chapter list away so the timeline stays visible.
    this.chaptersOpen = false;
    this.dispatchEvent(
      new CustomEvent<GuideFocusDetail>("guide-focus", {
        detail: { chapterId, eventId, index },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private readonly toggleChapters = (): void => {
    this.chaptersOpen = !this.chaptersOpen;
  };

  private step(direction: 1 | -1): void {
    if (!this.plan) return;
    const target =
      this.currentIndex === null
        ? (this.plan.path[0] ?? null)
        : guideNeighbour(this.plan, this.currentIndex, direction);
    if (target) this.emitFocus(target.chapterId, target.eventId, target.index);
  }

  private previousStep = "";

  protected override updated(): void {
    // The SDK owns the live region. Keep a single announcement across host re-renders.
    const step = this.renderRoot.querySelector(".step-text");
    const text =
      this.currentIndex === null || this.hidden || !this.getClientRects().length
        ? ""
        : [step?.querySelector("strong")?.textContent, step?.querySelector("span")?.textContent]
            .filter(Boolean)
            .join(". ");
    if (text && text !== this.previousStep) announce(text, { doc: this.ownerDocument });
    this.previousStep = text;
  }

  override render() {
    const plan = this.plan;
    if (!plan || plan.chapters.length === 0) {
      return html`<header><h2>${this.heading}</h2></header><p class="meta" style="padding:1rem">No chapters to guide through yet.</p>`;
    }
    const current = this.currentIndex === null ? undefined : plan.path[this.currentIndex];
    const label = current ? this.labels[current.eventId] : undefined;
    const chapterOfCurrent = current
      ? plan.chapters.find((c) => c.id === current.chapterId)
      : undefined;
    const stop = chapterOfCurrent?.walkthrough;
    const active = stop ? this.activeRecord : null;
    const record =
      active &&
      stop?.records.find(
        (entry) => entry.eventId === active.eventId && entry.momentId === active.momentId,
      );
    // An event may span several days. Its start is not a timestamp for a selected moment.
    const activeLabel = active ? this.labels[active.eventId] : label;
    const subtitle = stop
      ? (record?.label ??
        active?.momentId ??
        activeLabel?.title ??
        active?.eventId ??
        current?.eventId)
      : chapterOfCurrent?.title;
    const when = active?.momentId ? undefined : activeLabel?.when;
    return html`
      ${
        this.chaptersOpen
          ? html`<header>
        <div>
          <h2>${this.heading}</h2>
          <p class="totals">
            ${plan.totals.events} events · ${plan.totals.chapters} chapters · ${yearsOf(plan.span.from, plan.span.to)}
          </p>
        </div>
        ${this.editionLabel ? html`<button class="edition" type="button" @click=${() => this.emitAction("guide-edition")}>${this.editionLabel}</button>` : nothing}
      </header>`
          : nothing
      }
      <ol aria-label="Chapters, in reading order" ?hidden=${!this.chaptersOpen}>
        ${plan.chapters.map(
          (chapter) => html`<li>
            <button
              class="chapter"
              type="button"
              aria-current=${chapter.id === current?.chapterId ? "true" : "false"}
              ?disabled=${!plan.path.some((w) => w.chapterId === chapter.id)}
              @click=${() => {
                const first = plan.path.find((w) => w.chapterId === chapter.id);
                if (first) this.emitFocus(first.chapterId, first.eventId, first.index);
              }}
            >
              <strong>${chapter.title}</strong>
              <span class="meta">${yearsOf(chapter.from, chapter.to)} · ${chapter.eventCount} ${chapter.eventCount === 1 ? "event" : "events"}</span>
              ${chapter.summary ? html`<span class="summary">${chapter.summary}</span>` : nothing}
              <span class="axis" aria-hidden="true"
                ><i style="inset-inline-start:${(chapter.axis.start * 100).toFixed(2)}%;inline-size:${((chapter.axis.end - chapter.axis.start) * 100).toFixed(2)}%"></i
              ></span>
            </button>
          </li>`,
        )}
      </ol>
      <footer aria-label="Guided path">
        <button class="toggle" type="button" aria-label="Chapters" title="Chapters" aria-expanded=${String(this.chaptersOpen)} @click=${this.toggleChapters}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>
        <button type="button" aria-label="Previous step" ?disabled=${current ? current.index === 0 : true} @click=${() => this.step(-1)}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>
        <div class="step-text">
          ${
            current
              ? html`<strong>${stop ? chapterOfCurrent?.title : (label?.title ?? current.eventId)}</strong
                ><span>${subtitle}${when ? ` · ${when}` : ""}</span>`
              : html`<strong>Start the guided path</strong>`
          }
        </div>
        <span class="position">${current ? current.index + 1 : 0} / ${plan.path.length}</span>
        <button type="button" aria-label=${current ? "Next step" : "Start"} ?disabled=${current ? current.index >= plan.path.length - 1 : false} @click=${() => this.step(1)}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>
        <button type="button" aria-label="Close guide" title="Close guide" @click=${() => this.dispatchEvent(new CustomEvent("guide-close", { bubbles: true, composed: true }))}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
      </footer>
      ${
        stop && !this.chaptersOpen
          ? html`
        <p class="stop-caption">${chapterOfCurrent?.summary}</p>
        <div class="stop-tools">
          <details>
            <summary><span class="regular-label">Records</span><span class="compact-label">Summary and records</span></summary>
            <p class="short-caption">${chapterOfCurrent?.summary}</p>
            <div class="stop-records">
              ${stop.records.map(
                (record) => html`<button type="button"
                aria-pressed=${String(record.eventId === this.activeRecord?.eventId && record.momentId === this.activeRecord?.momentId)}
                @click=${() => this.emitAction("guide-record", record)}>
                ${record.label ?? this.labels[record.eventId]?.title ?? record.eventId}</button>`,
              )}
              ${stop.explore.map(
                (target) => html`<button type="button"
                @click=${() => this.emitAction("guide-explore", target)}>${target.label}</button>`,
              )}
              ${
                this.activeRecord
                  ? html`<button type="button"
                @click=${() => this.emitAction("guide-read", this.activeRecord)}>Read selected record</button>`
                  : nothing
              }
            </div>
          </details>
          ${
            stop.routeStoryId && this.routeLabels.length
              ? html`<details>
            <summary>Route</summary>
            <ul class="route-labels">${this.routeLabels.map((label) => html`<li>${label}</li>`)}</ul>
            <button type="button" @click=${() => this.emitAction("guide-fit-route")}>Fit route</button>
          </details>`
              : nothing
          }
          <button type="button" @click=${() => this.emitAction("guide-return")}>Back to Guide</button>
        </div>`
          : nothing
      }
    `;
  }

  private emitAction(name: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
}
