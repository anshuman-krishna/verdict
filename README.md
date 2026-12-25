# verdict

a browser extension that reads the reviews on the product page you have open and shows you what
they have in common: which ones repeat each other, which arrived all at once, which describe some
other product.

it runs in your browser, on pages you already loaded. there is no account, and nothing is sent
anywhere unless you switch on the optional reviewer network.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/front-still.webp">
  <img alt="the front page: a kettle's 56 reviews as one long printout, which folds up where fourteen of them repeat, then tears apart and sorts itself by each thing that is counted" src="docs/front.webp" width="960">
</picture>

that is the front page of its website. below is the demo on it, with the extension's own panel.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/demo-dark.png">
  <img alt="three boxes to change a listing with, the listing's 68 reviews as a chart and as a list, and the panel next to them. twelve arrived on april 5 and fourteen on april 20. duplicate text is open in the panel, and the fourteen are marked in the chart and in the list" src="docs/demo-light.png" width="960">
</picture>

the kettle and its reviews are made up. the panel and the counting are the real ones. tick what
happened to the listing and it counts again, open a row and the reviews behind it are marked.

## what it does not do yet

| missing | so |
|---|---|
| extraction rules for amazon | it cannot read a real amazon page |
| listings labelled by hand | there is no model and no score, only counts |

both have to be done by hand, against real pages. everything around them is built and tested, and
the extension says which of the two it is missing instead of making something up.

## try it

node 22.18 or newer, [uv](https://docs.astral.sh/uv/) and [just](https://just.systems).

```
just setup
cd site && npm run dev
```

and open `localhost:4321/demo`. to load the extension itself:

```
just ext build
```

- chrome: `chrome://extensions`, developer mode on, load unpacked, `extension/.output/chrome-mv3`
- firefox 140 or newer: `about:debugging#/runtime/this-firefox`, load temporary add-on,
  `extension/.output/firefox-mv3/manifest.json`

`just ext dev` opens a browser with it already loaded.

## how it fits together

```
  ┌──────────────────────────── your browser ────────────────────────────┐
  │   product page                              website, if there is one │
  │   content script reads reviews              history and check pages  │
  │            │                                         │               │
  │            ▼                                         ▼               │
  │   five signals ──► model, if there is one ──► panel, local history   │
  └────────────┬─────────────────────────────────────────────────────────┘
               │ only after you opt in
               ▼
        reviewer graph service
```

```
extension/   typescript, wxt, manifest v3. chrome and firefox from one codebase
research/    python. the same signals again, plus training and evaluation
service/     fastapi. the optional reviewer graph, with its own readme
site/        astro, static. the demo, the method, and pages that talk to the extension
schema/      constants both languages read
tests/       fixtures both sides check themselves against
```

## the parts that took some thinking

### the scoring maths is written twice

python trains, typescript runs. `just parity` runs both against `tests/parity/vectors.jsonl` and
fails if they differ by more than one in a million.

### a slow listing is not a suspicious one

arrival bursts are days far above the median of the four weeks before. a listing with a review
every third day has a median of zero, and against zero every review is a burst. so the listing's
own average stands in, and a lone review never counts.

### "2 months ago" is not a date

every review that says it lands on the same day, which would look like a burst on exactly the
listings with the most reviews. relative dates are stored with how wide they are, and only exact
and day wide ones reach the timeline.

### any pile of reviews has a cleanest split

so a claim that the wording changed on some day only stands if ninety nine shuffles of the same
reviews never split as cleanly.

### most people never name the thing

in the listings written for the tests, two ordinary reviews in three never use a word from their
product's title. a high share proves nothing, so the panel says that, and quotes from the longest
run of them, because reviews of some other product come one after another. it reads the words to
decide. the hashes that are good enough for an average put 14 of the demo's 42 kettle reviews on
the wrong side, "the kettle is good" among them.

### a missing signal is not a refusal

some pages show no verification badge. the model fills the gap from what it saw in training, the
interval gets wider, and the panel says what was missing and whether the platform never records it
or this page just did not show it.

### a number that means nothing is not shown

rating shape needs to know what an ordinary spread of stars looks like in a category. nobody has
measured that here, and against a flat guess an ordinary well liked product comes out more than
half bought. so the row says "not measured", and `just preflight` refuses to ship a model trained
on the flat guess.

### a report can be argued with

exported as json it carries every input the model was handed. `just dispute report.json` runs it
again and exits non zero if the number does not follow.

### the front page is the listing itself

`site/src/scene/` prints the demo's reviews on one strip of paper and draws it with plain webgl, no
library. which pages light up for a number is asked of the code that made the number, at build
time. the paper is arithmetic, so `listingScene.spec.ts` can hold it to being paper: no page
stretches, none goes through the floor. where drawing is slow, or somebody asked for less motion,
it is one still picture for each part. without webgl the words stand alone.

### platforms are data

`schema/sites.json` holds hosts, url shapes and which signals exist. url parsing, manifest matches
and the wording in the ui come out of it. a new one is an entry there and a rules file in
`extension/src/extract/rules/`.

### it only looks when you do

you can save a listing and the next visit says what moved since. nothing polls it in the meantime.
the settings page has a switch that stops all reading, and one per platform.

## what stops it phoning home

- `extension/tests/no-network.spec.ts` fails if a default check makes any request at all.
- `just preflight` reads the built bundle for hosts the manifest does not declare, remote code,
  unexplained permissions and a loosened content security policy.
- a build talks to no website and no service unless it is told their names:

| variable | when | what |
|---|---|---|
| `WXT_SITE_ORIGIN` | building the extension | the one https origin allowed to ask for history and checks |
| `WXT_SERVICE_ORIGIN` | building the extension | the reviewer graph service |
| `VERDICT_API_HOST` | running the service | the name caddy answers on |

- the website can ask for history or a check, through a relay that works in both browsers. the
  background worker checks the tab's real origin on every message, and a pasted link is cut down to
  a product path on a known host before anything opens it.
- every message between the page, the worker and storage is parsed, not trusted, and so is an
  imported history file.

## commands

```
just check           build, test, lint, parity, translations, prose. the gate before a commit
just preflight       check the built bundle against what gets extensions removed
just site-budget     build the site and check what its pages load
just site-smoke      open the front page in a real browser and read its words off the picture
just browser-smoke   load the build in a real chromium
just firefox-smoke   and in the firefox on your machine
just release         zips and a manifest of their hashes, refused over 8 mb
just --list          the rest: training, audits, the canary, disputes, backups
```
