export const DEVELOPMENT_SITE_MATCH = "http://localhost/*";

export function siteMatches(siteOrigin: string | null): string[] {
  return siteOrigin === null
    ? [DEVELOPMENT_SITE_MATCH]
    : [`${siteOrigin}/*`, DEVELOPMENT_SITE_MATCH];
}

export function isTrustedSiteOrigin(
  origin: string | undefined,
  development: boolean,
  siteOrigin: string | null,
): boolean {
  if (origin === undefined) {
    return false;
  }
  if (origin === siteOrigin) {
    return true;
  }
  if (!development) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  return parsed.protocol === "http:" && parsed.hostname === "localhost" && parsed.origin === origin;
}

export interface MessageSenderShape {
  origin?: string;
  url?: string;
  frameId?: number;
}

export function senderOrigin(sender: MessageSenderShape): string | undefined {
  // a framed page can be clickjacked, and chrome lets subframes message us directly
  if (sender.frameId !== undefined && sender.frameId !== 0) {
    return undefined;
  }
  if (sender.origin !== undefined && sender.origin !== "") {
    return sender.origin;
  }
  if (sender.url === undefined) {
    return undefined;
  }
  try {
    return new URL(sender.url).origin;
  } catch {
    return undefined;
  }
}

interface ManifestShape {
  externally_connectable?: { matches?: string[]; ids?: string[] };
  content_scripts?: { matches?: string[] }[];
}

// store builds never trust localhost
export function withoutDevelopmentOrigins<T extends ManifestShape>(manifest: T): T {
  const keep = (matches: string[] | undefined) =>
    matches?.filter((match) => match !== DEVELOPMENT_SITE_MATCH);

  if (manifest.externally_connectable?.matches !== undefined) {
    const matches = keep(manifest.externally_connectable.matches) ?? [];
    // without this key any other extension may connect, so an empty list is said out loud
    manifest.externally_connectable = matches.length === 0 ? { ids: [] } : { matches };
  }
  if (manifest.content_scripts !== undefined) {
    manifest.content_scripts = manifest.content_scripts
      .map((script) => ({ ...script, matches: keep(script.matches) }))
      .filter((script) => script.matches === undefined || script.matches.length > 0);
  }
  return manifest;
}
