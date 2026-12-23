/**
 * Deterministic delayed provider for the component lab. Lives outside the reusable composer on
 * purpose: the component never fetches, the host sequences requests with a latest-only gate.
 * One-character queries answer slowly and longer ones quickly, so responses arrive out of order.
 */
import type { ComposerOption } from "./components/reusable/composer.ts";
import type { ComposerStatus } from "./components/reusable/composer-async.ts";
import { createLatestOnlyGate } from "./components/reusable/composer-async.ts";

export interface AsyncComposerHost extends HTMLElement {
  suggestions: readonly ComposerOption[];
  status: ComposerStatus;
  statusMessage: string;
}

const CATALOGUE: readonly ComposerOption[] = Object.freeze(
  ["Ada Lovelace", "Adjacency matrix", "Analytical Engine", "Babbage", "Bernoulli numbers"].map(
    (label) =>
      Object.freeze({ id: label.toLowerCase().replaceAll(" ", "-"), label, detail: "Lab" }),
  ),
);

export const SLOW_MS = 250;
export const FAST_MS = 30;

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("aborted", "AbortError"));
    });
  });
}

export function attachAsyncProvider(host: AsyncComposerHost): void {
  const gate = createLatestOnlyGate();
  host.addEventListener("composer-input", (event) => {
    if (!(event instanceof CustomEvent)) return;
    const query = String(event.detail.value).trim().toLowerCase();
    const request = gate.begin();
    if (!query) {
      gate.cancel();
      host.suggestions = Object.freeze([]);
      host.status = "ready";
      return;
    }
    host.status = "loading";
    void (async () => {
      try {
        await wait(query.length === 1 ? SLOW_MS : FAST_MS, request.signal);
        if (!request.isCurrent()) return;
        if (query === "error") {
          host.suggestions = Object.freeze([]);
          host.statusMessage = "Lab provider failed";
          host.status = "error";
          return;
        }
        host.suggestions = Object.freeze(
          CATALOGUE.filter((option) => option.label.toLowerCase().includes(query)),
        );
        host.status = "ready";
      } catch {
        // Superseded or cancelled: a newer request owns the status.
      }
    })();
  });
}
