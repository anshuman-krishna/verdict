// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { redraw } from "./redraw";

function page(markup: string): HTMLElement {
  const container = document.createElement("main");
  document.body.append(container);
  container.innerHTML = markup;
  return container;
}

function focus(container: HTMLElement, selector: string): void {
  container.querySelector<HTMLElement>(selector)?.focus();
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("redraw", () => {
  it("leaves the keyboard on the control it was on", () => {
    const markup = `<input class="history" type="checkbox"><button class="export">export</button>`;
    const container = page(markup);
    focus(container, ".export");

    redraw(container, markup);

    expect(document.activeElement).toBe(container.querySelector(".export"));
  });

  it("tells controls of one kind apart by what they are for", () => {
    const markup = ["amazon", "google-maps"]
      .map((site) => `<input class="platform" type="checkbox" data-site="${site}">`)
      .join("");
    const container = page(markup);
    focus(container, "[data-site=google-maps]");

    redraw(container, markup);

    expect(document.activeElement).toBe(container.querySelector("[data-site=google-maps]"));
  });

  it("falls back to the nearest control before one that is gone", () => {
    const container = page(
      `<button class="a">a</button><button class="b">b</button><button class="c">c</button>`,
    );
    focus(container, ".c");

    redraw(container, `<button class="a">a</button><button class="b">b</button><button class="d">d</button>`);

    expect(document.activeElement).toBe(container.querySelector(".b"));
  });

  it("does not hand it to a control nobody can use", () => {
    const container = page(`<button class="a">a</button><button class="b">b</button>`);
    focus(container, ".b");

    redraw(container, `<button class="a">a</button><button class="b" disabled>b</button>`);

    expect(document.activeElement).toBe(container.querySelector(".a"));
  });

  it("starts at the first control of a view that shares none", () => {
    const container = page(`<button class="row" data-id="4">kettle</button>`);
    focus(container, ".row");

    redraw(container, `<button class="back">back</button><button class="export">export</button>`);

    expect(document.activeElement).toBe(container.querySelector(".back"));
  });

  it("takes the keyboard from nobody", () => {
    const container = page(`<button class="a">a</button>`);
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    elsewhere.focus();

    redraw(container, `<button class="a">a</button>`);

    expect(document.activeElement).toBe(elsewhere);
  });
});
