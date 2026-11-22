/* Toasts + small shared UI helpers. */

import { icon } from "./icons.js";
import { escapeHTML } from "./dom.js";

const ICONS = {
  info: "info",
  success: "check_circle",
  error: "error",
  terminal: "terminal",
  music: "music_note",
  lock: "lock",
};

let layer = null;
let queue = [];

function ensureLayer() {
  if (layer && layer.isConnected) return layer;
  layer = document.createElement("div");
  layer.className = "toast-layer";
  layer.setAttribute("role", "status");
  layer.setAttribute("aria-live", "polite");
  document.body.appendChild(layer);
  return layer;
}

function dismiss(el) {
  if (!el || el.dataset.leaving) return;
  el.dataset.leaving = "1";
  el.classList.add("is-out");
  el.classList.remove("is-in");
  const index = queue.indexOf(el);
  if (index >= 0) queue.splice(index, 1);
  setTimeout(() => el.remove(), 480);
}

export const toast = {
  /**
   * @param {string} message
   * @param {{type?: string, icon?: string|null, duration?: number}} [options]
   */
  show(message, options = {}) {
    const { type = "info", duration = 5000 } = options;
    const iconName = options.icon === undefined ? ICONS[type] || "info" : options.icon;
    const host = ensureLayer();

    const el = document.createElement("div");
    el.className = "toast";
    el.style.setProperty("--toast-duration", `${duration}ms`);
    el.innerHTML = `
      ${iconName ? `<span class="toast__icon">${icon(iconName, { size: 20 })}</span>` : ""}
      <p class="toast__msg">${escapeHTML(message)}</p>
      <span class="toast__bar" aria-hidden="true"></span>
    `;
    host.appendChild(el);

    while (queue.length >= 3) dismiss(queue[0]);
    queue.push(el);

    requestAnimationFrame(() => {
      requestAnimationFrame(() => el.classList.add("is-in"));
    });

    const timer = setTimeout(() => dismiss(el), duration);
    el.addEventListener("click", () => {
      clearTimeout(timer);
      dismiss(el);
    });
    return el;
  },

  hideAll() {
    queue.slice().forEach(dismiss);
  },
};

export function notify(message, options) {
  return toast.show(message, options);
}

/** Inline SVG helper for modules that build markup strings. */
export function svg(name, size = 20, cls = "") {
  return icon(name, { size, cls });
}

export default toast;
