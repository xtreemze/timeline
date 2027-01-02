import { css, html, LitElement, nothing, type PropertyValues, svg } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { embedThemeStyles } from "./embed-theme.ts";
import { runScopedViewTransition } from "./project-site-motion.ts";

export interface EmbedGraphNode {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
  readonly color?: string;
  readonly position?: Readonly<{ x: number; y: number }>;
}

export interface EmbedGraphEdge {
  readonly id: string;
  readonly sourceId: string;
  readonly targetId: string;
  readonly label?: string;
  readonly color?: string;
}

type ResolvedNode = EmbedGraphNode & { readonly position: Readonly<{ x: number; y: number }> };

/** Half the largest node, so a node placed near an edge moves in and is not cut off. */
const NODE_REACH = Object.freeze({ x: 76, y: 48 });

/** Keeps a percentage position at least `reach` pixels inside a surface `size` pixels long. */
const clampPosition = (value: number, reach: number, size: number): number => {
  const margin = size > 0 ? Math.min(50, Math.max(8, (reach / size) * 100)) : 8;
  return Math.min(100 - margin, Math.max(margin, value));
};

export class LuumEmbedGraphElement extends LitElement {
  static properties = {
    nodes: { attribute: false },
    edges: { attribute: false },
    selectedId: { type: String, attribute: "selected-id" },
    ariaLabel: { type: String, attribute: "aria-label" },
    size: { state: true },
  };

  static styles = [
    embedThemeStyles,
    css`
      :host {
        display: block;
        min-inline-size: 0;
      }

      [part="surface"] {
        position: relative;
        min-block-size: var(--luum-embed-graph-height, 22rem);
        overflow: hidden;
        border: 2px solid var(--_luum-line);
        border-radius: var(--_luum-radius);
        background: var(--_luum-paper);
        box-shadow: var(--_luum-shadow);
      }

      svg {
        position: absolute;
        inset: 0;
        inline-size: 100%;
        block-size: 100%;
        pointer-events: none;
      }

      [part="edge"] {
        stroke: var(--edge-color, color-mix(in srgb, var(--_luum-line) 52%, transparent));
        stroke-width: 1.5;
      }

      [part="edge-label"] {
        fill: var(--_luum-muted);
        font: 700 3px var(--luum-embed-font, system-ui, sans-serif);
        paint-order: stroke;
        stroke: var(--_luum-paper);
        stroke-width: 1.2px;
      }

      [part="node"] {
        position: absolute;
        translate: -50% -50%;
        display: grid;
        gap: 0.15rem;
        min-inline-size: 5.5rem;
        box-sizing: border-box;
        max-inline-size: 9rem;
        overflow-wrap: anywhere;
        min-block-size: 44px;
        padding: 0.55rem 0.65rem;
        border: 2px solid var(--node-color, var(--_luum-line));
        border-radius: var(--_luum-radius);
        background: color-mix(in srgb, var(--node-color, var(--_luum-panel)) 12%, var(--_luum-paper));
        color: inherit;
        box-shadow: 3px 3px 0 color-mix(in srgb, var(--_luum-line) 75%, transparent);
        text-align: center;
        cursor: pointer;
        view-transition-name: match-element;
      }

      [part="node"][aria-pressed="true"] {
        border-color: var(--node-color, var(--_luum-accent));
        box-shadow:
          inset 0 3px 0 var(--node-color, var(--_luum-accent)),
          3px 3px 0 var(--_luum-line);
      }

      [part="empty"] {
        margin: 0;
        padding: 1rem;
        color: var(--_luum-muted);
      }

      [part="node-label"] {
        font-size: 0.84rem;
        font-weight: 900;
        line-height: 1.05;
      }

      [part="node-detail"] {
        color: var(--_luum-muted);
        font-size: 0.7rem;
        line-height: 1.2;
      }
    `,
  ];

  declare nodes: readonly EmbedGraphNode[];
  declare edges: readonly EmbedGraphEdge[];
  declare selectedId: string;
  declare ariaLabel: string;
  declare private size: Readonly<{ width: number; height: number }>;
  private observer: ResizeObserver | null = null;
  private animateSelection = false;

  constructor() {
    super();
    this.nodes = [];
    this.edges = [];
    this.selectedId = "";
    this.ariaLabel = "Relationship graph";
    this.size = Object.freeze({ width: 0, height: 0 });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width === this.size.width && height === this.size.height) return;
      this.size = Object.freeze({ width, height });
    });
    this.observer.observe(this);
  }

  override disconnectedCallback(): void {
    this.observer?.disconnect();
    this.observer = null;
    super.disconnectedCallback();
  }

  private resolvedPosition(
    node: EmbedGraphNode,
    index: number,
  ): Readonly<{ x: number; y: number }> {
    const angle = (index / Math.max(1, this.nodes.length)) * Math.PI * 2 - Math.PI / 2;
    const { x, y } = node.position ?? {
      x: 50 + Math.cos(angle) * 34,
      y: 50 + Math.sin(angle) * 32,
    };
    return Object.freeze({
      x: clampPosition(x, NODE_REACH.x, this.size.width),
      y: clampPosition(y, NODE_REACH.y, this.size.height),
    });
  }

  private selectNode(id: string): void {
    if (!this.isConnected || id === this.selectedId || !this.nodes.some((node) => node.id === id)) {
      return;
    }

    this.animateSelection = true;
    this.selectedId = id;
    this.dispatchEvent(
      new CustomEvent("luum-embed-select", {
        bubbles: true,
        composed: true,
        detail: Object.freeze({ kind: "graph", id }),
      }),
    );
  }

  protected override scheduleUpdate(): void | Promise<unknown> {
    if (!this.animateSelection) return super.scheduleUpdate();
    this.animateSelection = false;

    // Only the render is deferred. Its snapshot uses the latest host properties.
    const surface = this.renderRoot.querySelector<HTMLElement>('[part="surface"]');
    return runScopedViewTransition(surface, async () => {
      await super.scheduleUpdate();
    });
  }

  protected override update(changed: PropertyValues<this>): void {
    const focused = changed.has("nodes") ? this.shadowRoot?.activeElement : null;
    super.update(changed);

    // Moving a keyed button can blur it. Restore focus only if that button survived
    // and focus fell back to the document, so host-directed focus still wins.
    if (
      focused instanceof HTMLButtonElement &&
      focused.isConnected &&
      this.ownerDocument.activeElement === this.ownerDocument.body
    ) {
      focused.focus({ preventScroll: true });
    }
  }

  protected override render() {
    const resolved: readonly ResolvedNode[] = this.nodes.map((node, index) =>
      Object.freeze({ ...node, position: this.resolvedPosition(node, index) }),
    );
    if (!resolved.length) {
      return html`<div part="surface" role="group" aria-label=${this.ariaLabel}>
        <p part="empty">No relationships to show</p>
      </div>`;
    }
    const byId = new Map(resolved.map((node) => [node.id, node] as const));

    return html`
      <div part="surface" role="group" aria-label=${this.ariaLabel}>
        <svg viewBox="0 0 100 100" aria-hidden="true" preserveAspectRatio="none">
          ${this.edges.map((edge) => {
            const source = byId.get(edge.sourceId);
            const target = byId.get(edge.targetId);
            if (!(source && target)) return nothing;
            const midX = (source.position.x + target.position.x) / 2;
            const midY = (source.position.y + target.position.y) / 2;
            return svg`
              <line
                part="edge"
                x1=${source.position.x}
                y1=${source.position.y}
                x2=${target.position.x}
                y2=${target.position.y}
                style=${edge.color ? `--edge-color:${edge.color}` : nothing}
              ></line>
              ${
                edge.label
                  ? svg`<text part="edge-label" x=${midX} y=${midY - 1} text-anchor="middle">${edge.label}</text>`
                  : nothing
              }
            `;
          })}
        </svg>
        ${repeat(
          resolved,
          (node) => node.id,
          (node) => html`
            <button
              part="node"
              type="button"
              aria-pressed=${this.selectedId === node.id ? "true" : "false"}
              style=${`left:${String(node.position.x)}%;top:${String(node.position.y)}%;${
                node.color ? `--node-color:${node.color};` : ""
              }`}
              @click=${() => this.selectNode(node.id)}
            >
              <span part="node-label">${node.label}</span>
              ${node.detail ? html`<span part="node-detail">${node.detail}</span>` : nothing}
            </button>
          `,
        )}
      </div>
    `;
  }
}
