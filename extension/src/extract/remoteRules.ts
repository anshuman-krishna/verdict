import { SITE_ORIGIN } from "../deployment";

// the id becomes a path segment, so it may only ever be one
const SAFE_SITE_ID = /^[a-z0-9-]+$/;

export function isSafeSiteId(siteId: string): boolean {
  return SAFE_SITE_ID.test(siteId);
}

// null when this build has no website to fetch rules from
export function remoteRulesUrl(
  siteId: string,
  siteOrigin: string | null = SITE_ORIGIN,
): string | null {
  if (!isSafeSiteId(siteId)) {
    throw new Error(`not a site id: ${siteId}`);
  }
  return siteOrigin === null ? null : `${siteOrigin}/rules/${siteId}.json`;
}

export function remoteRulesCacheKey(siteId: string): string {
  if (!isSafeSiteId(siteId)) {
    throw new Error(`not a site id: ${siteId}`);
  }
  return `remoteRules:${siteId}`;
}

// one signing key covers every site, so a new storefront needs no key ceremony
// placeholder key, nothing can sign
export const REMOTE_RULES_PUBLIC_KEY_JWK: JsonWebKey = {
  kty: "EC",
  crv: "P-256",
  x: "vmDL-YVSMASGJKoPDmaGBE_Kn-Q2I2cuFJQffvFTiss",
  y: "tPKTrg6779ExvNC0V01uZl8JDh1TiCz4jZxdElpr80k",
};
