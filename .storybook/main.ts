import tailwindcss from "@tailwindcss/vite";
import type { StorybookConfig } from "@storybook/web-components-vite";

const config: StorybookConfig = {
  framework: "@storybook/web-components-vite",
  core: { disableTelemetry: true },
  stories: ["../site/ui/stories/**/*.stories.ts"],
  addons: ["@storybook/addon-docs", "@storybook/addon-a11y", "@storybook/addon-themes"],
  // The app's own vite.config.ts sets root/build options for the production site; Storybook only
  // needs Tailwind so utilities and the @theme tokens resolve identically to the app.
  async viteFinal(viteConfig) {
    return { ...viteConfig, plugins: [...(viteConfig.plugins ?? []), tailwindcss()] };
  },
};

export default config;
