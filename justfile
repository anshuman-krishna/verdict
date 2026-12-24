set shell := ["bash", "-uc"]

setup:
    cd extension && npm ci
    cd site && npm ci
    cd research && uv sync
    cd service && uv sync

ext target:
    #!/usr/bin/env bash
    set -euo pipefail
    cd extension
    case "{{target}}" in
        dev) npm run dev ;;
        build) npm run build ;;
        test) npm run test ;;
        zip) npm run zip ;;
        *) echo "unknown ext target: {{target}}" >&2; exit 1 ;;
    esac

py target:
    #!/usr/bin/env bash
    set -euo pipefail
    case "{{target}}" in
        test) just _py-test ;;
        lint) just _py-lint ;;
        *) echo "unknown py target: {{target}}" >&2; exit 1 ;;
    esac

_py-test:
    #!/usr/bin/env bash
    set -uo pipefail
    for dir in research service; do
        (cd "$dir" && uv run pytest)
        code=$?
        # pytest exits 5 on zero tests
        if [ "$code" -ne 0 ] && [ "$code" -ne 5 ]; then
            exit "$code"
        fi
    done

_py-lint:
    #!/usr/bin/env bash
    set -euo pipefail
    for dir in research service; do
        (cd "$dir" && uv run ruff check . && uv run ruff format --check .)
    done

# held out, the corpus is handmade
# judge the fixture corpus against the extraction criteria
fixtures:
    #!/usr/bin/env bash
    set -euo pipefail
    cd extension && VERDICT_FIXTURE_GATE=1 npx vitest run tests/fixtures.spec.ts

#   just featurise research/labels.jsonl --output research/corpus.jsonl
# build the training corpus from labelled fixtures
featurise labels *args: canary-extractor
    #!/usr/bin/env bash
    set -euo pipefail
    uv --directory research run python -m verdict_research.corpus.cli "{{labels}}" {{args}}

#   just train corpus.jsonl --features a,b,c
#   just train graph.jsonl --features ... --slot reviewerGraph
# train, calibrate, evaluate, and export model.json
train corpus *args:
    #!/usr/bin/env bash
    set -euo pipefail
    # --directory keeps relative paths relative
    uv --directory research run python -m verdict_research.model.cli "{{corpus}}" {{args}}

#   just dispute verdict-report-7f2a-0091.json
# a report arrives from wherever the seller sent it, so paths stay yours
# run a report a seller sent back, signal by signal
dispute report *args:
    #!/usr/bin/env bash
    set -euo pipefail
    uv run --project research python -m verdict_research.dispute.cli "{{report}}" {{args}}

# reads model.json, never writes it
# score the exported model.json against a corpus
audit corpus *args:
    #!/usr/bin/env bash
    set -euo pipefail
    uv --directory research run python -m verdict_research.model.audit_cli "{{corpus}}" {{args}}

#   just lexicon vectors/glove.6B.100d.txt --max-tokens 40000 --write
# the source vectors and the licence that comes with them are yours
# quantise a word vector file into the table the extension bundles
lexicon vectors *args:
    #!/usr/bin/env bash
    set -euo pipefail
    uv run --project research python -m verdict_research.lexicon.cli "{{vectors}}" {{args}}

# say what table this build bundles, if any
lexicon-show *args:
    #!/usr/bin/env bash
    set -euo pipefail
    uv run --project research python -c \
      "import sys; from verdict_research.lexicon.cli import show; raise SystemExit(show(sys.argv[1:]))" \
      {{args}}

# *args would be split into words
# restore lexicon.json to its stated absent form
clear-lexicon reason="no word vector table has been built, so the hashed terms are what scores text":
    #!/usr/bin/env bash
    set -euo pipefail
    uv run --project research python -c \
      "import sys; from verdict_research.lexicon.cli import clear; raise SystemExit(clear(sys.argv[1:]))" \
      --reason "{{reason}}"

# *args would be split into words
# restore model.json to its stated absent form
clear-model reason="no model has been trained yet":
    #!/usr/bin/env bash
    set -euo pipefail
    uv --directory research run python -c \
      "import sys; from verdict_research.model.cli import clear; raise SystemExit(clear(sys.argv[1:]))" \
      --reason "{{reason}}"

# build the extractor the canary job drives
canary-extractor:
    #!/usr/bin/env bash
    set -euo pipefail
    cd extension && npm run build:canary

#   just canary research/canary-targets.json --write
# check live extraction health against the canary targets
canary targets *args: canary-extractor
    #!/usr/bin/env bash
    set -euo pipefail
    uv --directory research run python -m verdict_research.canary.cli "{{targets}}" {{args}}

#   just backups list data/verdict.db
#   just backups restore data/verdict.db --force
# list, verify, create, or restore graph backups
[positional-arguments]
backups *args:
    #!/usr/bin/env bash
    set -euo pipefail
    uv run --project service python -m verdict_service.graph.backup_cli "$@"

# stale output fails `just check`
# regenerate the band scale the website reads
export-vocabulary:
    #!/usr/bin/env bash
    set -euo pipefail
    cd extension && node scripts/export-vocabulary.mjs

#   just priors research/labels.jsonl --write
# estimate the organic rating shape per category from the listings labelled clean
priors labels *args: canary-extractor
    #!/usr/bin/env bash
    set -euo pipefail
    uv --directory research run python -m verdict_research.model.priors_cli "{{labels}}" {{args}}

#   just extract https://www.amazon.com/dp/B0ABCDEFGH < page.html
# show what each field matched on a saved page, and which strategy produced it
extract url *args: canary-extractor
    #!/usr/bin/env bash
    set -euo pipefail
    node extension/.output/canary/extract.mjs --explain "{{url}}" {{args}}

# runs on the built output
# check the built bundle against what gets extensions removed
preflight: (ext "build")
    #!/usr/bin/env bash
    set -euo pipefail
    cd extension
    node scripts/store-preflight.mjs --target chrome-mv3
    node scripts/store-preflight.mjs --target firefox-mv3

# needs `npx playwright install chromium` once, inside extension
# load the built extension in a real chromium, which happy-dom cannot stand in for
browser-smoke:
    #!/usr/bin/env bash
    set -euo pipefail
    export WXT_SITE_ORIGIN=https://verdict.example
    cd extension && npm run build && node scripts/browser-smoke.mjs

# uses the firefox that is installed, FIREFOX says where when it is somewhere unusual
# the same, in a real firefox
firefox-smoke:
    #!/usr/bin/env bash
    set -euo pipefail
    export WXT_SITE_ORIGIN=https://verdict.example
    cd extension && npm run build && node scripts/firefox-smoke.mjs

#   just sign-rules --key path/to/private-key.jwk.json
# the key never lives here
# sign the extraction rules for publishing
sign-rules *args:
    #!/usr/bin/env bash
    set -euo pipefail
    cd extension && node scripts/sign-rules.mjs {{args}}

#   just translations --stub de
# count what each language says, or print the file a new one starts as
translations *args:
    #!/usr/bin/env bash
    set -euo pipefail
    node extension/scripts/translations.mjs {{args}}

# check the shipped prose for em dashes and accusatory wording
prose:
    #!/usr/bin/env bash
    set -euo pipefail
    node extension/scripts/prose-gate.mjs

# nothing third party, the home page budget, bridge pages without javascript
site-budget:
    #!/usr/bin/env bash
    set -euo pipefail
    (cd site && npm run build)
    node extension/scripts/site-budget.mjs

# needs `npx playwright install chromium` once, inside extension. add firefox and webkit to ask
# them as well: just site-smoke chromium firefox webkit
# open the built front page in a real browser and check its scene never gets in the way of its words
site-smoke *browsers:
    #!/usr/bin/env bash
    set -euo pipefail
    (cd site && npm run build)
    cd extension && node scripts/site-smoke.mjs {{browsers}}

parity:
    #!/usr/bin/env bash
    set -euo pipefail
    cd extension && npx vitest run tests/parity.test.ts tests/productUrlParity.spec.ts
    cd ../research && uv run pytest tests/test_parity.py tests/test_product_url_parity.py

# refuses a build over 8 mb
# build the zips and write the release manifest
release: (ext "zip")
    #!/usr/bin/env bash
    set -euo pipefail
    cd extension && node scripts/release-manifest.mjs

check: (ext "build") (ext "test") (py "lint") (py "test") parity translations prose
