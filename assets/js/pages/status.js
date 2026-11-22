/* Status page — owner: pages teammate.
   A calm, always-online sign: 2 s loading bar → avatar + breathing dot-matrix
   light + dot-matrix "Alive". The breathing light is a live dot-matrix screen
   (clicking it reveals a random punctuation mark); the avatar boops on click.
   The whole sign sits inside one viewport, so the footer never shows at the top. */

import { clamp, on, prefersReducedMotion } from "../core/dom.js";
import { theme } from "../core/theme.js";
import { toast } from "../core/ui.js";
import { icon } from "../core/icons.js";

const LOAD_MS = 2000;

let timer = 0;
let loadToken = 0;
let dotController = null;
let aliveMatrix = null;

/* -------------------------------------------------------------------------- */
/* Markup                                                                      */
/* -------------------------------------------------------------------------- */

function view() {
  return `
    <div class="status-stage is-loading" data-stage aria-busy="true">
      <div class="status-loader" data-loader role="status" aria-live="polite">
        <span class="status-loader__track" aria-hidden="true">
          <span class="status-loader__fill"></span>
        </span>
        <span class="status-loader__label mono">加载中</span>
      </div>

      <section class="status-content" data-content aria-label="站主状态">
        <button class="status-avatar" type="button" data-avatar aria-label="点一下头像">
          <span class="status-avatar__ring">
            <img
              src="assets/img/avatar.jpg"
              alt="MacroYing 的头像"
              width="140"
              height="140"
              decoding="async"
            />
          </span>
          <span class="status-avatar__badge" aria-hidden="true"></span>
        </button>

        <div class="status-alive">
          <span
            class="title-dot status-alive__dot"
            data-title-dot
            data-dot-color="--green"
          ><canvas></canvas></span>
          <span class="status-alive__word" data-alive-word>
            <canvas aria-hidden="true"></canvas>
            <span class="sr-only">Alive</span>
          </span>
        </div>

        <p class="status-desc">貌似 MacroYing 活得好好的……</p>

        <div class="status-foot">
          <button class="btn btn--soft btn--sm status-refresh" type="button" data-refresh>
            ${icon("refresh", { size: 16 })}
            <span>刷新</span>
          </button>
        </div>
      </section>
    </div>
  `;
}

/* -------------------------------------------------------------------------- */
/* Loading sequence                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Fade the loader in, keep it on screen for LOAD_MS, then cross-fade to the
 * status content. Resolves `true` when this run finishes, `false` if a newer
 * run superseded it.
 */
function beginLoad(stage) {
  if (!stage) return Promise.resolve(false);

  const current = ++loadToken;
  stage.classList.remove("is-ready");
  stage.classList.add("is-loading");
  stage.setAttribute("aria-busy", "true");
  clearTimeout(timer);

  return new Promise((resolve) => {
    timer = setTimeout(() => {
      if (current !== loadToken) {
        resolve(false);
        return;
      }
      stage.classList.remove("is-loading");
      stage.classList.add("is-ready");
      stage.removeAttribute("aria-busy");
      resolve(true);
    }, LOAD_MS);
  });
}

function bindRefresh(stage, button) {
  if (!stage || !button) return;

  on(button, "click", async () => {
    if (stage.classList.contains("is-loading")) return;

    const hadFocus = document.activeElement === button;
    const finished = await beginLoad(stage);
    if (!finished) return;

    if (hadFocus) {
      // the content is visible again right after the sequence ends; wait for the
      // visibility transition before restoring focus
      setTimeout(() => button.focus({ preventScroll: true }), 120);
    }
    toast.show("已刷新，一切正常。", { type: "success", duration: 2400 });
  });
}

/* -------------------------------------------------------------------------- */
/* Avatar — springy squash & stretch + ripple                                  */
/* -------------------------------------------------------------------------- */

const BOOP_FRAMES = [
  { transform: "scale(1)", offset: 0 },
  { transform: "scale(0.9, 1.06) rotate(-2.5deg)", offset: 0.14 },
  { transform: "scale(1.09, 0.93) rotate(2deg)", offset: 0.33 },
  { transform: "scale(0.97, 1.02) rotate(-0.8deg)", offset: 0.52 },
  { transform: "scale(1.02, 0.99) rotate(0.4deg)", offset: 0.7 },
  { transform: "scale(1) rotate(0deg)", offset: 1 },
];

const RIPPLE_FRAMES = [
  { transform: "scale(1)", opacity: 0.5 },
  { transform: "scale(1.45)", opacity: 0 },
];

function boop(button) {
  if (!button) return;

  const ripple = document.createElement("span");
  ripple.className = "status-ripple";
  ripple.setAttribute("aria-hidden", "true");
  button.appendChild(ripple);

  const calm = prefersReducedMotion();
  if (!calm && typeof button.animate === "function") {
    button.animate(BOOP_FRAMES, {
      duration: 780,
      easing: "cubic-bezier(0.22, 0.61, 0.36, 1)",
    });
    ripple.animate(RIPPLE_FRAMES, {
      duration: 720,
      easing: "cubic-bezier(0.16, 1, 0.3, 1)",
    });
  }

  setTimeout(() => ripple.remove(), 850);
}

function bindAvatar(button) {
  if (!button) return;
  on(button, "click", () => boop(button));
}

/* -------------------------------------------------------------------------- */
/* Breathing light — dot-matrix screen                                         */
/* -------------------------------------------------------------------------- */

const DOT_COLOR = "var(--green)";

async function initDotMatrix(mount) {
  if (!mount) return;

  const host = mount.querySelector("[data-title-dot]");
  const canvas = host ? host.querySelector("canvas") : null;
  if (!host || !canvas) return;

  try {
    const mod = await import("../core/dotmatrix.js");
    if (typeof mod.createTitleDot !== "function") {
      throw new Error("createTitleDot is not available");
    }
    dotController = mod.createTitleDot(canvas, {
      color: DOT_COLOR,
      breathing: true,
      baseAlpha: 0.92,
      dotSize: 1.55,
      gap: 2.35,
      pulse: 0.42,
    });
    // Boot's generic initTitleDots() runs after this module; mark the host so it
    // is not initialised twice.
    host.dataset.dotInit = "1";
    host.classList.remove("is-fallback");
  } catch (err) {
    // The engine is still being written — keep a CSS-only breathing dot so the
    // page never looks broken. Drop the marker so boot does not force-init it.
    dotController = null;
    host.classList.add("is-fallback");
    host.removeAttribute("data-title-dot");
    return;
  }

  theme.onChange(() => {
    if (!dotController) return;
    if (typeof dotController.setColor === "function") {
      dotController.setColor(DOT_COLOR);
    }
  });
}

/* -------------------------------------------------------------------------- */
/* "Alive" — dot-matrix text word                                              */
/* -------------------------------------------------------------------------- */

/**
 * Render "Alive" as dot-matrix pixels (no idle grid, just the letter dots) and
 * breathe it gently in sync with the green light. Falls back to a styled text
 * word when the dot engine is unavailable.
 */
async function initAliveWord(mount) {
  if (!mount) return;

  const host = mount.querySelector("[data-alive-word]");
  const canvas = host ? host.querySelector("canvas") : null;
  if (!host || !canvas) return;

  try {
    const mod = await import("../core/dotmatrix.js");
    if (typeof mod.DotMatrix !== "function") {
      throw new Error("DotMatrix is not available");
    }
    const reduced = prefersReducedMotion();
    /* Dot pitch from the box height (v0.3.1): a 36px-tall box on a phone with a
       3.2px pitch only leaves ~11 rows, so "Alive" collapsed into a dense band.
       ~16 rows keep the letterforms readable on both phone and desktop. */
    const box = canvas.getBoundingClientRect();
    const gap = clamp((box.height || 48) / 16, 2, 3.6);
    aliveMatrix = new mod.DotMatrix(canvas, {
      gap,
      dotSize: clamp(gap * 0.58, 1.1, 2.05),
      baseAlpha: 0,
      color: "--dot-ink",
      textCenterY: 0.5,
      textMaxWidth: 0.96,
      pointerGlow: false,
      audioReactive: false,
      maxFps: 24,
      // Same slow breath as the green light, so the word belongs to the sign.
      pulse: reduced ? 0 : 0.1,
      pulseSpeed: 0.55,
      reducedMotion: reduced,
      text: [
        {
          text: "Alive",
          size: 46,
          weight: 700,
          opacity: 0.96,
          letterSpacing: 0.01,
          lineHeight: 1,
          maxWidth: 0.96,
        },
      ],
    });
    host.classList.remove("is-fallback");
  } catch (err) {
    aliveMatrix = null;
    host.classList.add("is-fallback");
  }
}

/* -------------------------------------------------------------------------- */
/* Entry                                                                       */
/* -------------------------------------------------------------------------- */

export async function init() {
  const mount = document.getElementById("status-mount");
  if (!mount) return;

  mount.innerHTML = view();

  const stage = mount.querySelector("[data-stage]");
  const avatar = mount.querySelector("[data-avatar]");
  const refresh = mount.querySelector("[data-refresh]");

  bindAvatar(avatar);
  bindRefresh(stage, refresh);

  // Start the 2 s loading sequence immediately…
  beginLoad(stage);

  // …and initialise the dot screens while it runs. This happens before boot's
  // generic title-dot pass so the green colour wins.
  await initDotMatrix(mount);
  await initAliveWord(mount);
}
