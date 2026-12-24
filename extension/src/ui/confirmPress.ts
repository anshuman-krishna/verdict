export const CONFIRM_WINDOW_MS = 5000;

// a stray click erases nothing: the first press asks, and an unanswered question goes away
export function confirmPress(
  button: HTMLButtonElement,
  question: string,
  onConfirm: () => void,
): void {
  const label = button.textContent;
  let asking: ReturnType<typeof setTimeout> | null = null;

  const settle = () => {
    if (asking !== null) {
      clearTimeout(asking);
      asking = null;
    }
    button.textContent = label;
    delete button.dataset.confirming;
  };

  button.addEventListener("click", () => {
    if (asking !== null) {
      settle();
      onConfirm();
      return;
    }
    button.textContent = question;
    button.dataset.confirming = "true";
    asking = setTimeout(settle, CONFIRM_WINDOW_MS);
  });
}
