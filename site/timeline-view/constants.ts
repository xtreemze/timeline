/**
 * Tuning constants and shared aliases for the timeline view controller.
 */

import { TimelinePresentation } from "../event-presentation.ts";
import { TimelineScale } from "../time-scale.ts";

export const scale = TimelineScale;
export const presentation = TimelinePresentation;

export const VIEW_STORAGE_KEY = "timeline:view:v1";
export const DEFAULT_SPAN_MS = 86_400_000;
export const MIN_SPAN_MS = 1;
export const KEYBOARD_ZOOM_IN_FACTOR = 0.9;
export const KEYBOARD_ZOOM_OUT_FACTOR = 1 / KEYBOARD_ZOOM_IN_FACTOR;
export const MAX_WHEEL_EXPONENT = 0.045;
export const WHEEL_ZOOM_SENSITIVITY = 0.00065;
export const OVERSCAN_RATIO = 0.6;
export const POINTER_PREDICTION_HORIZON_MS = 260;
export const WHEEL_COMMIT_DELAY_MS = 150;
export const WHEEL_PAN_RELEASE_DELAY_MS = 48;
export const DOUBLE_TAP_ZOOM_FACTOR = 0.5;
export const TOUCH_DOUBLE_TAP_MS = 320;
export const TOUCH_DOUBLE_TAP_DISTANCE_PX = 28;
export const TOUCH_TAP_MOVE_TOLERANCE_PX = 12;
export const CLICK_SUPPRESSION_MS = 450;
/** A stationary touch held this long is a long press. */
export const TOUCH_LONG_PRESS_MS = 480;
export const CONNECTOR_ROUTE_OFFSET_PX = 22;
export const CONNECTOR_ROUTE_EDGE_INSET_PX = 32;
export const TIMELINE_CARD_AXIS_OFFSET_PX = 34;
export const TIMELINE_CARD_LANE_GAP_PX = 8;
export const TIMELINE_CARD_ROUTING_SLACK_PX = CONNECTOR_ROUTE_OFFSET_PX * 2;
// Fallback geometry is used by overscan/retained records that are deliberately
// materialized before they participate in the committed layout plan. A single
// 240 px fallback treated horizontal card height like portrait card width and
// could push a buffered third lane more than 600 px away from the axis.
export const TIMELINE_CARD_DEFAULT_HORIZONTAL_CROSS_SIZE_PX = 48;
export const TIMELINE_CARD_DEFAULT_VERTICAL_CROSS_SIZE_PX = 200;
export const MAX_COMMITTED_LANES = 3;
export const COMPACT_HORIZONTAL_RAIL_MAX_PX = 300;
export const COMPACT_HORIZONTAL_MAX_LANES = 2;
/** Distance from a horizontal card's near edge to its time anchor. */
export const HORIZONTAL_CARD_ANCHOR_INSET_PX = 24;
export const CLUSTER_ENTER_PX = 80;
export const CLUSTER_EXIT_PX = 120;
export const CLUSTER_DEFAULT_PRIMARY_SIZE_PX = 180;
export const CLUSTER_DEFAULT_CROSS_SIZE_PX = 56;
export const TEMPORAL_LABEL_GAP_PX = 10;
export const GEOMETRY_EPSILON_PX = 0.75;
export const LAYOUT_CORRECTION_DURATION_MS = 140;
export const LAYOUT_CORRECTION_EPSILON_PX = 0.75;
export const EDGE_ACCENT_HORIZONTAL_MIN_GAP_PX = 96;
export const EDGE_ACCENT_VERTICAL_MIN_GAP_PX = 72;
export const EDGE_ACCENT_HYSTERESIS_PX = 12;
