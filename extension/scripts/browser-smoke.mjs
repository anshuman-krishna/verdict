#!/usr/bin/env node

import { resolve } from "node:path";
import { chromium } from "playwright";
import {
  EXTENSION_PAGES,
  extensionPageProblems,
  INTRUSIVE_CSS,
  reopenProblems,
  restyleProblems,
  savedCheck,
  savedReportProblems,
  SITE_PAGE,
  SITE_URL,
  siteProblems,
  STOREFRONT_URL,
  storefrontPage,
  storefrontProblems,
} from "./browserSmoke.mjs";

const EXTENSION = resolve(import.meta.dirname, "..", ".output", "chrome-mv3");
// a second panel or a late error takes a moment to show
const SETTLE_MS = 3_000;
const PATIENCE_MS = 20_000;

async function watchErrors(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // a refused style or request is only ever said on the console
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  return errors;
}

// a page is loaded before its scripts have drawn anything, and a slow machine takes its time.
// what never turns up is reported by the checks that come after
function drawn(page, selector) {
  return page.waitForSelector(selector, { state: "attached", timeout: PATIENCE_MS }).catch(() => null);
}

function mountedOn(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("verdict-panel, verdict-notice")].map((element) =>
      element.tagName.toLowerCase()
    )
  );
}

// the shadow root is closed, so what a page rule does inside it only shows in a picture
async function picturesAroundRestyle(page) {
  const clip = await page.evaluate(() => {
    const { x, y, width, height } = document
      .querySelector("verdict-panel, verdict-notice")
      .getBoundingClientRect();
    return { x, y, width, height };
  });
  const picture = async () => (await page.screenshot({ clip })).toString("base64");
  const before = await picture();
  await page.addStyleTag({ content: INTRUSIVE_CSS });
  await page.evaluate(() => {
    document.documentElement.dir = "rtl";
  });
  return { before, after: await picture() };
}

// what the popup sends, sent from the worker, since a popup opened by a script is its own active tab
function askEveryTab(worker, type) {
  return worker.evaluate(async (messageType) => {
    const replies = await Promise.all(
      (await chrome.tabs.query({})).map((tab) =>
        chrome.tabs.sendMessage(tab.id, { type: messageType }).catch(() => null)
      ),
    );
    return replies.find((reply) => reply !== null && reply !== undefined) ?? null;
  }, type);
}

async function readStorefront(context, worker) {
  const page = await context.newPage();
  const errors = await watchErrors(page);
  await page.goto(STOREFRONT_URL);
  await drawn(page, "verdict-panel, verdict-notice");
  await page.waitForTimeout(SETTLE_MS);
  const mounted = await mountedOn(page);
  const problems = storefrontProblems({ errors, mounted });
  if (mounted.length === 1) {
    problems.push(...restyleProblems(await picturesAroundRestyle(page)));
    await page.evaluate(() =>
      document.querySelector("verdict-panel, verdict-notice")?.dispatchEvent(
        new CustomEvent("verdict:close", { bubbles: true, composed: true }),
      )
    );
    const status = await askEveryTab(worker, "verdict:panel:status");
    const reopened = await askEveryTab(worker, "verdict:panel:reopen");
    const mountedAfter = (await mountedOn(page)).length;
    problems.push(...reopenProblems({ status, reopened, mountedAfter }));
  }
  await page.close();
  return problems;
}

async function readSite(context) {
  const page = await context.newPage();
  const errors = await watchErrors(page);
  await page.goto(SITE_URL);
  const relay = await page
    .waitForFunction(() => document.documentElement.getAttribute("data-verdict-relay"), null, {
      timeout: PATIENCE_MS,
    })
    .then((handle) => handle.jsonValue())
    .catch(() => null);
  await page.close();
  return siteProblems({ errors, relay });
}

async function readExtensionPage(context, extensionId, name) {
  const page = await context.newPage();
  const errors = await watchErrors(page);
  await page.goto(`chrome-extension://${extensionId}/${name}`);
  await drawn(page, "h1");
  const shape = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    mainCount: document.querySelectorAll("main").length,
    headingCount: document.querySelectorAll("h1").length,
  }));
  await page.close();
  return extensionPageProblems(name, { errors, ...shape });
}

// opens a saved check and presses every row of it, the way the panel's rows are pressed
async function readSavedReport(context, extensionId) {
  const page = await context.newPage();
  const errors = await watchErrors(page);
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await drawn(page, "h1");
  await page.evaluate((entry) =>
    new Promise((resolve, reject) => {
      const opening = indexedDB.open("verdict");
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const saving = opening.result.transaction("history", "readwrite");
        saving.objectStore("history").put(entry);
        saving.onerror = () => reject(saving.error);
        saving.oncomplete = () => {
          opening.result.close();
          resolve();
        };
      };
    }), savedCheck(Date.now()));
  await page.reload();
  await drawn(page, ".row");
  await page.locator(".row").first().click({ timeout: PATIENCE_MS }).catch(() => null);
  await drawn(page, ".row-toggle");
  const opened = await page.evaluate(() => {
    const toggles = [...document.querySelectorAll(".row-toggle")];
    for (const toggle of toggles) {
      toggle.click();
    }
    const cutOff = (detail) => {
      const { top, bottom } = detail.getBoundingClientRect();
      for (let box = detail.parentElement; box !== null && box !== document.body; box = box.parentElement) {
        const around = box.getBoundingClientRect();
        if (getComputedStyle(box).overflowY !== "visible" && (top < around.top || bottom > around.bottom)) {
          return true;
        }
      }
      return top === bottom;
    };
    return {
      rows: toggles.length,
      cut: toggles
        .filter((toggle) => cutOff(document.getElementById(toggle.getAttribute("aria-controls"))))
        .map((toggle) => toggle.querySelector(".signal").textContent),
    };
  });
  await page.close();
  return savedReportProblems({ errors, ...opened });
}

async function main() {
  // the full chromium, since the headless shell cannot load an extension
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
  });
  try {
    // nothing leaves the machine, every storefront and site request is answered here
    await context.route("https://www.amazon.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: storefrontPage() })
    );
    await context.route(`${SITE_URL}**`, (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: SITE_PAGE })
    );
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const extensionId = new URL(worker.url()).host;

    const problems = [
      ...await readStorefront(context, worker),
      ...await readSite(context),
    ];
    for (const name of EXTENSION_PAGES) {
      problems.push(...await readExtensionPage(context, extensionId, name));
    }

    problems.push(...await readSavedReport(context, extensionId));

    if (problems.length > 0) {
      console.error("browser smoke:");
      for (const problem of problems) {
        console.error(`  ${problem}`);
      }
      process.exitCode = 1;
      return;
    }
    console.log(
      `browser smoke: storefront, a rude stylesheet, reopening a closed panel, website, ${EXTENSION_PAGES.length} extension pages and a saved report in chromium`,
    );
  } finally {
    await context.close();
  }
}

await main();
