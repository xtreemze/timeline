export interface SemanticZoomWindow {
  readonly start: number;
  readonly end: number;
}

export interface SemanticZoomTargets {
  readonly all: SemanticZoomWindow;
  readonly context: SemanticZoomWindow;
  readonly isolated: SemanticZoomWindow;
}

const MIN_SPAN_MS = 1;

function spanOf(window: SemanticZoomWindow): number {
  return Math.max(MIN_SPAN_MS, window.end - window.start);
}

/**
 * Window for a zoom-slider value (0 whole context, 50 local context, 100 isolated).
 *
 * Only the span follows the slider. The window stays centred on `center`, the
 * point the reader is looking at, so zoom buttons never throw the view back to
 * the story's first event or to the middle of the whole chronology. The lowest value shows
 * the whole context: the window stays centred on `center` and is widened just enough to
 * cover every event, so it equals the whole-context window when the focus is already central.
 */
export function semanticZoomWindow(
  value: number,
  targets: SemanticZoomTargets,
  center: number,
): SemanticZoomWindow {
  const normalized = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
  if (normalized <= 0) {
    const reach = Math.max(center - targets.all.start, targets.all.end - center);
    const span = Math.max(spanOf(targets.all), 2 * reach);
    return { start: center - span / 2, end: center + span / 2 };
  }
  const [from, to, t] =
    normalized <= 50
      ? [spanOf(targets.all), spanOf(targets.context), normalized / 50]
      : [spanOf(targets.context), spanOf(targets.isolated), (normalized - 50) / 50];
  const span = Math.exp(Math.log(from) + (Math.log(to) - Math.log(from)) * t);
  return { start: center - span / 2, end: center + span / 2 };
}
