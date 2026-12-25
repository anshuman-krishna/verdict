import { parseStoredReport } from "../../score/report";
import type { HistoryEntry } from "../../storage/history";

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
