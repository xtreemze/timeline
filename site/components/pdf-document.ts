import { GlobalWorkerOptions, getDocument, type PDFPageProxy } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.mjs?url";

// Loaded only when a PDF is opened; share the same worker as evidence extraction.
export function loadPdfDocument(src: string) {
  GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  return getDocument({ url: src });
}

// The scratch canvas is a render buffer, not UI. Keep the displayed surface
// stable while PDF.js rasterizes a sharper page.
export function renderPdfToCanvas(page: PDFPageProxy, scale: number) {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    return { canvas, task: page.render({ canvas, viewport }) };
  } catch (error) {
    canvas.width = canvas.height = 0;
    throw error;
  }
}
