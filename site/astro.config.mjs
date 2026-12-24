import { defineConfig } from "astro/config";

export default defineConfig({
  output: "static",
  // the default drops the space between a line's last word and the tag on the next line
  compressHTML: true,
  // the content security policy runs scripts from files only, never inline
  vite: {
    build: {
      assetsInlineLimit: 0,
    },
  },
});
