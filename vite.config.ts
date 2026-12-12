import { fileURLToPath } from "node:url";

import { defineConfig } from "vite-plus";

const deckLayersSourceEntry = fileURLToPath(
  new URL("./node_modules/@deck.gl/layers/src/index.ts", import.meta.url),
);

export default defineConfig({
  fmt: {},
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
  root: "site",
  // Keep production assets relative so the same build works under GitHub Pages' /timeline/ subpath.
  base: "./",
  // deck.gl ships its TypeScript source in the package. Resolving the public layers
  // entry to that source keeps individual layer modules visible to Rolldown, so the
  // TextLayer graph can be split instead of collapsing behind one oversized module.
  // This intentionally preserves the normal (including WebGPU) implementation rather
  // than switching to the lighter WebGL-only export condition.
  resolve: {
    alias: [{ find: /^@deck\.gl\/layers$/, replacement: deckLayersSourceEntry }],
  },
  build: {
    emptyOutDir: true,
    outDir: "../dist",
    sourcemap: false,
    target: "chrome155",
    manifest: true,
    rolldownOptions: {
      preserveEntrySignatures: "allow-extension",
      input: {
        main: new URL("./site/index.html", import.meta.url).pathname,
        lum: new URL("./site/lum/index.html", import.meta.url).pathname,
        workspace: new URL("./site/workspace.html", import.meta.url).pathname,
        presentation: new URL("./site/presentation.html", import.meta.url).pathname,
        embed: new URL("./site/embed-entry.ts", import.meta.url).pathname,
      },
      output: {
        entryFileNames: (chunk) => {
          if (chunk.name === "embed") return "embed/luum-embed.js";
          return "assets/[name]-[hash].js";
        },
        strictExecutionOrder: true,
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            {
              name: "luma-webgpu",
              test: /node_modules[\\/]@luma\\.gl[\\/]webgpu[\\/]/,
              maxSize: 300_000,
              priority: 40,
            },
            {
              name: "pdf-runtime",
              test: /node_modules[\\/]pdfjs-dist[\\/]/,
              maxSize: 400_000,
              priority: 30,
            },
            {
              name: "world-rendering",
              test: /node_modules[\\/](?:@deck\\.gl|@luma\\.gl|@math\\.gl|@loaders\\.gl|@probe\\.gl)[\\/]/,
              maxSize: 400_000,
              priority: 25,
            },
            {
              name: "legacy-graph",
              test: /node_modules[\\/]@memgraph[\\/]orb[\\/]/,
              maxSize: 400_000,
              priority: 20,
            },
            {
              name: "application",
              test: /[\\/](?:site|src)[\\/]/,
              entriesAware: true,
              maxSize: 350_000,
              priority: 5,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    open: true,
    watch: {
      include: ["site/**", "src/**"],
    },
  },
  preview: {
    port: 4173,
  },
});
