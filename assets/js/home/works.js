/* Works section — two work widgets and an iOS-style expanding project window.
   Owner: works teammate. Renders inside #works-mount only; the window layer is
   appended to <body> so it never gets trapped in a transformed ancestor. */

import { prefersReducedMotion } from "../core/dom.js";
import { icon } from "../core/icons.js";
import { toast } from "../core/ui.js";

const MOUNT_ID = "works-mount";
const SOON_TEXT = "敬请期待";
const OPEN_QUERY = "openWorks";

const WORK = {
  id: "edos",
  name: "edoOS 27",
  tagline: "绕环轨，遇见极简美学。",
  nature: "PPT交互设计",
  cover: "assets/img/works/edos-cover.jpg",
  coverAlt: "edoOS 27.0 Orbits 封面，黑白色环轨图形",
  windowImage: "assets/img/works/edos-window.jpg",
  windowAlt: "edoOS 27.0 Orbits 系统界面截图",
  windowTitle: "edoOS 27.0 - Orbits",
  paragraphs: [
    "绕环轨，遇见极简美学。",
    "基于PowerPoint打造的新一代交互系统，体验趋完整，性能更流畅。",
  ],
  links: [
    { label: "GitSource", href: "https://git.rivulet.org.cn/MacroYing/edoOS" },
    { label: "OK Store", href: "https://okteam.cn/store/work/37" },
    { label: "WARFR", href: "https://warfr.works/works/3" },
  ],
  soonLink: { label: "Bilibili" },
};

/* -------------------------------------------------------------------------- */
/* Markup                                                                      */
/* -------------------------------------------------------------------------- */

function cardMarkup() {
  return `
    <button class="work-card" type="button" data-work="${WORK.id}"
      aria-haspopup="dialog" aria-label="打开 ${WORK.name} 项目窗口">
      <span class="work-card__frame">
        <img class="work-card__img" src="${WORK.cover}" alt="${WORK.coverAlt}"
          width="1200" height="697" loading="eager" decoding="async" />
        <span class="work-card__cue" aria-hidden="true">${icon("arrow_outward", { size: 17 })}</span>
      </span>
      <span class="work-card__body">
        <span class="work-card__name">${WORK.name}</span>
        <span class="work-card__text">${WORK.tagline}</span>
        <span class="work-card__meta">
          <span class="work-card__nature">${WORK.nature}</span>
        </span>
      </span>
    </button>
  `;
}

function soonCardMarkup() {
  return `
    <button class="work-card work-card--soon" type="button" data-work-soon
      aria-label="敬请期待：新的作品正在路上">
      <span class="work-card__frame work-card__frame--soon">
        <span class="soon-art" aria-hidden="true">
          <span class="soon-art__dots"><i></i><i></i><i></i></span>
          <span class="soon-art__label">Coming soon</span>
        </span>
      </span>
      <span class="work-card__body">
        <span class="work-card__name">${SOON_TEXT}</span>
        <span class="work-card__text">新的作品正在路上。</span>
        <span class="work-card__meta">
          <span class="work-card__nature">即将上线</span>
        </span>
      </span>
    </button>
  `;
}

function sectionMarkup() {
  return `
    <header class="section-head works-head">
      <div class="section-head__text">
        <span class="section-eyebrow">PORTFOLIO</span>
        <h2 class="section-title">作品集<span class="title-dot" data-title-dot><canvas width="44" height="30"></canvas></span></h2>
      </div>
    </header>
    <div class="works-grid">
      ${cardMarkup()}
      ${soonCardMarkup()}
    </div>
  `;
}

function actionMarkup() {
  const links = WORK.links
    .map(
      (link) => `
      <a class="btn btn--soft work-window__btn" href="${link.href}">
        <span>${link.label}</span>
        <span class="work-window__jump" aria-hidden="true">${icon("arrow_outward", { size: 16 })}</span>
      </a>`
    )
    .join("");

  return `
    ${links}
    <button class="btn btn--soft work-window__btn work-window__btn--soon" type="button"
      data-work-soon-btn aria-label="${WORK.soonLink.label}，${SOON_TEXT}">
      <span>${WORK.soonLink.label}</span>
      <span class="work-window__soon">${SOON_TEXT}</span>
    </button>
  `;
}

function windowMarkup() {
  return `
    <div class="work-modal__backdrop" data-work-backdrop></div>
    <div class="work-window" role="dialog" aria-modal="true"
      aria-labelledby="work-window-title" aria-describedby="work-window-desc" tabindex="-1">
      <button class="work-window__close" type="button" data-work-close aria-label="关闭项目窗口">
        ${icon("close", { size: 18 })}
      </button>
      <div class="work-window__media">
        <img class="work-window__img" src="${WORK.windowImage}" alt="${WORK.windowAlt}"
          width="830" height="1400" decoding="async" />
      </div>
      <div class="work-window__content">
        <div class="work-window__head">
          <h3 class="work-window__title" id="work-window-title">${WORK.windowTitle}</h3>
          <div class="work-window__desc" id="work-window-desc">
            ${WORK.paragraphs.map((line) => `<p>${line}</p>`).join("")}
          </div>
        </div>
        <div class="work-window__actions">${actionMarkup()}</div>
      </div>
    </div>
  `;
}

/* -------------------------------------------------------------------------- */
/* Modal state                                                                 */
/* -------------------------------------------------------------------------- */

let activeLayer = null;
let activeCard = null;
let previousFocus = null;
let cleanedUp = false;

function prefersReduced() {
  try {
    return prefersReducedMotion();
  } catch (err) {
    return false;
  }
}

function lockScroll() {
  const gutter = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
  document.body.style.setProperty("--works-scrollbar", `${gutter}px`);
  document.body.classList.add("works-modal-open");
}

function unlockScroll() {
  document.body.classList.remove("works-modal-open");
  document.body.style.removeProperty("--works-scrollbar");
}

function focusables(layer) {
  return Array.from(
    layer.querySelectorAll(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null || el === document.activeElement);
}

function onKeyDown(event) {
  if (!activeLayer) return;
  if (event.key === "Escape") {
    event.preventDefault();
    closeWindow();
    return;
  }
  if (event.key !== "Tab") return;
  const items = focusables(activeLayer);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  const focused = document.activeElement;
  if (event.shiftKey && (focused === first || !activeLayer.contains(focused))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (focused === last || !activeLayer.contains(focused))) {
    event.preventDefault();
    first.focus();
  }
}

/* -------------------------------------------------------------------------- */
/* Open / close                                                                */
/* -------------------------------------------------------------------------- */

function openWindow(card) {
  if (activeLayer) return;

  const layer = document.createElement("div");
  layer.className = "work-modal-layer";
  layer.dataset.workModal = "";
  layer.innerHTML = windowMarkup();
  document.body.appendChild(layer);

  activeLayer = layer;
  activeCard = card;
  cleanedUp = false;
  previousFocus = document.activeElement;
  lockScroll();
  document.addEventListener("keydown", onKeyDown);

  const backdrop = layer.querySelector("[data-work-backdrop]");
  const win = layer.querySelector(".work-window");
  const content = layer.querySelector(".work-window__content");
  const closeBtn = layer.querySelector("[data-work-close]");
  const reduced = prefersReduced();

  layer.addEventListener("click", (event) => {
    if (event.target.closest("[data-work-close]")) {
      closeWindow();
      return;
    }
    if (event.target.closest("[data-work-soon-btn]")) {
      toast.show(SOON_TEXT, { type: "info", icon: "bilibili" });
      return;
    }
    if (event.target === backdrop) closeWindow();
  });

  /* Phone-home-screen expand: FLIP the window from the card's rectangle to its
     resting rectangle, while the backdrop and content fade in. */
  if (!reduced && card && card.isConnected) {
    const cardRect = card.getBoundingClientRect();
    const winRect = win.getBoundingClientRect();
    const dx = cardRect.left + cardRect.width / 2 - (winRect.left + winRect.width / 2);
    const dy = cardRect.top + cardRect.height / 2 - (winRect.top + winRect.height / 2);
    const sx = cardRect.width / winRect.width;
    const sy = cardRect.height / winRect.height;

    win.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
        { transform: "translate(0px, 0px) scale(1, 1)" },
      ],
      {
        duration: 620,
        easing: "cubic-bezier(0.34, 1.4, 0.52, 1)",
        fill: "backwards",
      }
    );
    backdrop.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 420,
      easing: "cubic-bezier(0.16, 1, 0.3, 1)",
      fill: "backwards",
    });
    content.animate(
      [
        { opacity: 0, transform: "translateY(14px)" },
        { opacity: 1, transform: "translateY(0px)" },
      ],
      {
        duration: 460,
        delay: 150,
        easing: "cubic-bezier(0.16, 1, 0.3, 1)",
        fill: "backwards",
      }
    );
  } else {
    win.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 200,
      easing: "linear",
      fill: "backwards",
    });
  }

  // Move focus into the window without letting the browser scroll the page.
  closeBtn?.focus({ preventScroll: true });
}

/** Snapshot the *rendered* value of an element mid-animation. */
function renderedState(el) {
  const style = getComputedStyle(el);
  return {
    transform: style.transform === "none" ? "none" : style.transform,
    opacity: Number.parseFloat(style.opacity) || 0,
  };
}

function closeWindow() {
  if (!activeLayer || cleanedUp) return;
  cleanedUp = true;
  document.removeEventListener("keydown", onKeyDown);

  const layer = activeLayer;
  const backdrop = layer.querySelector("[data-work-backdrop]");
  const win = layer.querySelector(".work-window");
  const content = layer.querySelector(".work-window__content");
  const card = activeCard;
  const reduced = prefersReduced();
  const animations = [];

  // Closing right after opening is possible: start the reverse animation from
  // wherever the open animation currently is instead of snapping to rest.
  const fromWin = renderedState(win);
  const fromContent = renderedState(content);
  const fromBackdrop = renderedState(backdrop);
  [win, content, backdrop].forEach((el) => {
    el.getAnimations().forEach((animation) => animation.cancel());
  });

  if (!reduced && card && card.isConnected) {
    const cardRect = card.getBoundingClientRect();
    const winRect = win.getBoundingClientRect();
    const dx = cardRect.left + cardRect.width / 2 - (winRect.left + winRect.width / 2);
    const dy = cardRect.top + cardRect.height / 2 - (winRect.top + winRect.height / 2);
    const sx = cardRect.width / winRect.width;
    const sy = cardRect.height / winRect.height;

    animations.push(
      win.animate(
        [
          { transform: fromWin.transform },
          { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
        ],
        {
          duration: 400,
          easing: "cubic-bezier(0.4, 0, 0.82, 0.42)",
          fill: "forwards",
        }
      )
    );
    animations.push(
      win.animate(
        [
          { opacity: fromWin.opacity, offset: 0 },
          { opacity: 1, offset: 0.55 },
          { opacity: 0, offset: 1 },
        ],
        { duration: 400, easing: "ease-in", fill: "forwards" }
      )
    );
  } else {
    animations.push(
      win.animate([{ opacity: fromWin.opacity }, { opacity: 0 }], {
        duration: 180,
        easing: "ease-in",
        fill: "forwards",
      })
    );
  }

  animations.push(
    backdrop.animate([{ opacity: fromBackdrop.opacity }, { opacity: 0 }], {
      duration: 320,
      easing: "ease-in",
      fill: "forwards",
    })
  );
  animations.push(
    content.animate([{ opacity: fromContent.opacity }, { opacity: 0 }], {
      duration: 180,
      easing: "ease-in",
      fill: "forwards",
    })
  );

  const finish = () => cleanup();
  Promise.all(animations.map((animation) => animation.finished.catch(() => null))).then(
    finish
  );
  // Safety net: a backgrounded tab can pause WAAPI animations indefinitely.
  setTimeout(finish, 700);
}

function cleanup() {
  const layer = activeLayer;
  activeLayer = null;
  if (layer) layer.remove();
  unlockScroll();
  const focusTarget = activeCard || previousFocus;
  activeCard = null;
  previousFocus = null;
  if (focusTarget && focusTarget.isConnected) {
    focusTarget.focus({ preventScroll: true });
  }
}

/* -------------------------------------------------------------------------- */
/* Init                                                                        */
/* -------------------------------------------------------------------------- */

let mountListenerBound = false;

function onMountClick(event) {
  if (event.target.closest("[data-work-soon]")) {
    toast.show(SOON_TEXT, { type: "info", icon: "auto_awesome" });
    return;
  }
  const card = event.target.closest("[data-work]");
  if (card) openWindow(card);
}

export async function init() {
  const mount = document.getElementById(MOUNT_ID);
  if (!mount) return;
  if (mount.dataset.worksMounted === "1") return;
  mount.dataset.worksMounted = "1";
  mount.innerHTML = sectionMarkup();

  if (!mountListenerBound) {
    mount.addEventListener("click", onMountClick);
    mountListenerBound = true;
  }

  // QA hook: ?openWorks=1 opens the project window on load for screenshots.
  const params = new URLSearchParams(window.location.search);
  if (params.get(OPEN_QUERY) === "1") {
    window.setTimeout(() => {
      const card = mount.querySelector(`[data-work="${WORK.id}"]`);
      if (card) openWindow(card);
    }, 260);
  }
}
