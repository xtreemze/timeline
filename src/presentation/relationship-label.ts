export function relationshipDisplayLabel(attributes: unknown, fallback: string): string {
  const label = (attributes as { label?: unknown } | null | undefined)?.label;
  return (typeof label === "string" && label.trim()) || fallback;
}
