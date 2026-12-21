/**
 * Screen-reader wording for the reusable composer. Pure so it can be tested without a DOM; the
 * composer sends these strings through `announce` from `@ui-sdk/core` (UI SDK, issue #1232).
 */

export function describeSuggestions(count: number): string {
  if (count <= 0) return "No suggestions";
  return `${count} suggestion${count === 1 ? "" : "s"} available`;
}

export interface SelectionAnnouncementContext {
  readonly multiple: boolean;
  readonly selectedCount: number;
  readonly removed?: boolean;
}

export function describeSelection(
  option: { readonly label: string },
  context: SelectionAnnouncementContext,
): string {
  if (!context.multiple) return `${option.label} selected`;
  const verb = context.removed ? "removed" : "added";
  return `${option.label} ${verb}, ${context.selectedCount} selected`;
}
