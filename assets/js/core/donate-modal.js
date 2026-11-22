/* Donate modal — opened by any [data-donate] trigger (footer column, about
   widget). Renders lazily, locks scroll, traps focus and restores on close. */

import { icon } from "./icons.js";

const QUOTE = "小站运营不易，能请站主喝杯咖啡吗≡ω≡";
const METHODS = [
  {
    key: "alipay",
    src: "assets/img/donate/alipay.jpg",
    alt: "支付宝收款二维码",
    width: 427,
    height: 640,
  },
  {
    key: "wechat",
    src: "assets/img/donate/wechat.png",
    alt: "微信收款二维码",
    width: 500,
    height: 640,
  },
];

let modal = null;
let lastFocus = null;
let started = false;

function markup() {
  return `
    <div class="donate-modal" data-donate-modal role="dialog" aria-modal="true"
      aria-labelledby="donate-title">
      <div class="donate-modal__backdrop" data-donate-close></div>
      <div class="donate-modal__panel">
        <button class="donate-modal__close" type="button" data-donate-close aria-label="关闭赞助窗口">
          ${icon("close", { size: 18 })}
        </button>
        <p class="donate-modal__eyebrow">Support</p>
        <h2 class="donate-modal__title" id="donate-title">赞助站主</h2>
        <p class="donate-modal__quote">${QUOTE}</p>
        <div class="donate-modal__methods">
          ${METHODS.map(
            (method) => `
            <img
              class="donate-method"
              src="${method.src}"
              alt="${method.alt}"
              width="${method.width}"
              height="${method.height}"
              loading="lazy"
              decoding="async"
            />`
          ).join("")}
        </div>
        <p class="donate-modal__hint">
          大于CNY 5.00的赞助请在支付时备注社交媒体账号，以便我们加入赞助者名单～
        </p>
      </div>
    </div>
  `;
}

function focusables() {
  if (!modal) return [];
  return Array.from(
    modal.querySelectorAll("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")
  ).filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
}

function onKeydown(event) {
  if (!modal) return;
  if (event.key === "Escape") {
    event.preventDefault();
    closeDonate();
    return;
  }
  if (event.key !== "Tab") return;
  const items = focusables();
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export function openDonate() {
  if (!modal) {
    modal = document.createElement("div");
    modal.className = "donate-root";
    modal.innerHTML = markup();
    document.body.append(modal);
    modal.querySelectorAll("[data-donate-close]").forEach((el) => {
      el.addEventListener("click", closeDonate);
    });
  }
  lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  document.documentElement.classList.add("is-donate-open");
  modal.classList.add("is-on");
  document.addEventListener("keydown", onKeydown);
  requestAnimationFrame(() => {
    const panel = modal.querySelector(".donate-modal__panel");
    const button = modal.querySelector(".donate-modal__close");
    if (button) button.focus({ preventScroll: true });
    if (panel) panel.classList.add("is-in");
  });
}

export function closeDonate() {
  if (!modal) return;
  modal.classList.remove("is-on");
  const panel = modal.querySelector(".donate-modal__panel");
  if (panel) panel.classList.remove("is-in");
  document.documentElement.classList.remove("is-donate-open");
  document.removeEventListener("keydown", onKeydown);
  window.setTimeout(() => {
    if (modal) modal.classList.remove("is-on");
  }, 240);
  if (lastFocus && typeof lastFocus.focus === "function") {
    lastFocus.focus({ preventScroll: true });
  }
}

function onDocumentClick(event) {
  const trigger = event.target.closest("[data-donate]");
  if (!trigger) return;
  event.preventDefault();
  openDonate();
}

export function initDonate() {
  if (started) return;
  started = true;
  document.addEventListener("click", onDocumentClick);
}

export default { initDonate, openDonate, closeDonate };
