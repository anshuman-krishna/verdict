// replacing the markup drops the keyboard back to the top of the page, so the control it was on
// is found again, or the nearest one before it when this redraw took that one away
export function redraw(container: HTMLElement, markup: string): void {
  const before = controlsOf(container);
  const focused = before.findIndex((control) => control === document.activeElement);
  const names = before.slice(0, focused + 1).map(nameOf).reverse();
  container.innerHTML = markup;
  if (names.length === 0) {
    return;
  }

  const after = controlsOf(container);
  const kept = names.find((name) => after.some((control) => nameOf(control) === name));
  (after.find((control) => nameOf(control) === kept) ?? after[0])?.focus();
}

function controlsOf(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>("a[href], button, input")].filter(
    (control) => control.closest("[hidden]") === null && !control.hasAttribute("disabled"),
  );
}

function nameOf(control: HTMLElement): string {
  const { site, id, key } = control.dataset;
  return JSON.stringify([control.className, site, id, key]);
}
