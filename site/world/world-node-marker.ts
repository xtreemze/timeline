import {
  type WorldNodeStyle,
  worldNodeShapeVisualRadiusScale,
  worldNodeStyleFootprintRadiusPx,
} from "../../src/layout/world-graph-style.ts";
import { clampIconStrokeWidth } from "../../src/presentation/semantic-icons.ts";
import { iconPathData, TimelinePresentation } from "../event-presentation.ts";
import { worldEntityIconName } from "./world-entity-icon.ts";

/**
 * Composes a node marker (shape filled with the node colour, a border, and
 * either the node's own image or a state-aware neutral glyph from the shared icon set) as
 * an SVG icon for deck.gl's IconLayer. Rendered at 2x for crisp edges and
 * cached per distinct style, so a scene only uploads one texture per look.
 */

export interface WorldNodeMarker {
  readonly id: string;
  readonly url: string;
  readonly width: number;
  readonly height: number;
  readonly mask: false;
  /** Pixel the marker is pinned to its position by; a pin's tip, so the tip sits on the true place. */
  readonly anchorX?: number;
  readonly anchorY?: number;
  /** On-screen marker size (pixels) for IconLayer `getSize`. */
  readonly size: number;
}

const SUPERSAMPLE = 2;
/** A little heavier than the default weight so a small pin glyph holds up on a phone. */
const PIN_GLYPH_STROKE_WIDTH = 2.5;
const WORLD_NODE_MARKER_CACHE_LIMIT = 192;
const markers = new Map<string, WorldNodeMarker>();

function cacheMarker(key: string, marker: WorldNodeMarker): WorldNodeMarker {
  if (markers.size >= WORLD_NODE_MARKER_CACHE_LIMIT) {
    const oldest = markers.keys().next().value;
    if (oldest !== undefined) markers.delete(oldest);
  }
  markers.set(key, marker);
  return marker;
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

const PIN_HEAD_RATIO = 0.66;
const PIN_CHORD_HALF = 0.82;
const PIN_CHORD_DROP = 0.12;

// The pin head is a circle of radius PIN_HEAD_RATIO * radius. Its centre sits above the marker
// centre by this distance, and the place glyph is centred on exactly that point.
export function pinHeadCenterOffset(radius: number): number {
  const head = radius * PIN_HEAD_RATIO;
  return head * Math.sqrt(1 - PIN_CHORD_HALF ** 2) - radius * PIN_CHORD_DROP;
}

function shapePath(shape: WorldNodeStyle["shape"], center: number, radius: number): string {
  switch (shape) {
    case "square": {
      const side = radius * 2;
      const start = center - radius;
      return `<rect x="${start}" y="${start}" width="${side}" height="${side}" rx="${radius * 0.25}"/>`;
    }
    case "diamond":
      return `<path d="M${center} ${center - radius}L${center + radius} ${center}L${center} ${center + radius}L${center - radius} ${center}Z"/>`;
    case "hexagon": {
      const points = Array.from({ length: 6 }, (_, index) => {
        const angle = (Math.PI / 3) * index - Math.PI / 6;
        return `${center + radius * Math.cos(angle)},${center + radius * Math.sin(angle)}`;
      }).join(" ");
      return `<polygon points="${points}"/>`;
    }
    case "pin": {
      // Keep the entire teardrop inside the nominal radius. The previous arc
      // extended ~45% beyond the atlas top and could be visibly clipped even
      // when the marker itself was correctly lifted above the globe.
      const head = radius * PIN_HEAD_RATIO;
      return `<path d="M${center} ${center + radius}L${center - head * PIN_CHORD_HALF} ${center + radius * PIN_CHORD_DROP}A${head} ${head} 0 1 1 ${center + head * PIN_CHORD_HALF} ${center + radius * PIN_CHORD_DROP}Z"/>`;
    }
    default:
      return `<circle cx="${center}" cy="${center}" r="${radius}"/>`;
  }
}

export function worldNodeMarker(style: WorldNodeStyle): WorldNodeMarker {
  const key = [
    style.shape,
    style.fill,
    style.border,
    style.borderWidth,
    style.foreground,
    style.radius,
    style.icon ?? "",
    style.image ?? "",
  ].join("|");
  const cached = markers.get(key);
  if (cached) return cached;

  const bodyRadius = style.radius * worldNodeShapeVisualRadiusScale(style.shape);
  const size = worldNodeStyleFootprintRadiusPx(style) * 2;
  const pixels = Math.ceil(size * SUPERSAMPLE);
  const center = size / 2;
  const body = shapePath(style.shape, center, bodyRadius);
  const authoredIcon =
    style.icon && TimelinePresentation.ICON_NAMES.some((name) => name === style.icon)
      ? style.icon
      : null;
  const iconName = authoredIcon ?? (style.icon ? worldEntityIconName(style.icon) : null);
  // A pin's round head sits above the marker centre, so its glyph is centred there and sized to
  // the head (about 1.3 radii across) so the kind of place stays legible on a phone.
  const isPin = style.shape === "pin";
  const glyphRadius = isPin ? style.radius * 0.9 : Math.min(style.radius, bodyRadius);
  const glyphSize = isPin ? glyphRadius * 1.1 : glyphRadius * 1.15;
  const glyphOrigin = center - glyphSize / 2;
  const glyphStroke = clampIconStrokeWidth(isPin ? PIN_GLYPH_STROKE_WIDTH : undefined);
  const glyphOriginY = isPin ? glyphOrigin - pinHeadCenterOffset(bodyRadius) : glyphOrigin;
  const inner = style.image
    ? `<clipPath id="c">${shapePath(style.shape, center, Math.max(0, bodyRadius - 0.5))}</clipPath><image href="${escapeAttribute(style.image)}" x="${center - bodyRadius}" y="${center - bodyRadius}" width="${bodyRadius * 2}" height="${bodyRadius * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#c)"/>`
    : iconName
      ? `<g transform="translate(${glyphOrigin} ${glyphOriginY}) scale(${glyphSize / 24})" fill="none" color="${style.foreground}" stroke="currentColor" stroke-width="${glyphStroke}" stroke-linecap="round" stroke-linejoin="round">${iconPathData(
          iconName,
        )
          .map((d) => `<path d="${d}"/>`)
          .join("")}</g>`
      : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${pixels}" height="${pixels}"><g fill="${style.fill}" stroke="${style.border}" stroke-width="${style.borderWidth}">${body}</g>${inner}</svg>`;

  const marker: WorldNodeMarker = Object.freeze({
    id: `lum-node:${key}`,
    url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    width: pixels,
    height: pixels,
    mask: false,
    ...(isPin
      ? {
          anchorX: Math.round(pixels / 2),
          anchorY: Math.round((center + bodyRadius) * SUPERSAMPLE),
        }
      : {}),
    size,
  });
  cacheMarker(key, marker);
  return marker;
}
