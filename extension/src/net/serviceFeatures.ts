import { browser } from "wxt/browser";
import { SERVICE_ORIGIN } from "../deployment";
import { clearContributionQueue } from "../graph/queue";
import { servicePermissions } from "../privacy/dataCollection";
import {
  getGraphContributionEnabled,
  getReputationLookupEnabled,
  setGraphContributionEnabled,
  setReputationLookupEnabled,
} from "../storage/settings";

export type ServiceFeature = "reputation" | "contribution";

export interface PermissionApi {
  request: (origins: string[]) => Promise<boolean>;
  remove: (origins: string[]) => Promise<boolean>;
}

const browserPermissions: PermissionApi = {
  request: (origins) => browser.permissions.request(servicePermissions(origins)),
  remove: (origins) => browser.permissions.remove(servicePermissions(origins)),
};

export interface ServiceFeatureOptions {
  serviceOrigin?: string | null;
  permissionApi?: PermissionApi;
  setEnabled?: (enabled: boolean) => Promise<unknown>;
  isOtherEnabled?: () => Promise<boolean>;
  clearQueue?: () => Promise<void>;
}

const STORED = {
  reputation: { set: setReputationLookupEnabled, isOtherEnabled: getGraphContributionEnabled },
  contribution: { set: setGraphContributionEnabled, isOtherEnabled: getReputationLookupEnabled },
};

// both features talk to one host, so they share one permission and it goes back to the
// browser when the second of them is switched off
export async function setServiceFeature(
  feature: ServiceFeature,
  enabled: boolean,
  options: ServiceFeatureOptions = {},
): Promise<boolean> {
  const permissionApi = options.permissionApi ?? browserPermissions;
  const setEnabled = options.setEnabled ?? STORED[feature].set;
  const isOtherEnabled = options.isOtherEnabled ?? STORED[feature].isOtherEnabled;
  const serviceOrigin = options.serviceOrigin === undefined ? SERVICE_ORIGIN : options.serviceOrigin;

  if (enabled) {
    if (serviceOrigin === null || !(await permissionApi.request([`${serviceOrigin}/*`]))) {
      return false;
    }
    await setEnabled(true);
    return true;
  }

  await setEnabled(false);
  if (feature === "contribution") {
    // off means nothing already queued goes out either
    await (options.clearQueue ?? clearContributionQueue)();
  }
  if (serviceOrigin !== null && !(await isOtherEnabled())) {
    await permissionApi.remove([`${serviceOrigin}/*`]);
  }
  return false;
}
