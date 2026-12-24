import { defineConfig } from "vitest/config";
import { WxtVitest } from "wxt/testing/vitest-plugin";

export default defineConfig({
  plugins: [WxtVitest()],
  test: {
    // a build connected to both, on names reserved for examples. the build with neither is
    // covered by passing null where it matters
    env: {
      WXT_SITE_ORIGIN: "https://verdict.example",
      WXT_SERVICE_ORIGIN: "https://api.verdict.example",
    },
  },
});
