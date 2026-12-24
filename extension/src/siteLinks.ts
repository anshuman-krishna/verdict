import { REPOSITORY_URL, SITE_ORIGIN } from "./deployment";

export const ISSUES_URL = `${REPOSITORY_URL}/issues`;

// a build with no website sends people to the repository, which always exists
export const STATUS_URL = SITE_ORIGIN === null ? null : `${SITE_ORIGIN}/status`;
export const UNINSTALL_URL = SITE_ORIGIN === null ? null : `${SITE_ORIGIN}/uninstalled`;
export const CHANGELOG_URL = SITE_ORIGIN === null
  ? `${REPOSITORY_URL}/commits/main`
  : `${SITE_ORIGIN}/changelog`;
