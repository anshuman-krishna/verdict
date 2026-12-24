import { REPOSITORY_URL, SITE_ORIGIN } from "../deployment";
import { ENGLISH_TRANSLATOR, type Translator } from "../i18n/translator";
import { escapeHtml } from "./escape";
import NOTICE_CSS from "./notice.css?raw";
import DESIGN_TOKENS_CSS from "./tokens.css?raw";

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
      <div class="notice" role="status" lang="${escapeHtml(t.language)}" dir="ltr">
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
