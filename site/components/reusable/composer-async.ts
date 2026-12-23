/**
 * Pure helpers for host-owned asynchronous suggestions. The composer never fetches: a host
 * (network search, worker, index, model, command registry) pushes results into `suggestions`
 * and `status`. These helpers keep that contract testable without a DOM and let hosts drop
 * stale responses without the component knowing about transport.
 */
import { describeSuggestions } from "./composer-announcements.ts";

export type ComposerStatus = "ready" | "loading" | "error";

export interface LatestOnlyRequest {
  readonly signal: AbortSignal;
  isCurrent(): boolean;
}

/**
 * Host-side sequencing: `begin()` aborts the previous request and returns a token whose
 * `isCurrent()` is false once superseded or cancelled. A provider checks it before assigning
 * results, so an older response can never restore obsolete options.
 */
export function createLatestOnlyGate(): {
  begin(): LatestOnlyRequest;
  cancel(): void;
} {
  let sequence = 0;
  let controller: AbortController | undefined;
  return {
    begin() {
      controller?.abort();
      const own = new AbortController();
      controller = own;
      const id = ++sequence;
      return { signal: own.signal, isCurrent: () => id === sequence && !own.signal.aborted };
    },
    cancel() {
      sequence += 1;
      controller?.abort();
      controller = undefined;
    },
  };
}

export function describeComposerStatus(
  status: ComposerStatus,
  count: number,
  message?: string,
): string {
  if (status === "loading") return "Loading suggestions";
  if (status === "error") return message || "Suggestions failed to load";
  return describeSuggestions(count);
}
