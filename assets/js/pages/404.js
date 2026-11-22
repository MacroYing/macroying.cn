/* 404 — reusable standalone page. The 404 itself is drawn on the same dot
   matrix engine as the footer, in Montserrat. */

import { DotMatrix } from "../core/dotmatrix.js";
import { prefersReducedMotion } from "../core/dom.js";

let instance = null;

function stageOptions(width, reduced) {
  const mobile = width < 640;
  return {
    gap: mobile ? 3.6 : 6,
    dotSize: mobile ? 1.2 : 1.9,
    baseAlpha: 0.15,
    textCenterY: 0.44,
    color: "--dot-ink",
    pointerGlow: false,
    audioReactive: false,
    maxFps: reduced ? 10 : 30,
    reducedMotion: reduced,
    text: [
      {
        text: "404",
        size: mobile ? 190 : 260,
        weight: 700,
        letterSpacing: 0.04,
        maxWidth: mobile ? 0.62 : 0.46,
        lineHeight: 1.02,
      },
      {
        text: "Lost in space",
        scale: mobile ? 0.15 : 0.17,
        scaleOf: 0,
        weight: 500,
        opacity: 0.55,
        letterSpacing: 0.14,
        lineHeight: 1.7,
        maxWidth: 0.72,
      },
    ],
  };
}

export function init() {
  const mount = document.querySelector("#notfound-mount");
  if (!mount) return;
  const reduced = prefersReducedMotion();
  mount.innerHTML = `
    <div class="notfound__stage" data-notfound-stage>
      <canvas class="notfound__canvas" aria-hidden="true"></canvas>
      <p class="sr-only" id="notfound-title">404，页面不存在</p>
      <div class="notfound__copy">
        <p class="notfound__hint">这一页大概被送去了外太空。</p>
        <div class="notfound__actions">
          <a class="btn" href="index.html">返回首页</a>
          <button class="btn btn--soft" type="button" data-notfound-back>返回上一页</button>
        </div>
      </div>
    </div>
  `;
  const canvas = mount.querySelector(".notfound__canvas");
  const stage = mount.querySelector("[data-notfound-stage]");
  const matrix = new DotMatrix(canvas, {
    ...stageOptions(window.innerWidth, reduced),
    pointerTarget: stage,
  });
  instance = { matrix };

  const back = mount.querySelector("[data-notfound-back]");
  if (back) {
    back.addEventListener("click", () => {
      if (window.history.length > 1) window.history.back();
      else window.location.href = "index.html";
    });
  }

  const onResize = () => {
    if (!instance) return;
    const next = stageOptions(window.innerWidth, prefersReducedMotion());
    Object.assign(instance.matrix.options, {
      gap: next.gap,
      dotSize: next.dotSize,
      text: next.text,
      textCenterY: next.textCenterY,
    });
    instance.matrix.refresh();
  };
  window.addEventListener("resize", onResize);
  window.addEventListener("pagehide", () => {
    window.removeEventListener("resize", onResize);
    if (instance) instance.matrix.destroy();
    instance = null;
  });
}

export default { init };
