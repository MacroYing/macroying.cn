/*! ==========================================================================
    dotmatrix.js — canvas dot-matrix engine + shared factories.

    A DotMatrix is a grid of small round dots. Several brightness layers are
    composited per dot: base grid (dim), static text (rasterised from a 1px-per-
    dot offscreen canvas), pointer radial glow, audio-reactive ripples, a
    typewriter reveal with a blinking cursor, and a pixel-art sprite overlay.
    Rendering batches dots into brightness buckets so a full-screen grid costs
    only a handful of fills per frame.

    Pipeline
    --------
      layout()  -> compute grid + allocate buffers
      static    -> base + text composited into a Float32 buffer, painted once
                   into an offscreen canvas (redrawn on resize/theme/text change)
      frame     -> draw static image, then a dynamic pass (glow/audio) that only
                   paints dots whose brightness actually changes, then sprites

    The RAF loop runs at ~30 fps max and stops entirely when the tab is hidden,
    the canvas is off-screen, or nothing is animating (dim screens are static).

    Pointer glow coordinates are CSS pixels relative to the canvas.

    Public API
    ----------
    export class DotMatrix
      constructor(canvas, options)
        gap            CSS px between dots (default 9)
        dotSize        dot diameter in CSS px (default 2.5)
        baseAlpha      idle dot opacity (default 0.14)
        color          CSS colour or custom property ("--dot-ink" default);
                       re-read on theme change
        text           [{ text, size, weight, opacity, letterSpacing,
                          lineHeight, maxWidth, offsetX }]; a line can also use
                       { scale, scaleOf } to be sized relative to another fitted
                       line (e.g. 0.55x the headline). maxWidth is a fraction of
                       the grid width and auto-fits the font size.
        textCenterY    vertical centre of the text block, 0..1 (default .46)
        textMaxWidth   default maxWidth for every text line (default .9)
        pointerGlow    false | { radius, strength } (radius in CSS px)
        audioReactive  react to the shared audio singleton (default false)
        sprite         optional initial sprite: art ref or { art, x, y, cell }
        pulse          0..1 idle brightness pulse depth (title dots)
        maxFps         drawing cap, default 30
        reducedMotion  override prefers-reduced-motion
      start(), stop(), destroy()
      refresh()                  re-layout + re-rasterise + repaint
      setText(lines)
      setColor(color)
      setSprite(art, opts)       sticky sprite (loop, fadeIn 0)
      playSprite(art, opts)      animated sprite { x, y, cell, fadeIn, fadeOut,
                                 scaleFrom, opacity, exclusive, loop, persist }
      clearSprite({ fade })

    Typewriter mode (footer strip)
    -----------------------------
      setTyping(text, opts)      replace the static lines with one typed line;
                                 opts: { size, weight, letterSpacing, lineHeight,
                                 maxWidth, offsetX, reveal, opacity }.
      setTypingReveal(chars)     fractional character reveal (0..len); the line
                                 is auto-fitted and clipped left→right.
      setTypingOpacity(value)    0..1 fade for the whole typed line (and cursor).
      setTypingCursor({visible, alpha})
                                 blinking dot-matrix cursor at the reveal edge.
      clearTyping()              drop back to the normal static text lines.
      getTypingText()            the current typed line ("" while normal text is
                                 showing).
      getTypingBounds()          CSS-px rect { x0, y0, x1, y1 } of the typed line
                                 (hit-testing the footer/hero easter eggs).
      setBaseAlpha(value)        change the idle grid brightness (title dots dim
                                 their grid while a sprite plays).

    Audio-reactive layer
    --------------------
      The shared `audio` singleton is analysed in three bands; a low-band onset
      envelope turns hard transient attacks into short "beat" peaks, so ripples
      surge on the beat and stay quiet in between instead of wobbling non-stop.
      Never opens a microphone.

    export function createFooterStrip(canvas)
      Footer strip: full width, ~76px tall, types the exported TYPE_WORDS list
      (typewriter + blinking cursor), auto-fits long lines, click advances
      immediately and the animation pauses while off-screen.
      Returns { matrix, next, destroy }.

    export function createTitleDot(canvas, options)
      Small circular dot screen (`.title-dot` token or the canvas parent).
      options: { color, dotSize, gap, breathing, size, duration, label,
                 punctuation }.
      Click / Enter / Space (and ctrl.play(glyph?, durationMs?)) reveals a random
      punctuation mark from TITLE_PUNCTUATION as dot-matrix text, holds it ~5s
      (smooth in/out) and returns to the idle breathing pattern. It never
      navigates. Returns { matrix, el, play, setColor, destroy }.

    export function initTitleDots(scope = document)
      Idempotently initialises every `.title-dot > canvas` inside scope. Optional
      host data attributes: data-dot-color, data-dot-gap, data-dot-size,
      data-dot-breathing="0". Marks hosts with data-dot-init="1".

    ARTS / CAT_HEAD / HINT_GLYPHS live in ./dotart.js.
    ========================================================================== */

import { theme } from "./theme.js";
import { audio } from "./audio.js";
import { clamp, prefersReducedMotion, easeOutCubic, easeOutBack } from "./dom.js";
import { ARTS, CAT_HEAD, resolveArt, artSize, artPixelFrame } from "./dotart.js";

const TAU = Math.PI * 2;
const MAX_DPR = 2;
const FONT_STACK = '"Montserrat", "Sarasa Gothic SC", "PingFang SC", sans-serif';
const BUCKET_STEPS = 16;

/* -------------------------------------------------------------------------- */
/* Colour helpers                                                              */
/* -------------------------------------------------------------------------- */

/** Resolve "--token", "var(--token)" or a plain CSS colour to a colour string. */
function resolveColour(input, fallback = "#1d1d1f") {
  if (!input) return fallback;
  const value = String(input).trim();
  if (!value) return fallback;
  let name = "";
  if (value.startsWith("var(")) {
    name = value.slice(4, value.indexOf(")")).trim();
  } else if (value.startsWith("--")) {
    name = value;
  }
  if (name) {
    const style = getComputedStyle(document.documentElement);
    const resolved = style.getPropertyValue(name).trim();
    return resolved || fallback;
  }
  return value;
}

function parseColour(value) {
  if (!value) return null;
  const string = String(value).trim();
  const hex = string.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    let body = hex[1];
    if (body.length === 3) body = body.split("").map((c) => c + c).join("");
    return {
      r: parseInt(body.slice(0, 2), 16),
      g: parseInt(body.slice(2, 4), 16),
      b: parseInt(body.slice(4, 6), 16),
    };
  }
  const rgb = string.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  if (rgb) {
    return { r: Math.round(Number(rgb[1])), g: Math.round(Number(rgb[2])), b: Math.round(Number(rgb[3])) };
  }
  return null;
}

/* -------------------------------------------------------------------------- */

/** Normalise a `typing` option / string into the internal typed-line config. */
function normaliseTyping(input) {
  if (!input) return null;
  const config = typeof input === "string" ? { text: input } : { ...input };
  config.text = String(config.text ?? "");
  return config.text ? config : null;
}

const DEFAULTS = {
  gap: 9,
  dotSize: 2.5,
  baseAlpha: 0.14,
  color: "--dot-ink",
  text: [],
  textCenterY: 0.46,
  textMaxWidth: 0.9,
  pointerGlow: false,
  audioReactive: false,
  sprite: null,
  pulse: 0,
  pulseSpeed: 1,
  maxFps: 30,
  reducedMotion: null,
  pointerTarget: null,
  autoStart: true,
};

export class DotMatrix {
  constructor(canvas, options = {}) {
    if (!canvas) throw new Error("[dotmatrix] DotMatrix needs a canvas");
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: true });
    this.options = { ...DEFAULTS, ...options };
    this.reduced = this.options.reducedMotion ?? prefersReducedMotion();

    this._destroyed = false;
    this._running = false;
    this._raf = 0;
    this._inViewport = true;
    this._lastDraw = 0;
    this._lastTime = 0;
    this._time = 0;
    this._resizeQueued = false;
    this._themeQueued = false;
    this._rgb = { r: 29, g: 29, b: 31 };
    this._pointer = { x: 0, y: 0, inside: false, glow: 0 };
    this._audioAmp = 0;
    this._audioPhase = 0;
    this._audioEnergy = 0;
    this._audioBass = 0;
    this._beat = 0;
    this._audioClock = 0;
    this._lastOnset = 0;
    this._sprites = [];
    this._typing = normaliseTyping(this.options.typing);
    this._typingReveal = 0;
    this._typingOpacity = 1;
    this._typingLayout = null;
    this._cursor = { visible: false, alpha: 1 };

    this._alphaCache = new Array(BUCKET_STEPS);
    for (let i = 0; i < BUCKET_STEPS; i += 1) {
      this._alphaCache[i] = (i / (BUCKET_STEPS - 1)).toFixed(3);
    }

    this._bind();
    this._layout();
    this._resolveColour();
    this._buildStatic();
    this._renderStaticCanvas();
    this._renderOnce();

    if (this.options.sprite) {
      const spriteOption = this.options.sprite;
      const config = spriteOption && typeof spriteOption === "object" ? spriteOption : {};
      const artRef = config.art !== undefined ? config.art : spriteOption;
      if (artRef) this.setSprite(artRef, config);
    }
    if (this.options.autoStart) this.start();
  }

  /* ---------------------------------------------------------------------- */
  /* listener wiring                                                         */
  /* ---------------------------------------------------------------------- */

  _bind() {
    if (this.options.pointerGlow) {
      const target = this.options.pointerTarget || this.canvas;
      this._pointerTarget = target;
      this._onPointerMove = (event) => {
        if (event.pointerType === "touch") return;
        const rect = this.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        this._pointer.x = event.clientX - rect.left;
        this._pointer.y = event.clientY - rect.top;
        this._pointer.inside = true;
        this._wake();
      };
      this._onPointerLeave = () => {
        this._pointer.inside = false;
        this._wake();
      };
      target.addEventListener("pointermove", this._onPointerMove, { passive: true });
      target.addEventListener("pointerleave", this._onPointerLeave, { passive: true });
      target.addEventListener("pointercancel", this._onPointerLeave, { passive: true });
      window.addEventListener("blur", this._onPointerLeave);
    }

    this._onResize = () => this._queueResize();
    if ("ResizeObserver" in window) {
      this._ro = new ResizeObserver(this._onResize);
      this._ro.observe(this.canvas);
    }
    window.addEventListener("resize", this._onResize, { passive: true });

    if ("IntersectionObserver" in window) {
      this._io = new IntersectionObserver(
        (entries) => {
          const visible = entries.some((entry) => entry.isIntersecting);
          this._inViewport = visible;
          if (visible) this._wake();
          else this._stopLoop();
        },
        { rootMargin: "120px 0px" }
      );
      this._io.observe(this.canvas);
    }

    this._onVisibility = () => {
      if (document.hidden) this._stopLoop();
      else this._wake();
    };
    document.addEventListener("visibilitychange", this._onVisibility);

    this._offTheme = theme.onChange(() => this._onThemeChange());
    this._onThemeEvent = () => this._onThemeChange();
    window.addEventListener("themechange", this._onThemeEvent);
    window.addEventListener("chrome:theme", this._onThemeEvent);

    this._onFonts = () => {
      if (this._destroyed) return;
      this._buildStatic();
      this._renderStaticCanvas();
      this._wake();
    };
    if (document.fonts) {
      document.fonts.ready.then(this._onFonts).catch(() => {});
      document.fonts.addEventListener?.("loadingdone", this._onFonts);
    }

    if (this.options.audioReactive) {
      this._unAudioPlay = audio.on("play", () => this._wake());
      this._unAudioPause = audio.on("pause", () => this._wake());
    }
  }

  _onThemeChange() {
    if (this._destroyed || this._themeQueued) return;
    // theme.onChange, the "themechange" event and the chrome "chrome:theme"
    // event can all fire for one toggle - coalesce them into one repaint.
    this._themeQueued = true;
    requestAnimationFrame(() => {
      this._themeQueued = false;
      if (this._destroyed) return;
      this._resolveColour();
      this._buildStatic();
      this._renderStaticCanvas();
      this._renderOnce();
      this._wake();
    });
  }

  _onResize() {
    this._queueResize();
  }

  _queueResize() {
    if (this._resizeQueued || this._destroyed) return;
    this._resizeQueued = true;
    requestAnimationFrame(() => {
      this._resizeQueued = false;
      if (this._destroyed) return;
      const rect = this.canvas.getBoundingClientRect();
      if (Math.abs(rect.width - this.w) < 0.5 && Math.abs(rect.height - this.h) < 0.5) return;
      this.refresh();
    });
  }

  /* ---------------------------------------------------------------------- */
  /* layout + static layers                                                  */
  /* ---------------------------------------------------------------------- */

  _layout() {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width || this.canvas.clientWidth || 1);
    const height = Math.max(1, rect.height || this.canvas.clientHeight || 1);
    const gap = Math.max(2, this.options.gap || 9);
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

    this.w = width;
    this.h = height;
    this.gap = gap;
    this.dpr = dpr;
    this.dotRadius = Math.max(0.4, (this.options.dotSize || gap * 0.3) / 2);
    this.cols = Math.max(1, Math.floor(width / gap));
    this.rows = Math.max(1, Math.floor(height / gap));
    this.offsetX = (width - (this.cols - 1) * gap) / 2;
    this.offsetY = (height - (this.rows - 1) * gap) / 2;

    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
    if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;

    const count = this.cols * this.rows;
    this._xs = new Float32Array(this.cols);
    this._ys = new Float32Array(this.rows);
    for (let col = 0; col < this.cols; col += 1) this._xs[col] = this.offsetX + col * gap;
    for (let row = 0; row < this.rows; row += 1) this._ys[row] = this.offsetY + row * gap;

    this._baseBuf = new Float32Array(count);
    this._textBuf = new Float32Array(count);
    this._staticBuf = new Float32Array(count);
    this._dynBuf = new Float32Array(count);
    this._counts = new Int32Array(BUCKET_STEPS);
    this._buckets = [];
    for (let i = 0; i < BUCKET_STEPS; i += 1) this._buckets.push(new Int32Array(count));

    if (!this._staticCanvas) this._staticCanvas = document.createElement("canvas");
    if (!this._textCanvas) this._textCanvas = document.createElement("canvas");
    this._textCanvas.width = this.cols;
    this._textCanvas.height = this.rows;
    this._textCtx = this._textCanvas.getContext("2d", { willReadFrequently: true });

    this._buildBase();
  }

  _buildBase() {
    const { cols, rows, w, h, offsetY } = this;
    const base = this._baseBuf;
    const baseAlpha = this.options.baseAlpha ?? 0.14;
    const cx = w / 2;
    const cy = h / 2;
    const maxDist = Math.max(1, Math.hypot(cx, cy));
    let index = 0;
    for (let row = 0; row < rows; row += 1) {
      const y = offsetY + row * this.gap;
      for (let col = 0; col < cols; col += 1) {
        const x = this.offsetX + col * this.gap;
        const dist = Math.hypot(x - cx, y - cy) / maxDist;
        const radial = 1 - 0.28 * dist * dist;
        base[index] = baseAlpha * radial;
        index += 1;
      }
    }
  }

  _buildStatic() {
    const { cols, rows } = this;
    if (!this._staticBuf) return;
    const text = this._textBuf;
    text.fill(0);
    this._buildBase();
    if (this._typing) {
      this._rasteriseTyping();
    } else {
      this._typingLayout = null;
      const lines = (this.options.text || [])
        .map((line) => (typeof line === "string" ? { text: line } : line))
        .filter((line) => line && typeof line.text === "string" && line.text.length);
      if (lines.length && this._textCtx) this._rasteriseText(lines);
    }

    const base = this._baseBuf;
    const stat = this._staticBuf;
    const count = cols * rows;
    for (let i = 0; i < count; i += 1) {
      const b = base[i];
      const t = text[i];
      stat[i] = b > 0 || t > 0 ? 1 - (1 - b) * (1 - t) : 0;
    }
  }

  _rasteriseText(lines) {
    const { cols, gap } = this;
    const measureCtx = this._textCtx;
    const layout = [];

    for (const line of lines) {
      const weight = line.weight || 700;
      const sizeCss = line.size || 64;
      let fontPx = Math.max(2, sizeCss / gap);
      measureCtx.font = `${weight} ${fontPx}px ${FONT_STACK}`;
      if ("letterSpacing" in measureCtx) {
        measureCtx.letterSpacing = `${(line.letterSpacing || 0) * fontPx}px`;
      }
      let measured = measureCtx.measureText(line.text).width;
      const maxRatio = line.maxWidth ?? this.options.textMaxWidth ?? 0.9;
      const maxWidth = Math.max(2, maxRatio * cols);
      if (measured > maxWidth) {
        fontPx *= maxWidth / measured;
      }
      layout.push({ line, weight, fontPx, maxWidth, lineHeight: 0 });
    }

    // Lines with `scale` follow another line's fitted size (e.g. the smaller
    // "MacroYing" line is always 0.5x the fitted hero headline).
    layout.forEach((item, index) => {
      const line = item.line;
      if (typeof line.scale !== "number" || line.scale <= 0) return;
      const reference = layout[line.scaleOf ?? 0] || layout[0];
      if (!reference || reference === item) return;
      let fontPx = Math.max(2, reference.fontPx * line.scale);
      measureCtx.font = `${item.weight} ${fontPx}px ${FONT_STACK}`;
      if ("letterSpacing" in measureCtx) {
        measureCtx.letterSpacing = `${(line.letterSpacing || 0) * fontPx}px`;
      }
      const measured = measureCtx.measureText(line.text).width;
      if (measured > item.maxWidth) fontPx *= item.maxWidth / measured;
      item.fontPx = Math.max(2, fontPx);
    });

    // Re-measure with the final size so letter-spacing/kerning is exact.
    let totalHeight = 0;
    for (const item of layout) {
      item.lineHeight = item.fontPx * (item.line.lineHeight ?? 1.14);
      totalHeight += item.lineHeight;
    }

    const centreYdots = (this.h * (this.options.textCenterY ?? 0.46) - this.offsetY) / gap;
    let cursor = centreYdots - totalHeight / 2;
    for (const item of layout) {
      item.centerY = cursor + item.lineHeight / 2;
      cursor += item.lineHeight;
      this._rasteriseLine(item);
    }
  }

  _rasteriseLine(item) {
    const { cols, rows } = this;
    const ctx = this._textCtx;
    ctx.clearRect(0, 0, cols, rows);
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.font = `${item.weight} ${item.fontPx}px ${FONT_STACK}`;
    if ("letterSpacing" in ctx) ctx.letterSpacing = `${(item.line.letterSpacing || 0) * item.fontPx}px`;
    const x = (cols - 1) / 2 + (item.line.offsetX || 0) / this.gap;
    ctx.fillText(item.line.text, x, item.centerY);
    ctx.restore();

    const data = ctx.getImageData(0, 0, cols, rows).data;
    const opacity = item.line.opacity ?? 1;
    const text = this._textBuf;
    const count = cols * rows;
    for (let i = 0; i < count; i += 1) {
      const alpha = data[i * 4 + 3] / 255;
      if (alpha < 0.12) continue;
      let value = clamp((alpha - 0.16) / 0.68, 0, 1);
      value = value * value * (3 - 2 * value);
      // Slight gamma lift so thin halftone strokes stay legible on dark screens.
      const bright = Math.pow(value, 0.82) * opacity;
      if (bright > text[i]) text[i] = bright;
    }
  }

  _resolveColour() {
    const value = resolveColour(this.options.color);
    this._rgb = parseColour(value) || { r: 29, g: 29, b: 31 };
  }

  /* ---------------------------------------------------------------------- */
  /* typewriter layer                                                        */
  /* ---------------------------------------------------------------------- */

  /**
   * Rasterise the typed line into `_textBuf`, clipped at the current reveal
   * position. Also records the per-character column boundaries so the cursor
   * can sit exactly at the typing edge.
   */
  _rasteriseTyping() {
    const config = this._typing;
    const ctx = this._textCtx;
    if (!config || !ctx) return;
    const { cols, rows, gap } = this;
    const weight = config.weight || 700;
    const maxWidth = Math.max(2, (config.maxWidth ?? this.options.textMaxWidth ?? 0.86) * cols);
    const text = config.text;
    /* Ink mode (title dots): fit and centre the *drawn ink* instead of the em
       box, so a lone "." or "?" fills the little screen instead of sitting as a
       baseline sliver that reads as noise. */
    const inkFit = config.inkFit === true;

    const setFont = (fontPx) => {
      ctx.font = `${weight} ${fontPx}px ${FONT_STACK}`;
      if ("letterSpacing" in ctx) {
        ctx.letterSpacing = `${(config.letterSpacing || 0) * fontPx}px`;
      }
    };

    let fontPx = Math.max(2, (config.size || this.h * 0.8) / gap);
    let measured = 0;

    if (inkFit) {
      const targetH = rows * (config.inkHeight ?? 0.62);
      const targetW = cols * (config.inkWidth ?? 0.74);
      fontPx = Math.max(2, rows * 1.8);
      setFont(fontPx);
      const seed = ctx.measureText(text);
      const seedW = Math.max(
        0.001,
        (seed.actualBoundingBoxLeft || 0) + (seed.actualBoundingBoxRight || 0) || seed.width
      );
      const seedH = Math.max(
        0.001,
        (seed.actualBoundingBoxAscent || 0) + (seed.actualBoundingBoxDescent || 0) || fontPx * 0.72
      );
      fontPx = Math.max(2, fontPx * Math.min(targetH / seedH, targetW / seedW));
    }

    setFont(fontPx);
    measured = ctx.measureText(text).width;

    if (!inkFit) {
      // Fit the line to the grid width first…
      if (measured > maxWidth) {
        fontPx = Math.max(2, (fontPx * maxWidth) / measured);
        setFont(fontPx);
        measured = ctx.measureText(text).width;
      }
      // …then make sure the em box does not clip vertically either.
      const lineBox = fontPx * (config.lineHeight ?? 1.12);
      if (lineBox > rows) {
        fontPx = Math.max(2, (fontPx * rows) / lineBox);
        setFont(fontPx);
        measured = ctx.measureText(text).width;
      }
    }

    const metrics = ctx.measureText(text);
    const inkAscent = metrics.actualBoundingBoxAscent || fontPx * 0.72;
    const inkDescent = metrics.actualBoundingBoxDescent || 0;
    const inkLeft = metrics.actualBoundingBoxLeft || 0;
    const inkRight = metrics.actualBoundingBoxRight || measured || fontPx * 0.5;

    // Draw the full line once, then copy only the revealed columns.
    ctx.clearRect(0, 0, cols, rows);
    ctx.save();
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    const centreY = (this.h * (this.options.textCenterY ?? 0.5) - this.offsetY) / gap;
    let x = (cols - 1) / 2 + (config.offsetX || 0) / gap;
    let baselineY = centreY;
    if (inkFit) {
      /* With an alphabetic baseline y_b the ink centre sits at
         y_b − (ascent − descent) / 2, so centring the ink is a pure offset.
         Horizontally, "center" centres the advance box; shift by the ink
         asymmetry to centre the actual ink. */
      ctx.textBaseline = "alphabetic";
      baselineY = centreY + (inkAscent - inkDescent) / 2;
      x -= (inkRight - inkLeft) / 2;
    } else {
      ctx.textBaseline = "middle";
    }
    setFont(fontPx);
    ctx.fillText(text, x, baselineY);
    ctx.restore();

    // Character -> column boundaries (exact for the fitted font).
    const left = inkFit ? x - inkLeft : x - measured / 2;
    const boundaries = new Float32Array(text.length + 1);
    boundaries[0] = left;
    for (let i = 1; i <= text.length; i += 1) {
      boundaries[i] = left + ctx.measureText(text.slice(0, i)).width;
    }

    const reveal = clamp(this._typingReveal, 0, text.length);
    const whole = Math.floor(reveal);
    const fraction = reveal - whole;
    let cutoff;
    if (reveal >= text.length) cutoff = boundaries[text.length] + 0.5;
    else if (whole <= 0) cutoff = boundaries[0];
    else cutoff = boundaries[whole - 1] + (boundaries[whole] - boundaries[whole - 1]) * fraction;

    const data = ctx.getImageData(0, 0, cols, rows).data;
    const textBuf = this._textBuf;
    const opacity = this._typingOpacity;
    const count = cols * rows;
    for (let i = 0; i < count; i += 1) {
      const alpha = data[i * 4 + 3] / 255;
      if (alpha < 0.12) continue;
      if (i % cols > cutoff) continue;
      let value = clamp((alpha - 0.16) / 0.68, 0, 1);
      value = value * value * (3 - 2 * value);
      const bright = Math.pow(value, 0.82) * opacity;
      if (bright > textBuf[i]) textBuf[i] = bright;
    }

    // Cursor geometry: one dot-wide bar, roughly cap-height, at the typing edge.
    const centreYpx = this.offsetY + centreY * gap;
    const halfBar = fontPx * gap * 0.34;
    this._typingLayout = {
      fontPx,
      left,
      right: boundaries[text.length],
      cutoff,
      centreY,
      cursorY0: centreYpx - halfBar,
      cursorY1: centreYpx + halfBar,
    };
  }

  _refreshTyping() {
    if (this._destroyed) return this;
    this._buildStatic();
    this._renderStaticCanvas();
    this._renderOnce();
    this._wake();
    return this;
  }

  _renderStaticCanvas() {
    const canvas = this._staticCanvas;
    const pixelWidth = Math.max(1, Math.round(this.w * this.dpr));
    const pixelHeight = Math.max(1, Math.round(this.h * this.dpr));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pixelWidth, pixelHeight);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this._drawBuckets(ctx, this._staticBuf, 1);
  }

  /* ---------------------------------------------------------------------- */
  /* batched drawing                                                         */
  /* ---------------------------------------------------------------------- */

  _drawBuckets(ctx, buffer, alphaScale = 1) {
    const count = this.cols * this.rows;
    const counts = this._counts;
    const buckets = this._buckets;
    counts.fill(0);
    const steps = BUCKET_STEPS;
    for (let i = 0; i < count; i += 1) {
      const value = buffer[i] * alphaScale;
      if (value <= 0.004) continue;
      let level = Math.round(value * (steps - 1));
      if (level < 1) level = 1;
      else if (level > steps - 1) level = steps - 1;
      buckets[level][counts[level]] = i;
      counts[level] += 1;
    }
    const { r, g, b } = this._rgb;
    const radius = this.dotRadius;
    const cols = this.cols;
    const xs = this._xs;
    const ys = this._ys;
    for (let level = 1; level < steps; level += 1) {
      const bucketCount = counts[level];
      if (!bucketCount) continue;
      ctx.fillStyle = `rgba(${r},${g},${b},${this._alphaCache[level]})`;
      ctx.beginPath();
      const bucket = buckets[level];
      for (let j = 0; j < bucketCount; j += 1) {
        const index = bucket[j];
        const x = xs[index % cols];
        const y = ys[(index / cols) | 0];
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, TAU);
      }
      ctx.fill();
    }
  }

  /* ---------------------------------------------------------------------- */
  /* dynamic layers                                                          */
  /* ---------------------------------------------------------------------- */

  _computeDynamic(dyn) {
    const count = this.cols * this.rows;
    dyn.fill(0);
    const glow = this._pointer.glow;
    const audioAmp = this._audioAmp;
    // Beat envelope: ripples wobble gently between beats and surge on attacks.
    const audioDrive = audioAmp * (0.3 + 0.7 * this._beat);
    const cursorLayer =
      this._cursor.visible && this._typingLayout ? this._typingOpacity * this._cursor.alpha : 0;
    if (glow <= 0.002 && audioAmp <= 0.002 && cursorLayer <= 0.004) return;

    const { cols, rows, w, h, gap, offsetX, offsetY } = this;
    const xs = this._xs;
    const ys = this._ys;

    if (audioDrive > 0.002) {
      const cx = w / 2;
      const cy = h / 2;
      const maxR = Math.max(1, Math.min(w, h) / 2) * 1.02;
      const phase = this._audioPhase;
      const beat = this._beat;
      for (let row = 0; row < rows; row += 1) {
        const dy = (ys[row] - cy) / maxR;
        const dy2 = dy * dy;
        if (dy2 > 1.2) continue;
        const rowOffset = row * cols;
        for (let col = 0; col < cols; col += 1) {
          const dx = (xs[col] - cx) / maxR;
          const dist = Math.sqrt(dx * dx + dy2);
          if (dist > 1.08) continue;
          const fall = 1 - dist * dist;
          if (fall <= 0) continue;
          const waveA = Math.sin(dist * 13 - phase * 2.1);
          const waveB = Math.sin(dist * 6.5 + phase * 1.05 + 1.7);
          let wave = waveA * 0.6 + waveB * 0.4;
          if (wave <= 0) continue;
          // A little extra punch right where the beat envelope peaks.
          const value =
            Math.pow(wave, 1.85) * fall * (audioDrive + beat * audioAmp * 0.18) * 0.62;
          if (value > 0.004) dyn[rowOffset + col] = value;
        }
      }
    }

    if (glow > 0.002 && this.options.pointerGlow) {
      const radius = this.options.pointerGlow.radius || 220;
      const strength = this.options.pointerGlow.strength ?? 0.95;
      const px = this._pointer.x;
      const py = this._pointer.y;
      const minCol = Math.max(0, Math.floor((px - radius - offsetX) / gap));
      const maxCol = Math.min(cols - 1, Math.ceil((px + radius - offsetX) / gap));
      const minRow = Math.max(0, Math.floor((py - radius - offsetY) / gap));
      const maxRow = Math.min(rows - 1, Math.ceil((py + radius - offsetY) / gap));
      const radiusSq = radius * radius;
      for (let row = minRow; row <= maxRow; row += 1) {
        const dy = ys[row] - py;
        const rowOffset = row * cols;
        for (let col = minCol; col <= maxCol; col += 1) {
          const dx = xs[col] - px;
          const distSq = dx * dx + dy * dy;
          if (distSq > radiusSq) continue;
          const t = 1 - Math.sqrt(distSq) / radius;
          const fall = t * t * (3 - 2 * t);
          const value = fall * strength * glow;
          if (value <= 0.004) continue;
          const index = rowOffset + col;
          const previous = dyn[index];
          dyn[index] = previous > 0 ? 1 - (1 - previous) * (1 - value) : value;
        }
      }
    }

    // Blinking dot-matrix cursor at the current typing position.
    if (cursorLayer > 0.004 && this._typingLayout) {
      const blinkOn = this.reduced || (this._time * 1.4) % 1 < 0.58;
      if (blinkOn) {
        const layout = this._typingLayout;
        const col = Math.round(clamp(layout.cutoff, 0, cols - 1));
        const value = 0.95 * cursorLayer;
        for (let row = 0; row < rows; row += 1) {
          const y = ys[row];
          if (y < layout.cursorY0 - gap * 0.4 || y > layout.cursorY1 + gap * 0.4) continue;
          const index = row * cols + col;
          if (value > dyn[index]) dyn[index] = value;
        }
      }
    }

    // Convert "desired combined alpha" into an overlay alpha that reads exactly
    // like that when painted on top of the already-painted static dots.
    const stat = this._staticBuf;
    for (let i = 0; i < count; i += 1) {
      const layer = dyn[i];
      if (layer <= 0.004) {
        dyn[i] = 0;
        continue;
      }
      const base = stat[i];
      const total = 1 - (1 - base) * (1 - layer);
      const overlay = base < 0.999 ? (total - base) / (1 - base) : 0;
      dyn[i] = overlay > 0.004 ? overlay : 0;
    }
  }

  /* ---------------------------------------------------------------------- */
  /* sprites                                                                 */
  /* ---------------------------------------------------------------------- */

  _normaliseSpriteOptions(art, opts = {}) {
    const size = artSize(art);
    const cell = opts.cell || this.gap;
    return {
      art,
      size,
      x: opts.x ?? this.w / 2,
      y: opts.y ?? this.h / 2,
      cell,
      born: performance.now(),
      fadeIn: Math.max(1, opts.fadeIn ?? 420),
      fadeOut: Math.max(1, opts.fadeOut ?? 420),
      targetOpacity: opts.opacity ?? 1,
      scaleFrom: opts.scaleFrom ?? 0.58,
      dotScale: opts.dotScale ?? 0.94,
      dying: 0,
      persist: !!opts.persist,
      loop: opts.loop !== false,
      offsetX: opts.offsetX || 0,
      opacity: 0,
      scale: opts.scaleFrom ?? 0.58,
    };
  }

  playSprite(artRef, opts = {}) {
    const art = resolveArt(artRef);
    if (!art) return null;
    const layer = this._normaliseSpriteOptions(art, opts);
    if (opts.exclusive !== false) {
      const now = performance.now();
      for (const sprite of this._sprites) {
        if (!sprite.dying) sprite.dying = now;
      }
    }
    this._sprites.push(layer);
    while (this._sprites.length > 4) this._sprites.shift();
    this._wake();
    return layer;
  }

  setSprite(artRef, opts = {}) {
    return this.playSprite(artRef, { ...opts, fadeIn: opts.fadeIn ?? 1, fadeOut: 1, persist: true });
  }

  clearSprite(opts = {}) {
    const fade = Math.max(1, opts.fade ?? 420);
    const now = performance.now();
    for (const sprite of this._sprites) {
      if (!sprite.dying) {
        sprite.dying = now;
        sprite.fadeOut = Math.max(sprite.fadeOut, fade);
      }
    }
    this._wake();
  }

  _updateSprites(now) {
    if (!this._sprites.length) return;
    this._sprites = this._sprites.filter((sprite) => {
      if (sprite.dying) {
        const progress = (now - sprite.dying) / sprite.fadeOut;
        if (progress >= 1) return false;
        sprite.opacity = sprite.targetOpacity * (1 - easeOutCubic(clamp(progress, 0, 1)));
        sprite.scale = 1 - 0.1 * clamp(progress, 0, 1);
      } else {
        const progress = clamp((now - sprite.born) / sprite.fadeIn, 0, 1);
        sprite.opacity = sprite.targetOpacity * easeOutCubic(progress);
        const enter = clamp(((now - sprite.born) / (sprite.fadeIn * 1.15)), 0, 1);
        const overshoot = Math.min(1.12, Math.max(1, easeOutBack(enter)));
        sprite.scale = sprite.scaleFrom + (overshoot - sprite.scaleFrom) * enter;
      }
      return true;
    });
  }

  _drawSprites(ctx, now) {
    if (!this._sprites.length) return;
    const { r, g, b } = this._rgb;
    const levels = 6;
    const alphaCache = [];
    for (let i = 0; i < levels; i += 1) alphaCache.push((i / (levels - 1)).toFixed(3));
    const radiusBase = this.dotRadius;

    for (const sprite of this._sprites) {
      if (sprite.opacity <= 0.004) continue;
      const fps = sprite.art.fps || 6;
      const elapsed = (now - sprite.born) / 1000;
      const frames = Math.max(1, sprite.art.frames.length);
      const frameIndex = this.reduced
        ? 0
        : sprite.loop
          ? Math.floor(elapsed * fps) % frames
          : Math.min(frames - 1, Math.floor(elapsed * fps));
      const frame = artPixelFrame(sprite.art, frameIndex);
      const cell = sprite.cell;
      const width = frame.width;
      const height = frame.height;
      const originX = -((width - 1) / 2) * cell;
      const originY = -((height - 1) / 2) * cell;
      const radius = radiusBase * sprite.dotScale;

      const buckets = [];
      for (let i = 0; i < levels; i += 1) buckets.push([]);
      const data = frame.data;
      for (let row = 0; row < height; row += 1) {
        const y = originY + row * cell;
        for (let col = 0; col < width; col += 1) {
          const value = data[row * width + col];
          if (value <= 0.01) continue;
          let level = Math.round(value * (levels - 1));
          if (level < 1) level = 1;
          else if (level > levels - 1) level = levels - 1;
          buckets[level].push(originX + col * cell, y);
        }
      }

      ctx.save();
      ctx.translate(sprite.x + sprite.offsetX, sprite.y);
      ctx.scale(sprite.scale, sprite.scale);
      ctx.globalAlpha = clamp(sprite.opacity, 0, 1);
      for (let level = 1; level < levels; level += 1) {
        const points = buckets[level];
        if (!points.length) continue;
        ctx.fillStyle = `rgba(${r},${g},${b},${alphaCache[level]})`;
        ctx.beginPath();
        for (let i = 0; i < points.length; i += 2) {
          const x = points[i];
          const y = points[i + 1];
          ctx.moveTo(x + radius, y);
          ctx.arc(x, y, radius, 0, TAU);
        }
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /* ---------------------------------------------------------------------- */
  /* frame loop                                                              */
  /* ---------------------------------------------------------------------- */

  _update(dt, now) {
    this._time += dt;

    if (this.options.pointerGlow) {
      const target = this._pointer.inside ? 1 : 0;
      if (this.reduced) {
        this._pointer.glow = target;
      } else {
        const speed = target ? 10 : 5.5;
        this._pointer.glow += (target - this._pointer.glow) * (1 - Math.exp(-dt * speed));
        if (this._pointer.glow < 0.002) this._pointer.glow = 0;
      }
    }

    if (this.options.audioReactive && !this.reduced) {
      const playing = !!audio.playing;
      let energy = 0;
      let bass = 0;
      if (playing) {
        const spectrum = audio.spectrum;
        if (spectrum && spectrum.length) {
          const bins = Math.min(64, spectrum.length);
          let sum = 0;
          for (let i = 0; i < bins; i += 1) sum += spectrum[i];
          energy = sum / (bins * 255);
          const lowBins = Math.min(6, spectrum.length);
          let lowSum = 0;
          for (let i = 0; i < lowBins; i += 1) lowSum += spectrum[i];
          bass = lowSum / (lowBins * 255);
        } else {
          energy = clamp(audio.level, 0, 1);
          bass = energy;
        }
      }
      const level = playing ? clamp(energy * 2.8, 0.04, 1) : 0;
      // Onset envelope: a low-band transient over the short-term average becomes
      // a beat, which then decays exponentially. This keeps the dots pulsing
      // with the rhythm instead of oscillating with a constant loudness.
      const transient = bass - this._audioBass;
      this._audioEnergy += (energy - this._audioEnergy) * (1 - Math.exp(-dt * 6));
      this._audioBass += (bass - this._audioBass) * (1 - Math.exp(-dt * 9));
      this._audioClock += dt;
      if (playing && transient > 0.045 && this._audioClock - this._lastOnset > 0.18) {
        this._beat = Math.min(1, this._beat * 0.45 + transient * 5.5);
        this._lastOnset = this._audioClock;
      } else {
        this._beat *= Math.exp(-dt * 3.6);
      }
      if (this._beat < 0.004) this._beat = 0;
      this._audioAmp += (level - this._audioAmp) * (1 - Math.exp(-dt * 3.0));
      if (this._audioAmp < 0.003) this._audioAmp = 0;
      this._audioPhase += dt * (0.55 + level * 0.9 + this._beat * 2.4);
    }

    this._updateSprites(now);
  }

  _hasPulse() {
    return (this.options.pulse || 0) > 0;
  }

  _needsAnimation() {
    if (
      this._sprites.length > 0 ||
      this._audioAmp > 0.002 ||
      this._beat > 0.002 ||
      this._hasPulse()
    )
      return true;
    if (this._cursor.visible && this._typingLayout) return true;
    if (!this.options.pointerGlow) return false;
    // A stationary pointer with a settled glow is static - stop the loop and
    // let the next pointermove wake it again.
    const target = this._pointer.inside ? 1 : 0;
    return Math.abs(this._pointer.glow - target) > 0.004;
  }

  _render(now) {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const pulse = this._hasPulse()
      ? 1 - (this.options.pulse || 0) * (0.5 + 0.5 * Math.sin(this._time * (this.options.pulseSpeed || 1) * TAU))
      : 1;
    if (pulse < 0.999) ctx.globalAlpha = Math.max(0.05, pulse);
    ctx.drawImage(this._staticCanvas, 0, 0, this.w, this.h);
    ctx.globalAlpha = 1;

    this._computeDynamic(this._dynBuf);
    this._drawBuckets(ctx, this._dynBuf, 1);
    this._drawSprites(ctx, now);
  }

  _renderOnce() {
    if (this._destroyed) return;
    this._update(1 / 60, performance.now());
    this._render(performance.now());
  }

  _loop = (now) => {
    this._raf = 0;
    if (!this._running || this._destroyed || document.hidden || !this._inViewport) return;
    const minInterval = 1000 / (this.options.maxFps || 30);
    if (this._lastDraw && now - this._lastDraw < minInterval - 1) {
      this._raf = requestAnimationFrame(this._loop);
      return;
    }
    const dt = clamp((now - (this._lastTime || now - 16)) / 1000, 0.004, 0.08);
    this._lastTime = now;
    this._lastDraw = now;
    this._update(dt, now);
    this._render(now);
    if (this._needsAnimation()) this._raf = requestAnimationFrame(this._loop);
  };

  _wake() {
    if (!this._running || this._destroyed || this._raf) return;
    if (document.hidden || !this._inViewport) return;
    this._raf = requestAnimationFrame(this._loop);
  }

  _stopLoop() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  /* ---------------------------------------------------------------------- */
  /* public API                                                              */
  /* ---------------------------------------------------------------------- */

  start() {
    if (this._destroyed) return this;
    this._running = true;
    this._wake();
    return this;
  }

  stop() {
    this._running = false;
    this._stopLoop();
    return this;
  }

  refresh() {
    if (this._destroyed) return this;
    this._layout();
    this._resolveColour();
    this._buildStatic();
    this._renderStaticCanvas();
    this._renderOnce();
    this._wake();
    return this;
  }

  setText(lines) {
    this.options.text = Array.isArray(lines) ? lines : [];
    if (!this._destroyed) {
      this._buildStatic();
      this._renderStaticCanvas();
      this._renderOnce();
      this._wake();
    }
    return this;
  }

  setColor(color) {
    this.options.color = color;
    if (this._destroyed) return this;
    this._resolveColour();
    this._renderStaticCanvas();
    this._renderOnce();
    this._wake();
    return this;
  }

  /** The currently typed line, or "" when the normal static text is showing. */
  getTypingText() {
    return this._typing ? this._typing.text : "";
  }

  /**
   * CSS-px bounds of the typed line (the full, revealed line), useful for
   * hit-testing easter-egg clicks. Returns null when no typed line is active.
   */
  getTypingBounds() {
    const layout = this._typingLayout;
    if (!layout) return null;
    const { offsetX, offsetY, gap } = this;
    const cy = offsetY + layout.centreY * gap;
    const half = Math.max(gap * 1.5, layout.fontPx * gap * 0.62);
    return {
      x0: offsetX + layout.left * gap,
      x1: offsetX + layout.right * gap,
      y0: cy - half,
      y1: cy + half,
    };
  }

  /** Set (or clear) the typewriter line. Pass a string or a line config. */
  setTyping(text, options = {}) {
    const config = text ? normaliseTyping({ ...options, text }) : null;
    this._typing = config;
    this._typingLayout = null;
    if (!config) {
      this._typingReveal = 0;
      this._typingOpacity = 1;
    } else {
      this._typingReveal = clamp(options.reveal ?? 0, 0, config.text.length);
      this._typingOpacity = clamp(options.opacity ?? 1, 0, 1);
    }
    return this._refreshTyping();
  }

  /** Reveal `chars` characters of the typed line (fractional values allowed). */
  setTypingReveal(chars) {
    if (!this._typing) return this;
    const next = clamp(Number(chars) || 0, 0, this._typing.text.length);
    if (Math.abs(next - this._typingReveal) < 0.001) return this;
    this._typingReveal = next;
    return this._refreshTyping();
  }

  /** Fade the typed line (and its cursor) in / out. */
  setTypingOpacity(value) {
    if (!this._typing) return this;
    const next = clamp(Number(value) || 0, 0, 1);
    if (Math.abs(next - this._typingOpacity) < 0.004) return this;
    this._typingOpacity = next;
    return this._refreshTyping();
  }

  /** Show / hide the blinking cursor at the current typing position. */
  setTypingCursor(state = {}) {
    if (typeof state.visible === "boolean") this._cursor.visible = state.visible;
    if (typeof state.alpha === "number") this._cursor.alpha = clamp(state.alpha, 0, 1);
    if (this._destroyed) return this;
    this._renderOnce();
    this._wake();
    return this;
  }

  /** Drop the typewriter line and go back to the normal static text lines. */
  clearTyping() {
    return this.setTyping(null);
  }

  /** Change the idle grid brightness (used while a sprite plays). */
  setBaseAlpha(value) {
    this.options.baseAlpha = clamp(Number(value) || 0, 0, 1);
    if (this._destroyed) return this;
    this._buildStatic();
    this._renderStaticCanvas();
    this._renderOnce();
    this._wake();
    return this;
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this.stop();
    if (this._ro) this._ro.disconnect();
    if (this._io) this._io.disconnect();
    window.removeEventListener("resize", this._onResize);
    window.removeEventListener("blur", this._onPointerLeave);
    window.removeEventListener("themechange", this._onThemeEvent);
    window.removeEventListener("chrome:theme", this._onThemeEvent);
    document.removeEventListener("visibilitychange", this._onVisibility);
    if (this._offTheme) this._offTheme();
    if (this._pointerTarget && this._onPointerMove) {
      this._pointerTarget.removeEventListener("pointermove", this._onPointerMove);
      this._pointerTarget.removeEventListener("pointerleave", this._onPointerLeave);
      this._pointerTarget.removeEventListener("pointercancel", this._onPointerLeave);
    }
    if (this._unAudioPlay) this._unAudioPlay();
    if (this._unAudioPause) this._unAudioPause();
    if (document.fonts) document.fonts.removeEventListener?.("loadingdone", this._onFonts);
    this._sprites = [];
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }
}

/* -------------------------------------------------------------------------- */
/* Footer strip                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Words typed by the footer strip and by the hero's click easter egg, in this
 * exact order / case. Shared by both so the hero cycles the same list as the
 * footer (and can recognise the `print(...)` entry for the terminal easter egg).
 */
export const TYPE_WORDS = [
  "Meow",
  "Computing",
  "Vibe Coding",
  "Editing",
  'print("Send cerebra only")',
  "Design",
  "Asleep",
  "DeepSeek",
  "Literature",
  "Luminescence",
];

const FOOTER_HOLD = 1200;
const FOOTER_FADE = 340;
const FOOTER_GAP = 140;

/**
 * Footer strip: fills the canvas width / ~76px height and types the
 * FOOTER_WORDS list as dot-matrix pixels (typewriter reveal + blinking
 * cursor), auto-fitting long lines. Clicking advances immediately; the loop
 * pauses while the strip is off-screen or the tab is hidden. Theme aware
 * through DotMatrix; reduced motion shows each word with a simple fade.
 * @param {HTMLCanvasElement} canvas
 * @returns {{matrix: DotMatrix, next: () => void, destroy: () => void}|null}
 */
export function createFooterStrip(canvas) {
  if (!canvas) return null;
  if (canvas.dataset.dotInit === "1") return null;
  canvas.dataset.dotInit = "1";
  const reduced = prefersReducedMotion();
  const matrix = new DotMatrix(canvas, {
    gap: 4,
    dotSize: 1.7,
    baseAlpha: 0.15,
    textCenterY: 0.5,
    color: "--dot-ink",
    pointerGlow: reduced ? false : { radius: 76, strength: 0.36 },
    audioReactive: false,
    maxFps: 30,
  });

  let wordIndex = -1;
  let wordLength = 0;
  let phase = "idle"; // typing | hold | fading | gap
  let phaseDuration = 1;
  let phaseElapsed = 0;
  let phaseStart = 0;
  let raf = 0;
  let timer = 0;
  let visible = true;
  let destroyed = false;

  const canRun = () => !destroyed && visible && !document.hidden;

  const clearScheduled = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    clearTimeout(timer);
    timer = 0;
  };

  /** Adopt one word, sizing the line to the strip and the available width. */
  const applyWord = (word) => {
    const narrow = matrix.w > 0 && matrix.w < 520;
    matrix.setTyping(word, {
      size: Math.max(12, matrix.h * (narrow ? 0.8 : 0.86)),
      weight: 700,
      letterSpacing: narrow ? -0.005 : -0.01,
      lineHeight: 1.08,
      maxWidth: narrow ? 0.88 : 0.84,
      reveal: 0,
      opacity: 1,
    });
  };

  const step = (now) => {
    raf = 0;
    if (!canRun()) return;
    phaseElapsed = now - phaseStart;
    const progress = clamp(phaseElapsed / phaseDuration, 0, 1);
    if (phase === "typing") {
      matrix.setTypingReveal(progress * wordLength);
      if (progress >= 1) startPhase("hold", reduced ? 2400 : FOOTER_HOLD);
      else raf = requestAnimationFrame(step);
    } else if (phase === "fading") {
      matrix.setTypingOpacity(1 - progress);
      if (progress >= 1) startPhase("gap", FOOTER_GAP);
      else raf = requestAnimationFrame(step);
    }
  };

  const runPhase = () => {
    if (!canRun()) return;
    if (phase === "typing" || phase === "fading") {
      phaseStart = performance.now() - phaseElapsed;
      raf = requestAnimationFrame(step);
      return;
    }
    if (phase === "hold" || phase === "gap") {
      phaseStart = performance.now() - phaseElapsed;
      timer = setTimeout(
        () => {
          timer = 0;
          if (phase === "hold") startPhase("fading", reduced ? 320 : FOOTER_FADE);
          else if (phase === "gap") beginWord(wordIndex + 1);
        },
        Math.max(0, phaseDuration - phaseElapsed)
      );
    }
  };

  const startPhase = (name, duration) => {
    clearScheduled();
    phase = name;
    phaseDuration = Math.max(1, duration);
    phaseElapsed = 0;
    phaseStart = performance.now();
    runPhase();
  };

  const beginWord = (nextIndex) => {
    if (destroyed) return;
    wordIndex = ((nextIndex % TYPE_WORDS.length) + TYPE_WORDS.length) % TYPE_WORDS.length;
    const word = TYPE_WORDS[wordIndex];
    wordLength = word.length;
    applyWord(word);
    if (reduced) {
      matrix.setTypingReveal(wordLength);
      matrix.setTypingCursor({ visible: false });
      startPhase("hold", 2600);
      return;
    }
    matrix.setTypingReveal(0);
    matrix.setTypingCursor({ visible: true, alpha: 1 });
    // Longer words get a little more typing time, capped at ~1.2s.
    startPhase("typing", clamp(700 + wordLength * 20, 700, 1200));
  };

  const advance = () => beginWord(wordIndex + 1);

  const pause = () => {
    if (phase === "idle") return;
    phaseElapsed = Math.min(phaseDuration, Math.max(0, performance.now() - phaseStart));
    clearScheduled();
  };

  const resume = () => {
    if (phase === "idle") beginWord(0);
    else runPhase();
  };

  const onVisibility = () => {
    if (document.hidden) pause();
    else resume();
  };
  document.addEventListener("visibilitychange", onVisibility);
  canvas.addEventListener("click", advance);

  let io = null;
  if ("IntersectionObserver" in window) {
    io = new IntersectionObserver(
      (entries) => {
        const next = entries.some((entry) => entry.isIntersecting);
        if (next === visible) return;
        visible = next;
        if (visible) resume();
        else pause();
      },
      { rootMargin: "120px 0px" }
    );
    io.observe(canvas);
  }

  beginWord(0);

  return {
    matrix,
    next: advance,
    destroy() {
      destroyed = true;
      clearScheduled();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("click", advance);
      if (io) io.disconnect();
      matrix.destroy();
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Title dot                                                                   */
/* -------------------------------------------------------------------------- */

/** Punctuation marks a title dot reveals on click (picked randomly). */
export const TITLE_PUNCTUATION = [".", "。", "?", "!", "..", "()"];

/**
 * Small circular dot screen used beside section titles and for breathing dots.
 * Clicking it types a random punctuation mark as dot-matrix text and holds it
 * for ~5s before returning to the idle (optionally breathing) dot pattern.
 * @param {HTMLCanvasElement} canvas
 * @param {{color?:string, dotSize?:number, gap?:number, breathing?:boolean,
 *          size?:number, duration?:number, label?:string,
 *          punctuation?:string[]}} [options]
 * @returns {{matrix: DotMatrix, el: HTMLElement|null, play: Function,
 *            setColor: Function, destroy: Function}|null}
 */
export function createTitleDot(canvas, options = {}) {
  if (!canvas) return null;
  const host = canvas.closest(".title-dot") || canvas.parentElement;
  const reduced = options.reducedMotion ?? prefersReducedMotion();
  const size = options.size || (host ? host.getBoundingClientRect().width : 0) || 28;
  // v0.3.1: a finer grid (13 dots across instead of 11) so punctuation drawn on
  // the screen keeps readable letterforms instead of collapsing into a blob.
  const gap = options.gap || clamp(size / 13, 1.6, 3);
  const dotSize = options.dotSize || clamp(gap * 0.56, 1, 2);
  const duration = Math.max(1200, options.duration || 5000);
  const punctuation =
    Array.isArray(options.punctuation) && options.punctuation.length
      ? options.punctuation
      : TITLE_PUNCTUATION;

  const matrix = new DotMatrix(canvas, {
    gap,
    dotSize,
    baseAlpha: options.baseAlpha ?? 0.46,
    color: options.color || "--dot-ink",
    pointerGlow: false,
    audioReactive: false,
    maxFps: 20,
    pulse: reduced ? 0 : options.breathing === false ? 0 : options.pulse ?? 0.32,
    pulseSpeed: options.pulseSpeed ?? 0.55,
    textCenterY: 0.5,
    reducedMotion: reduced,
  });

  let playing = false;
  let destroyed = false;
  let raf = 0;
  let timer = 0;
  let lastGlyph = "";
  const gridAlpha = matrix.options.baseAlpha;
  // Bright screens (the status breathing dot runs at 0.92) would swallow the
  // punctuation, so fade the idle grid far down while text is on screen.
  const dimGrid = () =>
    matrix.setBaseAlpha(
      gridAlpha > 0.6 ? Math.min(0.08, gridAlpha * 0.08) : gridAlpha * 0.42
    );
  const restoreGrid = () => matrix.setBaseAlpha(gridAlpha);

  const stopScheduled = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    clearTimeout(timer);
    timer = 0;
  };

  const animate = (ms, apply, done) => {
    const started = performance.now();
    const tick = (now) => {
      raf = 0;
      if (destroyed || !playing) return;
      const progress = clamp((now - started) / ms, 0, 1);
      apply(progress);
      if (progress < 1) raf = requestAnimationFrame(tick);
      else done();
    };
    raf = requestAnimationFrame(tick);
  };

  const finish = () => {
    if (destroyed) return;
    playing = false;
    stopScheduled();
    matrix.clearTyping();
    matrix.setTypingCursor({ visible: false });
    restoreGrid();
  };

  const pick = () => {
    if (punctuation.length === 1) return punctuation[0];
    let glyph = punctuation[(Math.random() * punctuation.length) | 0];
    if (glyph === lastGlyph) {
      glyph = punctuation[(punctuation.indexOf(glyph) + 1) % punctuation.length];
    }
    return glyph;
  };

  const play = (glyphOverride, ms = duration) => {
    if (destroyed || playing || !matrix.w) return;
    if (typeof glyphOverride === "number") {
      ms = glyphOverride;
      glyphOverride = undefined;
    }
    const glyph = typeof glyphOverride === "string" && glyphOverride ? glyphOverride : pick();
    const holdMs = Math.max(500, ms - (reduced ? 0 : 540));
    lastGlyph = glyph;
    playing = true;
    dimGrid();
    /* Ink fit (v0.3.1): the glyph is sized by its own ink box and centred on
       the screen, so "." reads as a bold dot instead of a stray pixel. */
    const isDotOnly = /^[.。]+$/.test(glyph);
    matrix.setTyping(glyph, {
      size: Math.max(12, matrix.h * 0.72),
      weight: 700,
      letterSpacing: 0,
      lineHeight: 1,
      maxWidth: 0.94,
      inkFit: true,
      inkHeight: isDotOnly ? 0.54 : 0.66,
      inkWidth: isDotOnly ? 0.54 : 0.76,
      reveal: reduced ? glyph.length : 0,
      opacity: reduced ? 1 : 0,
    });
    matrix.setTypingCursor({ visible: false });
    if (reduced) {
      timer = setTimeout(() => {
        timer = 0;
        finish();
      }, Math.max(900, ms));
      return;
    }
    // Smooth "type in" (reveal + fade), hold, then fade out and restore.
    animate(
      220,
      (progress) => {
        matrix.setTypingReveal(glyph.length * easeOutCubic(progress));
        matrix.setTypingOpacity(progress);
      },
      () => {
        timer = setTimeout(() => {
          timer = 0;
          animate(320, (progress) => matrix.setTypingOpacity(1 - progress), finish);
        }, holdMs);
      }
    );
  };

  const onClick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    play();
  };
  const onKey = (event) => {
    if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
      event.preventDefault();
      event.stopPropagation();
      play();
    }
  };

  if (host) {
    host.dataset.dotInit = "1";
    if (!host.hasAttribute("role")) host.setAttribute("role", "button");
    if (!host.hasAttribute("tabindex")) host.tabIndex = 0;
    if (!host.hasAttribute("aria-label")) {
      host.setAttribute("aria-label", options.label || "点阵标点彩蛋");
    }
    host.addEventListener("click", onClick);
    host.addEventListener("keydown", onKey);
  }

  return {
    matrix,
    el: host,
    play,
    setColor(color) {
      matrix.setColor(color);
    },
    destroy() {
      destroyed = true;
      playing = false;
      stopScheduled();
      if (host) {
        host.removeEventListener("click", onClick);
        host.removeEventListener("keydown", onKey);
        host.dataset.dotInit = "";
      }
      matrix.destroy();
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Boot helper                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Initialise every `.title-dot` (with or without data-title-dot) inside scope.
 * Idempotent - hosts already initialised are skipped.
 *
 * Also initialises footer dot strips that nobody claimed yet. components.js
 * imports this module for `createFooterStrip`, but it calls that import before
 * inserting the footer markup, so this hook is the reliable place: boot calls
 * initTitleDots() after the chrome and page modules are mounted.
 */
export function initTitleDots(scope = document) {
  const root = scope || document;
  if (!root.querySelectorAll) return;
  const hosts = root.querySelectorAll(".title-dot");
  hosts.forEach((host) => {
    if (host.dataset.dotInit === "1") return;
    const canvas = host.querySelector("canvas");
    if (!canvas) return;
    const options = {};
    if (host.dataset.dotColor) options.color = host.dataset.dotColor;
    if (host.dataset.dotGap) options.gap = Number.parseFloat(host.dataset.dotGap) || undefined;
    if (host.dataset.dotSize) options.dotSize = Number.parseFloat(host.dataset.dotSize) || undefined;
    if (host.dataset.dotBreathing === "0") options.breathing = false;
    host.dataset.dotInit = "1";
    try {
      createTitleDot(canvas, options);
    } catch (err) {
      console.warn("[dotmatrix] title dot failed", err);
    }
  });

  root.querySelectorAll(".footer-dots canvas").forEach((canvas) => {
    if (canvas.dataset.dotInit === "1") return;
    try {
      createFooterStrip(canvas);
    } catch (err) {
      console.warn("[dotmatrix] footer strip failed", err);
    }
  });
}

export { ARTS, CAT_HEAD };

export default DotMatrix;
