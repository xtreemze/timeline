import { withThemeByDataAttribute } from "@storybook/addon-themes";
import type { Preview } from "@storybook/web-components-vite";

import "../site/styles.css";

const preview: Preview = {
  decorators: [
    withThemeByDataAttribute({
      themes: { light: "light", dark: "dark" },
      defaultTheme: "light",
      attributeName: "data-theme",
    }),
    (story) => {
      document.body.style.display = "block";
      document.body.style.padding = "1rem";
      return story();
    },
  ],
  parameters: {
    layout: "fullscreen",
    viewport: {
      options: {
        phone: { name: "Phone 390", styles: { width: "390px", height: "844px" }, type: "mobile" },
        tablet: {
          name: "Tablet 820",
          styles: { width: "820px", height: "1180px" },
          type: "tablet",
        },
      },
    },
    a11y: { test: "error" },
    controls: { expanded: true },
  },
  initialGlobals: { viewport: { value: "phone", isRotated: false } },
};

export default preview;
