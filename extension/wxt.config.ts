import { defineConfig } from "wxt";
import { siteMatches, withoutDevelopmentOrigins } from "./src/bridge/origins";
import { SHOW_PANEL_COMMAND } from "./src/contentScript/activeTabPanel";
import { httpsOrigin } from "./src/deployment";
import { extensionPagesCsp } from "./src/extensionCsp";
import { withoutDraftPlatforms } from "./src/extract/sites";
import { dataCollectionPermissions } from "./src/privacy/dataCollection";

const siteOrigin = httpsOrigin("WXT_SITE_ORIGIN", process.env.WXT_SITE_ORIGIN);
const serviceOrigin = httpsOrigin("WXT_SERVICE_ORIGIN", process.env.WXT_SERVICE_ORIGIN);

export default defineConfig({
  srcDir: "src",
  manifestVersion: 3,
  // otherwise the zips are named from package.json, and /install tells people to download verdict-
  zip: {
    name: "verdict",
  },
  manifest: ({ browser }) => ({
    name: "Verdict",
    description: "Counts what the reviews on a listing have in common, on your own machine.",
    // the same curve ui/rosette.ts draws, filled rather than stroked so it survives 16px
    icons: {
      16: "icons/16.png",
      32: "icons/32.png",
      48: "icons/48.png",
      128: "icons/128.png",
    },
    action: {
      default_icon: {
        16: "icons/16.png",
        32: "icons/32.png",
        48: "icons/48.png",
        128: "icons/128.png",
      },
    },
    // neither carries an install warning. alarms survives the worker being killed; setInterval does
    // not. storage is chrome.storage.sync, for preferences only
    permissions: ["alarms", "storage"],
    host_permissions: [],
    // covers both opt ins. never granted at install: each is requested inside the click that enables
    // it, and released once neither needs it
    optional_host_permissions: serviceOrigin === null ? [] : [`${serviceOrigin}/*`],
    // no permission and no install warning, it only brings back a panel the reader closed
    commands: {
      [SHOW_PANEL_COMMAND]: {
        suggested_key: { default: "Alt+Shift+V" },
        description: "Show the Verdict panel on this page",
      },
    },
    externally_connectable: {
      matches: siteMatches(siteOrigin),
    },
    ...(browser === "firefox" && {
      browser_specific_settings: {
        gecko: {
          id: "verdict@anshuman-krishna.github.io",
          // the first that shows data_collection_permissions
          strict_min_version: "140.0",
          data_collection_permissions: dataCollectionPermissions(serviceOrigin),
        },
      },
    }),
  }),
  hooks: {
    "build:manifestGenerated": (wxt, manifest) => {
      if (wxt.config.mode === "production") {
        withoutDevelopmentOrigins(manifest);
        withoutDraftPlatforms(manifest);
        // not in development, where the page also talks to the dev server
        manifest.content_security_policy = {
          extension_pages: extensionPagesCsp(
            [siteOrigin, serviceOrigin].filter((origin) => origin !== null),
          ),
        };
      }
    },
  },
});
