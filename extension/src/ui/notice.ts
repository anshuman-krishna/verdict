import { REPOSITORY_URL, SITE_ORIGIN } from "../deployment";
import { ENGLISH_TRANSLATOR, type Translator } from "../i18n/translator";
import { escapeHtml } from "./escape";
import { DESIGN_TOKENS_CSS } from "./tokens";


const shadowRoots = new WeakMap<HTMLElement, ShadowRoot>();

export function getNoticeShadowRootForTesting(notice: VerdictNoticeElement): ShadowRoot {
  const root = shadowRoots.get(notice);
  if (root === undefined) {
    throw new Error("notice has not been constructed");
  }
  return root;
}

export interface NoticeAction {
  label: string;
  onClick: () => void;
  pendingLabel?: string;
}

export interface NoticeLink {
  label: string;
  href: string;
}

export interface NoticeState {
  message: string;
  action?: NoticeAction;
  link?: NoticeLink;
  busy?: boolean;
  progress?: string;
}

// our own pages only, whatever the storefront manages to feed in here
const ALLOWED_LINK_PREFIXES = [
  `${REPOSITORY_URL}/`,
  ...(SITE_ORIGIN === null ? [] : [`${SITE_ORIGIN}/`]),
];

export function safeNoticeHref(href: string): string | null {
  return ALLOWED_LINK_PREFIXES.some((prefix) => href.startsWith(prefix)) ? href : null;
}

export const NOTICE_TAG = "verdict-notice";

export type VerdictNoticeElement = HTMLElement & Pick<NoticeController, "render" | "updateProgress">;

// a content script has no custom element registry, so the host is a plain element
export function createNoticeElement(document: Document): VerdictNoticeElement {
  const host = document.createElement(NOTICE_TAG);
  const controller = new NoticeController(host);
  return Object.assign(host, {
    render: controller.render.bind(controller),
    updateProgress: controller.updateProgress.bind(controller),
  });
}

class NoticeController {
  constructor(private readonly host: HTMLElement) {
    shadowRoots.set(host, host.attachShadow({ mode: "closed" }));
  }

  render(state: NoticeState, t: Translator = ENGLISH_TRANSLATOR): void {
    const root = shadowRoots.get(this.host);
    if (root === undefined) {
      return;
    }

    const action = state.action;
    const linkHref = state.link === undefined ? null : safeNoticeHref(state.link.href);
    const link = state.link !== undefined && linkHref !== null
      ? { label: state.link.label, href: linkHref }
      : null;
    const busy = state.busy ?? false;
    const actionLabel = action
      ? (busy ? (action.pendingLabel ?? action.label) : action.label)
      : null;

    root.innerHTML = `
      <style>${DESIGN_TOKENS_CSS}${NOTICE_CSS}</style>
      <div class="notice" role="status" lang="${escapeHtml(t.language)}">
        <span class="wordmark">verdict</span>
        <p class="message">${escapeHtml(state.message)}</p>
        ${state.progress === undefined ? "" : `<p class="progress">${escapeHtml(state.progress)}</p>`}
        <div class="actions">
          ${action ? `<button type="button" class="action" ${busy ? "disabled" : ""}>${escapeHtml(actionLabel as string)}</button>` : ""}
          ${link === null ? "" : `<a class="link" href="${escapeHtml(link.href)}" target="_blank" rel="noreferrer noopener">${escapeHtml(link.label)}</a>`}
          <button type="button" class="close" aria-label="${
            escapeHtml(t.text("panel.close"))
          }">&times;</button>
        </div>
      </div>
    `;

    if (action) {
      root.querySelector(".action")?.addEventListener("click", action.onClick);
    }
    root.querySelector(".close")?.addEventListener("click", () => {
      this.host.dispatchEvent(new CustomEvent("verdict:close", { bubbles: true, composed: true }));
    });
  }

  updateProgress(progress: string): void {
    const node = shadowRoots.get(this.host)?.querySelector(".progress");
    if (node !== null && node !== undefined) {
      node.textContent = progress;
    }
  }
}


const NOTICE_CSS = `
* { box-sizing: border-box; }

.notice {
  width: 280px;
  background: var(--paper-raised);
  color: var(--ink);
  border: 1px solid var(--rule);
  border-radius: 2px 2px 0 0;
  font-family: "Public Sans", system-ui, sans-serif;
  font-size: 0.9375rem;
  line-height: 1.5;
  padding: 12px 16px;
}

.wordmark {
  font-family: "Bricolage Grotesque", system-ui, sans-serif;
  font-weight: 600;
}

.message {
  margin: 8px 0 0;
  color: var(--ink-soft);
}

/* DESIGN.md section 5 keeps Fragment Mono for numerals and serials only,
   never a sentence, so this stays Public Sans and takes only the tabular
   figures, which DESIGN.md asks for everywhere. */
.progress {
  margin: 4px 0 0;
  color: var(--ink-soft);
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
}

.actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 12px;
}

button {
  font: inherit;
  color: inherit;
  background: none;
  border: none;
  cursor: pointer;
}

a.link {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 2px;
}

a.link:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

button.action {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 2px;
}

button.action:disabled {
  cursor: default;
  opacity: 0.6;
  text-decoration: none;
}

button.close {
  font-size: 1.125rem;
  line-height: 1;
  margin-left: auto;
}

button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
`;
