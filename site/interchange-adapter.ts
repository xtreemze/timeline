/**
 * Timeline interchange adapter
 * Converts external data formats (JSON interchange, XML) to/from Timeline format
 * Vendor-neutral import/export with extension preservation.
 *
 * The implementation lives in `./interchange/`; this module keeps the public API stable.
 */

import { exportData } from "./interchange/legacy-export.ts";
import { importData, isLikelyInterchange } from "./interchange/legacy-import.ts";
import {
  isLumProjectInterchange,
  lumInterchangeToTimeline,
  timelineToLumInterchange,
  toLumInterchange,
} from "./interchange/lum-bridge.ts";
import { FORMAT, SCHEMA_VERSION } from "./interchange/shared.ts";

export type {
  LegacyCanonicalBridgeOptions,
  LegacyCanonicalBridgeResult,
  LumProjectOpenResult,
} from "./interchange/lum-bridge.ts";
export { relationshipItemId } from "./interchange/lum-bridge.ts";
export {
  exportData,
  importData,
  isLikelyInterchange,
  isLumProjectInterchange,
  lumInterchangeToTimeline,
  timelineToLumInterchange,
  toLumInterchange,
};

// Export public API as frozen object for backward compatibility
const TimelineInterchangeAdapterObj = {
  FORMAT,
  SCHEMA_VERSION,
  importData,
  exportData,
  isLikelyInterchange,
  toLumInterchange,
  timelineToLumInterchange,
  isLumProjectInterchange,
  lumInterchangeToTimeline,
} as const;

export const TimelineInterchangeAdapter = Object.freeze(TimelineInterchangeAdapterObj);
