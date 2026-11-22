/* Light / dark theme controller with a three-position preference:
 *   "light" | "dark"  — the visitor picked a mode explicitly
 *   "system"          — follow the OS preference (default)
 *
 * `theme.mode` is the stored preference, `theme.current` the mode actually
 * painted right now. Everything that used to read `theme.current` keeps
 * working, and the mode is broadcast on the same "themechange" event. */

const STORAGE_KEY = "ms.theme";
const MODES = ["light", "dark", "system"];
const MEDIA = window.matchMedia("(prefers-color-scheme: dark)");

function storedMode() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return MODES.includes(value) ? value : null;
  } catch (err) {
    return null;
  }
}

function resolve(mode) {
  if (mode === "light" || mode === "dark") return mode;
  return MEDIA.matches ? "dark" : "light";
}

let mode = storedMode() || "system";
let current = resolve(mode);
const listeners = new Set();

function paint(value) {
  document.documentElement.dataset.theme = value;
  document.documentElement.dataset.themeMode = mode;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const color = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  meta.setAttribute("content", color || (value === "dark" ? "#000000" : "#f5f5f7"));
}

function emit() {
  const detail = { theme: current, mode };
  window.dispatchEvent(new CustomEvent("themechange", { detail }));
  listeners.forEach((fn) => {
    try {
      fn(current, detail);
    } catch (err) {
      console.error("[theme]", err);
    }
  });
}

export const theme = {
  /** Mode actually applied to the document ("light" | "dark"). */
  get current() {
    return current;
  },
  /** Stored preference ("light" | "dark" | "system"). */
  get mode() {
    return mode;
  },
  get isDark() {
    return current === "dark";
  },
  init() {
    // QA helper: ?theme=dark / ?theme=light forces a mode for screenshots.
    const forced = new URLSearchParams(location.search).get("theme");
    if (forced === "light" || forced === "dark") {
      mode = forced;
      current = forced;
    } else {
      current = resolve(mode);
    }
    paint(current);
    MEDIA.addEventListener?.("change", () => {
      if (mode !== "system") return;
      const next = resolve(mode);
      if (next === current) return;
      current = next;
      paint(current);
      emit();
    });
    return current;
  },
  /**
   * @param {"light"|"dark"|"system"} next
   * @param {{persist?: boolean, silent?: boolean}} [options]
   */
  set(next, { persist = true, silent = false } = {}) {
    if (!MODES.includes(next)) return current;
    const resolved = resolve(next);
    if (next === mode && resolved === current) return current;
    mode = next;
    current = resolved;
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, mode);
      } catch (err) {
        /* storage may be unavailable; the theme still applies */
      }
    }
    paint(current);
    if (!silent) emit();
    return current;
  },
  /** Flip to the opposite of what is on screen right now. */
  toggle() {
    return theme.set(current === "dark" ? "light" : "dark");
  },
  onChange(fn, { immediate = false } = {}) {
    listeners.add(fn);
    if (immediate) fn(current);
    return () => listeners.delete(fn);
  },
  /** Current value of a CSS custom property. */
  color(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  },
};

export default theme;
