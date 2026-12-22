import { fileURLToPath } from "node:url";
import { defineConfig } from "vite-plus";
import kit from "./vite.project-site.config.ts";

export default defineConfig({
  publicDir: false,
  build: {
    ...kit.build,
    outDir: "dist/embed",
    lib: {
      entry: fileURLToPath(new URL("./site/embed-entry.ts", import.meta.url)),
      formats: ["es"],
      fileName: () => "luum-embed.js",
    },
  },
});
