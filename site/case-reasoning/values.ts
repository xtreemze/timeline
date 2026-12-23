/**
 * Small value normalizers shared by the case-reasoning modules.
 */

export function text(value: unknown, max: number = 5000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function idList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    const id = text(item, 160);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

export function normalizedStatus(value: unknown): string {
  return text(value, 80) || "unassessed";
}

export function wholeNumber(value: unknown, minimum: number = 0): number | null {
  if (value === "" || value === null || value === undefined) return null;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isInteger(number) && number >= minimum ? number : null;
}
