import { isDraftSite, SITES, storefrontHosts, type SiteDefinition } from "./extract/sites";

// the browser's own default says nothing about images or requests, so markup that slipped past
// an escape in a history file could still call home from the popup
export function extensionPagesCsp(
  connectOrigins: readonly string[],
  sites: readonly SiteDefinition[] = SITES,
): string {
  const shipped = sites.filter((site) => !isDraftSite(site.id, sites));
  const images = [
    ...storefrontHosts(shipped).map((host) => `https://${host}`),
    ...shipped.flatMap((site) => site.imageHosts ?? []).map((host) => `https://*.${host}`),
  ];
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    // the kept and excluded strip is two widths written on the element
    "style-src-attr 'unsafe-inline'",
    `img-src 'self' ${images.join(" ")}`,
    `connect-src ${connectOrigins.length === 0 ? "'none'" : connectOrigins.join(" ")}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}
