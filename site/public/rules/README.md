# published extraction rules

`amazon.json` would be served from here, unchanged, at `<site>/rules/amazon.json`. a build
made with `WXT_SITE_ORIGIN` set fetches it once a day (`extension/src/extract/remoteRules.ts`).
a build made without it has nowhere to fetch from and uses the rules it shipped with.

the request carries no parameters, no cookie and no identifier, and is the same for everybody.
it is a plain file in `public/` so that stays true.

to publish:

1. edit `extension/src/extract/rules/amazon.json` and bump its `version`
2. `just sign-rules --key path/to/private-key.jwk.json`, which writes the envelope here
3. commit both files and deploy the site

the extension checks the signature, refuses anything older than what it already trusts, and
falls back to its bundled copy when either fails. the envelope is committed so what was served
on a given day can be checked later. the signing key never is.

nothing is served here yet. no keypair exists, and the amazon rules have no fields until there
are saved pages to check them against.
