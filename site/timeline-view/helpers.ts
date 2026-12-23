/**
 * Pure geometry, wheel, connector and presentation helpers for the timeline view.
 */

import { itemOverlapsWindow, type TemporalWindow } from "../../src/projection/temporal-scene.ts";
import type { OccurrenceContextMediaKind } from "../occurrence-context-deck.ts";
import {
  COMPACT_HORIZONTAL_MAX_LANES,
  COMPACT_HORIZONTAL_RAIL_MAX_PX,
  CONNECTOR_ROUTE_EDGE_INSET_PX,
  CONNECTOR_ROUTE_OFFSET_PX,
  DEFAULT_SPAN_MS,
  EDGE_ACCENT_HORIZONTAL_MIN_GAP_PX,
  EDGE_ACCENT_HYSTERESIS_PX,
  EDGE_ACCENT_VERTICAL_MIN_GAP_PX,
  GEOMETRY_EPSILON_PX,
  MAX_COMMITTED_LANES,
  MAX_WHEEL_EXPONENT,
  VIEW_STORAGE_KEY,
  WHEEL_ZOOM_SENSITIVITY,
} from "./constants.ts";
import type { Orientation, TimelineItem, TimelineWheelInput, WheelGestureMode } from "./types.ts";

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function axisCrossFromCss(
  value: string,
  crossExtent: number,
  fallbackRatio: number,
): number {
  const extent = Math.max(1, Number(crossExtent) || 1);
  const fallback = extent * clamp(Number(fallbackRatio) || 0, 0, 1);
  const normalized = String(value || "").trim();
  if (!normalized) return fallback;

  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed)) return fallback;
  if (normalized.endsWith("%")) return clamp((parsed * extent) / 100, 0, extent);
  if (normalized.endsWith("px") || /^-?\d+(?:\.\d+)?$/.test(normalized)) {
    return clamp(parsed, 0, extent);
  }
  return fallback;
}

export function axisCrossFromRects(
  surfaceRect: Pick<DOMRectReadOnly, "left" | "top" | "width" | "height">,
  axisRect: Pick<DOMRectReadOnly, "left" | "top">,
  orientation: Orientation,
): number | null {
  const extent =
    orientation === "horizontal" ? Number(surfaceRect.height) : Number(surfaceRect.width);
  const surfaceStart =
    orientation === "horizontal" ? Number(surfaceRect.top) : Number(surfaceRect.left);
  const axisStart = orientation === "horizontal" ? Number(axisRect.top) : Number(axisRect.left);
  const cross = axisStart - surfaceStart;
  if (!Number.isFinite(extent) || extent <= 0 || !Number.isFinite(cross)) return null;
  if (cross < -GEOMETRY_EPSILON_PX || cross > extent + GEOMETRY_EPSILON_PX) return null;
  return clamp(cross, 0, extent);
}

export function committedLaneLimit(
  orientation: Orientation,
  crossExtent: number,
  primaryExtent: number,
): number {
  if (
    orientation === "horizontal" &&
    Number.isFinite(crossExtent) &&
    Number.isFinite(primaryExtent) &&
    primaryExtent < 700 &&
    crossExtent < COMPACT_HORIZONTAL_RAIL_MAX_PX
  ) {
    return COMPACT_HORIZONTAL_MAX_LANES;
  }
  return MAX_COMMITTED_LANES;
}

export function fallbackLaneIndex(id: string, maxLanes: number): number {
  const capacity = Math.max(1, Math.trunc(Number(maxLanes)) || 1);
  const stableIndex = Math.max(0, Math.abs(stableLane(id, null)) - 1);
  return Math.min(capacity - 1, stableIndex);
}

export function normalizeWheelAxisDelta(
  deltaValue: unknown,
  deltaMode: number,
  pageLength: number,
): number {
  let delta = Number(deltaValue) || 0;
  if (deltaMode === 1) delta *= 16;
  if (deltaMode === 2) delta *= Math.max(1, pageLength);
  return delta;
}

export function normalizeWheelDelta(
  event: Pick<WheelEvent, "deltaY" | "deltaMode" | "ctrlKey">,
  pageLength: number,
): number {
  let delta = Number(event.deltaY) || 0;
  if (event.deltaMode === 1) delta *= 16;
  if (event.deltaMode === 2) delta *= Math.max(1, pageLength);
  // Browser trackpad pinch is commonly exposed as a Ctrl-modified wheel
  // gesture. Match d3-zoom's normalization here, then let Lūm's existing
  // exponent cap keep the actual zoom response deliberately conservative.
  if (event.ctrlKey) delta *= 10;
  return delta;
}

export function timelineWheelInput(
  event: Pick<WheelEvent, "deltaX" | "deltaY" | "deltaMode" | "ctrlKey">,
  orientation: Orientation,
  pageLength: number,
  lockedMode: WheelGestureMode | null,
): TimelineWheelInput | null {
  // A browser trackpad pinch is semantically zoom regardless of timeline
  // orientation; Chromium exposes it as a Ctrl-modified vertical wheel delta.
  if (event.ctrlKey) {
    const deltaPixels = normalizeWheelDelta(event, pageLength);
    return Math.abs(deltaPixels) > Number.EPSILON ? { mode: "zoom", deltaPixels } : null;
  }

  const deltaX = normalizeWheelAxisDelta(event.deltaX, event.deltaMode, pageLength);
  const deltaY = normalizeWheelAxisDelta(event.deltaY, event.deltaMode, pageLength);
  const primary = orientation === "horizontal" ? deltaX : deltaY;
  const perpendicular = orientation === "horizontal" ? deltaY : deltaX;
  const mode =
    lockedMode ??
    (Math.abs(primary) >= Math.abs(perpendicular) ? ("pan" as const) : ("zoom" as const));
  const deltaPixels = mode === "pan" ? primary : perpendicular;
  return Math.abs(deltaPixels) > Number.EPSILON ? { mode, deltaPixels } : null;
}

export function loadViewPreferences(): { orientation: Orientation } {
  try {
    const raw = globalThis.localStorage?.getItem(VIEW_STORAGE_KEY);
    if (!raw) return { orientation: "horizontal" };
    const parsed = JSON.parse(raw) as { orientation?: unknown };
    return {
      orientation: parsed.orientation === "vertical" ? "vertical" : "horizontal",
    };
  } catch {
    return { orientation: "horizontal" };
  }
}

export function saveViewPreferences(preferences: { orientation: Orientation }): void {
  try {
    globalThis.localStorage?.setItem(VIEW_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // View preferences are optional and must never block chronology interaction.
  }
}

export function connectorSegment(axisCoordinate: number, terminalCoordinate: number) {
  const delta = Number(axisCoordinate) - Number(terminalCoordinate);
  if (!Number.isFinite(delta)) throw new TypeError("Connector coordinates must be finite.");
  return {
    offset: Math.min(0, delta),
    length: Math.abs(delta),
  };
}

export function connectorRouteOffset(
  routing: string,
  position: number,
  extent: number,
  index = 0,
): number {
  if (routing !== "orthogonal") return 0;
  const anchor = Number(position);
  const available = Number(extent);
  if (!Number.isFinite(anchor) || !Number.isFinite(available) || available <= 0) return 0;
  const inset = Math.min(CONNECTOR_ROUTE_EDGE_INSET_PX, available / 2);
  const min = inset;
  const max = Math.max(inset, available - inset);
  const direction = index % 2 === 0 ? 1 : -1;
  const preferred = clamp(anchor + direction * CONNECTOR_ROUTE_OFFSET_PX, min, max);
  if (Math.abs(preferred - anchor) >= 1) return preferred - anchor;
  return clamp(anchor - direction * CONNECTOR_ROUTE_OFFSET_PX, min, max) - anchor;
}

export function wheelZoomFactor(deltaPixels: number): number {
  const exponent = clamp(
    Number(deltaPixels) * WHEEL_ZOOM_SENSITIVITY,
    -MAX_WHEEL_EXPONENT,
    MAX_WHEEL_EXPONENT,
  );
  return Math.exp(exponent);
}

export function labelBeforeForPosition(
  previous: boolean | null,
  primary: number,
  padding: number,
  usable: number,
  interacting: boolean,
): boolean {
  const ratio = clamp((primary - padding) / Math.max(1, usable), 0, 1);
  if (previous !== null && interacting) return previous;
  return ratio > 0.5;
}

export function selectEdgeAccents<T extends { label?: string; position?: number }>(
  accents: readonly T[],
  limit: number,
  orientation: Orientation,
  previousCount = 1,
): T[] {
  const maximum = clamp(Math.trunc(limit) || 1, 1, 2);
  const ordered = [...accents].sort(
    (left, right) => Number(left.position) - Number(right.position),
  );
  let selected =
    ordered.length <= maximum
      ? ordered
      : maximum === 1
        ? ordered.slice(0, 1)
        : [ordered[0], ordered.at(-1)].filter((accent): accent is T => Boolean(accent));

  if (selected.length === 2) {
    const first = selected[0];
    const last = selected[1];
    if (first && last) {
      const labelLength = Math.max(
        String(first.label || "").length,
        String(last.label || "").length,
      );
      const baseGap =
        orientation === "horizontal"
          ? EDGE_ACCENT_HORIZONTAL_MIN_GAP_PX
          : EDGE_ACCENT_VERTICAL_MIN_GAP_PX;
      const glyphGap = labelLength * (orientation === "horizontal" ? 11 : 8);
      const projectedGap = Math.abs(Number(last.position) - Number(first.position));
      const requiredGap =
        Math.max(baseGap, glyphGap) +
        (previousCount >= 2 ? -EDGE_ACCENT_HYSTERESIS_PX : EDGE_ACCENT_HYSTERESIS_PX);
      if (projectedGap < requiredGap) {
        selected = [first];
      }
    }
  }

  return selected;
}

export function itemOverlapsViewport(
  item: Pick<TimelineItem, "start" | "end">,
  viewport: TemporalWindow,
): boolean {
  return itemOverlapsWindow(item, viewport);
}

export function stableLane(id: string, explicit: number | null | undefined): number {
  if (Number.isInteger(explicit)) return Number(explicit);
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) | 0;
  }
  const magnitude = Math.abs(hash);
  const distance = (magnitude % 3) + 1;
  return magnitude % 2 === 0 ? distance : -distance;
}

export function normalizedViewport(start: number, end: number): TemporalWindow {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { start: 0, end: DEFAULT_SPAN_MS };
  if (end > start) return { start, end };
  return { start: start - DEFAULT_SPAN_MS / 2, end: start + DEFAULT_SPAN_MS / 2 };
}

export function timelineViewportCenter(viewport: TemporalWindow): number {
  return viewport.start + (viewport.end - viewport.start) / 2;
}

export function adjacentTimelineItem<T extends Pick<TimelineItem, "id" | "start">>(
  items: readonly T[],
  direction: number,
  referenceTime: number,
  focusedId: string | null = null,
  options: { wrap?: boolean } = {},
): T | null {
  if (!items.length) return null;
  const ordered = [...items].sort(
    (left, right) => left.start - right.start || left.id.localeCompare(right.id),
  );
  const step = direction < 0 ? -1 : 1;
  const currentIndex = focusedId ? ordered.findIndex((item) => item.id === focusedId) : -1;

  if (currentIndex >= 0) {
    let nextIndex = currentIndex + step;
    if (options.wrap) nextIndex = (nextIndex + ordered.length) % ordered.length;
    return ordered[nextIndex] ?? null;
  }

  const reference = Number.isFinite(referenceTime)
    ? referenceTime
    : (ordered[0]?.start ?? Number.NaN);
  if (!Number.isFinite(reference)) return null;

  if (step < 0) {
    for (let index = ordered.length - 1; index >= 0; index -= 1) {
      const candidate = ordered[index];
      if (candidate && candidate.start < reference) return candidate;
    }
    return options.wrap ? (ordered.at(-1) ?? null) : null;
  }

  const candidate = ordered.find((item) => item.start > reference);
  return candidate ?? (options.wrap ? (ordered[0] ?? null) : null);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function recordString(record: Record<string, unknown> | null, key: string): string {
  const value = record?.[key];
  return typeof value === "string" ? value : "";
}

export function evidenceMediaKind(
  record: Record<string, unknown>,
): OccurrenceContextMediaKind | null {
  const file = isRecord(record.file) ? record.file : null;
  if (!file) return null;
  const type = recordString(record, "type").toLowerCase();
  const mimeType = recordString(file, "mimeType").toLowerCase();
  const name = recordString(file, "name").toLowerCase();
  if (
    type === "video" ||
    mimeType.startsWith("video/") ||
    /\.(?:mp4|webm|ogv|mov|m4v)$/.test(name)
  ) {
    return "video";
  }
  if (
    type === "audio" ||
    mimeType.startsWith("audio/") ||
    /\.(?:mp3|m4a|aac|wav|ogg|oga|flac|opus)$/.test(name)
  ) {
    return "audio";
  }
  if (
    type === "image" ||
    mimeType.startsWith("image/") ||
    /\.(?:png|jpe?g|webp|gif|avif)$/.test(name)
  ) {
    return "image";
  }
  return null;
}

export function evidenceMediaRevision(records: readonly unknown[]): string {
  return records
    .filter(isRecord)
    .map((record) => {
      const file = isRecord(record.file) ? record.file : null;
      return [
        recordString(record, "id"),
        recordString(record, "type"),
        recordString(file, "blobKey"),
        recordString(file, "mimeType"),
        recordString(file, "sha256"),
      ].join("\u0001");
    })
    .join("\u0002");
}

export function formatElapsedDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs < 0) return "";
  const units: Array<readonly [string, number]> = [
    ["year", 365.2425 * 86_400_000],
    ["month", 30.4375 * 86_400_000],
    ["day", 86_400_000],
    ["hour", 3_600_000],
    ["minute", 60_000],
    ["second", 1_000],
  ];
  let remaining = durationMs;
  const parts: string[] = [];
  for (const [label, size] of units) {
    const amount = label === "second" ? Math.round(remaining / size) : Math.floor(remaining / size);
    if (amount <= 0) continue;
    parts.push(`${amount} ${label}${amount === 1 ? "" : "s"}`);
    remaining = Math.max(0, remaining - amount * size);
    if (parts.length >= 2) break;
  }
  return parts.length ? parts.join(" ") : "0 seconds";
}
