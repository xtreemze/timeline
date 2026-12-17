import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { html } from "lit";

import { ReusableMediaViewerElement } from "../../components/reusable/media-viewer.ts";

if (!customElements.get("story-media-viewer")) {
  customElements.define("story-media-viewer", class extends ReusableMediaViewerElement {});
}

// A neutral generated image keeps the story free of any case or family material.
const src = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="#d9d2c7"/><circle cx="400" cy="250" r="120" fill="#b7472a"/></svg>',
)}`;

const meta: Meta = {
  title: "Components/Media viewer",
  args: {
    src,
    alt: "Placeholder artwork",
    caption: "Pinch, wheel, double-tap or arrow keys to explore.",
  },
  render: ({ src, alt, caption }) =>
    html`<story-media-viewer src=${src} alt=${alt} caption=${caption}></story-media-viewer>`,
};
export default meta;

export const Default: StoryObj = {};
