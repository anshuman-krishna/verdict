import { defineConfig } from "astro/config";

export default defineConfig({
  output: "static",
  // the default drops the space between a line's last word and the tag on the next line
  compressHTML: true,
  // the content security policy runs scripts from files only, never inline
  devToolbar: { enabled: false },
  vite: {
    // the site borrows the extension's styles and its counting
    server: { fs: { allow: [".."] } },
    build: {
      assetsInlineLimit: 0,
    },
  },
});
