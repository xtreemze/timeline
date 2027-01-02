type ScopedTransition = {
  readonly ready: Promise<void>;
  readonly updateCallbackDone: Promise<void>;
  readonly finished: Promise<void>;
};

type ScopedTransitionRoot = HTMLElement & {
  startViewTransition?: (updateCallback: () => void | Promise<void>) => ScopedTransition;
};

function prefersReducedMotion(): boolean {
  return (
    typeof globalThis.matchMedia === "function" &&
    globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Progressively enhances a bounded presentation update with an element-scoped
 * View Transition. Wait for the DOM update so later renders can proceed
 * while the animation is still running.
 */
export async function runScopedViewTransition(
  root: HTMLElement | null,
  update: () => void | Promise<void>,
): Promise<void> {
  const scopedRoot = root as ScopedTransitionRoot | null;
  if (!scopedRoot?.startViewTransition || prefersReducedMotion()) {
    await update();
    return;
  }

  const transition = scopedRoot.startViewTransition(update);
  void transition.ready.catch(() => undefined);
  void transition.finished.catch(() => undefined);
  await transition.updateCallbackDone;
}
