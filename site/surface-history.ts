/**
 * Back-gesture support for Lūm's overlay surfaces.
 *
 * Sheets, the occurrence composer and focused occurrences are in-page surfaces, so the browser's
 * Back action (Android back gesture, iOS edge swipe, browser button) used to leave the app
 * instead of closing them. This controller keeps one history entry on top while any surface is
 * open; Back pops that entry and closes the top surface instead of navigating away.
 */
export interface SurfaceHistoryHost {
  readonly history: Pick<History, "pushState" | "back">;
  readonly isAnySurfaceOpen: () => boolean;
  readonly closeTopSurface: () => void;
}

export interface SurfaceHistoryController {
  /** Call after any surface opens or closes. */
  sync(): void;
  /** True when this traversal closed a surface or removed its entry. */
  handlePopState(): boolean;
  readonly hasEntry: boolean;
}

export const SURFACE_HISTORY_STATE = Object.freeze({ lumSurface: true });

export function createSurfaceHistory(host: SurfaceHistoryHost): SurfaceHistoryController {
  let hasEntry = false;
  let swallowNextPop = false;
  let closing = false;

  const sync = () => {
    // history.back() is asynchronous. Pushing transient story focus before
    // popstate can leave the controller owning an entry the browser skipped.
    if (closing || swallowNextPop) return;
    const open = host.isAnySurfaceOpen();
    if (open && !hasEntry) {
      host.history.pushState(SURFACE_HISTORY_STATE, "");
      hasEntry = true;
    } else if (!open && hasEntry) {
      // The surface was closed in the UI; drop our entry so the next Back leaves as expected.
      hasEntry = false;
      swallowNextPop = true;
      host.history.back();
    }
  };

  const handlePopState = () => {
    if (swallowNextPop) {
      swallowNextPop = false;
      sync();
      return true;
    }
    if (!hasEntry) return false;
    hasEntry = false;
    closing = true;
    try {
      host.closeTopSurface();
    } finally {
      closing = false;
    }
    sync();
    return true;
  };

  return {
    sync,
    handlePopState,
    get hasEntry() {
      return hasEntry;
    },
  };
}
