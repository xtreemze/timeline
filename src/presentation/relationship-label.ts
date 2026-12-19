export function relationshipDisplayLabel(
  attributes: unknown,
  fallback: string,
  key: "label" | "inverseLabel" = "label",
): string {
  const label = (attributes as { label?: unknown; inverseLabel?: unknown } | null | undefined)?.[
    key
  ];
  return (typeof label === "string" && label.trim()) || fallback;
}
