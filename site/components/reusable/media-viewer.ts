import { css, html, LitElement, nothing } from "lit";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";

export interface MediaViewerZoomDetail {
  readonly zoom: number;
}

type Point = Readonly<{ x: number; y: number }>;

const ZOOM_STEPS = Object.freeze([0.5, 0.75, 1, 1.25, 1.5, 2, 3] as const);
const RESET_ZOOM = 1;
const KEYBOARD_PAN_PX = 36;
const DOUBLE_TAP_MAX_DELAY_MS = 320;
const DOUBLE_TAP_MAX_DISTANCE_PX = 28;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

/**
 * Domain-neutral zoomable image and PDF viewer.
 *
 * Owns pointer, pinch, wheel and keyboard image navigation. It intentionally
 * has no dependency on host selection, sequencing or app state.
 */
export class ReusableMediaViewerElement extends LitElement {
  static override properties = {
    src: { type: String },
    kind: { type: String },
    page: { state: true },
    pageCount: { state: true },
    status: { state: true },
    alt: { type: String },
    caption: { type: String },
    minZoom: { type: Number, attribute: "min-zoom" },
    maxZoom: { type: Number, attribute: "max-zoom" },
    zoom: { state: true },
  };

  static override styles = css`
    :host { display:block; min-inline-size:0; font:inherit; color:inherit }
    :host([fill]) { block-size:100%; min-block-size:0 }
    :host([fill]) figure { display:flex; flex-direction:column; block-size:100% }
    :host([fill]) .viewport { flex:1; block-size:auto }
    figure { display:grid; gap:.45rem; margin:0; min-inline-size:0 }
    .viewport {
      position:relative; display:grid; place-items:center; min-block-size:0;
      block-size:var(--media-viewer-viewport-height,var(--media-viewer-max-height,min(70dvh,32rem)));
      overflow:hidden; border-radius:var(--media-viewer-radius,.55rem);
      background:var(--media-viewer-surface,color-mix(in srgb,CanvasText 5%,Canvas));
      touch-action:none; user-select:none; overscroll-behavior:contain; cursor:grab;
      color:inherit;
    }
    .viewport:focus-visible { outline:2px solid var(--media-viewer-focus,Highlight); outline-offset:2px }
    .viewport:active { cursor:grabbing }
    img, canvas {
      position:absolute; inset:0; display:block; inline-size:100%; block-size:100%;
      object-fit:contain; transform:translate(var(--media-pan-x,0),var(--media-pan-y,0)) scale(var(--media-zoom,1));
      transform-origin:center; will-change:transform; pointer-events:none;
    }
    figcaption { color:var(--media-viewer-muted,GrayText); font-size:.82em }
    .controls { display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:.4rem }
    .page-controls, .zoom-controls { display:flex; align-items:center; gap:.3rem }
    input { inline-size:4ch; min-block-size:44px; font:inherit; color:CanvasText; background:Canvas; text-align:center; border:1px solid GrayText; border-radius:.35rem }
    .status { padding:.5rem; text-align:center; z-index:1; background:Canvas; color:CanvasText; border-radius:.35rem }
    button:disabled { opacity:.5 }
    button {
      min-inline-size:var(--media-viewer-target-size,44px); min-block-size:var(--media-viewer-target-size,44px);
      border:1px solid color-mix(in srgb,CanvasText 18%,Canvas); border-radius:.45rem;
      background:Canvas; color:CanvasText; font:inherit;
    }
    output { min-inline-size:4ch; text-align:center; font-variant-numeric:tabular-nums }
    @media (pointer:coarse) { button { min-inline-size:48px; min-block-size:48px } }
  `;

  declare src: string;
  declare kind: "image" | "pdf";
  declare page: number;
  initialPage = 1;
  declare pageCount: number;
  declare status: string;
  declare alt: string;
  declare caption: string;
  declare minZoom: number;
  declare maxZoom: number;
  declare zoom: number;

  private pdfLoading: PDFDocumentLoadingTask | null = null;
  private pdf: PDFDocumentProxy | null = null;
  private pdfRender: RenderTask | null = null;
  private documentVersion = 0;
  private renderVersion = 0;
  private renderTimer = 0;
  private resizeObserver: ResizeObserver | null = null;
  private observedViewport: HTMLElement | null = null;
  private tapEligible = false;
  private panX = 0;
  private panY = 0;
  private readonly pointers = new Map<number, Point>();
  private pinchDistance = 0;
  private pinchCenter: Point | null = null;
  private lastTap: Readonly<{ x: number; y: number; at: number }> | null = null;

  constructor() {
    super();
    this.src = "";
    this.kind = "image";
    this.page = 1;
    this.pageCount = 0;
    this.status = "";
    this.alt = "";
    this.caption = "";
    this.minZoom = 0.5;
    this.maxZoom = 3;
    this.zoom = RESET_ZOOM;
  }

  private get viewport(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(".viewport");
  }

  private syncTransform(): void {
    const image = this.renderRoot.querySelector<HTMLElement>("img, canvas");
    if (!image) return;
    image.style.setProperty("--media-zoom", String(this.zoom));
    image.style.setProperty("--media-pan-x", `${this.panX}px`);
    image.style.setProperty("--media-pan-y", `${this.panY}px`);
  }

  private clampPan(viewport: HTMLElement | null = this.viewport): void {
    if (!viewport || this.zoom <= RESET_ZOOM + 0.001) {
      this.panX = 0;
      this.panY = 0;
      return;
    }
    const image = this.renderRoot.querySelector<HTMLImageElement>("img");
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>("canvas");
    const width = image?.naturalWidth || canvas?.width || viewport.clientWidth;
    const height = image?.naturalHeight || canvas?.height || viewport.clientHeight;
    const fit = Math.min(viewport.clientWidth / width, viewport.clientHeight / height);
    const maxX = Math.max(0, (width * fit * this.zoom - viewport.clientWidth) / 2);
    const maxY = Math.max(0, (height * fit * this.zoom - viewport.clientHeight) / 2);
    this.panX = clamp(this.panX, -maxX, maxX);
    this.panY = clamp(this.panY, -maxY, maxY);
  }

  private setPan(x: number, y: number, viewport: HTMLElement | null = this.viewport): void {
    this.panX = x;
    this.panY = y;
    this.clampPan(viewport);
    this.syncTransform();
  }

  private setZoom(
    next: number,
    viewport: HTMLElement | null = this.viewport,
    focal: Point | null = null,
  ): void {
    const minimum = Math.min(this.minZoom, this.maxZoom);
    const maximum = Math.max(this.minZoom, this.maxZoom);
    const previous = this.zoom;
    const zoom = clamp(next, minimum, maximum);
    if (Math.abs(previous - zoom) < 0.0001) {
      this.clampPan(viewport);
      this.syncTransform();
      return;
    }
    if (viewport && focal && previous > 0) {
      const rect = viewport.getBoundingClientRect();
      const focalX = focal.x - rect.left - rect.width / 2;
      const focalY = focal.y - rect.top - rect.height / 2;
      const ratio = zoom / previous;
      this.panX = focalX - ratio * (focalX - this.panX);
      this.panY = focalY - ratio * (focalY - this.panY);
    }
    this.zoom = zoom;
    this.schedulePdfRender();
    this.clampPan(viewport);
    this.syncTransform();
    this.dispatchEvent(
      new CustomEvent<MediaViewerZoomDetail>("media-viewer-zoom", {
        bubbles: true,
        composed: true,
        detail: Object.freeze({ zoom }),
      }),
    );
  }

  resetView(): void {
    this.zoom = RESET_ZOOM;
    this.panX = 0;
    this.panY = 0;
    for (const id of this.pointers.keys()) {
      if (this.viewport?.hasPointerCapture(id)) this.viewport.releasePointerCapture(id);
    }
    this.pointers.clear();
    this.lastTap = null;
    this.tapEligible = false;
    this.schedulePdfRender();
    this.pinchDistance = 0;
    this.pinchCenter = null;
    this.syncTransform();
  }

  private stepZoom(delta: number): void {
    const steps = [...new Set([this.minZoom, ...ZOOM_STEPS, 4, 6, 8, this.maxZoom])]
      .filter((step) => step >= this.minZoom && step <= this.maxZoom)
      .sort((a, b) => a - b);
    if (!steps.length) {
      this.setZoom(this.zoom + delta * 0.25);
      return;
    }
    const target =
      delta > 0
        ? (steps.find((value) => value > this.zoom + 0.001) ?? steps.at(-1) ?? this.maxZoom)
        : ([...steps].reverse().find((value) => value < this.zoom - 0.001) ??
          steps[0] ??
          this.minZoom);
    this.setZoom(target);
  }

  private pinchMetrics(): Readonly<{ distance: number; center: Point }> | null {
    const points = [...this.pointers.values()];
    if (points.length < 2) return null;
    const first = points[0];
    const second = points[1];
    if (!(first && second)) return null;
    const dx = second.x - first.x;
    const dy = second.y - first.y;
    return Object.freeze({
      distance: Math.hypot(dx, dy),
      center: Object.freeze({ x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 }),
    });
  }

  private onPointerDown(event: PointerEvent): void {
    if (!this.src || event.ctrlKey || event.button !== 0) return;
    const viewport = event.currentTarget;
    if (!(viewport instanceof HTMLElement)) return;
    event.preventDefault();
    event.stopPropagation();
    this.tapEligible = this.pointers.size === 0;
    viewport.focus({ preventScroll: true });
    try {
      viewport.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events may not own native capture.
    }
    this.pointers.set(event.pointerId, Object.freeze({ x: event.clientX, y: event.clientY }));
    const metrics = this.pinchMetrics();
    if (metrics) {
      this.tapEligible = false;
      this.lastTap = null;
      this.pinchDistance = Math.max(1, metrics.distance);
      this.pinchCenter = metrics.center;
    }
  }

  private onPointerMove(event: PointerEvent): void {
    const previous = this.pointers.get(event.pointerId);
    if (!previous) return;
    const viewport = event.currentTarget;
    if (!(viewport instanceof HTMLElement)) return;
    event.stopPropagation();
    if (Math.hypot(event.clientX - previous.x, event.clientY - previous.y) > 2) {
      this.tapEligible = false;
      this.lastTap = null;
    }
    this.pointers.set(event.pointerId, Object.freeze({ x: event.clientX, y: event.clientY }));
    const metrics = this.pinchMetrics();
    if (metrics) {
      event.preventDefault();
      const previousCenter = this.pinchCenter ?? metrics.center;
      this.panX += metrics.center.x - previousCenter.x;
      this.panY += metrics.center.y - previousCenter.y;
      const ratio = this.pinchDistance > 0 ? metrics.distance / this.pinchDistance : 1;
      this.setZoom(this.zoom * ratio, viewport, metrics.center);
      this.pinchDistance = Math.max(1, metrics.distance);
      this.pinchCenter = metrics.center;
      return;
    }
    if (this.zoom > RESET_ZOOM + 0.001) {
      event.preventDefault();
      this.setPan(
        this.panX + event.clientX - previous.x,
        this.panY + event.clientY - previous.y,
        viewport,
      );
    }
  }

  private releasePointer(event: PointerEvent): void {
    const viewport = event.currentTarget;
    if (!(viewport instanceof HTMLElement)) return;
    if (!this.pointers.delete(event.pointerId)) return;
    event.stopPropagation();
    try {
      if (viewport.hasPointerCapture(event.pointerId))
        viewport.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore capture differences for synthetic or cancelled pointers.
    }
    const metrics = this.pinchMetrics();
    this.pinchDistance = metrics ? Math.max(1, metrics.distance) : 0;
    this.pinchCenter = metrics?.center ?? null;
    if (event.type === "pointercancel" || event.type === "lostpointercapture") {
      // An interrupted gesture is not a tap, so it must not pair with the next one.
      this.lastTap = null;
    }
    if (
      event.type === "pointerup" &&
      event.pointerType === "touch" &&
      this.pointers.size === 0 &&
      this.tapEligible
    ) {
      const now = Date.now();
      const previous = this.lastTap;
      if (
        previous &&
        now - previous.at <= DOUBLE_TAP_MAX_DELAY_MS &&
        Math.hypot(event.clientX - previous.x, event.clientY - previous.y) <=
          DOUBLE_TAP_MAX_DISTANCE_PX
      ) {
        this.lastTap = null;
        this.setZoom(this.zoom > RESET_ZOOM + 0.001 ? RESET_ZOOM : 2, viewport, {
          x: event.clientX,
          y: event.clientY,
        });
      } else {
        this.lastTap = Object.freeze({ x: event.clientX, y: event.clientY, at: now });
      }
    }
  }

  private onWheel(event: WheelEvent): void {
    if (!this.src) return;
    const viewport = event.currentTarget;
    if (!(viewport instanceof HTMLElement)) return;
    event.preventDefault();
    event.stopPropagation();
    const unit =
      event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? Math.max(1, viewport.clientHeight)
          : 1;
    this.setZoom(this.zoom * Math.exp(-event.deltaY * unit * 0.0015), viewport, {
      x: event.clientX,
      y: event.clientY,
    });
  }

  private onDoubleClick(event: MouseEvent): void {
    event.preventDefault();
    this.setZoom(this.zoom > RESET_ZOOM + 0.001 ? RESET_ZOOM : 2, this.viewport, {
      x: event.clientX,
      y: event.clientY,
    });
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      this.stepZoom(1);
      return;
    }
    if (event.key === "-" || event.key === "_") {
      event.preventDefault();
      this.stepZoom(-1);
      return;
    }
    if (event.key === "0" || (event.key === "Escape" && this.zoom !== RESET_ZOOM)) {
      event.preventDefault();
      this.resetView();
      return;
    }
    if (this.kind === "pdf" && (event.key === "PageUp" || event.key === "PageDown")) {
      event.preventDefault();
      this.goToPage(this.page + (event.key === "PageUp" ? -1 : 1));
      return;
    }
    if (this.zoom <= RESET_ZOOM + 0.001) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      this.setPan(this.panX + KEYBOARD_PAN_PX, this.panY);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      this.setPan(this.panX - KEYBOARD_PAN_PX, this.panY);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      this.setPan(this.panX, this.panY + KEYBOARD_PAN_PX);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      this.setPan(this.panX, this.panY - KEYBOARD_PAN_PX);
    }
  }

  private disposePdf(): void {
    this.documentVersion++;
    this.renderVersion++;
    window.clearTimeout(this.renderTimer);
    this.renderTimer = 0;
    this.pdfRender?.cancel();
    this.pdfRender = null;
    void this.pdfLoading?.destroy().catch(() => undefined);
    this.pdfLoading = null;
    this.pdf = null;
    // The canvas can remain reachable from an embedded viewer after detaching.
    // Release its backing store rather than waiting for the element to be GC'd.
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>("canvas");
    if (canvas) canvas.width = canvas.height = 0;
  }

  private async openPdf(): Promise<void> {
    const version = this.documentVersion;
    this.page = 1;
    this.pageCount = 0;
    this.status = "Loading PDF…";
    try {
      const { loadPdfDocument } = await import("../pdf-document.ts");
      if (version !== this.documentVersion || !this.isConnected) return;
      this.pdfLoading = loadPdfDocument(this.src);
      const pdf = await this.pdfLoading.promise;
      if (version !== this.documentVersion || !this.isConnected) return;
      this.pdf = pdf;
      this.pageCount = pdf.numPages;
      this.page = Number.isSafeInteger(this.initialPage)
        ? clamp(this.initialPage, 1, this.pageCount)
        : 1;
      await this.renderPdfPage();
    } catch {
      if (version === this.documentVersion) {
        this.disposePdf();
        this.status = "Unable to display this PDF. Open or download the original file.";
      }
    }
  }

  private schedulePdfRender(): void {
    if (!this.pdf) return;
    window.clearTimeout(this.renderTimer);
    // Keep gestures immediate; sharpen the visible page after the zoom settles.
    this.renderTimer = window.setTimeout(() => {
      this.renderTimer = 0;
      void this.renderPdfPage();
    }, 180);
  }

  private async renderPdfPage(): Promise<void> {
    const pdf = this.pdf;
    if (!pdf) return;
    const version = ++this.renderVersion;
    this.pdfRender?.cancel();
    this.pdfRender = null;
    let scratch: HTMLCanvasElement | null = null;
    let task: RenderTask | null = null;
    try {
      const page = await pdf.getPage(this.page);
      const { renderPdfToCanvas } = await import("../pdf-document.ts");
      await this.updateComplete;
      if (version !== this.renderVersion || !this.isConnected) return;
      const canvas = this.renderRoot.querySelector<HTMLCanvasElement>("canvas");
      const viewport = this.viewport;
      if (!(canvas && viewport)) return;
      const base = page.getViewport({ scale: 1 });
      const fit = Math.min(viewport.clientWidth / base.width, viewport.clientHeight / base.height);
      const scale = Math.min(
        Math.max(1, fit * this.zoom * window.devicePixelRatio),
        4096 / Math.max(base.width, base.height),
        Math.sqrt(12_000_000 / (base.width * base.height)),
      );
      const rendered = renderPdfToCanvas(page, scale);
      scratch = rendered.canvas;
      task = rendered.task;
      this.pdfRender = task;
      await task.promise;
      if (version !== this.renderVersion || !this.isConnected) return;
      canvas.width = scratch.width;
      canvas.height = scratch.height;
      canvas.getContext("2d")?.drawImage(scratch, 0, 0);
      this.status = "";
      this.clampPan();
      this.syncTransform();
    } catch {
      if (version === this.renderVersion)
        this.status = "Unable to render this page. Open or download the original file.";
    } finally {
      // Only clear our own task: a new page or zoom can supersede this render.
      // PDF.js has finished (or acknowledged cancellation) before releasing the raster.
      if (this.pdfRender === task) this.pdfRender = null;
      if (scratch) scratch.width = scratch.height = 0;
    }
  }

  private goToPage(page: number): void {
    if (!(Number.isFinite(page) && this.pageCount)) return;
    const next = clamp(Math.trunc(page), 1, this.pageCount);
    if (next === this.page) return;
    this.page = next;
    this.resetView();
    window.clearTimeout(this.renderTimer);
    this.status = "Loading page…";
    void this.renderPdfPage();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.requestUpdate("src");
  }

  override disconnectedCallback(): void {
    this.disposePdf();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.observedViewport = null;
    this.pointers.clear();
    super.disconnectedCallback();
  }

  protected override updated(changed: Map<PropertyKey, unknown>): void {
    // Lit can finish a queued update after an already-connected host is removed.
    // Reconnect requests a fresh source update; do not observe a detached node.
    if (!this.isConnected) return;
    if (changed.has("src") || changed.has("kind")) {
      this.disposePdf();
      this.resetView();
      this.status = "";
      if (this.kind === "pdf" && this.src) void this.openPdf();
    }
    const viewport = this.viewport;
    if (viewport !== this.observedViewport) {
      this.resizeObserver?.disconnect();
      this.observedViewport = viewport;
      if (viewport) {
        this.resizeObserver ??= new ResizeObserver(() => {
          this.clampPan();
          this.syncTransform();
          this.schedulePdfRender();
        });
        this.resizeObserver.observe(viewport);
      }
    }
    this.syncTransform();
  }

  override render() {
    if (!this.src) return nothing;
    const pdf = this.kind === "pdf";
    const mediaLabel = pdf ? "PDF" : "Image";
    const zoomLabel = `${Math.round(this.zoom * 100)}%`;
    return html`
      <figure part="figure">
        <div
          class="viewport"
          part="viewport"
          tabindex="0"
          role="group"
          aria-label=${`${mediaLabel} viewer. Drag to pan when zoomed; pinch, wheel, plus or minus to zoom; zero resets.`}
          aria-keyshortcuts="+ - 0 ArrowLeft ArrowRight ArrowUp ArrowDown"
          @pointerdown=${this.onPointerDown}
          @pointermove=${this.onPointerMove}
          @pointerup=${this.releasePointer}
          @pointercancel=${this.releasePointer}
          @lostpointercapture=${this.releasePointer}
          @wheel=${this.onWheel}
          @dblclick=${this.onDoubleClick}
          @keydown=${(event: KeyboardEvent) => {
            this.onKeyDown(event);
            if (event.defaultPrevented) event.stopPropagation();
          }}
        >
          ${
            pdf
              ? html`<canvas part="page" style=${this.status ? "visibility:hidden" : ""} role="img" aria-label=${`${this.alt || "PDF"} — page ${this.page}`}></canvas>`
              : html`<img part="image" src=${this.src} alt=${this.alt} decoding="async" draggable="false"
                @load=${() => {
                  this.clampPan();
                  this.syncTransform();
                }}
                @error=${() => {
                  this.status = "Unable to display this image.";
                }} />`
          }
          ${this.status ? html`<span class="status" role="status">${this.status}</span>` : nothing}
        </div>
        ${this.caption ? html`<figcaption part="caption">${this.caption}</figcaption>` : nothing}
        <div class="controls" part="controls" role="group" aria-label="Media controls">
          ${
            pdf
              ? html`
            <div class="page-controls" role="group" aria-label="PDF pages">
              <button type="button" aria-label="Previous page" ?disabled=${this.page <= 1} @click=${() => this.goToPage(this.page - 1)}>‹</button>
              <input type="number" aria-label="Page number" min="1" max=${this.pageCount || 1}
                .value=${String(this.page)} ?disabled=${!this.pageCount}
                @change=${(event: Event) => {
                  const input = event.target as HTMLInputElement;
                  this.goToPage(input.valueAsNumber);
                  input.value = String(this.page);
                }}
                @keydown=${(event: KeyboardEvent) => {
                  if (event.key === "Enter") (event.target as HTMLInputElement).blur();
                }} />
              <span aria-live="polite">/ ${this.pageCount || "…"}</span>
              <button type="button" aria-label="Next page" ?disabled=${this.page >= this.pageCount} @click=${() => this.goToPage(this.page + 1)}>›</button>
            </div>`
              : nothing
          }
          <div class="zoom-controls" role="group" aria-label=${`${mediaLabel} zoom`}>
          <button type="button" part="zoom-out" aria-label=${`Zoom ${pdf ? "PDF" : "image"} out`} @click=${() => this.stepZoom(-1)}
            ?disabled=${this.zoom <= this.minZoom + 0.001}>−</button>
          <output part="zoom-level" aria-live="polite">${zoomLabel}</output>
          <button type="button" part="zoom-in" aria-label=${`Zoom ${pdf ? "PDF" : "image"} in`} @click=${() => this.stepZoom(1)}
            ?disabled=${this.zoom >= this.maxZoom - 0.001}>+</button>
          <button type="button" aria-label="Fit to view" @click=${this.resetView}>Fit</button>
          </div>
        </div>
      </figure>
    `;
  }
}
