/** Shared presentation-only health state for the geographic and structure Deck surfaces. */
export type WorldRendererState = "initializing" | "ready" | "failed";

export class WorldRendererHealth {
  #state: WorldRendererState = "initializing";
  #disposed = false;
  #notice: HTMLElement | null = null;

  constructor(
    readonly parent: HTMLElement | undefined,
    readonly onStateChange?: (state: WorldRendererState) => void,
    readonly browseObjects?: () => void,
  ) {
    this.#publish();
  }

  #publish(): void {
    this.parent?.setAttribute("data-world-renderer-state", this.#state);
    this.onStateChange?.(this.#state);
  }

  ready(): void {
    if (this.#disposed || this.#state !== "initializing") return;
    this.#state = "ready";
    this.#publish();
  }

  recover(): void {
    if (this.#disposed) return;
    this.#state = "initializing";
    this.parent?.removeAttribute("data-world-renderer");
    this.parent?.setAttribute("data-world-renderer-recovery", "webgl");
    this.#publish();
  }

  fail(): void {
    if (this.#disposed || this.#state === "failed") return;
    this.#state = "failed";
    const doc = this.parent?.ownerDocument;
    if (doc && this.parent) {
      const notice = doc.createElement("div");
      notice.className = "world-renderer-notice";
      const message = doc.createElement("p");
      message.setAttribute("role", "alert");
      message.textContent = "Graphics unavailable. Continue using the timeline, or try a browser with graphics acceleration enabled.";
      notice.append(message);
      if (this.browseObjects) {
        const browse = doc.createElement("button");
        browse.type = "button";
        browse.textContent = "Browse world objects";
        browse.addEventListener("click", this.browseObjects);
        notice.append(browse);
      }
      this.parent.append(notice);
      this.#notice = notice;
    }
    this.#publish();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#notice?.remove();
    this.#notice = null;
    this.parent?.removeAttribute("data-world-renderer-state");
    this.parent?.removeAttribute("data-world-renderer-recovery");
    this.parent?.removeAttribute("data-world-renderer");
  }
}
