// where this build's website and reviewer network live. there is no default on purpose: the
// website can read a reader's history over the bridge, so a build that names a host nobody
// here controls hands that history to whoever does
export function httpsOrigin(name: string, value: string | undefined): string | null {
  if (value === undefined || value === "") {
    return null;
  }
  const parsed = URL.canParse(value) ? new URL(value) : null;
  if (
    parsed === null || parsed.protocol !== "https:" || parsed.origin !== value ||
    // a manifest would read this as every host under it
    value.includes("*")
  ) {
    throw new Error(`${name} must be a bare https origin such as https://verdict.example, not ${value}`);
  }
  return value;
}

export const SITE_ORIGIN = httpsOrigin("WXT_SITE_ORIGIN", import.meta.env.WXT_SITE_ORIGIN);
export const SERVICE_ORIGIN = httpsOrigin("WXT_SERVICE_ORIGIN", import.meta.env.WXT_SERVICE_ORIGIN);

export const REPOSITORY_URL = "https://github.com/anshuman-krishna/verdict";

export const REPUTATION_ENDPOINT = SERVICE_ORIGIN === null
  ? null
  : `${SERVICE_ORIGIN}/v1/reputation/lookup`;
export const CONTRIBUTION_ENDPOINT = SERVICE_ORIGIN === null
  ? null
  : `${SERVICE_ORIGIN}/v1/graph/contribute`;
