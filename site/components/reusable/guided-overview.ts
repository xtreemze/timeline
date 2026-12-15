import { LitElement, css, html, nothing } from "lit";

import { guideNeighbour, type GuideRoute, type GuidedOverview } from "../../../src/application/guided-overview.ts";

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
  readonly routeId?: string;
}

const year = (ms: number): string => String(new Date(ms).getUTCFullYear());
const yearsOf = (from: number, to: number): string =>
  year(from) === year(to) ? year(from) : `${year(from)}–${year(to)}`;

/**
 * Domain-neutral navigator: curated overview, complete story routes and structural views.
 * One catalog and stepper; the host owns scope, cursor, selection, and canonical focus.
 * Touch targets are 44px; nothing depends on hover.
 */
export class GuidedOverviewElement extends LitElement {
  static override properties = {
    plan: { attribute: false },
    labels: { attribute: false },
    routes: { attribute: false },
    activeRoute: { attribute: false },
    routeIndex: { type: Number },
    currentIndex: { type: Number, attribute: "current-index", reflect: true },
    heading: {},
    chaptersOpen: { type: Boolean, attribute: "chapters-open", reflect: true },
  };

  declare plan: GuidedOverview | null;
  declare labels: Readonly<Record<string, GuideEventLabel>>;
  declare routes: readonly GuideRoute[];
  declare activeRoute: GuideRoute | null;
  declare routeIndex: number;
  declare currentIndex: number | null;
  declare heading: string;
  declare chaptersOpen: boolean;

  constructor() {
    super();
    this.plan = null;
    this.labels = {};
    this.routes = [];
    this.activeRoute = null;
    this.routeIndex = 0;
    this.currentIndex = null;
    this.heading = "Guide";
    this.chaptersOpen = true;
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
      font: 400 0.875rem/1.35 system-ui, sans-serif;
      container-type: inline-size;
    }
    header, footer { display: flex; align-items: center; gap: 0.25rem; padding: 0.25rem 0.5rem; flex-shrink: 0; }
    header { justify-content: space-between; border-bottom: 1px solid var(--line); }
    h2 { margin: 0; font-size: 1rem; }
    .totals { margin: 0; color: var(--muted); font-variant-numeric: tabular-nums; }
    .catalog[hidden], [hidden] { display: none !important; }
    .catalog { min-block-size: 0; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; }
    .catalog h3 { margin: 0.5rem 0.75rem 0; font-size: 0.75rem; color: var(--muted); }
    ol { display: grid; gap: 0.5rem; margin: 0; padding: 0.5rem; list-style: none; min-block-size: 0; }
    @container (min-width: 40rem) { ol { grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr)); } }
    button {
      min-block-size: 44px; min-inline-size: 44px; padding: 0.4rem 0.75rem;
      color: var(--ink); background: var(--paper-2); border: 1px solid var(--line-strong);
      border-radius: 0.5rem; font: inherit; cursor: pointer; touch-action: manipulation;
    }
    button:disabled { color: var(--muted); cursor: default; }
    button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    .chapter { display: grid; gap: 0.25rem; inline-size: 100%; text-align: start; }
    .chapter[aria-current="true"] { border-color: var(--story); box-shadow: inset 3px 0 0 var(--story); }
    .chapter strong { font-weight: 700; }
    .meta { color: var(--muted); font-variant-numeric: tabular-nums; }
    .summary { color: var(--ink); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .axis { position: relative; block-size: 6px; background: var(--line); border-radius: 3px; }
    .axis i { position: absolute; inset-block: 0; background: var(--story); border-radius: 3px; min-inline-size: 3px; }
    footer { flex-wrap: wrap; }
    .catalog:not([hidden]) + footer { border-top: 1px solid var(--line); }
    footer button { flex: 0 0 auto; padding: 0.25rem; display: grid; place-items: center; }
    .step-text { flex: 1 1 100%; order: -1; min-inline-size: 0; }
    .position { margin-inline-start: auto; }
    @container (min-width: 32rem) {
      footer { flex-wrap: nowrap; }
      .step-text { flex: 1 1 auto; order: 0; }
    }
    .step-text strong, .step-text span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: normal; }
    .step-text span { color: var(--muted); }
    .overview-choice { margin: 0.5rem; }
    .position { color: var(--muted); font-variant-numeric: tabular-nums; }
  `;

  private emitFocus(chapterId: string, eventId: string, index: number, routeId?: string): void {
    // Once the reader is on the path, fold the chapter list away so the timeline stays visible.
    this.chaptersOpen = false;
    this.dispatchEvent(
      new CustomEvent<GuideFocusDetail>("guide-focus", {
        detail: { chapterId, eventId, index, ...(routeId ? { routeId } : {}) },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private readonly toggleChapters = (): void => {
    this.chaptersOpen = !this.chaptersOpen;
  };

  private step(direction: 1 | -1): void {
    if (this.activeRoute) {
      if (this.activeRoute.kind === "structure") return;
      const index = this.routeIndex + direction;
      const id = this.activeRoute.eventIds[index];
      if (id) this.emitFocus(this.activeRoute.id, id, index, this.activeRoute.id);
      return;
    }
    if (!this.plan) return;
    const target =
      this.currentIndex === null
        ? (this.plan.path[0] ?? null)
        : guideNeighbour(this.plan, this.currentIndex, direction);
    if (target) this.emitFocus(target.chapterId, target.eventId, target.index);
  }

  private selectRoute(id: string | null): void {
    this.chaptersOpen = false;
    this.dispatchEvent(new CustomEvent("guide-route", { detail: { id }, bubbles: true, composed: true }));
    void this.updateComplete.then(() => this.shadowRoot?.querySelector<HTMLButtonElement>(".toggle")?.focus({ preventScroll: true }));
  }

  override render() {
    const plan = this.plan;
    const route = this.activeRoute;
    const structure = route?.kind === "structure";
    const current = this.currentIndex === null ? undefined : plan?.path[this.currentIndex];
    const eventId = route ? route.eventIds[this.routeIndex] : current?.eventId;
    const label = eventId ? this.labels[eventId] : undefined;
    const chapter = current ? plan?.chapters.find((entry) => entry.id === current.chapterId) : undefined;
    const index = route ? this.routeIndex : this.currentIndex;
    const length = route ? route.eventIds.length : (plan?.path.length ?? 0);
    const renderRoute = (entry: GuideRoute) => html`<li>
      <button class="chapter" type="button" aria-current=${entry.id === route?.id ? "true" : "false"}
        aria-label=${entry.title} @click=${() => this.selectRoute(entry.id)}>
        <strong>${entry.title}</strong>
        <span class="meta">${entry.chapter ? `${yearsOf(entry.chapter.from, entry.chapter.to)} · ` : ""}
          ${entry.kind === "structure" ? "Relationship structure" : `${entry.eventIds.length} events`}
        </span>
        ${entry.summary ? html`<span class="summary">${entry.summary}</span>` : nothing}
        ${entry.chapter ? html`<span class="axis" aria-hidden="true"><i style="inset-inline-start:${(entry.chapter.axis.start * 100).toFixed(2)}%;inline-size:${((entry.chapter.axis.end - entry.chapter.axis.start) * 100).toFixed(2)}%"></i></span>` : nothing}
      </button>
    </li>`;
    return html`
      ${this.chaptersOpen ? html`<header><div>
        <h2>${this.heading}</h2>
        ${plan?.chapters.length ? html`<p class="totals">${plan.totals.events} events · ${plan.totals.chapters} chapters · ${yearsOf(plan.span.from, plan.span.to)}</p>` : nothing}
      </div></header>` : nothing}
      <div class="catalog" ?hidden=${!this.chaptersOpen}>
        ${route && plan?.path.length ? html`<button class="overview-choice" type="button" @click=${() => this.selectRoute(null)}>Project overview</button>` : nothing}
        ${["story", "structure"].map((kind) => {
          const entries = this.routes.filter((entry) => entry.kind === kind);
          const title = kind === "story" ? "Stories" : "Structures";
          return entries.length ? html`<section role="group" aria-label=${title}><h3>${title}</h3><ol>${entries.map(renderRoute)}</ol></section>` : nothing;
        })}
      </div>
      <footer id="story-focus" aria-label="Guide navigation">
        <button class="toggle" type="button" aria-label="Stories and structures" title="Stories and structures" aria-expanded=${String(this.chaptersOpen)} @click=${this.toggleChapters}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>
        <button id="story-prev" type="button" aria-label="Previous step" ?hidden=${structure || length === 0} ?disabled=${index === null || index <= 0} @click=${() => this.step(-1)}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>
        <div class="step-text story-focus-copy" aria-live="polite">
          ${route ? html`<strong id="story-focus-title">${route.title}</strong><span>${structure ? "Structure" : label?.title ?? eventId ?? ""}${!structure && label?.when ? ` · ${label.when}` : ""}</span>`
            : html`<strong id="story-focus-title">${current ? label?.title ?? current.eventId : "Project overview"}</strong><span>${current ? `${chapter?.title ?? ""}${label?.when ? ` · ${label.when}` : ""}` : length ? "Start the curated highlights" : "Choose a story or structure"}</span>`}
        </div>
        <span id="story-focus-position" class="position" ?hidden=${structure || length === 0}>${index === null ? 0 : index + 1} / ${length}</span>
        <button id="story-next" type="button" aria-label=${index === null ? "Start" : "Next step"} ?hidden=${structure || length === 0} ?disabled=${length === 0 || (index !== null && index >= length - 1)} @click=${() => this.step(1)}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>
        <button id="story-exit" type="button" aria-label="Close guide" title="Close guide" @click=${() => this.dispatchEvent(new CustomEvent("guide-close", { bubbles: true, composed: true }))}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
      </footer>
    `;
  }
}
