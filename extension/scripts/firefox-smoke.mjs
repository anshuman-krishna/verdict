#!/usr/bin/env node

// the same questions browser-smoke asks chromium, asked of the firefox on this machine.
// playwright only drives its own patched firefox, so this speaks webdriver bidi to a stock one
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  EXTENSION_PAGES,
  extensionPageProblems,
  INTRUSIVE_CSS,
  reopenProblems,
  restyleProblems,
  SITE_PAGE,
  SITE_URL,
  siteProblems,
  STOREFRONT_URL,
  storefrontPage,
  storefrontProblems,
} from "./browserSmoke.mjs";

const EXTENSION = resolve(import.meta.dirname, "..", ".output", "firefox-mv3");
const ADDON_ID = "verdict@anshuman-krishna.github.io";
// firefox makes one up for every profile unless it is told
const ADDON_HOST = "6d1f3a5e-0c2b-4f5e-9a57-2f6f1c0f7e11";
// a second panel or a late error takes a moment to show
const SETTLE_MS = 3_000;
const PATIENCE_MS = 20_000;
const START_MS = 60_000;

const PLACES = [
  process.env.FIREFOX,
  "/Applications/Firefox.app/Contents/MacOS/firefox",
  "/usr/bin/firefox",
  "/snap/bin/firefox",
];

const PREFERENCES = {
  "extensions.webextensions.uuids": JSON.stringify({ [ADDON_ID]: ADDON_HOST }),
  // nothing leaves the machine. what the test doesn't answer itself runs into a closed port
  "network.proxy.type": 1,
  "network.proxy.http": "127.0.0.1",
  "network.proxy.http_port": 9,
  "network.proxy.ssl": "127.0.0.1",
  "network.proxy.ssl_port": 9,
  "browser.shell.checkDefaultBrowser": false,
  "browser.aboutwelcome.enabled": false,
  "datareporting.policy.dataSubmissionEnabled": false,
  "app.update.auto": false,
};

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

function start(profile) {
  const path = PLACES.find((place) => place && existsSync(place));
  if (path === undefined) {
    throw new Error("no firefox found, set FIREFOX to where it is");
  }
  writeFileSync(
    join(profile, "user.js"),
    Object.entries(PREFERENCES)
      .map(([name, value]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});\n`)
      .join(""),
  );
  const firefox = spawn(
    path,
    ["--headless", "--no-remote", "--profile", profile, "--remote-debugging-port", "0"],
    {
      stdio: ["ignore", "ignore", "pipe"],
      // without it the extension's own pages can't be opened from here
      env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
    },
  );
  const address = new Promise((found, failed) => {
    let said = "";
    firefox.stderr.on("data", (chunk) => {
      said += chunk;
      const match = /WebDriver BiDi listening on (ws:\S+)/.exec(said);
      if (match !== null) {
        found(match[1]);
      }
    });
    firefox.on("exit", () => failed(new Error(`firefox stopped by itself: ${said.trim()}`)));
    setTimeout(() => failed(new Error("firefox did not start in time")), START_MS).unref();
  });
  return { firefox, address };
}

async function connect(address) {
  const socket = new WebSocket(`${address}/session`);
  await new Promise((opened, failed) => {
    socket.addEventListener("open", opened, { once: true });
    socket.addEventListener("error", () => failed(new Error("could not reach firefox")), { once: true });
  });
  const waiting = new Map();
  const listeners = [];
  let last = 0;
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    if (message.type === "event") {
      for (const listener of listeners) {
        listener(message.method, message.params);
      }
      return;
    }
    const { found, failed } = waiting.get(message.id);
    waiting.delete(message.id);
    if (message.type === "success") {
      found(message.result);
    } else {
      failed(new Error(`${message.error}: ${message.message}`));
    }
  });
  return {
    on: (listener) => listeners.push(listener),
    send: (method, params = {}) =>
      new Promise((found, failed) => {
        last += 1;
        waiting.set(last, { found, failed });
        socket.send(JSON.stringify({ id: last, method, params }));
      }),
  };
}

const text = (value) => ({ type: "string", value });

async function answerEverything(bidi) {
  await bidi.send("session.subscribe", { events: ["network.beforeRequestSent", "log.entryAdded"] });
  await bidi.send("network.addIntercept", {
    phases: ["beforeRequestSent"],
    urlPatterns: [STOREFRONT_URL, SITE_URL].map((url) => ({
      type: "pattern",
      protocol: "https",
      hostname: new URL(url).hostname,
    })),
  });
  bidi.on((method, params) => {
    if (method !== "network.beforeRequestSent" || !params.isBlocked) {
      return;
    }
    const body = params.request.url.startsWith(SITE_URL) ? SITE_PAGE : storefrontPage();
    void bidi.send("network.provideResponse", {
      request: params.request.request,
      statusCode: 200,
      reasonPhrase: "OK",
      headers: [{ name: "content-type", value: text("text/html; charset=utf-8") }],
      body: text(body),
    });
  });
}

async function openPage(bidi, url) {
  const { context } = await bidi.send("browsingContext.create", { type: "tab" });
  const errors = [];
  bidi.on((method, params) => {
    if (method === "log.entryAdded" && params.level === "error" && params.source.context === context) {
      errors.push(params.text);
    }
  });
  await bidi.send("browsingContext.navigate", { context, url, wait: "complete" });
  const run = async (body, ...values) => {
    const answer = await bidi.send("script.callFunction", {
      functionDeclaration: `async (json) => JSON.stringify(await (${body})(...JSON.parse(json)) ?? null)`,
      arguments: [text(JSON.stringify(values))],
      target: { context },
      awaitPromise: true,
    });
    if (answer.type === "exception") {
      throw new Error(answer.exceptionDetails.text);
    }
    return JSON.parse(answer.result.value);
  };
  return {
    errors,
    run,
    // a page is loaded before its scripts have drawn anything, and a slow machine takes its time
    async until(body) {
      const deadline = Date.now() + PATIENCE_MS;
      let answer = await run(body);
      while (!answer && Date.now() < deadline) {
        await wait(100);
        answer = await run(body);
      }
      return answer;
    },
    async picture(clip) {
      const { data } = await bidi.send("browsingContext.captureScreenshot", {
        context,
        ...(clip === undefined ? {} : { clip: { type: "box", ...clip } }),
      });
      return data;
    },
    close: () => bidi.send("browsingContext.close", { context }),
  };
}

const MOUNTED = `() => [...document.querySelectorAll("verdict-panel, verdict-notice")]
  .map((element) => element.tagName.toLowerCase())`;

// the shadow root is closed, so what a page rule does inside it only shows in a picture
async function picturesAroundRestyle(page) {
  const clip = await page.run(`() => {
    const { x, y, width, height } = document.querySelector("verdict-panel, verdict-notice").getBoundingClientRect();
    return { x, y, width, height };
  }`);
  const before = await page.picture(clip);
  await page.run(
    `(css) => {
      document.head.append(Object.assign(document.createElement("style"), { textContent: css }));
      document.documentElement.dir = "rtl";
    }`,
    INTRUSIVE_CSS,
  );
  return { before, after: await page.picture(clip) };
}

// what the popup sends. the background is an event page nothing can be run in from outside, so an
// extension page asks in its place
const ASK_EVERY_TAB = `async (type) => {
  const replies = await Promise.all((await browser.tabs.query({})).map((tab) =>
    browser.tabs.sendMessage(tab.id, { type }).catch(() => null)));
  return replies.find((reply) => reply !== null && reply !== undefined) ?? null;
}`;

async function readStorefront(bidi) {
  const page = await openPage(bidi, STOREFRONT_URL);
  await page.until(`() => document.querySelector("verdict-panel, verdict-notice") !== null`);
  await wait(SETTLE_MS);
  const mounted = await page.run(MOUNTED);
  const problems = storefrontProblems({ errors: page.errors, mounted });
  if (mounted.length === 1) {
    problems.push(...restyleProblems(await picturesAroundRestyle(page)));
    await page.run(`() => {
      document.querySelector("verdict-panel, verdict-notice")
        .dispatchEvent(new CustomEvent("verdict:close", { bubbles: true, composed: true }));
    }`);
    const asking = await openPage(bidi, `moz-extension://${ADDON_HOST}/options.html`);
    const status = await asking.run(ASK_EVERY_TAB, "verdict:panel:status");
    const reopened = await asking.run(ASK_EVERY_TAB, "verdict:panel:reopen");
    await asking.close();
    const mountedAfter = (await page.run(MOUNTED)).length;
    problems.push(...reopenProblems({ status, reopened, mountedAfter }));
  }
  await page.close();
  return problems;
}

async function readSite(bidi) {
  const page = await openPage(bidi, SITE_URL);
  const relay = await page.until(`() => document.documentElement.getAttribute("data-verdict-relay")`);
  await page.close();
  return siteProblems({ errors: page.errors, relay });
}

async function readExtensionPage(bidi, name) {
  const page = await openPage(bidi, `moz-extension://${ADDON_HOST}/${name}`);
  await page.until(`() => document.querySelector("h1") !== null`);
  const shape = await page.run(`() => ({
    lang: document.documentElement.lang,
    mainCount: document.querySelectorAll("main").length,
    headingCount: document.querySelectorAll("h1").length,
  })`);
  await page.close();
  return extensionPageProblems(name, { errors: page.errors, ...shape });
}

async function main() {
  const profile = mkdtempSync(join(tmpdir(), "verdict-firefox-"));
  const { firefox, address } = start(profile);
  const stopped = new Promise((done) => firefox.on("exit", done));
  try {
    const bidi = await connect(await address);
    const { capabilities } = await bidi.send("session.new", { capabilities: {} });
    await answerEverything(bidi);
    await bidi.send("webExtension.install", { extensionData: { type: "path", path: EXTENSION } });

    const problems = [...await readStorefront(bidi), ...await readSite(bidi)];
    for (const name of EXTENSION_PAGES) {
      problems.push(...await readExtensionPage(bidi, name));
    }

    if (problems.length > 0) {
      console.error(`firefox smoke, ${capabilities.browserVersion}:`);
      for (const problem of problems) {
        console.error(`  ${problem}`);
      }
      process.exitCode = 1;
      return;
    }
    console.log(
      `firefox smoke: storefront, a rude stylesheet, reopening a closed panel, website and ${EXTENSION_PAGES.length} extension pages in firefox ${capabilities.browserVersion}`,
    );
  } finally {
    firefox.kill();
    await stopped;
    rmSync(profile, { recursive: true, force: true });
  }
}

await main();
process.exit();
