export const LUUM_GEOGRAPHIC_EMBED_VERSION = "0.6.7" as const;

import { LuumEmbedGeographicElement } from "./components/reusable/embed-geographic.ts";

if (typeof customElements !== "undefined" && !customElements.get("luum-embed-geographic")) {
  customElements.define("luum-embed-geographic", LuumEmbedGeographicElement);
}

export * from "../src/projection/geographic-replay.ts";
export { LuumEmbedGeographicElement };
