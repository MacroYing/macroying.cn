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

/* Component colour transitions run with very different durations (the body
 * eases its background over 0.52s, chips snap in 0.2s, glass panels animate
 * their blur). Repainting while those are live makes the page look like it is
 * changing theme in pieces, while repainting with every transition disabled
 * looks like a hard cut. v0.4.0: for one switch every element is put on the
 * SAME short colour transition (see base.css), so the whole page cross-fades
 * together and the class is dropped once the fade has finished. */
const SWITCH_MS = 420;
let switchTimer = 0;

function paintAnimated(value) {
  const el = document.documentElement;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) {
    paint(value);
    return;
  }
  el.classList.add("is-theme-switching");
  paint(value);
  window.clearTimeout(switchTimer);
  switchTimer = window.setTimeout(() => {
    switchTimer = 0;
    el.classList.remove("is-theme-switching");
  }, SWITCH_MS + 60);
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
      paintAnimated(current);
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
    paintAnimated(current);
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
