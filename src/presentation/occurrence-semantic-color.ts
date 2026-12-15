import { relationshipId, type RelationshipId } from "../domain/ids.ts";
import { canonicalSemanticHueColor, normalizeSemanticColorSource } from "./semantic-color.ts";

export interface OccurrenceNodeSemanticStyle {
  readonly fillColor: string;
  readonly borderColor: string;
}

const FILL_KEYS = ["fillColor", "fill", "backgroundColor", "color"] as const;
const BORDER_KEYS = ["borderColor", "border", "stroke", "strokeColor"] as const;

export function semanticHueCarrier(value: unknown): string | null {
  const source = normalizeSemanticColorSource(value);
  return source === null ? null : canonicalSemanticHueColor(source);
}

export function occurrenceNodeSemanticStyle(
  categoryColors: readonly unknown[],
  tagColors: readonly unknown[],
): OccurrenceNodeSemanticStyle | null {
  const categories = categoryColors
    .map(semanticHueCarrier)
    .filter((value): value is string => Boolean(value));
  const tags = tagColors.map(semanticHueCarrier).filter((value): value is string => Boolean(value));

  const fillColor = categories[0] ?? tags[0] ?? null;
  if (!fillColor) return null;
  const borderColor = tags[0] ?? categories[1] ?? fillColor;
  return Object.freeze({ fillColor, borderColor });
}

function hasAny(style: Readonly<Record<string, unknown>>, keys: readonly string[]): boolean {
  return keys.some((key) => {
    const value = style[key];
    return value !== undefined && value !== null && value !== "";
  });
}

/**
 * Occurrence semantics fill only presentation gaps. Explicit entity styling
 * remains authoritative, while a category/tag may still supply whichever of
 * fill or border the entity did not explicitly author.
 */
export function mergeOccurrenceNodeSemanticStyle(
  authoredStyle: Readonly<Record<string, unknown>>,
  semanticStyle: OccurrenceNodeSemanticStyle | null | undefined,
): Readonly<Record<string, unknown>> {
  if (!semanticStyle) return authoredStyle;
  const hasFill = hasAny(authoredStyle, FILL_KEYS);
  const hasBorder = hasAny(authoredStyle, BORDER_KEYS);
  if (hasFill && hasBorder) return authoredStyle;
  return Object.freeze({
    ...(!hasFill ? { fillColor: semanticStyle.fillColor } : {}),
    ...(!hasBorder ? { borderColor: semanticStyle.borderColor } : {}),
    ...authoredStyle,
  });
}

// Both geographic and Cartesian projections derive the same presentation-only
// colors from linked occurrence records, never changing canonical attributes.
export interface OccurrenceSemanticCategory {
  readonly id?: unknown;
  readonly color?: unknown;
  readonly hue?: unknown;
}
export interface OccurrenceSemanticItem {
  readonly id?: unknown;
  readonly categoryId?: unknown;
  readonly categoryIds?: unknown;
  readonly tags?: unknown;
}
export interface OccurrenceSemanticRelationship {
  readonly id?: unknown;
  readonly itemIds?: unknown;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
function record(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : undefined;
}
function strings(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.map(text).filter(Boolean) : [];
}

export function relationshipOccurrenceSemanticStyles(
  categories: readonly OccurrenceSemanticCategory[],
  items: readonly OccurrenceSemanticItem[],
  relationships: readonly OccurrenceSemanticRelationship[],
) {
  const categoryColors = new Map(
    categories
      .map((category) => {
        const source = normalizeSemanticColorSource(category.color);
        const hue = Number(category.hue);
        const color =
          source !== null
            ? typeof source === "number"
              ? canonicalSemanticHueColor(source)
              : source
            : Number.isFinite(hue)
              ? canonicalSemanticHueColor(hue)
              : "";
        return [text(category.id), color] as const;
      })
      .filter(([id, color]) => Boolean(id && color)),
  );
  const itemCategoryColors = new Map<string, string>();
  const itemNodeStyles = new Map<string, OccurrenceNodeSemanticStyle>();
  for (const item of items) {
    const id = text(item.id);
    if (!id) continue;
    const categoryIds = [
      ...new Set([text(item.categoryId), ...strings(item.categoryIds)].filter(Boolean)),
    ];
    const categoryColor = categoryColors.get(categoryIds[0] ?? "");
    if (categoryColor) itemCategoryColors.set(id, categoryColor);
    const tags = (Array.isArray(item.tags) ? item.tags : [])
      .map((value) => {
        const tag = record(value);
        if (!tag) return null;
        const color = normalizeSemanticColorSource(tag["color"]);
        if (color !== null) return color;
        const hue = Number(tag["hue"]);
        return Number.isFinite(hue) ? hue : null;
      })
      .filter((value) => value !== null);
    const style = occurrenceNodeSemanticStyle(
      categoryIds.map((id) => categoryColors.get(id)),
      tags,
    );
    if (style) itemNodeStyles.set(id, style);
  }
  const categoryColorByRelationshipId = new Map<string, string>();
  const nodeSemanticStyleByRelationshipId = new Map<RelationshipId, OccurrenceNodeSemanticStyle>();
  for (const relationship of relationships) {
    const id = text(relationship.id);
    if (!id || !Array.isArray(relationship.itemIds)) continue;
    const canonicalId = relationshipId(id);
    for (const itemId of strings(relationship.itemIds)) {
      const categoryColor = itemCategoryColors.get(itemId);
      if (categoryColor && !categoryColorByRelationshipId.has(id)) {
        categoryColorByRelationshipId.set(id, categoryColor);
      }
      const semanticStyle = itemNodeStyles.get(itemId);
      if (semanticStyle && !nodeSemanticStyleByRelationshipId.has(canonicalId)) {
        nodeSemanticStyleByRelationshipId.set(canonicalId, semanticStyle);
      }
      if (
        categoryColorByRelationshipId.has(id) &&
        nodeSemanticStyleByRelationshipId.has(canonicalId)
      )
        break;
    }
  }
  return { categoryColorByRelationshipId, nodeSemanticStyleByRelationshipId };
}

/** A conflicting active occurrence must not arbitrarily choose an entity hue. */
export function addSemanticStyleConsensus<Id>(
  target: Map<Id, OccurrenceNodeSemanticStyle | null>,
  entity: Id,
  incoming: OccurrenceNodeSemanticStyle,
): void {
  if (!target.has(entity)) {
    target.set(entity, incoming);
    return;
  }
  const current = target.get(entity);
  if (
    current &&
    current.fillColor === incoming.fillColor &&
    current.borderColor === incoming.borderColor
  )
    return;
  target.set(entity, null);
}

export function withOccurrenceNodeStyle(
  attributes: unknown,
  style: OccurrenceNodeSemanticStyle | null | undefined,
): unknown {
  if (!style) return attributes;
  const authored = record(attributes) ?? {};
  return Object.freeze({
    ...authored,
    style: mergeOccurrenceNodeSemanticStyle(record(authored["style"]) ?? {}, style),
  });
}

export function withOccurrenceEdgeColor(attributes: unknown, color: string | undefined): unknown {
  if (!color) return attributes;
  const authored = record(attributes) ?? {};
  return Object.freeze({
    ...authored,
    style: Object.freeze({ ...record(authored["style"]), categoryColor: color }),
  });
}
