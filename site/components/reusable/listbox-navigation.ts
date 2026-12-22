/**
 * Domain-neutral listbox navigation arithmetic shared by the reusable composer
 * and any adapter (for example the Lūm occurrence composer). Pure functions only:
 * no DOM, no application or domain imports.
 */

export interface NavigableOption {
  readonly disabled?: boolean;
}

/** Wraps `index` into `[0, count)`; returns 0 for an empty list. */
export function wrapIndex(index: number, count: number): number {
  if (count <= 0) return 0;
  return ((index % count) + count) % count;
}

/** Clamps `index` into `[0, count - 1]`; returns 0 for an empty list. */
export function clampIndex(index: number, count: number): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, index));
}

/** Moves to the next enabled option in `delta` direction, wrapping. Stays put when none is enabled. */
export function moveActiveIndex(
  options: readonly NavigableOption[],
  activeIndex: number,
  delta: 1 | -1,
): number {
  const count = options.length;
  if (!count) return activeIndex;
  for (let offset = 1; offset <= count; offset += 1) {
    const candidate = wrapIndex(activeIndex + delta * offset, count);
    if (!options[candidate]?.disabled) return candidate;
  }
  return activeIndex;
}

/** Index of the first enabled option, or 0 when none is enabled. */
export function firstEnabledIndex(options: readonly NavigableOption[]): number {
  const index = options.findIndex((option) => !option.disabled);
  return index < 0 ? 0 : index;
}

/** Index of the last enabled option, or 0 when none is enabled. */
export function lastEnabledIndex(options: readonly NavigableOption[]): number {
  for (let index = options.length - 1; index >= 0; index -= 1) {
    if (!options[index]?.disabled) return index;
  }
  return 0;
}

export interface WheelStepInput {
  readonly deltaX: number;
  readonly deltaY: number;
  readonly ctrlKey: boolean;
  readonly timeStamp: number;
}

export interface WheelStepOptions {
  /** Minimum ms between steps so a trackpad burst moves one row at a time. */
  readonly throttleMs?: number;
  /** Vertical movement must exceed horizontal by this ratio to count as navigation. */
  readonly verticalBias?: number;
}

export type WheelStepResult =
  | { readonly handled: false }
  | { readonly handled: true; readonly step: -1 | 0 | 1; readonly stepAt: number };

/**
 * Classifies a wheel event. `handled: false` means the event is not list navigation
 * (pinch zoom, horizontal scroll) and must not be prevented. `step: 0` means it is
 * navigation but throttled. `lastStepAt` is the host-held timestamp of the last step.
 */
export function wheelStep(
  event: WheelStepInput,
  lastStepAt: number,
  options: WheelStepOptions = {},
): WheelStepResult {
  const throttleMs = options.throttleMs ?? 48;
  const bias = options.verticalBias ?? 1.25;
  const vertical = Math.abs(event.deltaY);
  const horizontal = Math.abs(event.deltaX);
  if (event.ctrlKey || vertical === 0 || vertical <= horizontal * bias) return { handled: false };
  if (lastStepAt > 0 && event.timeStamp - lastStepAt < throttleMs) {
    return { handled: true, step: 0, stepAt: lastStepAt };
  }
  return { handled: true, step: event.deltaY > 0 ? 1 : -1, stepAt: event.timeStamp };
}

export interface CenterInput {
  /** Choice top relative to the container's visible top edge. */
  readonly choiceTop: number;
  readonly choiceHeight: number;
  readonly scrollTop: number;
  readonly clientHeight: number;
  readonly scrollHeight: number;
}

/** scrollTop that vertically centres a choice in its scroll container, clamped to the scroll range. */
export function centeredScrollTop(input: CenterInput): number {
  const choiceCenter = input.choiceTop + input.scrollTop + input.choiceHeight / 2;
  const maximum = Math.max(0, input.scrollHeight - input.clientHeight);
  return Math.max(0, Math.min(maximum, choiceCenter - input.clientHeight / 2));
}

/** Scroll delta (0 when already visible) that brings a choice inside an outer panel's visible band. */
export function revealDelta(
  choice: { readonly top: number; readonly bottom: number },
  panel: { readonly top: number; readonly bottom: number },
): number {
  if (choice.top < panel.top) return choice.top - panel.top;
  if (choice.bottom > panel.bottom) return choice.bottom - panel.bottom;
  return 0;
}

export interface SelectableOption {
  readonly id: string;
  readonly disabled?: boolean;
}

export interface SelectionToggle<T extends SelectableOption> {
  readonly selected: readonly T[];
  /** True when a multi-select toggle removed an already selected option. */
  readonly removed: boolean;
}

/** Applies a choice to a selection by stable id. Disabled options never change it. */
export function toggleSelection<T extends SelectableOption>(
  selected: readonly T[],
  option: T,
  multiple: boolean,
): SelectionToggle<T> {
  if (option.disabled) return { selected, removed: false };
  const exists = selected.some((entry) => entry.id === option.id);
  if (!multiple) return { selected: [option], removed: false };
  return {
    selected: exists ? selected.filter((entry) => entry.id !== option.id) : [...selected, option],
    removed: exists,
  };
}
<<<<<<< HEAD

/**
 * `aria-activedescendant` target: the DOM id of the active option, or null when
 * it is out of range or disabled, so the attribute never points at a missing or
 * unavailable element.
 */
export function activeDescendantId(
  options: readonly object[],
  activeIndex: number,
  optionId: (index: number) => string,
): string | null {
  const active: (object & NavigableOption) | undefined = options[activeIndex];
  return active && !active.disabled ? optionId(activeIndex) : null;
}

/** Whether the listbox is expanded: enabled host with at least one option. */
export function isListboxExpanded(disabled: boolean, optionCount: number): boolean {
  return !disabled && optionCount > 0;
}
=======
>>>>>>> origin/main
