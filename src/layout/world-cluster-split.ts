/**
 * Nearby places merge into one group marker, which can push a group past the
 * size the screen can show legibly once it is opened. Split such a group into
 * the fewest equal parts that each fit, keeping members of one place together.
 * Pure and deterministic.
 */
export function splitByCapacity<T>(
  items: readonly T[],
  capacity: number,
  placeOf: (item: T) => string,
  idOf: (item: T) => string,
): readonly (readonly T[])[] {
  const limit = Number.isFinite(capacity) ? Math.max(1, Math.floor(capacity)) : items.length;
  if (items.length <= limit) return [items];
  const sorted = [...items].sort((a, b) => {
    const place = placeOf(a).localeCompare(placeOf(b));
    return place !== 0 ? place : idOf(a).localeCompare(idOf(b));
  });
  const parts = Math.ceil(sorted.length / limit);
  const size = Math.ceil(sorted.length / parts);
  const result: T[][] = [];
  for (let start = 0; start < sorted.length; start += size) {
    result.push(sorted.slice(start, start + size));
  }
  return result;
}
