import { defineConfig } from "vite";
import { resolve } from "node:path";

// the python canary drives the shipped extractor instead of a copy of it, so the extractor has to
// exist as something node can run. nothing built here goes into the extension
//
// happy-dom stays external and is resolved from extension/node_modules at run time, which keeps
// this artefact small and keeps the dom implementation a development dependency rather than
// something bundled.
export default defineConfig({
  build: {
    ssr: true,
    target: "node20",
    outDir: ".output/canary",
    emptyOutDir: true,
    lib: {
      entry: resolve(import.meta.dirname, "src/canary/cli.ts"),
      formats: ["es"],
    },
    rollupOptions: {
      external: ["happy-dom", /^node:/],
      output: { entryFileNames: "extract.mjs" },
    },
  },
});
