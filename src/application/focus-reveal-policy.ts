export interface FocusRevealInput {
  readonly requestedId: string | null;
  readonly previousRequestedId: string | null;
  readonly itemSetChanged: boolean;
  readonly overlapsViewport: boolean;
}

/**
 * Whether a host-requested focus should pull the viewport to the focused event.
 *
 * The host repeats the story's current event on every re-render. Repeating the
 * same request must not undo the reader's zooming or panning, so only a new
 * request or a new item set (another story, another project) may move the view.
 */
export function shouldRevealRequestedFocus(input: FocusRevealInput): boolean {
  if (input.requestedId === null) return false;
  if (input.itemSetChanged) return true;
  if (input.requestedId === input.previousRequestedId) return false;
  return !input.overlapsViewport;
}
