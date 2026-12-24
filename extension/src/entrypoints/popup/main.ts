import { browser } from "wxt/browser";
import {
  isPanelHiddenOnActiveTab,
  showPanelOnActiveTab,
  type TabsPort,
} from "../../contentScript/activeTabPanel";
import { translatorForBrowser } from "../../i18n/locale";
import { rescore } from "../../score/rescore";
import { BUNDLED_MODEL } from "../../score/model";
import { parseStoredReport } from "../../score/report";
import { PRIVACY_POLICY_VERSION, pendingPolicyChanges } from "../../privacy/commitments";
import {
  getAcknowledgedPolicyVersion,
  getAnalysisEnabled,
  setAcknowledgedPolicyVersion,
  setAnalysisEnabled,
} from "../../storage/settings";
import {
  deleteAllHistory,
  exportHistoryAsCsv,
  exportHistoryAsJson,
  listChecksOfProduct,
  listHistory,
  type HistoryEntry,
} from "../../storage/history";
import { listWatchlist, unwatchListing } from "../../storage/watchlist";
import { renderPopup } from "../../ui/historyList";
import { renderReportDetail } from "../../ui/reportDetail";
import { reportAsText, reportDocumentJson, reportFilename } from "../../score/reportDocument";

function download(filename: string, content: string, mimeType: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

// the panel opens /popup.html#SERIAL, so the report it was showing comes up first
export function entryForSerial(
  entries: readonly HistoryEntry[],
  hash: string,
): HistoryEntry | null {
  let serial: string;
  try {
    serial = decodeURIComponent(hash.replace(/^#/, "")).toUpperCase();
  } catch {
    // a hash anyone can type must not leave the popup blank
    return null;
  }
  if (serial === "") {
    return null;
  }
  return entries.find((entry) => parseStoredReport(entry.report)?.serial === serial) ?? null;
}

const translator = translatorForBrowser();

const activeTab: TabsPort = {
  query: (filter) => browser.tabs.query(filter),
  sendMessage: (tabId, message) => browser.tabs.sendMessage(tabId, message),
};
// the words may fall back to english while the browser asks for another language
document.documentElement.lang = translator.language;

async function refresh(openId: number | null = null): Promise<void> {
  const app = document.getElementById("app");
  if (app === null) {
    return;
  }
  const entries = await listHistory();
  const open = entries.find((entry) => entry.id === openId) ?? null;

  if (open !== null) {
    const earlier = await listChecksOfProduct(open.productKey ?? "", open.timestamp);
    renderReportDetail(
      app,
      open,
      rescore(open, BUNDLED_MODEL),
      {
        onBack: () => void refresh(),
        onExportText: (report) =>
          download(
            reportFilename(report, "txt"),
            reportAsText(report, open.title, Date.now()),
            "text/plain",
          ),
        onExportJson: (report) =>
          download(
            reportFilename(report, "json"),
            reportDocumentJson(report, open.title, Date.now(), open.featureVector),
            "application/json",
          ),
      },
      earlier,
      translator,
    );
    return;
  }

  const policyChanges = pendingPolicyChanges(await getAcknowledgedPolicyVersion());
  const watchlist = await listWatchlist();
  const analysisEnabled = await getAnalysisEnabled();
  const panelHidden = await isPanelHiddenOnActiveTab(activeTab);
  renderPopup(
    app,
    entries.map((entry) => ({ ...entry, rescored: rescore(entry, BUNDLED_MODEL) })),
    {
      onExportJson: async () =>
        download("verdict-history.json", await exportHistoryAsJson(), "application/json"),
      onExportCsv: async () =>
        download("verdict-history.csv", await exportHistoryAsCsv(), "text/csv"),
      onDeleteAll: async () => {
        await deleteAllHistory();
        await refresh();
      },
      onOpenSettings: () => browser.runtime.openOptionsPage(),
      onOpenEntry: (id) => void refresh(id),
      onAcknowledgePolicy: async () => {
        await setAcknowledgedPolicyVersion(PRIVACY_POLICY_VERSION);
        await refresh();
      },
      onUnwatch: async (productKey) => {
        await unwatchListing(productKey);
        await refresh();
      },
      onResumeAnalysis: async () => {
        await setAnalysisEnabled(true);
        await refresh();
      },
      onShowPanel: async () => {
        // the panel is on the page now, which is where the reader wants to look
        if (await showPanelOnActiveTab(activeTab)) {
          window.close();
        }
      },
    },
    "",
    {
      pendingPolicyChanges: policyChanges,
      translator,
      watchlist,
      analysisEnabled,
      panelHidden,
      scores: BUNDLED_MODEL !== null,
    },
  );
}

async function start(): Promise<void> {
  const entries = await listHistory();
  await refresh(entryForSerial(entries, location.hash)?.id ?? null);
}

void start();
