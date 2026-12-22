import { createEvidenceTranscriptView } from "./evidence-transcript-view.ts";
import "./media-explorer.css";
import { ReusableMediaViewerElement } from "./reusable/media-viewer.ts";

class EvidenceMediaViewerElement extends ReusableMediaViewerElement {}
if (!customElements.get("luum-evidence-viewer")) {
  customElements.define("luum-evidence-viewer", EvidenceMediaViewerElement);
}

export interface MediaExplorerInput {
  readonly kind: "image" | "pdf" | "audio";
  readonly title: string;
  readonly src?: string;
  readonly blob?: Blob;
  readonly fileName?: string;
  readonly initialPage?: number;
}

/** One native top-layer dialog owns the expanded media interaction. */
export function openMediaExplorer(input: MediaExplorerInput): void {
  const src = input.blob ? URL.createObjectURL(input.blob) : input.src;
  if (!src) return;
  document.querySelector<HTMLDialogElement>(".media-explorer[open]")?.close();
  const dialog = document.createElement("dialog");
  dialog.className = "media-explorer";
  dialog.setAttribute("aria-label", input.title);
  const header = document.createElement("header");
  const heading = document.createElement("h2");
  heading.className = "media-explorer-title";
  heading.textContent = input.title;
  heading.title = input.title;
  const original = document.createElement("a");
  original.href = src;
  if (input.blob) {
    original.download = input.fileName || input.title;
    original.textContent = "Download";
  } else {
    original.target = "_blank";
    original.rel = "noopener noreferrer";
    original.textContent = "Original";
  }
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "Close";
  close.setAttribute("aria-label", "Close viewer");
  close.autofocus = true;
  close.addEventListener("click", () => dialog.close());
  header.append(heading, original, close);

  if (input.kind === "audio") {
    dialog.append(header, createEvidenceTranscriptView(src, input.title));
  } else {
    const viewer = document.createElement("luum-evidence-viewer") as EvidenceMediaViewerElement;
    viewer.setAttribute("fill", "");
    viewer.kind = input.kind;
    viewer.initialPage = input.initialPage ?? 1;
    viewer.src = src;
    viewer.alt = input.title;
    viewer.maxZoom = 8;
    dialog.append(header, viewer);
  }
  dialog.addEventListener("keydown", (event) => {
    // Let the browser handle Tab and Escape (native modal semantics), but do
    // not let timeline/reader shortcuts also consume keys in the explorer.
    event.stopPropagation();
  });
  dialog.addEventListener(
    "close",
    () => {
      dialog.remove();
      if (input.blob) URL.revokeObjectURL(src);
    },
    { once: true },
  );
  document.body.append(dialog);
  dialog.showModal();
}
