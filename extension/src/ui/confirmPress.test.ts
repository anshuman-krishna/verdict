// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONFIRM_WINDOW_MS, confirmPress } from "./confirmPress";

function deleteButton() {
  const button = document.createElement("button");
  button.textContent = "delete all checks";
  const onConfirm = vi.fn();
  confirmPress(button, "confirm delete", onConfirm);
  return { button, onConfirm };
}

describe("confirmPress", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks on the first press and acts on the second", () => {
    const { button, onConfirm } = deleteButton();

    button.click();
    expect(button.textContent).toBe("confirm delete");
    expect(button.dataset.confirming).toBe("true");
    expect(onConfirm).not.toHaveBeenCalled();

    button.click();
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(button.textContent).toBe("delete all checks");
    expect(button.dataset.confirming).toBeUndefined();
  });

  it("stops asking on its own, so a press much later starts over", () => {
    const { button, onConfirm } = deleteButton();

    button.click();
    vi.advanceTimersByTime(CONFIRM_WINDOW_MS);
    expect(button.textContent).toBe("delete all checks");

    button.click();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("does not let one question's clock run into the next", () => {
    const { button, onConfirm } = deleteButton();
    button.click();
    button.click();
    vi.advanceTimersByTime(CONFIRM_WINDOW_MS - 1);

    button.click();
    vi.advanceTimersByTime(2);

    expect(button.textContent).toBe("confirm delete");
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});
