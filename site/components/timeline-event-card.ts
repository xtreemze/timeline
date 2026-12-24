import { html, LitElement, noChange } from "lit";
import { createIcon } from "../event-presentation.ts";
import { timelinePreviewSource } from "../timeline-preview-source.ts";

export interface TimelineEventCardItem {
  id: string;
  title?: string;
  color?: string;
  start: number;
  end?: number | null;
  startLabel?: string;
  endLabel?: string;
  terminalShape?: string;
  connectorStyle?: string;
  connectorRouting?: string;
  connectorWeight?: string;
  connectorEndpoint?: string;
  media?: Array<{ src?: string; alt?: string; caption?: string }>;
  tags?: Array<string | { label?: string; icon?: string; hue?: number }>;
}

/**
 * Semantic event-card renderer.
 *
 * Lit owns only the card's semantic subtree. The retained timeline controller
 * owns identity, lifetime, transform, connector geometry and range geometry so
 * pointer/wheel/pinch frames never enqueue reactive updates for every card.
 */
export class LuumEventCardElement extends LitElement {
  item: TimelineEventCardItem | null = null;
  private compactMomentCount = 0;

  override createRenderRoot(): HTMLElement {
    return this;
  }

  setSemanticItem(item: TimelineEventCardItem): void {
    if (this.item === item) {
      return;
    }
    this.item = item;
    this.requestUpdate();
    this.performUpdate();
  }

  setSelected(selected: boolean): void {
    this.classList.toggle("is-selected", selected);
    this.terminal?.toggleAttribute("data-selected", selected);
  }

  setFocused(focused: boolean): void {
    this.classList.toggle("is-focused", focused);
    this.toggleAttribute("data-focused", focused);
  }

  setExpanded(expanded: boolean): void {
    this.classList.toggle("is-expanded", expanded);
    this.dataset.expanded = String(expanded);
    this.terminal?.setAttribute("aria-expanded", String(expanded));
    if (this.detailHost) this.detailHost.hidden = !expanded;
  }

  setCompactMomentCount(count: number): void {
    if (this.compactMomentCount === count) return;
    const terminal = this.terminal;
    const cue = terminal?.querySelector<HTMLElement>(".timeline-event-moment-count");
    if (!(terminal && cue)) return;
    const text = count ? `${count} ${count === 1 ? "moment" : "moments"}` : "";
    if (cue.textContent !== text) cue.textContent = text;
    if (cue.hidden === Boolean(count)) cue.hidden = !count;
    if (text) {
      if (terminal.getAttribute("aria-description") !== text)
        terminal.setAttribute("aria-description", text);
    } else if (terminal.hasAttribute("aria-description")) {
      terminal.removeAttribute("aria-description");
    }
  }

  get terminal(): HTMLButtonElement | null {
    return this.querySelector<HTMLButtonElement>(".timeline-event-terminal");
  }

  get detailHost(): HTMLElement | null {
    return this.querySelector<HTMLElement>(".timeline-event-detail");
  }

  override render() {
    const item = this.item;
    if (!item) {
      return noChange;
    }

    const primaryTag = item.tags?.[0];
    const iconName =
      typeof primaryTag === "object" && primaryTag?.icon ? primaryTag.icon : "milestone";
    const media = item.media?.[0];
    const detail =
      Number.isFinite(item.end) && item.endLabel
        ? `${item.startLabel || ""} → ${item.endLabel}`
        : item.startLabel || "";
    const ariaLabel = [item.title || item.id, detail].filter(Boolean).join(", ");
    const detailId = `timeline-event-detail-${item.id}`;

    return html`
      <span class="timeline-event-connector" aria-hidden="true"></span>
      <span class="timeline-event-connector-turn" aria-hidden="true"></span>
      <button
        type="button"
        class="timeline-event-terminal"
        data-id=${item.id}
        aria-label=${ariaLabel}
        aria-controls=${detailId}
        aria-expanded="false"
      >
        <span
          class=${media?.src ? "timeline-event-art" : "timeline-event-dot"}
          aria-hidden="true"
          data-timeline-visual
        >
          ${
            media?.src
              ? html`
                <img
                  class="timeline-event-art-image"
                  src=${timelinePreviewSource(media.src)}
                  alt=""
                  decoding="async"
                  loading="lazy"
                  fetchpriority="low"
                />
                <span class="timeline-event-icon-badge" data-timeline-icon=${iconName}></span>
              `
              : html`<span data-timeline-icon=${iconName}>•</span>`
          }
        </span>
        <span class="timeline-event-copy">
          <strong>${item.title || item.id}</strong>
          <span class="timeline-event-meta">
            <span>${detail}</span>
            <span class="timeline-event-moment-count" hidden aria-hidden="true"></span>
          </span>
        </span>
      </button>
      <section
        id=${detailId}
        class="timeline-event-detail"
        data-occurrence-detail
        aria-label="Occurrence detail"
        hidden
      ></section>
    `;
  }

  override updated(): void {
    const item = this.item;
    if (!item) {
      return;
    }

    this.style.setProperty("--event-color", item.color || "var(--accent)");
    this.dataset.terminalShape = item.terminalShape || "rounded";
    this.dataset.connectorStyle = item.connectorStyle || "solid";
    this.dataset.connectorRouting = item.connectorRouting || "straight";
    this.dataset.connectorEndpoint = item.connectorEndpoint || "none";
    this.dataset.connectorWeight = item.connectorWeight || "normal";

    for (const slot of this.querySelectorAll<HTMLElement>("[data-timeline-icon]")) {
      const iconName = slot.dataset.timelineIcon || "milestone";
      const icon = createIcon(iconName, {
        size: slot.classList.contains("timeline-event-icon-badge") ? 18 : 24,
      });
      slot.replaceChildren(icon);
    }
  }
}

if (typeof customElements !== "undefined" && !customElements.get("luum-event-card")) {
  customElements.define("luum-event-card", LuumEventCardElement);
}
