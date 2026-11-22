/* ==========================================================================
   Custom iPadOS-style cursor — requirement 22
   --------------------------------------------------------------------------
   Only active on devices that report `(hover: hover) and (pointer: fine)`.
   The native cursor is hidden through the `ms-cursor-on` class on <html>
   (see cursor.css); the custom pointer is a fixed, pointer-events: none
   element that follows the mouse with a light lerp and a small spring for
   hover / press states. v0.2.0 replaced the old press-squash with a bounce:
   press shrinks the dot to ~0.82 and release springs it through ~1.08 back
   to its base scale.

   Public API (consumed by boot.js and the About page):
     cursor.enabled   -> boolean preference (persisted in localStorage ms.cursor)
     cursor.init()    -> idempotent setup, called once by boot.js
     cursor.setEnabled(bool) -> live toggle + persistence
     cursor.refresh() -> re-sample hover / contrast state (theme changes, etc.)

   QA hooks (documented dev helpers, no effect without the query param):
     ?cursor=0                          force-disable for a screenshot run
     ?cursorat=720,450                  pin the cursor at viewport x,y
     ?cursorstate=hover|text|down|invert  force a visual state for inspection
   ========================================================================== */

import { clamp } from "./dom.js";
import { theme } from "./theme.js";

const STORAGE_KEY = "ms.cursor";
const FINE_QUERY = "(hover: hover) and (pointer: fine)";

const HOVER_SELECTOR = [
  "a[href]",
  "button",
  "[role='button']",
  "input",
  "textarea",
  "select",
  "label",
  "summary",
  "canvas[data-clickable]",
  ".nav-tab",
  ".footer-link",
  ".title-dot",
  ".home-dock button",
  "[data-cursor-hover]",
].join(",");

const TEXT_SELECTOR = [
  "textarea",
  "[contenteditable='']",
  "[contenteditable='true']",
  "[contenteditable='plaintext-only']",
  "[contenteditable]:not([contenteditable='false'])",
  "input:not([type])",
  "input[type='text']",
  "input[type='search']",
  "input[type='email']",
  "input[type='url']",
  "input[type='password']",
  "input[type='number']",
  "input[type='tel']",
  ".term-input",
].join(",");

const fine = window.matchMedia(FINE_QUERY);
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
const root = document.documentElement;

function readPreference() {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "0";
  } catch (err) {
    return true;
  }
}

const state = {
  initialized: false,
  bound: false,
  enabled: readPreference(),
  el: null,
  dot: null,
  // pointer target (client coordinates) and the eased position
  x: 0,
  y: 0,
  tx: 0,
  ty: 0,
  lastX: null,
  lastY: null,
  // two-axis spring scale (hover shrink / press squash)
  sx: 1,
  sy: 1,
  vsx: 0,
  vsy: 0,
  visible: false,
  hover: false,
  text: false,
  down: false,
  // v0.2.0: on release the dot springs through an overshoot (~1.08) before
  // settling; `bounce` switches the spring to a lighter damping for that.
  bounce: false,
  invert: false,
  loop: 0,
  lastFrame: 0,
  lastSample: 0,
  // contrast sampling caches (per element, cleared on theme change)
  bgCache: new WeakMap(),
  mediaCache: new WeakMap(),
  hintCache: new WeakMap(),
  qa: { lock: false, hover: false, text: false, down: false, invert: false },
};

/* -------------------------------------------------------------------------- */
/* Element + state                                                            */
/* -------------------------------------------------------------------------- */

function createEl() {
  if (state.el || !document.body) return;
  const el = document.createElement("div");
  el.className = "ms-cursor";
  el.setAttribute("aria-hidden", "true");
  const dot = document.createElement("span");
  dot.className = "ms-cursor__dot";
  el.appendChild(dot);
  document.body.appendChild(el);
  state.el = el;
  state.dot = dot;
}

function applyClasses() {
  const el = state.el;
  if (!el) return;
  el.classList.toggle("is-hover", state.hover && !state.text);
  el.classList.toggle("is-text", state.text);
  el.classList.toggle("is-down", state.down);
  el.classList.toggle("is-invert", state.invert);
}

function setVisible(next) {
  const value = Boolean(next);
  if (state.visible === value) return;
  state.visible = value;
  if (state.el) state.el.classList.toggle("is-visible", value);
  if (value) {
    state.lastSample = 0;
    startLoop();
  }
}

function clearCaches() {
  state.bgCache = new WeakMap();
  state.mediaCache = new WeakMap();
  state.hintCache = new WeakMap();
}

/* -------------------------------------------------------------------------- */
/* Enable / disable                                                           */
/* -------------------------------------------------------------------------- */

function applyEnabled(next, { persist = true } = {}) {
  state.enabled = Boolean(next);
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, state.enabled ? "1" : "0");
    } catch (err) {
      /* storage may be unavailable; the live state still applies */
    }
  }
  if (!state.el) return;
  if (state.enabled) {
    root.classList.add("ms-cursor-on");
    state.el.hidden = false;
    if (state.lastX !== null) {
      state.tx = state.lastX;
      state.ty = state.lastY;
      setVisible(true);
    }
    refresh();
  } else {
    root.classList.remove("ms-cursor-on");
    state.el.hidden = true;
    setVisible(false);
    stopLoop();
  }
}

/* -------------------------------------------------------------------------- */
/* Contrast sampling — light cursor over dark surfaces                        */
/* -------------------------------------------------------------------------- */

const RGB_RE =
  /rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,\/]\s*([\d.]+))?\s*\)/i;

function parseColor(value) {
  if (!value || value === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const match = String(value).match(RGB_RE);
  if (!match) return null;
  return {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
    a: match[4] === undefined ? 1 : Number(match[4]),
  };
}

function luminanceOf(color) {
  return (0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b) / 255;
}

function isMediaElement(node) {
  if (typeof HTMLImageElement !== "undefined" && node instanceof HTMLImageElement) return true;
  if (typeof HTMLCanvasElement !== "undefined" && node instanceof HTMLCanvasElement) return true;
  if (typeof HTMLVideoElement !== "undefined" && node instanceof HTMLVideoElement) return true;
  return false;
}

/** Average colour of an <img> / <canvas> / <video>, cached per element. */
function mediaColor(node) {
  if (state.mediaCache.has(node)) return state.mediaCache.get(node);
  let value = null;
  try {
    const canvas = document.createElement("canvas");
    const size = 8;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (ctx) {
      let drawable = true;
      if (typeof HTMLImageElement !== "undefined" && node instanceof HTMLImageElement) {
        drawable = node.complete && node.naturalWidth > 0;
      }
      if (drawable) {
        ctx.drawImage(node, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        let r = 0;
        let g = 0;
        let b = 0;
        let weight = 0;
        for (let i = 0; i < data.length; i += 4) {
          const pixelAlpha = data[i + 3] / 255;
          if (pixelAlpha <= 0.05) continue;
          r += data[i] * pixelAlpha;
          g += data[i + 1] * pixelAlpha;
          b += data[i + 2] * pixelAlpha;
          weight += pixelAlpha;
        }
        if (weight > 0) {
          value = {
            r: r / weight,
            g: g / weight,
            b: b / weight,
            a: Math.min(1, weight / (size * size)),
          };
        }
      }
    }
  } catch (err) {
    value = null;
  }
  state.mediaCache.set(node, value);
  return value;
}

function hintedInvert(node) {
  if (state.hintCache.has(node)) return state.hintCache.get(node);
  let value = null;
  try {
    const marked = node.closest ? node.closest("[data-cursor-invert]") : null;
    if (marked) {
      const raw = marked.getAttribute("data-cursor-invert");
      value = !(raw === "0" || raw === "false");
    }
  } catch (err) {
    value = null;
  }
  state.hintCache.set(node, value);
  return value;
}

function backgroundColor(node) {
  if (state.bgCache.has(node)) return state.bgCache.get(node);
  let value = null;
  try {
    value = parseColor(getComputedStyle(node).backgroundColor);
  } catch (err) {
    value = null;
  }
  state.bgCache.set(node, value);
  return value;
}

function sampleInvert(x, y) {
  if (typeof document.elementsFromPoint !== "function") return theme.isDark;
  let nodes;
  try {
    nodes = document.elementsFromPoint(x, y);
  } catch (err) {
    return theme.isDark;
  }

  // Composite every layer below the pointer until enough of the light reaching
  // the eye is accounted for (premultiplied alpha accumulation). This makes
  // frosted glass, scrims and image surfaces read correctly instead of only
  // trusting the first opaque background.
  let red = 0;
  let green = 0;
  let blue = 0;
  let alpha = 0;

  for (const node of nodes) {
    if (!(node instanceof Element)) continue;
    if (node === state.el || (state.el && node.contains(state.el))) continue;
    const hint = hintedInvert(node);
    if (hint !== null) return hint;
    const layer = isMediaElement(node) ? mediaColor(node) : backgroundColor(node);
    if (!layer || layer.a <= 0.01) continue;
    const weight = layer.a * (1 - alpha);
    red += layer.r * weight;
    green += layer.g * weight;
    blue += layer.b * weight;
    alpha += weight;
    if (alpha > 0.94) break;
  }

  if (alpha < 0.15) return theme.isDark;
  return luminanceOf({ r: red / alpha, g: green / alpha, b: blue / alpha }) < 0.46;
}

/* -------------------------------------------------------------------------- */
/* Hover / text / invert detection                                            */
/* -------------------------------------------------------------------------- */

function closestMatch(node, selector) {
  try {
    return node.closest ? node.closest(selector) : null;
  } catch (err) {
    return null;
  }
}

function sample() {
  if (!state.enabled || !state.visible || !state.el) return;
  if (state.lastX === null) return;

  let text;
  let hover;
  let invert;

  if (state.qa.lock) {
    text = state.qa.text;
    hover = state.qa.hover;
    invert = state.qa.invert;
  } else {
    const target = document.elementFromPoint(state.tx, state.ty);
    if (!target || !(target instanceof Element)) return;
    text = Boolean(closestMatch(target, TEXT_SELECTOR));
    hover = !text && Boolean(closestMatch(target, HOVER_SELECTOR));
    invert = sampleInvert(state.tx, state.ty);
  }

  if (text === state.text && hover === state.hover && invert === state.invert) return;
  state.text = text;
  state.hover = hover;
  state.invert = invert;
  applyClasses();
  startLoop();
}

/* -------------------------------------------------------------------------- */
/* Spring animation loop                                                      */
/* -------------------------------------------------------------------------- */

function springStep(value, velocity, target, dt, damping) {
  const stiffness = 420;
  const accel = (target - value) * stiffness - velocity * damping;
  const nextVelocity = velocity + accel * dt;
  const nextValue = value + nextVelocity * dt;
  return [nextValue, nextVelocity];
}

function targetScales() {
  // Text fields keep their 2×20 bar shape; press/bounce never distorts it.
  if (state.text) return { sx: 1, sy: 1 };
  const base = state.hover ? 0.62 : 1;
  // v0.2.0: press is a uniform shrink (no more two-axis squash); releasing
  // below springs through the base scale and overshoots ~8% before settling.
  if (state.down) return { sx: base * 0.82, sy: base * 0.82 };
  return { sx: base, sy: base };
}

function render() {
  if (!state.el || !state.dot) return;
  state.el.style.transform = `translate3d(${state.x.toFixed(2)}px, ${state.y.toFixed(2)}px, 0)`;
  state.dot.style.setProperty("--sx", state.sx.toFixed(4));
  state.dot.style.setProperty("--sy", state.sy.toFixed(4));
}

function frame(now) {
  state.loop = 0;
  if (!state.enabled || !state.el) return;

  if (!state.lastFrame) state.lastFrame = now;
  let dt = (now - state.lastFrame) / 1000;
  state.lastFrame = now;
  dt = clamp(dt, 0.001, 0.05);

  if (!state.lastSample || now - state.lastSample > 110) {
    state.lastSample = now;
    sample();
  }

  const instant = reduced.matches;
  const ease = instant ? 1 : 1 - Math.exp(-dt * 20);
  state.x += (state.tx - state.x) * ease;
  state.y += (state.ty - state.y) * ease;

  const target = targetScales();
  if (instant) {
    state.sx = target.sx;
    state.sy = target.sy;
    state.vsx = 0;
    state.vsy = 0;
  } else {
    // Lighter damping while bouncing is what gives the release its ~8% overshoot.
    const damping = state.bounce ? 10 : 26;
    [state.sx, state.vsx] = springStep(state.sx, state.vsx, target.sx, dt, damping);
    [state.sy, state.vsy] = springStep(state.sy, state.vsy, target.sy, dt, damping);
  }

  render();

  const settled =
    Math.abs(state.tx - state.x) < 0.08 &&
    Math.abs(state.ty - state.y) < 0.08 &&
    Math.abs(state.vsx) < 0.01 &&
    Math.abs(state.vsy) < 0.01 &&
    Math.abs(state.sx - target.sx) < 0.001 &&
    Math.abs(state.sy - target.sy) < 0.001;

  if (settled) {
    state.x = state.tx;
    state.y = state.ty;
    state.bounce = false;
    render();
    state.lastFrame = 0;
  } else {
    state.loop = requestAnimationFrame(frame);
  }
}

function startLoop() {
  if (!state.enabled || !state.el || state.loop) return;
  state.lastFrame = 0;
  state.loop = requestAnimationFrame(frame);
}

function stopLoop() {
  if (state.loop) cancelAnimationFrame(state.loop);
  state.loop = 0;
  state.lastFrame = 0;
}

/* -------------------------------------------------------------------------- */
/* Events                                                                     */
/* -------------------------------------------------------------------------- */

function onPointerMove(event) {
  if (!state.enabled) return;
  if (event.pointerType === "touch") return;
  const first = state.lastX === null;
  state.lastX = event.clientX;
  state.lastY = event.clientY;
  state.tx = event.clientX;
  state.ty = event.clientY;
  if (first) {
    state.x = state.tx;
    state.y = state.ty;
    state.lastSample = 0;
  }
  setVisible(true);
  startLoop();
}

function onPointerDown(event) {
  if (!state.enabled || event.pointerType === "touch" || event.button !== 0) return;
  if (state.down) return;
  state.bounce = false;
  state.down = true;
  applyClasses();
  startLoop();
}

function onPointerUp() {
  if (!state.enabled || !state.down) return;
  state.down = false;
  // Release: spring back to the base scale with a visible overshoot.
  state.bounce = true;
  applyClasses();
  startLoop();
}

function onScroll() {
  if (!state.enabled) return;
  state.lastSample = 0;
  startLoop();
}

function onVisibility() {
  if (document.hidden) stopLoop();
  else if (state.enabled) startLoop();
}

function onMotionChange() {
  state.lastSample = 0;
  startLoop();
}

function onFineChange() {
  if (fine.matches) {
    if (!state.el) {
      createEl();
      bind();
      applyEnabled(state.enabled, { persist: false });
    }
  } else {
    root.classList.remove("ms-cursor-on");
    if (state.el) {
      state.el.remove();
      state.el = null;
      state.dot = null;
    }
    stopLoop();
  }
}

function bind() {
  if (state.bound) return;
  state.bound = true;
  document.addEventListener("pointermove", onPointerMove, { passive: true });
  document.addEventListener("pointerdown", onPointerDown, { passive: true });
  document.addEventListener("pointerup", onPointerUp, { passive: true });
  document.addEventListener("pointercancel", onPointerUp, { passive: true });
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("blur", onPointerUp);
  document.addEventListener("visibilitychange", onVisibility);
  document.documentElement.addEventListener("mouseleave", () => setVisible(false));
  document.documentElement.addEventListener("mouseenter", () => {
    if (state.lastX !== null) setVisible(true);
  });
}

/* -------------------------------------------------------------------------- */
/* QA hooks                                                                   */
/* -------------------------------------------------------------------------- */

function applyQa() {
  let params;
  try {
    params = new URLSearchParams(location.search);
  } catch (err) {
    return;
  }

  if (params.get("cursor") === "0") {
    applyEnabled(false, { persist: false });
  }

  const at = params.get("cursorat");
  if (!at) return;
  const coords = at.split(",").map((part) => Number(part.trim()));
  if (
    coords.length !== 2 ||
    !Number.isFinite(coords[0]) ||
    !Number.isFinite(coords[1])
  ) {
    return;
  }
  const [qx, qy] = coords;
  state.x = qx;
  state.y = qy;
  state.tx = qx;
  state.ty = qy;
  state.lastX = qx;
  state.lastY = qy;

  const forced = String(params.get("cursorstate") || "").toLowerCase();
  if (forced) {
    state.qa.lock = true;
    state.qa.hover = forced.includes("hover");
    state.qa.text = forced.includes("text");
    state.qa.down = forced.includes("down");
    state.qa.invert = forced.includes("invert");
    state.hover = state.qa.hover;
    state.text = state.qa.text;
    state.down = state.qa.down;
    state.invert = state.qa.invert;
  }

  applyClasses();
  setVisible(true);
  refresh();
  startLoop();
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                 */
/* -------------------------------------------------------------------------- */

function init() {
  if (state.initialized) return;
  state.initialized = true;

  fine.addEventListener?.("change", onFineChange);
  if (!fine.matches) return;

  createEl();
  bind();
  applyEnabled(state.enabled, { persist: false });
  applyQa();

  reduced.addEventListener?.("change", onMotionChange);
  theme.onChange(() => {
    clearCaches();
    state.lastSample = 0;
    startLoop();
  });
}

function setEnabled(value) {
  if (!state.initialized) init();
  applyEnabled(value, { persist: true });
  window.dispatchEvent(
    new CustomEvent("cursor:change", { detail: { enabled: state.enabled } })
  );
}

function refresh() {
  if (!state.initialized) return;
  clearCaches();
  state.lastSample = 0;
  if (state.lastX !== null) {
    state.tx = state.lastX;
    state.ty = state.lastY;
    if (state.enabled) setVisible(true);
  }
  if (state.enabled && state.el) startLoop();
}

export const cursor = {
  get enabled() {
    return state.enabled;
  },
  init,
  setEnabled,
  refresh,
};

export default cursor;
