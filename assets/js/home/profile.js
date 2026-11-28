/* ==========================================================================
   Home — profile section (个人资料)
   Chronological photo carousel (one readable card, a subtle deck behind it,
   prev/next + swipe + arrow keys), tag rows that open a short explanation, and
   a short self-introduction. Everything renders inside #profile-mount.

   Photo data comes from data/photos.json and is shown oldest → newest. If the
   request fails, a built-in fallback keeps the section working.
   ========================================================================== */

import { clamp, debounce, escapeHTML, on, prefersReducedMotion } from "../core/dom.js";
import { icon } from "../core/icons.js";

const MOUNT_SELECTOR = "#profile-mount";
const DATA_URL = "data/photos.json";

/* Kept in sync with data/photos.json; only used when the fetch fails. */
const FALLBACK_PHOTOS = [
  { location: "assets/img/photos/1.jpg", description: "九年义务教育已正式结束。", date: "2025-07-04" },
  { location: "assets/img/photos/2.jpg", description: "OnePlus Ace 6T：人生中第一台手机！", date: "2026-01-24" },
  { location: "assets/img/photos/3.jpg", description: "学考了，拿下4门先。", date: "2026-07-05" },
  { location: "assets/img/photos/4.jpg", description: "来看崭新之日了。", date: "2026-08-01" },
  { location: "assets/img/photos/5.jpg", description: "3000跑过了，试试1500。", date: "2026-10-22" },
];

const TAG_ROWS = [
  ["男生", "高中生", "水瓶座", "理科生", "INFJ-A", "英语专长"],
  ["数码科技", "界面设计", "文学创作", "AI", "Vibe Coding", "Harness", "Minecraft", "原神", "绝区零"],
];

/* One short, human sentence per tag; opened in a small glass dialog. */
const TAG_DETAILS = {
  男生: "性别栏里的那一项。写在这里只是先说明一下，没有别的意思。",
  高中生: "现在的主业还是读书，语数英和物化技轮番上阵，偶尔抽空做点别的。",
  水瓶座: "一月的水瓶座。做事有自己的节奏，偶尔也会想一出是一出。",
  理科生: "选的是理科方向。习惯把问题拆开看清，再决定要不要动手。",
  "INFJ-A": "INFJ-A，理想主义但还算坚定。想得比较多，也愿意慢慢把事做成。",
  英语专长: "英语算拿得出手的一科。看视频、查资料、读文档的时候最有用。",
  数码科技: "对新手机、新电脑和稀奇外设没什么抵抗力，喜欢研究参数和细节。",
  界面设计: "偏爱干净、有秩序的界面，会为字号、间距和动效这些小事反复调整。",
  文学创作: "偶尔写点东西，记下想法和小故事。写得不算多，但会一直写下去。",
  AI: "对 AI 一直保持好奇，用它来辅助学习、写代码，也观察它怎么改变做事方式。",
  "Vibe Coding": "想到什么就先做出来，边写边改。比起完美，更在意先把东西跑起来。",
  Harness: "折腾 DeepSeek Harness，用来把脑子里的想法更快变成能用的东西。",
  Minecraft: "偶尔回到方块世界，搭房子、挖矿，享受没有 KPI 的那种快乐。",
  原神: "提瓦特的常驻旅行者，喜欢探索和剧情。抽卡运气就一般般了。",
  绝区零: "新艾利都的绳匠，喜欢高速战斗和城市里的烟火气。手气同样一般。",
};

/* Two intro blocks, toggled by the 720px media query in profile.css. The wide
   block keeps the desktop four lines; the narrow block keeps the exact line
   breaks requested for phones. <strong> parts stay bold on both. */
const INTRO_LINES_WIDE = [
  "<strong>高中生</strong>一个，正漂浮在语数英/物化技的苦海上。",
  "平日里会<strong>刷刷B站、玩玩AI、做做白日梦</strong>，游戏一个月上线一次。",
  "梦想大概是从事<strong>计算机</strong>有关的行业，或者开家公司...？",
  "总之，<strong>做自己想做的事</strong>，顺便投身社会发展。来路还很长。",
];

const INTRO_LINES_NARROW = [
  "<strong>高中生</strong>一个，",
  "正漂浮在语数英/物化技的苦海上。",
  "平日里会<strong>刷刷B站、<br>玩玩AI、做做白日梦</strong>，",
  "游戏一个月上线一次。",
  "梦想大概是从事<strong>计算机</strong>有关的行业，",
  "或者开家公司...？",
  "总之，<strong>做自己想做的事</strong>，",
  "顺便投身社会发展。",
  "来路还很长。",
].join("<br>");

/* ------------------------------------------------------------------ data */

/** "2025-07-04" → "2025年7月4日" ("" when the value is not a date). */
function formatCnDate(iso) {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(iso || "").trim());
  if (!match) return "";
  return `${Number(match[1])}年${Number(match[2])}月${Number(match[3])}日`;
}

function normalizePhotos(payload) {
  const list = payload && Array.isArray(payload.photos) ? payload.photos : [];
  const photos = [];

  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const date = String(item.date || "").trim();
    const dateLabel = formatCnDate(date);
    const src = typeof item.location === "string" ? item.location.trim() : "";
    const description = typeof item.description === "string" ? item.description.trim() : "";
    if (!src || !dateLabel) continue;
    photos.push({
      src,
      date,
      dateLabel,
      description,
      alt: `${description}，拍摄于${dateLabel}`,
    });
  }

  /* ISO dates sort correctly as plain strings. */
  return photos.sort((a, b) => a.date.localeCompare(b.date));
}

async function loadPhotos() {
  try {
    const response = await fetch(DATA_URL, { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const photos = normalizePhotos(await response.json());
    if (!photos.length) throw new Error("photos.json contains no usable entries");
    return photos;
  } catch (error) {
    console.warn("[profile] photo data unavailable, using fallback:", error);
    return normalizePhotos({ photos: FALLBACK_PHOTOS });
  }
}

/* --------------------------------------------------------------- markup */

function tagButton(label) {
  const safe = escapeHTML(label);
  return `<li><button class="profile-tag" type="button" data-tag="${safe}" aria-haspopup="dialog">${safe}</button></li>`;
}

function photoCard(photo, index) {
  return `
    <figure class="photo-card${index === 0 ? " is-active" : ""}" data-photo-index="${index}"
      aria-hidden="${index === 0 ? "false" : "true"}">
      <img class="photo-card__img" src="${escapeHTML(photo.src)}"
        alt="${escapeHTML(photo.alt)}" width="480" height="600"
        loading="eager" decoding="async" draggable="false" />
    </figure>`;
}

function template(photos) {
  return `
  <header class="section-head profile-head">
    <div class="section-head__text">
      <span class="section-eyebrow">Profile</span>
      <h2 class="section-title">个人资料<span class="title-dot" data-title-dot><canvas></canvas></span></h2>
    </div>
  </header>

  <div class="profile-showcase" data-profile>
    <div class="photo-carousel" data-photo-carousel role="group" aria-roledescription="carousel"
      aria-label="照片">
      <div class="photo-stage" data-photo-stage tabindex="0"
        aria-label="照片轮播，当前第 1 张，共 ${photos.length} 张">
        <div class="photo-sizer" aria-hidden="true"></div>
        ${photos.map(photoCard).join("")}
        <button class="photo-nav photo-nav--prev" type="button" data-photo-prev aria-label="上一张照片">
          ${icon("chevron_left", { size: 22 })}
        </button>
        <button class="photo-nav photo-nav--next" type="button" data-photo-next aria-label="下一张照片">
          ${icon("chevron_right", { size: 22 })}
        </button>
      </div>

      <p class="photo-caption" data-photo-caption aria-live="polite" aria-atomic="true">
        <strong class="photo-caption__desc" data-caption-desc></strong>
        <span class="photo-caption__sep" aria-hidden="true">•</span>
        <span class="photo-caption__time" data-caption-time></span>
      </p>
    </div>

    <div class="profile-tags" aria-label="个人标签">
      ${TAG_ROWS.map((row) => `<ul class="profile-tag-row">${row.map(tagButton).join("")}</ul>`).join("")}
    </div>

    <div class="profile-intro">
      <p class="profile-intro__display logo-font">Send cerebra only.</p>
      <div class="profile-intro__lines profile-intro__lines--wide">
        ${INTRO_LINES_WIDE.map((line) => `<p class="profile-intro__line">${line}</p>`).join("")}
      </div>
      <div class="profile-intro__lines profile-intro__lines--narrow">
        <p class="profile-intro__line">${INTRO_LINES_NARROW}</p>
      </div>
    </div>
  </div>

  <div class="profile-modal" data-tag-modal hidden>
    <div class="profile-modal__backdrop" data-tag-close></div>
    <div class="profile-modal__panel" role="dialog" aria-modal="true"
      aria-labelledby="profile-tag-title" tabindex="-1">
      <header class="profile-modal__head">
        <div class="profile-modal__heading">
          <p class="profile-modal__eyebrow">Tag</p>
          <h3 class="profile-modal__title" id="profile-tag-title" data-tag-title></h3>
        </div>
        <button class="profile-modal__close" type="button" data-tag-close aria-label="关闭标签说明">
          ${icon("close", { size: 18 })}
        </button>
      </header>
      <p class="profile-modal__body" data-tag-body></p>
      <p class="profile-modal__foot">个人标签 · 随手记下的一点说明</p>
    </div>
  </div>`;
}

/* ------------------------------------------------------------------- init */

export async function init() {
  const mount = document.querySelector(MOUNT_SELECTOR);
  if (!mount) return;
  /* Safe to call twice: never duplicate the section. */
  if (mount.querySelector("[data-profile]")) return;

  const photos = await loadPhotos();
  mount.innerHTML = template(photos);

  const root = mount.querySelector("[data-profile]");
  const carousel = root.querySelector("[data-photo-carousel]");
  const stage = root.querySelector("[data-photo-stage]");
  const cards = Array.from(root.querySelectorAll("[data-photo-index]"));
  const prevButton = root.querySelector("[data-photo-prev]");
  const nextButton = root.querySelector("[data-photo-next]");
  const caption = root.querySelector("[data-photo-caption]");
  const captionDesc = root.querySelector("[data-caption-desc]");
  const captionTime = root.querySelector("[data-caption-time]");

  const total = photos.length;
  const reducedMotion = prefersReducedMotion();

  const state = { index: 0 };
  const metrics = { cardWidth: 0 };

  /* ---------------------------------------------------------------- caption */

  function updateCaption({ animate = true } = {}) {
    const photo = photos[state.index];
    captionDesc.textContent = photo.description;
    captionTime.textContent = photo.dateLabel;

    if (animate && !reducedMotion && typeof caption.animate === "function") {
      caption.animate(
        [
          { opacity: 0.2, transform: "translateY(5px)" },
          { opacity: 1, transform: "translateY(0)" },
        ],
        { duration: 320, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }
      );
    }
  }

  /* ----------------------------------------------------------- photo layout */

  /* Shortest way round the ring, so wrapping slides the right way. */
  function ringDelta(index) {
    let delta = index - state.index;
    if (total > 1) {
      if (delta > total / 2) delta -= total;
      else if (delta < -total / 2) delta += total;
    }
    return delta;
  }

  function measure() {
    metrics.cardWidth = cards[0]?.offsetWidth || 260;
  }

  function slide(card, { x, y, rot, scale, opacity, z, active }) {
    card.style.zIndex = String(z);
    card.style.opacity = String(opacity);
    card.style.transform =
      `translate(calc(-50% + ${x.toFixed(2)}px + var(--drag-x, 0px)), calc(-50% + ${y.toFixed(2)}px)) ` +
      `rotate(${rot.toFixed(2)}deg) scale(${scale})`;
    card.classList.toggle("is-active", active);
    card.setAttribute("aria-hidden", active ? "false" : "true");
  }

  /* The same fan of cards is used at every breakpoint: the active photo sits in
     the centre, its direct neighbours peek out on both sides, and the remaining
     photos fade into the deck behind. */
  function render() {
    const width = metrics.cardWidth;

    cards.forEach((card, index) => {
      const delta = ringDelta(index);
      const distance = Math.abs(delta);
      const side = Math.sign(delta) || 1;

      if (distance === 0) {
        slide(card, { x: 0, y: 0, rot: 0, scale: 1, opacity: 1, z: 10, active: true });
        return;
      }

      if (distance === 1) {
        slide(card, {
          x: side * width * 0.62,
          y: 16,
          rot: side * 3.4,
          scale: 0.86,
          opacity: 1,
          z: 9,
          active: false,
        });
        return;
      }

      slide(card, {
        x: side * width * 1.16,
        y: 38,
        rot: side * 5.2,
        scale: 0.68,
        opacity: 0.42,
        z: 8,
        active: false,
      });
    });

    stage.setAttribute("aria-label", `照片轮播，当前第 ${state.index + 1} 张，共 ${total} 张`);
  }

  function layout() {
    measure();
    render();
  }

  function select(index, { animate = true } = {}) {
    const next = ((index % total) + total) % total;
    if (next === state.index) return;
    state.index = next;
    render();
    updateCaption({ animate });
  }

  function go(delta) {
    select(state.index + delta);
  }

  /* ----------------------------------------------------------------- drag */

  const DRAG_THRESHOLD = 40;
  const drag = { active: false, id: null, x: 0, y: 0, dx: 0, dy: 0, axis: null };

  function endDrag() {
    drag.active = false;
    drag.id = null;
    drag.axis = null;
    root.classList.remove("is-dragging");
    stage.style.removeProperty("--drag-x");
  }

  function onPointerDown(event) {
    if (!event.isPrimary) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (event.target.closest("button, a")) return;
    drag.active = true;
    drag.id = event.pointerId;
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.dx = 0;
    drag.dy = 0;
    drag.axis = null;
  }

  function onPointerMove(event) {
    if (!drag.active || event.pointerId !== drag.id) return;
    drag.dx = event.clientX - drag.x;
    drag.dy = event.clientY - drag.y;

    if (!drag.axis) {
      /* Wait until the gesture is clearly horizontal before taking it over. */
      if (Math.abs(drag.dx) < 8 && Math.abs(drag.dy) < 8) return;
      drag.axis = Math.abs(drag.dx) > Math.abs(drag.dy) ? "x" : "y";
      if (drag.axis === "y") {
        endDrag();
        return;
      }
      root.classList.add("is-dragging");
      try {
        stage.setPointerCapture(event.pointerId);
      } catch (error) {
        /* Pointer capture is a nice-to-have; dragging still works without it. */
      }
    }

    if (drag.axis !== "x") return;
    const offset = clamp(drag.dx, -120, 120) * 0.55;
    stage.style.setProperty("--drag-x", `${offset.toFixed(2)}px`);
  }

  function onPointerEnd(event) {
    if (!drag.active || event.pointerId !== drag.id) return;
    const travelled = drag.dx;
    const horizontal = drag.axis === "x";
    endDrag();
    if (horizontal && Math.abs(travelled) >= DRAG_THRESHOLD) {
      go(travelled < 0 ? 1 : -1);
    }
  }

  /* ------------------------------------------------------------ tag dialog */

  const modal = mount.querySelector("[data-tag-modal]");
  const panel = modal.querySelector(".profile-modal__panel");
  const tagTitle = modal.querySelector("[data-tag-title]");
  const tagBody = modal.querySelector("[data-tag-body]");
  let lastFocused = null;

  function focusableInModal() {
    return Array.from(
      panel.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      )
    ).filter((element) => !element.disabled && element.getClientRects().length > 0);
  }

  function onModalKeydown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeTag();
      return;
    }
    if (event.key !== "Tab") return;
    const focusables = focusableInModal();
    if (!focusables.length) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === panel) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function openTag(label, trigger) {
    const detail = TAG_DETAILS[label];
    if (!detail || !modal.hidden) return;
    lastFocused = trigger || document.activeElement;
    tagTitle.textContent = label;
    tagBody.textContent = detail;
    modal.hidden = false;
    document.body.classList.add("is-locked");
    // Repaint before adding the class so the spring transition runs.
    void modal.offsetWidth;
    modal.classList.add("is-open");
    panel.focus({ preventScroll: true });
    document.addEventListener("keydown", onModalKeydown);
  }

  function closeTag() {
    if (modal.hidden) return;
    modal.classList.remove("is-open");
    document.removeEventListener("keydown", onModalKeydown);
    document.body.classList.remove("is-locked");
    const finish = () => {
      if (modal.classList.contains("is-open")) return;
      modal.hidden = true;
      const target = lastFocused;
      lastFocused = null;
      if (target && typeof target.focus === "function") target.focus({ preventScroll: true });
    };
    if (reducedMotion) finish();
    else setTimeout(finish, 320);
  }

  /* ---------------------------------------------------------------- events */

  const relayout = debounce(layout, 140);

  on(prevButton, "click", () => go(-1));
  on(nextButton, "click", () => go(1));

  on(stage, "pointerdown", onPointerDown);
  on(stage, "pointermove", onPointerMove);
  on(stage, "pointerup", onPointerEnd);
  on(stage, "pointercancel", () => {
    if (drag.active) endDrag();
  });

  on(carousel, "keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    go(event.key === "ArrowRight" ? 1 : -1);
  });

  on(root, "click", (event) => {
    const button = event.target.closest("[data-tag]");
    if (!button || !root.contains(button)) return;
    openTag(button.dataset.tag, button);
  });

  modal.querySelectorAll("[data-tag-close]").forEach((element) => {
    on(element, "click", closeTag);
  });

  on(window, "resize", relayout);
  on(window, "orientationchange", relayout);

  if (typeof ResizeObserver === "function") {
    /* Width changes only; render() does not resize the stage itself. */
    const observer = new ResizeObserver(() => layout());
    observer.observe(stage);
  }

  /* --------------------------------------------------------------- kickoff */

  updateCaption({ animate: false });
  layout();
  document.fonts?.ready.then(layout).catch(() => {});
}
