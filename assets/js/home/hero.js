/*! ==========================================================================
    Home hero — full-screen dot-matrix stage.

    * Dot-rasterised headline "Send cerebra only." + "MacroYing" (Montserrat).
      On <=720px CSS px the headline splits into one word per line
      (Send / cerebra / only.) with the "MacroYing" line kept.
    * Pointer-centred radial glow (DotMatrix pointer layer, tone-down strength).
    * Click the screen: the same typewriter animation as the footer strip types
      the next word of the shared TYPE_WORDS list, holds, fades, then restores
      the normal headline. Clicking again advances immediately.
    * The terminal is no longer unlocked from here: since v0.3.1 tapping the
      version chip on the about page five times is the only entry (see
      pages/about.js).
    * While the shared BGM plays the screen shows beat-matched grayscale ripples
      (band onset envelope in DotMatrix; never uses a microphone).
    * Terminal can publish a custom headline via localStorage `ms.displayText` +
      a window CustomEvent "ms:display" { detail: { text } }; an empty value
      restores the default headline.
    * Bottom caption: dot-matrix mouse glyph + "向下滑动探索更多".
    ========================================================================== */

import { DotMatrix, TYPE_WORDS } from "../core/dotmatrix.js";
import { theme } from "../core/theme.js";
import { HINT_GLYPHS } from "../core/dotart.js";
import { clamp, debounce, prefersReducedMotion } from "../core/dom.js";

const DEFAULT_HEADLINE = "Send cerebra only.";
const DISPLAY_KEY = "ms.displayText";

const TYPE_MIN = 700;
const TYPE_PER_CHAR = 24;
const TYPE_MAX = 1400;
const HOLD_MS = 1200;
const FADE_MS = 340;
const GAP_MS = 140;
const REDUCED_HOLD_MS = 2600;

let instance = null;

/* -------------------------------------------------------------------------- */
/* Responsive stage configuration                                             */
/* -------------------------------------------------------------------------- */

/** Text lines for the current viewport, custom headline included. */
function buildTextLines(width, custom) {
  const mobileWords = width <= 720 && !custom;
  const tablet = width > 720 && width < 1100;

  if (mobileWords) {
    // One word per line on phones: the widest word (cerebra) drives the fitted
    // size, the other words follow it exactly (scaleOf) so all three read at the
    // same size and nothing overflows horizontally.
    const baseSize = width <= 640 ? 110 : 124;
    return [
      {
        text: "Send",
        scale: 1,
        scaleOf: 1,
        weight: 700,
        opacity: 1,
        letterSpacing: -0.01,
        lineHeight: 1.04,
      },
      {
        text: "cerebra",
        size: baseSize,
        weight: 700,
        opacity: 1,
        maxWidth: 0.9,
        letterSpacing: -0.01,
        lineHeight: 1.04,
      },
      {
        text: "only.",
        scale: 1,
        scaleOf: 1,
        weight: 700,
        opacity: 1,
        letterSpacing: -0.01,
        lineHeight: 1.04,
      },
      {
        text: "MacroYing",
        scale: 0.5,
        scaleOf: 1,
        weight: 600,
        opacity: 0.74,
        letterSpacing: 0.16,
        lineHeight: 1.55,
        maxWidth: 0.94,
      },
    ];
  }

  const headlineSize = width <= 720 ? 110 : tablet ? 120 : 150;
  return [
    {
      text: custom || DEFAULT_HEADLINE,
      size: headlineSize,
      weight: 700,
      opacity: 1,
      maxWidth: width <= 720 ? 0.94 : tablet ? 0.88 : 0.92,
      letterSpacing: -0.01,
      lineHeight: 1.04,
    },
    {
      text: "MacroYing",
      scale: width <= 720 ? 0.56 : 0.52,
      scaleOf: 0,
      weight: 600,
      opacity: 0.74,
      letterSpacing: 0.16,
      lineHeight: 1.7,
      maxWidth: 0.94,
    },
  ];
}

function stageOptions(width, custom, reduced) {
  const mobile = width <= 720;
  const tablet = width > 720 && width < 1100;
  return {
    gap: mobile ? (width <= 640 ? 3.6 : 4.2) : tablet ? 5 : 6,
    dotSize: mobile ? (width <= 640 ? 1.2 : 1.4) : tablet ? 1.6 : 1.9,
    baseAlpha: 0.15,
    textCenterY: 0.45,
    text: buildTextLines(width, custom),
    // Typewriter size: same scale as the headline, then auto-fitted to width.
    typingSize: mobile ? 96 : tablet ? 120 : 150,
    typingMaxWidth: mobile ? 0.92 : 0.9,
    pointerGlow: reduced
      ? false
      : { radius: mobile ? 110 : tablet ? 160 : 190, strength: mobile ? 0.28 : 0.32 },
    audioReactive: !reduced,
  };
}

/* -------------------------------------------------------------------------- */
/* Tiny dot-matrix mouse glyph in the caption                                 */
/* -------------------------------------------------------------------------- */

function paintHintGlyph(canvas) {
  if (!canvas) return;
  const rows = HINT_GLYPHS.mouse;
  const width = canvas.clientWidth || 15;
  const height = canvas.clientHeight || 23;
  if (!width || !height) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  const ctx = canvas.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const cols = Math.max(...rows.map((row) => row.length));
  const cell = Math.min(width / cols, height / rows.length);
  const radius = Math.max(0.6, cell * 0.36);
  const offsetX = (width - (cols - 1) * cell) / 2;
  const offsetY = (height - (rows.length - 1) * cell) / 2;

  ctx.fillStyle = theme.color("--dot-ink") || "#1d1d1f";
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  rows.forEach((row, rowIndex) => {
    for (let col = 0; col < row.length; col += 1) {
      if (row[col] === "." || row[col] === " ") continue;
      const x = offsetX + col * cell;
      const y = offsetY + rowIndex * cell;
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, Math.PI * 2);
    }
  });
  ctx.fill();
}

/* -------------------------------------------------------------------------- */
/* Hero markup                                                                */
/* -------------------------------------------------------------------------- */

function heroMarkup() {
  return `
    <div class="hero" data-hero>
      <canvas class="hero__canvas" aria-hidden="true"></canvas>
      <h1 class="sr-only">${DEFAULT_HEADLINE} — MacroYing</h1>
      <p class="hero__hint">
        <canvas class="hero__hint-glyph" width="20" height="28" aria-hidden="true"></canvas>
        <span class="hero__hint-text">向下滑动探索更多</span>
      </p>
    </div>
  `;
}

/* -------------------------------------------------------------------------- */
/* Custom display text (published by the terminal)                             */
/* -------------------------------------------------------------------------- */

function readDisplayText() {
  try {
    const value = window.localStorage.getItem(DISPLAY_KEY);
    return typeof value === "string" ? value.trim() : "";
  } catch {
    return "";
  }
}

/* -------------------------------------------------------------------------- */
/* Init                                                                       */
/* -------------------------------------------------------------------------- */

export async function init() {
  const mount = document.querySelector("#hero-mount");
  if (!mount || instance) return;
  mount.innerHTML = heroMarkup();

  const hero = mount.querySelector(".hero");
  const canvas = mount.querySelector(".hero__canvas");
  const hintCanvas = mount.querySelector(".hero__hint-glyph");
  const heading = mount.querySelector("h1");
  const reduced = prefersReducedMotion();
  let customDisplay = readDisplayText();
  let stage = stageOptions(window.innerWidth, customDisplay, reduced);

  const matrix = new DotMatrix(canvas, {
    gap: stage.gap,
    dotSize: stage.dotSize,
    baseAlpha: stage.baseAlpha,
    textCenterY: stage.textCenterY,
    text: stage.text,
    pointerGlow: stage.pointerGlow,
    audioReactive: stage.audioReactive,
    color: "--dot-ink",
    pointerTarget: hero,
    maxFps: 30,
    reducedMotion: reduced,
  });

  paintHintGlyph(hintCanvas);

  const updateHeading = () => {
    if (!heading) return;
    heading.textContent = `${customDisplay || DEFAULT_HEADLINE} — MacroYing`;
  };
  updateHeading();

  /* ----------------------------- typewriter ----------------------------- */

  const typing = {
    active: false,
    index: -1,
    word: "",
    phase: "idle", // typing | hold | fading | gap
    duration: TYPE_MIN,
    startedAt: 0,
    raf: 0,
    timer: 0,
  };

  const clearTimers = () => {
    if (typing.raf) cancelAnimationFrame(typing.raf);
    typing.raf = 0;
    clearTimeout(typing.timer);
    typing.timer = 0;
  };

  const restoreHeadline = () => {
    clearTimers();
    typing.active = false;
    typing.phase = "idle";
    typing.word = "";
    matrix.setTypingCursor({ visible: false });
    matrix.clearTyping();
  };

  const finishWord = () => {
    if (!typing.active) return;
    restoreHeadline();
  };

  const beginFade = () => {
    if (!typing.active) return;
    typing.phase = "fading";
    matrix.setTypingCursor({ visible: false });
    const started = performance.now();
    const step = (now) => {
      typing.raf = 0;
      if (!typing.active) return;
      const progress = clamp((now - started) / FADE_MS, 0, 1);
      matrix.setTypingOpacity(1 - progress);
      if (progress < 1) {
        typing.raf = requestAnimationFrame(step);
      } else {
        typing.phase = "gap";
        typing.timer = window.setTimeout(finishWord, GAP_MS);
      }
    };
    typing.raf = requestAnimationFrame(step);
  };

  const beginHold = () => {
    typing.phase = "hold";
    typing.timer = window.setTimeout(beginFade, HOLD_MS);
  };

  const stepTyping = (now) => {
    typing.raf = 0;
    if (!typing.active) return;
    const progress = clamp((now - typing.startedAt) / typing.duration, 0, 1);
    matrix.setTypingReveal(typing.word.length * progress);
    if (progress < 1) {
      typing.raf = requestAnimationFrame(stepTyping);
      return;
    }
    matrix.setTypingReveal(typing.word.length);
    beginHold();
  };

  const beginTyping = () => {
    if (typing.active) clearTimers();
    typing.index = (typing.index + 1) % TYPE_WORDS.length;
    const word = TYPE_WORDS[typing.index];
    typing.active = true;
    typing.word = word;
    typing.phase = "typing";
    typing.duration = clamp(TYPE_MIN + word.length * TYPE_PER_CHAR, TYPE_MIN, TYPE_MAX);
    matrix.setTyping(word, {
      size: stage.typingSize,
      weight: 700,
      letterSpacing: -0.01,
      lineHeight: 1.04,
      maxWidth: stage.typingMaxWidth,
      reveal: reduced ? word.length : 0,
      // The per-character reveal animates the appearance; the line itself is
      // fully opaque while typing so the word is never invisible mid-type.
      opacity: 1,
    });
    matrix.setTypingCursor({ visible: !reduced, alpha: 1 });
    if (reduced) {
      matrix.setTypingReveal(word.length);
      typing.phase = "hold";
      typing.timer = window.setTimeout(finishWord, REDUCED_HOLD_MS);
      return;
    }
    typing.startedAt = performance.now();
    typing.raf = requestAnimationFrame(stepTyping);
  };

  /* ---------------------------- stage updates --------------------------- */

  const applyStage = (next) => {
    matrix.options.gap = next.gap;
    matrix.options.dotSize = next.dotSize;
    matrix.options.baseAlpha = next.baseAlpha;
    matrix.options.textCenterY = next.textCenterY;
    matrix.options.text = next.text;
    matrix.options.pointerGlow = next.pointerGlow;
    matrix.options.audioReactive = next.audioReactive;
    matrix.refresh();
  };

  const cancelTyping = () => {
    if (typing.active) restoreHeadline();
    else clearTimers();
  };

  const applyDisplayText = (text) => {
    const next = typeof text === "string" ? text.trim() : "";
    if (next === customDisplay) return;
    customDisplay = next;
    cancelTyping();
    stage = stageOptions(window.innerWidth, customDisplay, reduced);
    applyStage(stage);
    updateHeading();
    paintHintGlyph(hintCanvas);
  };

  /* ------------------------------ pointer ------------------------------- */

  canvas.addEventListener("click", () => {
    beginTyping();
  });

  const onResize = debounce(() => {
    cancelTyping();
    stage = stageOptions(window.innerWidth, customDisplay, reduced);
    applyStage(stage);
    paintHintGlyph(hintCanvas);
  }, 180);
  window.addEventListener("resize", onResize);

  // Keep the caption glyph in sync with theme changes (the engine repaints the
  // dot screen itself).
  const repaintGlyph = () => paintHintGlyph(hintCanvas);
  const offTheme = theme.onChange(repaintGlyph);
  window.addEventListener("themechange", repaintGlyph);
  window.addEventListener("chrome:theme", repaintGlyph);

  // Display contract: terminal writes ms.displayText + dispatches "ms:display".
  const onDisplay = (event) => {
    const text = event && event.detail ? event.detail.text : undefined;
    applyDisplayText(typeof text === "string" ? text : "");
  };
  window.addEventListener("ms:display", onDisplay);

  const destroy = () => {
    clearTimers();
    offTheme();
    window.removeEventListener("themechange", repaintGlyph);
    window.removeEventListener("chrome:theme", repaintGlyph);
    window.removeEventListener("ms:display", onDisplay);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("pagehide", onPageHide);
    matrix.destroy();
    mount.innerHTML = "";
    instance = null;
  };
  // Keep the stage alive through bfcache restores; only tear down on a real
  // unload.
  const onPageHide = (event) => {
    if (!event.persisted) destroy();
  };
  window.addEventListener("pagehide", onPageHide);

  instance = { matrix, hero, destroy };
  return instance;
}

export function destroy() {
  if (instance) instance.destroy();
}

export default { init, destroy };
