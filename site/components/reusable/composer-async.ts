/**
 * Pure helpers for host-owned asynchronous suggestions. The composer never fetches: a host
 * (network search, worker, index, model, command registry) pushes results into `suggestions`
 * and `status`. These helpers keep that contract testable without a DOM and let hosts drop
 * stale responses without the component knowing about transport.
 */
import { describeSuggestions } from "./composer-announcements.ts";

export type ComposerStatus = "ready" | "loading" | "error";

export interface ActiveCandidate {
  readonly id: string;
  readonly disabled?: boolean;
}

/**
 * Index of the option that should be active after the option list changed.
 * Keeps the previously active option by stable id; if it vanished or is disabled, picks the
 * nearest enabled option to the previous index (ties go to the following option). Returns 0
 * when nothing is enabled, in which case the composer exposes no active descendant.
 */
export function reconcileActiveIndex(
  options: readonly ActiveCandidate[],
  activeId: string | undefined,
  previousIndex: number,
): number {
  if (!options.length) return 0;
  if (activeId !== undefined) {
    const index = options.findIndex((option) => option.id === activeId);
    if (index >= 0 && !options[index]?.disabled) return index;
  }
  const anchor = Math.max(0, Math.min(previousIndex, options.length - 1));
  for (let distance = 0; distance < options.length; distance += 1) {
    if (anchor + distance < options.length && !options[anchor + distance]?.disabled) {
      return anchor + distance;
    }
    if (anchor - distance >= 0 && !options[anchor - distance]?.disabled) {
      return anchor - distance;
    }
  }
  return 0;
}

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
