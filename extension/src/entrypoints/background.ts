import { browser } from "wxt/browser";
import type { ReportOutcome } from "../score/buildReport";
import { analyzeViaHiddenTab } from "../bridge/analyzeViaTab";
import { CheckTabs } from "../bridge/checkTabs";
import { answerCommand } from "../contentScript/activeTabPanel";
import { handleBridgeMessage } from "../bridge/handler";
import { isTrustedSiteOrigin, senderOrigin } from "../bridge/origins";
import { BridgeRateLimiter } from "../bridge/rateLimit";
import { routeRuntimeMessage } from "../bridge/runtimeRouter";
import { BUNDLED_RULES } from "../extract/bundledRules";
import {
  loadRulesForEverySite,
  trustedRulesForEverySite,
  trustedRulesForSite,
} from "../extract/rulesLoader";
import { siteIdsMatchedBy } from "../extract/sites";
import { CONTRIBUTION_ENDPOINT, SITE_ORIGIN } from "../deployment";
import { flushDueContributions } from "../graph/submit";
import { pruneExpiredReviewsCache } from "../storage/reviewsCache";
import { PRIVACY_POLICY_VERSION } from "../privacy/commitments";
import { UNINSTALL_URL } from "../siteLinks";
import { setAcknowledgedPolicyVersion } from "../storage/settings";
import { serveStorageRequest } from "../storage/serveStorage";
import { badgeForOutcome } from "../ui/badge";

type ResultListener = (tabId: number, outcome: ReportOutcome | null) => void;
const resultListeners = new Set<ResultListener>();

browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const answer = routeRuntimeMessage(message, sender, {
    onAnalysisResult: (tabId, outcome) => {
      for (const listener of resultListeners) {
        listener(tabId, outcome);
      }
    },
    answerBridge,
    serveStorage: (request, from) =>
      serveStorageRequest(request, from, {
        rules: (siteId) => trustedRulesForSite(siteId),
        isCheckTab: (tabId) => checkTabs.has(tabId),
      }),
  });
  if (answer === undefined) {
    return undefined;
  }
  answer.then(sendResponse);
  return true;
});

function addResultListener(listener: ResultListener): () => void {
  resultListeners.add(listener);
  return () => resultListeners.delete(listener);
}

const checkTabs = new CheckTabs();

function analyzeUrl(url: string) {
  return analyzeViaHiddenTab(url, {
    createTab: async (tabUrl) => {
      const tab = await browser.tabs.create({ url: tabUrl, active: false });
      if (tab.id === undefined) {
        throw new Error("browser.tabs.create returned a tab with no id");
      }
      checkTabs.remember(tab.id);
      return tab.id;
    },
    removeTab: async (tabId) => {
      checkTabs.forget(tabId);
      await browser.tabs.remove(tabId);
    },
    addResultListener,
  });
}

// a platform this build does not run a content script on cannot be read, so the bridge and
// the rules refresh both follow the manifest rather than the registry
function readablePlatformIds(): string[] {
  const declared = browser.runtime.getManifest().content_scripts ?? [];
  return siteIdsMatchedBy(declared.flatMap((script) => script.matches ?? []));
}

const trustOrigin = (origin: string | undefined) =>
  isTrustedSiteOrigin(origin, import.meta.env.MODE !== "production", SITE_ORIGIN);

async function answerBridge(message: unknown, origin: string | undefined) {
  // what this build can read right now, not only what it shipped with
  const rules = await trustedRulesForEverySite(readablePlatformIds()).catch(() => BUNDLED_RULES);
  const rateLimiter = await rateLimiterReady;
  const response = await handleBridgeMessage(message, {
    bundledRules: rules,
    analyzeUrl,
    rateLimiter,
    origin,
    trustOrigin,
  });
  browser.storage.session.set({ [RATE_LIMIT_KEY]: rateLimiter.snapshot() }).catch(() => {});
  return response;
}

const CONTRIBUTION_ALARM_NAME = "verdict:flush-graph-contributions";
const CONTRIBUTION_ALARM_PERIOD_MINUTES = 30;

const RETENTION_ALARM_NAME = "verdict:prune-reviews-cache";
const RETENTION_ALARM_PERIOD_MINUTES = 6 * 60;

// off the page's critical path, and with no storefront referrer attached
const RULES_ALARM_NAME = "verdict:refresh-rules";
// ticks twice a day so an expired document is picked up promptly, fetches once
const RULES_ALARM_PERIOD_MINUTES = 12 * 60;

// session storage lives in memory and goes with the browser, so nothing here reaches disk
const RATE_LIMIT_KEY = "verdict:bridge-rate-limit";

async function restoreRateLimiter(): Promise<BridgeRateLimiter> {
  try {
    const stored = await browser.storage.session.get(RATE_LIMIT_KEY);
    return BridgeRateLimiter.restore(stored[RATE_LIMIT_KEY]);
  } catch {
    return new BridgeRateLimiter();
  }
}

const rateLimiterReady = restoreRateLimiter();

export default defineBackground(() => {
  if (UNINSTALL_URL !== null) {
    browser.runtime.setUninstallURL?.(UNINSTALL_URL);
  }

  browser.runtime.onInstalled.addListener((details) => {
    // an update leaves it alone, so whatever changed since shows up as pending
    if (details.reason === "install") {
      setAcknowledgedPolicyVersion(PRIVACY_POLICY_VERSION).catch(() => {});
    }
  });

  browser.commands.onCommand.addListener((command) => {
    answerCommand(command, {
      query: (filter) => browser.tabs.query(filter),
      sendMessage: (tabId, message) => browser.tabs.sendMessage(tabId, message),
    }).catch(() => {});
  });

  browser.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
    answerBridge(message, senderOrigin(sender)).then(sendResponse);
    return true;
  });

  browser.alarms.create(CONTRIBUTION_ALARM_NAME, {
    periodInMinutes: CONTRIBUTION_ALARM_PERIOD_MINUTES,
  });
  browser.alarms.create(RETENTION_ALARM_NAME, {
    periodInMinutes: RETENTION_ALARM_PERIOD_MINUTES,
  });
  browser.alarms.create(RULES_ALARM_NAME, {
    periodInMinutes: RULES_ALARM_PERIOD_MINUTES,
  });
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === CONTRIBUTION_ALARM_NAME && CONTRIBUTION_ENDPOINT !== null) {
      flushDueContributions({ endpoint: CONTRIBUTION_ENDPOINT }).catch(() => {});
      return;
    }
    if (alarm.name === RETENTION_ALARM_NAME) {
      pruneExpiredReviewsCache().catch(() => {});
      return;
    }
    if (alarm.name === RULES_ALARM_NAME) {
      loadRulesForEverySite(readablePlatformIds()).catch(() => {});
    }
  });

  // a browser that was closed for a week sweeps on the way back up
  pruneExpiredReviewsCache().catch(() => {});
  // a service worker wakes far more often than rules change, so the ttl decides
  loadRulesForEverySite(readablePlatformIds()).catch(() => {});

  // one glance at the toolbar, no need to open the popup
  addResultListener((tabId, outcome) => {
    const badge = badgeForOutcome(outcome);
    browser.action.setBadgeText({ tabId, text: badge.text }).catch(() => {});
    browser.action.setBadgeBackgroundColor({ tabId, color: badge.color }).catch(() => {});
  });
});
