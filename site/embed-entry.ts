export const LUUM_EMBED_VERSION = "0.6.7" as const;

import { LuumEmbedChipsElement } from "./components/reusable/embed-chips.ts";
import { LuumEmbedGraphElement } from "./components/reusable/embed-graph.ts";
import { LuumEmbedTimelineElement } from "./components/reusable/embed-timeline.ts";
import { ReusableMediaViewerElement } from "./components/reusable/media-viewer.ts";

if (typeof customElements !== "undefined" && !customElements.get("luum-embed-timeline")) {
  customElements.define("luum-embed-timeline", LuumEmbedTimelineElement);
}

if (typeof customElements !== "undefined" && !customElements.get("luum-embed-graph")) {
  customElements.define("luum-embed-graph", LuumEmbedGraphElement);
}

if (typeof customElements !== "undefined" && !customElements.get("luum-embed-media-viewer")) {
  customElements.define("luum-embed-media-viewer", ReusableMediaViewerElement);
}

if (typeof customElements !== "undefined" && !customElements.get("luum-embed-chips")) {
  customElements.define("luum-embed-chips", LuumEmbedChipsElement);
}

export type { EmbedChipItem, EmbedChipTone } from "./components/reusable/embed-chips.ts";
export type { EmbedGraphEdge, EmbedGraphNode } from "./components/reusable/embed-graph.ts";
export type { EmbedTimelineItem } from "./components/reusable/embed-timeline.ts";
export type {
  ProjectCapabilityAdapter,
  ProjectCapabilityCleanup,
  ProjectCapabilityContext,
  ProjectCapabilityErrorDetail,
} from "./project-site-entry.ts";
export {
  PROJECT_SITE_KIT_VERSION,
  ProjectCapabilityHostElement,
  ProjectGraphElement,
  ProjectMediaViewerElement,
  ProjectTimelineElement,
  runProjectViewTransition,
} from "./project-site-entry.ts";
export {
  LuumEmbedChipsElement,
  LuumEmbedGraphElement,
  LuumEmbedTimelineElement,
  ReusableMediaViewerElement,
};
