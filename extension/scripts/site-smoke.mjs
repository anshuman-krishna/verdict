#!/usr/bin/env node

// the built front page in a real browser, under the headers it is served with.
//   just site-smoke
//   node scripts/site-smoke.mjs firefox webkit     (after npx playwright install firefox webkit)

import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import * as playwright from "playwright";
import { decodePng, headersFor, spread, worstContrast } from "./siteSmoke.mjs";

const DIST = resolve(import.meta.dirname, "..", "..", "site", "dist");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};
// chromium remarks on every screenshot, and firefox on an address it sees too often
const NOT_OURS = /GPU stall due to ReadPixels|classified as a bounce tracker/;
const SIZES = [
  { width: 1440, height: 900 },
  { width: 1024, height: 700 },
  { width: 390, height: 700 },
];

function serve() {
  const rules = readFileSync(join(DIST, "_headers"), "utf8");
  const server = createServer((request, response) => {
    const path = new URL(request.url, "http://site").pathname;
    const file = join(DIST, path.endsWith("/") ? `${path}index.html` : path);
    for (const [name, value] of headersFor(rules, path)) {
      response.setHeader(name, value);
    }
    try {
      const body = readFileSync(file.startsWith(DIST) && extname(file) !== "" ? file : join(file, "index.html"));
      response.setHeader("content-type", TYPES[extname(file)] ?? "text/html; charset=utf-8");
      response.end(body);
    } catch {
      response.statusCode = 404;
      response.end();
    }
  });
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done(server)));
}

// words are read off the picture, with the words themselves made invisible
async function wordContrast(page) {
  const blocks = await page.evaluate(() => {
    const seen = (box) => box.width > 0 && box.bottom > 0 && box.top < innerHeight;
    return [...document.querySelectorAll(".story h1, .story h2, .story p:not(.next), .story label span, .story .button-secondary, .site-header a")]
      .filter((element) => getComputedStyle(element).visibility === "visible")
      .map((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return { boxes: [...range.getClientRects()].filter(seen).map(({ left, top, right, bottom }) => ({ left, top, right, bottom })), colour: getComputedStyle(element).color, text: element.textContent.trim().slice(0, 30) };
      })
      .filter(({ boxes }) => boxes.length > 0);
  });
  const hide = await page.addStyleTag({ content: ".words, .words *, .site-header * { color: transparent !important; text-decoration-color: transparent !important }" });
  const picture = decodePng(await page.screenshot());
  await hide.evaluate((style) => style.remove());
  return blocks.map(({ boxes, colour, text }) => ({ text, ratio: worstContrast(picture, boxes, colour) }));
}

async function check(name, origin) {
  const problems = [];
  // without a graphics chip to use it still works, only slowly
  const hasChip = name === "chromium" && process.platform === "darwin";
  const chip = hasChip ? { args: ["--use-angle=metal"] } : {};
  const browser = await playwright[name].launch(chip);
  const open = async (options, prepare) => {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    page.on("console", (message) => {
      if (["error", "warning"].includes(message.type()) && !NOT_OURS.test(message.text())) {
        problems.push(`${name}: the console says ${message.text()}`);
      }
    });
    page.on("pageerror", (error) => problems.push(`${name}: ${error.message}`));
    await prepare?.(page);
    await page.goto(origin);
    return page;
  };

  await Promise.all(SIZES.flatMap((viewport) => ["light", "dark"].map(async (colorScheme) => {
    const where = `${name} ${colorScheme} ${viewport.width}`;
    const page = await open({ viewport, colorScheme });
    try {
      // drawn by the processor it is one picture to a stop
      await page.waitForSelector(hasChip ? '[data-scene="live"]' : "[data-scene]", { timeout: 15_000 });
    } catch {
      problems.push(`${where}: the scene never started`);
      return;
    }
    await page.waitForTimeout(2600);
    if (spread(decodePng(await page.screenshot())) < 200) {
      problems.push(`${where}: nothing was drawn`);
    }
    const height = await page.evaluate(() => document.querySelector("#story").scrollHeight);
    for (let down = 0; down < height - viewport.height / 2; down += viewport.height * 0.5) {
      // until it has drawn a few times, however long that takes a busy machine
      await page.evaluate((top) => new Promise((drawn) => {
        scrollTo({ top, behavior: "instant" });
        let left = 12;
        requestAnimationFrame(function next() {
          left -= 1;
          if (left === 0) {
            drawn();
          } else {
            requestAnimationFrame(next);
          }
        });
      }), down);
      for (const { text, ratio } of await wordContrast(page)) {
        if (ratio < 4.5) {
          problems.push(`${where}: "${text}" is at ${ratio.toFixed(1)} to 1 against the scene, ${Math.round(down)} pixels down`);
        }
      }
    }
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (wide > 0) {
      problems.push(`${where}: the page is ${wide} pixels wider than the window`);
    }
    await page.context().close();
  })));

  // the pages are sorted by whatever is picked, and by whatever the page has scrolled to
  const picking = await open({ viewport: SIZES[0] });
  await picking.waitForSelector("[data-scene]");
  const picked = () => picking.evaluate(() => [...document.querySelectorAll('[name="count"]')].findIndex((count) => count.checked));
  await picking.evaluate(() => document.querySelector(".sorted").scrollIntoView({ behavior: "instant" }));
  await picking.waitForTimeout(300);
  const picks = [await picked()];
  await picking.getByText("different product").click();
  await picking.waitForTimeout(1600);
  picks.push(await picked());
  // safari doesn't put the focus on what was clicked
  await picking.locator('[name="count"]').nth(3).focus();
  await picking.keyboard.press("ArrowDown");
  await picking.waitForTimeout(1600);
  picks.push(await picked());
  await picking.mouse.move(700, 450);
  await picking.mouse.wheel(0, -1250);
  await picking.waitForTimeout(900);
  picks.push(await picked());
  if (picks.slice(0, 3).join() !== "0,3,4" || picks[3] >= 4) {
    problems.push(`${name}: picking a number and scrolling on went through ${picks.join(", ")}`);
  }

  // the words have to stand without the scene
  const plain = await open({ viewport: SIZES[0] }, (page) => page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
      return kind === "webgl2" ? null : real.call(this, kind, ...rest);
    };
  }));
  await plain.waitForTimeout(600);
  const collapsed = await plain.evaluate(() => ({
    scene: document.querySelector("#story").dataset.scene ?? null,
    story: document.querySelector("#story").offsetHeight / innerHeight,
    words: document.querySelectorAll(".words h1, .words h2").length,
    explained: [...document.querySelectorAll(".row p")].filter((about) => about.checkVisibility({ visibilityProperty: true })).length,
    pickable: [...document.querySelectorAll(".row input")].filter((count) => count.checkVisibility()).length,
  }));
  if (collapsed.scene !== null || collapsed.story > 3.4 || collapsed.words !== 6 || collapsed.explained !== 5 || collapsed.pickable > 0) {
    problems.push(`${name}: without webgl the page is ${JSON.stringify(collapsed)}`);
  }

  // asked to keep still, it draws one picture to a stop and nothing by itself
  const still = await open({ viewport: SIZES[0], reducedMotion: "reduce" }, (page) => page.addInitScript(() => {
    window.frames_ = 0;
    const real = window.requestAnimationFrame;
    window.requestAnimationFrame = (callback) => real((now) => {
      window.frames_ += 1;
      callback(now);
    });
  }));
  await still.waitForSelector('[data-scene="still"]');
  if (spread(decodePng(await still.screenshot())) < 200) {
    problems.push(`${name}: nothing was drawn for somebody who asked for no motion`);
  }
  if (await still.evaluate(() => window.frames_) > 0) {
    problems.push(`${name}: something moves although no motion was asked for`);
  }
  await browser.close();
  return problems;
}

const asked = process.argv.slice(2);
const names = asked.length > 0 ? asked : ["chromium"];
const server = await serve();
const origin = `http://127.0.0.1:${server.address().port}/`;
const problems = (await Promise.all(names.map((name) => check(name, origin)))).flat();
server.close();
if (problems.length > 0) {
  console.error(["site smoke:", ...new Set(problems)].join("\n  "));
  process.exitCode = 1;
} else {
  console.log(`site smoke: the front page draws, reads and falls back as it should in ${names.join(", ")}`);
}
