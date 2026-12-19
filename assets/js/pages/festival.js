/* ==========================================================================
   节日 — 页面逻辑
   一棵 three.js 圣诞树（assets/js/festival/tree.js），树下两个按钮：「查看祝福」
   列出 data/blessing.json 里的全部祝福，「提交祝福」分三步：选礼物、填留言、
   提交成功。祝福经 api/blessing.php 这个云函数写入 data/blessing.json，树上挂的
   礼物由每条祝福选的礼物决定。
   ========================================================================== */

import { debounce, escapeHTML, on, prefersReducedMotion } from "../core/dom.js";
import { icon } from "../core/icons.js";
import { toast } from "../core/ui.js";
import { theme } from "../core/theme.js";
import { GIFTS, giftOf } from "../festival/gifts.js?v=0.4.1";
import { createTree } from "../festival/tree.js?v=0.4.1";

const MOUNT_SELECTOR = "#festival-mount";
const API_URL = "api/blessing.php";
const DATA_URL = "data/blessing.json";
const NAME_LIMIT = 24;
const CONTENT_LIMIT = 300;
const DATE_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})/;

function formatCnDate(iso) {
  const match = DATE_RE.exec(iso || "");
  return match ? `${match[1]}年${Number(match[2])}月${Number(match[3])}日` : "";
}

function todayISO() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function textHTML(text) {
  return escapeHTML(text).replace(/\r?\n/g, "<br />");
}

/* ------------------------------------------------------------------ data */

function normalize(payload) {
  const list = Array.isArray(payload)
    ? payload
    : payload && Array.isArray(payload.blessings)
      ? payload.blessings
      : [];
  return list
    .filter((item) => item && typeof item.name === "string" && typeof item.content === "string")
    .map((item, index) => ({
      id: index,
      gift: giftOf(item.gift).id,
      name: item.name.trim().slice(0, NAME_LIMIT),
      content: item.content.trim().slice(0, CONTENT_LIMIT),
      date: typeof item.date === "string" ? item.date : "",
    }))
    .filter((item) => item.name && item.content);
}

async function fetchJSON(url) {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/* 优先读云函数（永远是最新的），读不到再退回仓库里的静态副本。 */
async function loadBlessings() {
  try {
    return normalize(await fetchJSON(`${API_URL}?t=${Date.now()}`));
  } catch (error) {
    try {
      return normalize(await fetchJSON(`${DATA_URL}?t=${Date.now()}`));
    } catch (fallbackError) {
      return [];
    }
  }
}

/* -------------------------------------------------------------- template */

function giftCard(gift, thumb) {
  const picture = thumb
    ? `<img class="festival-gift__thumb" src="${thumb}" alt="" />`
    : `<span class="festival-gift__thumb festival-gift__thumb--empty" aria-hidden="true">${gift.mark}</span>`;
  return `
    <button class="festival-gift" type="button" role="radio" aria-checked="false" data-gift="${gift.id}">
      ${picture}
      <span class="festival-gift__name">${escapeHTML(gift.name)}</span>
      <span class="festival-gift__blurb">${escapeHTML(gift.blurb)}</span>
    </button>`;
}

function template(thumbs) {
  return `
  <div class="festival-page page-enter">
    <section class="festival-tree" aria-label="圣诞树">
      <div class="festival-tree__view">
        <h1 class="festival-title">圣诞节</h1>
        <canvas class="festival-canvas" data-tree
          aria-label="一棵挂满礼物的圣诞树，可以拖动环视与缩放"></canvas>
        <p class="festival-fallback" data-fallback hidden>
          这台设备暂时无法显示三维场景，祝福仍可在下方查看与提交。
        </p>
        <button class="festival-reset" type="button" data-reset aria-label="重置视角" title="重置视角">
          ${icon("restart_alt", { size: 18 })}
        </button>
        <div class="festival-tip" data-tip hidden>
          <img class="festival-tip__thumb" data-tip-thumb alt="" hidden />
          <div class="festival-tip__main">
            <p class="festival-tip__text" data-tip-text></p>
            <p class="festival-tip__meta">
              <span data-tip-name></span>
              <span class="wall-msg__sep" aria-hidden="true">·</span>
              <span data-tip-gift></span>
            </p>
          </div>
          <button class="festival-tip__close" type="button" data-tip-close aria-label="关闭这条祝福">
            ${icon("close", { size: 16 })}
          </button>
        </div>
      </div>

      <div class="festival-actions">
        <button class="btn btn--soft" type="button" data-open-list>
          ${icon("forum", { size: 18 })}<span>查看祝福</span>
        </button>
        <button class="btn" type="button" data-open-compose>
          ${icon("send", { size: 18 })}<span>提交祝福</span>
        </button>
      </div>
      <p class="festival-caption">
        <span data-festival-count>共 0 份祝福</span>
        <span class="wall-msg__sep" aria-hidden="true">·</span>
        <span>拖动环视，滚轮或双指缩放，点树上的礼物读祝福。</span>
      </p>
    </section>

    <div class="wall-modal" data-list hidden>
      <div class="wall-modal__backdrop" data-list-close></div>
      <div class="wall-modal__panel" role="dialog" aria-modal="true"
        aria-labelledby="festival-list-title" tabindex="-1">
        <header class="wall-modal__head">
          <div class="wall-modal__heading">
            <p class="wall-modal__eyebrow">Festival</p>
            <h3 class="wall-modal__title" id="festival-list-title">查看祝福</h3>
            <p class="wall-modal__count" data-list-count>共 0 份祝福</p>
          </div>
          <button class="wall-modal__close" type="button" data-list-close aria-label="关闭祝福列表">
            ${icon("close", { size: 18 })}
          </button>
        </header>
        <div class="wall-toolbar">
          <label class="wall-search">
            <input class="wall-search__input" type="search" data-list-search
              placeholder="搜索祝福内容、祝福者或礼物" aria-label="搜索祝福内容、祝福者或礼物" />
          </label>
          <button class="wall-sort" type="button" data-list-sort aria-label="切换祝福排序方式">
            <span data-list-sort-label>时间倒序</span>
            <span class="wall-sort__icon" data-list-sort-icon aria-hidden="true">${icon("expand_more", { size: 16 })}</span>
          </button>
        </div>
        <div class="wall-modal__scroll">
          <ol class="wall-modal__list" data-list-items></ol>
          <p class="wall-empty wall-empty--inline" data-list-empty hidden></p>
        </div>
      </div>
    </div>

    <div class="wall-modal wall-modal--compose" data-compose hidden>
      <div class="wall-modal__backdrop" data-compose-close></div>
      <div class="wall-modal__panel wall-compose festival-compose" role="dialog" aria-modal="true"
        aria-labelledby="festival-compose-title" tabindex="-1">
        <header class="wall-modal__head">
          <div class="wall-modal__heading">
            <p class="wall-modal__eyebrow">Festival</p>
            <h3 class="wall-modal__title" id="festival-compose-title">提交祝福</h3>
          </div>
          <button class="wall-modal__close" type="button" data-compose-close aria-label="关闭提交祝福窗口">
            ${icon("close", { size: 18 })}
          </button>
        </header>
        <ol class="festival-steps" data-steps aria-label="提交步骤">
          <li class="festival-steps__item is-active" data-step-indicator="1">
            <span class="festival-steps__num">1</span><span>选择礼物</span>
          </li>
          <li class="festival-steps__item" data-step-indicator="2">
            <span class="festival-steps__num">2</span><span>填写留言</span>
          </li>
          <li class="festival-steps__item" data-step-indicator="3">
            <span class="festival-steps__num">3</span><span>提交成功</span>
          </li>
        </ol>
        <div class="wall-modal__scroll wall-compose__body" data-compose-body>
          <div class="festival-step" data-step="1">
            <p class="festival-step__lead">选一件礼物，它会挂在圣诞树上。</p>
            <div class="festival-gifts" role="radiogroup" aria-label="选择礼物" data-gifts>
              ${GIFTS.map((gift) => giftCard(gift, thumbs.get(gift.id))).join("")}
            </div>
            <p class="wall-compose__error" data-error="1" hidden></p>
          </div>
          <div class="festival-step" data-step="2" hidden>
            <div class="festival-chosen">
              <img class="festival-chosen__thumb" data-chosen-thumb alt="" hidden />
              <div class="festival-chosen__text">
                <p class="festival-chosen__name" data-chosen-name></p>
                <p class="festival-chosen__blurb" data-chosen-blurb></p>
              </div>
              <button class="festival-chosen__change" type="button" data-change>更换礼物</button>
            </div>
            <div class="wall-field">
              <label class="wall-field__label" for="festival-field-name">
                祝福者名称<span class="wall-field__req">必填</span>
              </label>
              <input class="wall-field__input" id="festival-field-name" type="text"
                maxlength="${NAME_LIMIT}" autocomplete="nickname" placeholder="怎么称呼你？"
                data-name />
            </div>
            <div class="wall-field">
              <label class="wall-field__label" for="festival-field-content">
                祝福内容<span class="wall-field__req">必填</span>
              </label>
              <textarea class="wall-field__input wall-field__area" id="festival-field-content" rows="5"
                maxlength="${CONTENT_LIMIT}" placeholder="写下一句祝福。" data-content></textarea>
              <p class="wall-field__hint">
                <span>不超过 ${CONTENT_LIMIT} 字</span>
                <span><span data-content-count>0</span> / ${CONTENT_LIMIT}</span>
              </p>
            </div>
            <p class="wall-compose__error" data-error="2" hidden></p>
          </div>
          <div class="festival-step festival-done" data-step="3" hidden>
            <span class="festival-done__icon" aria-hidden="true">${icon("check_circle", { size: 30 })}</span>
            <h4 class="festival-done__title">祝福已送达</h4>
            <p class="festival-done__text" data-done-text></p>
            <div class="festival-done__gift">
              <img data-done-thumb alt="" hidden />
              <span data-done-gift></span>
            </div>
          </div>
        </div>
        <footer class="wall-compose__foot">
          <p class="wall-compose__warn" data-warn>
            ${icon("error", { size: 16 })}
            <span>请勿提交不良内容、非法内容或政治敏感内容，此类祝福会被直接删除。</span>
          </p>
          <div class="wall-compose__actions">
            <button class="btn btn--soft" type="button" data-back hidden>上一步</button>
            <button class="btn" type="button" data-next><span data-next-label>下一步</span></button>
            <button class="btn btn--soft" type="button" data-again hidden>再送一份</button>
            <button class="btn" type="button" data-see hidden>看看树上的礼物</button>
          </div>
        </footer>
      </div>
    </div>
  </div>`;
}

/* ------------------------------------------------------------------ init */

export async function init() {
  const mount = document.querySelector(MOUNT_SELECTOR);
  if (!mount) return;

  const reducedMotion = prefersReducedMotion();
  /* 缩略图在圣诞树创建时由它的渲染器画出，这里先放色块占位 */
  const thumbs = new Map();
  mount.innerHTML = template(thumbs);

  const $ = (selector) => mount.querySelector(selector);
  const $$ = (selector) => Array.from(mount.querySelectorAll(selector));

  const countEl = $("[data-festival-count]");
  const stage = $(".festival-tree");
  const canvas = $("[data-tree]");
  const fallbackEl = $("[data-fallback]");
  const resetButton = $("[data-reset]");
  const tip = $("[data-tip]");
  const tipThumb = $("[data-tip-thumb]");
  const tipText = $("[data-tip-text]");
  const tipName = $("[data-tip-name]");
  const tipGift = $("[data-tip-gift]");

  const listModal = $("[data-list]");
  const listItems = $("[data-list-items]");
  const listCount = $("[data-list-count]");
  const listEmpty = $("[data-list-empty]");
  const searchInput = $("[data-list-search]");
  const sortButton = $("[data-list-sort]");
  const sortLabel = $("[data-list-sort-label]");
  const sortIcon = $("[data-list-sort-icon]");

  const composeModal = $("[data-compose]");
  const composeBody = $("[data-compose-body]");
  const giftButtons = $$("[data-gift]");
  const stepPanels = $$("[data-step]");
  const stepIndicators = $$("[data-step-indicator]");
  const chosenThumb = $("[data-chosen-thumb]");
  const chosenName = $("[data-chosen-name]");
  const chosenBlurb = $("[data-chosen-blurb]");
  const nameInput = $("[data-name]");
  const contentInput = $("[data-content]");
  const contentCount = $("[data-content-count]");
  const doneText = $("[data-done-text]");
  const doneThumb = $("[data-done-thumb]");
  const doneGift = $("[data-done-gift]");
  const warn = $("[data-warn]");
  const backButton = $("[data-back]");
  const nextButton = $("[data-next]");
  const nextLabel = $("[data-next-label]");
  const againButton = $("[data-again]");
  const seeButton = $("[data-see]");

  let blessings = [];
  let tree = null;
  let sortDesc = true;
  let query = "";
  let step = 1;
  let selectedGift = "";
  let lastSubmittedId = null;
  let submitting = false;

  /* ----------------------------------------------------------------- tree */

  function applyThumbs() {
    $$("[data-gift]").forEach((button) => {
      const url = thumbs.get(button.dataset.gift);
      const empty = button.querySelector(".festival-gift__thumb--empty");
      if (!url || !empty) return;
      const image = document.createElement("img");
      image.className = "festival-gift__thumb";
      image.alt = "";
      image.src = url;
      empty.replaceWith(image);
    });
  }

  tree = createTree(canvas, {
    dark: theme.isDark,
    reducedMotion,
    thumbnails: 168,
    onPick: (id) => showTip(Number(id)),
    onLost: () => {
      fallbackEl.hidden = false;
    },
    onRestored: () => {
      fallbackEl.hidden = true;
    },
  });

  if (tree) {
    for (const [id, url] of tree.thumbnails) thumbs.set(id, url);
    applyThumbs();
    tree.setBlessings(blessings);
    theme.onChange((current) => tree.setTheme(current === "dark"));
  } else {
    canvas.hidden = true;
    fallbackEl.hidden = false;
    resetButton.hidden = true;
  }

  function renderCount() {
    countEl.textContent = `共 ${blessings.length} 份祝福`;
  }

  function showTip(id) {
    const blessing = blessings.find((item) => item.id === id);
    if (!blessing) return;
    const gift = giftOf(blessing.gift);
    const thumb = thumbs.get(gift.id);
    if (thumb) {
      tipThumb.src = thumb;
      tipThumb.hidden = false;
    } else {
      tipThumb.hidden = true;
    }
    tipText.textContent = blessing.content;
    tipName.textContent = `— ${blessing.name}`;
    tipGift.textContent = gift.name;
    tip.hidden = false;
  }

  function hideTip() {
    tip.hidden = true;
  }

  function seeOnTree(id) {
    closeOverlay(composeModal);
    closeOverlay(listModal);
    if (tree && id !== null && id !== undefined) {
      showTip(id);
      tree.focus(id);
      stage.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center" });
    } else {
      openOverlay(listModal);
    }
  }

  /* ---------------------------------------------------------------- layers */

  const overlayStack = [];
  const lastFocus = new Map();

  function syncBodyLock() {
    document.body.classList.toggle("is-locked", overlayStack.some((overlay) => !overlay.hidden));
  }

  function openOverlay(overlay, focusTarget) {
    if (!overlay) return;
    if (!overlayStack.includes(overlay)) overlayStack.push(overlay);
    if (overlay.hidden) {
      lastFocus.set(overlay, document.activeElement);
      overlay.hidden = false;
      void overlay.offsetWidth;
      overlay.classList.add("is-open");
    }
    syncBodyLock();
    const target = focusTarget || overlay.querySelector(".wall-modal__panel");
    if (target) target.focus({ preventScroll: true });
  }

  function closeOverlay(overlay) {
    if (!overlay || overlay.hidden) return;
    overlay.classList.remove("is-open");
    syncBodyLock();
    const finish = () => {
      if (overlay.classList.contains("is-open")) return;
      overlay.hidden = true;
      syncBodyLock();
      const target = lastFocus.get(overlay);
      lastFocus.delete(overlay);
      if (activeOverlay()) return;
      if (target && target.isConnected && typeof target.focus === "function") {
        target.focus({ preventScroll: true });
      }
    };
    if (reducedMotion) finish();
    else setTimeout(finish, 340);
  }

  function activeOverlay() {
    for (let index = overlayStack.length - 1; index >= 0; index -= 1) {
      const overlay = overlayStack[index];
      if (overlay && !overlay.hidden) return overlay;
    }
    return null;
  }

  function trapFocus(panel, event) {
    const focusables = Array.from(
      panel.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
    ).filter((element) => !element.disabled && element.getClientRects().length > 0);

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

  function onDocumentKeydown(event) {
    const overlay = activeOverlay();
    if (!overlay) {
      if (event.key === "Escape" && !tip.hidden) hideTip();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closeOverlay(overlay);
      return;
    }
    if (event.key !== "Tab") return;
    trapFocus(overlay.querySelector(".wall-modal__panel") || overlay, event);
  }

  /* ------------------------------------------------------------------ list */

  function visibleBlessings() {
    const keyword = query.trim().toLowerCase();
    const rows = keyword
      ? blessings.filter((item) =>
          item.content.toLowerCase().includes(keyword) ||
          item.name.toLowerCase().includes(keyword) ||
          giftOf(item.gift).name.toLowerCase().includes(keyword)
        )
      : blessings.slice();
    return sortDesc ? rows.reverse() : rows;
  }

  function rowMarkup(blessing, position) {
    const gift = giftOf(blessing.gift);
    const thumb = thumbs.get(gift.id);
    const picture = thumb
      ? `<img class="festival-msg__thumb" src="${thumb}" alt="" loading="lazy" />`
      : `<span class="festival-msg__thumb festival-msg__thumb--empty" aria-hidden="true">${gift.mark}</span>`;
    const date = formatCnDate(blessing.date);
    const find = tree
      ? `<button class="festival-msg__find" type="button" data-find="${blessing.id}">在树上</button>`
      : "";
    return `
      <li class="wall-msg festival-msg" data-blessing-id="${blessing.id}">
        <span class="wall-msg__num" aria-hidden="true">${String(position + 1).padStart(2, "0")}</span>
        ${picture}
        <div class="wall-msg__main">
          <div class="wall-msg__text">${textHTML(blessing.content)}</div>
          <p class="wall-msg__meta">
            <span class="wall-msg__name">— ${escapeHTML(blessing.name)}</span>
            ${date ? `<span class="wall-msg__sep" aria-hidden="true">·</span><span class="wall-msg__date">${escapeHTML(date)}</span>` : ""}
            <span class="wall-msg__sep" aria-hidden="true">·</span>
            <span class="festival-msg__gift">${escapeHTML(gift.name)}</span>
            ${find}
          </p>
        </div>
      </li>`;
  }

  function renderList() {
    const rows = visibleBlessings();
    listItems.innerHTML = rows.map(rowMarkup).join("");
    listCount.textContent = `共 ${blessings.length} 份祝福`;
    listEmpty.hidden = rows.length > 0;
    listEmpty.textContent = query.trim()
      ? `没有找到包含「${query.trim()}」的祝福。`
      : "还没有祝福，来送第一份吧。";
  }

  /* --------------------------------------------------------------- compose */

  function showError(which, message) {
    const element = $(`[data-error="${which}"]`);
    if (!element) return;
    element.textContent = message;
    element.hidden = false;
  }

  function hideError(which) {
    const element = $(`[data-error="${which}"]`);
    if (element) element.hidden = true;
  }

  function selectGift(id) {
    selectedGift = id;
    giftButtons.forEach((button) =>
      button.setAttribute("aria-checked", String(button.dataset.gift === id))
    );
    hideError(1);
  }

  function updateChosen() {
    const gift = giftOf(selectedGift);
    const thumb = thumbs.get(gift.id);
    if (thumb) {
      chosenThumb.src = thumb;
      chosenThumb.hidden = false;
    } else {
      chosenThumb.hidden = true;
    }
    chosenName.textContent = gift.name;
    chosenBlurb.textContent = gift.blurb;
  }

  function updateCount() {
    contentCount.textContent = String(Array.from(contentInput.value).length);
  }

  function setStep(next) {
    step = next;
    stepPanels.forEach((panel) => {
      panel.hidden = Number(panel.dataset.step) !== next;
    });
    stepIndicators.forEach((item) => {
      const index = Number(item.dataset.stepIndicator);
      item.classList.toggle("is-active", index === next);
      item.classList.toggle("is-done", index < next);
      if (index === next) item.setAttribute("aria-current", "step");
      else item.removeAttribute("aria-current");
    });
    backButton.hidden = next !== 2;
    nextButton.hidden = next === 3;
    nextLabel.textContent = next === 2 ? "提交祝福" : "下一步";
    againButton.hidden = next !== 3;
    seeButton.hidden = next !== 3;
    seeButton.textContent = tree ? "看看树上的礼物" : "看看祝福";
    warn.hidden = next === 3;
    composeBody.scrollTop = 0;

    if (next === 1) {
      const current = giftButtons.find((button) => button.getAttribute("aria-checked") === "true");
      (current || giftButtons[0])?.focus({ preventScroll: true });
    } else if (next === 2) {
      updateChosen();
      nameInput.focus({ preventScroll: true });
    } else {
      seeButton.focus({ preventScroll: true });
    }
  }

  function resetCompose() {
    selectGift("");
    nameInput.value = "";
    contentInput.value = "";
    updateCount();
    hideError(1);
    hideError(2);
    setStep(1);
  }

  function validate(name, content) {
    if (!name) return "请填写祝福者名称。";
    if (Array.from(name).length > NAME_LIMIT) return `祝福者名称不能超过 ${NAME_LIMIT} 个字。`;
    if (!content) return "请填写祝福内容。";
    if (Array.from(content).length > CONTENT_LIMIT) return `祝福内容不能超过 ${CONTENT_LIMIT} 个字。`;
    return "";
  }

  async function submit() {
    if (submitting || step !== 2) return;
    const name = nameInput.value.trim();
    const content = contentInput.value.trim();
    const problem = validate(name, content);
    if (problem) {
      showError(2, problem);
      return;
    }
    hideError(2);
    submitting = true;
    nextButton.disabled = true;
    nextLabel.textContent = "正在提交";

    try {
      const response = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ gift: selectedGift, name, content }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload || payload.ok !== true) {
        throw new Error((payload && payload.error) || `HTTP ${response.status}`);
      }

      const blessing = normalize({ blessings: [payload.blessing] })[0] || {
        id: blessings.length,
        gift: giftOf(selectedGift).id,
        name,
        content,
        date: todayISO(),
      };
      blessing.id = blessings.length;
      blessings.push(blessing);
      lastSubmittedId = blessing.id;

      renderCount();
      renderList();
      tree?.setBlessings(blessings, blessing.id);

      const gift = giftOf(blessing.gift);
      const thumb = thumbs.get(gift.id);
      doneText.textContent = `谢谢你，${blessing.name}。这份${gift.name}已经挂到树上了。圣诞快乐，愿你今年也被温柔以待。`;
      if (thumb) {
        doneThumb.src = thumb;
        doneThumb.hidden = false;
      } else {
        doneThumb.hidden = true;
      }
      doneGift.textContent = gift.name;

      setStep(3);
      toast.show("祝福已送达", { type: "success", icon: "check_circle", duration: 3200 });
    } catch (error) {
      showError(2, "提交失败，请稍后再试。");
    } finally {
      submitting = false;
      nextButton.disabled = false;
      nextLabel.textContent = step === 2 ? "提交祝福" : "下一步";
    }
  }

  /* ---------------------------------------------------------------- events */

  on($("[data-open-list]"), "click", () => {
    renderList();
    // 只把焦点放到窗口本身，不落到搜索框：手机上打开窗口不该直接弹键盘
    openOverlay(listModal);
  });
  on($("[data-open-compose]"), "click", () => {
    resetCompose();
    openOverlay(composeModal, giftButtons[0]);
  });

  $$("[data-list-close]").forEach((element) => on(element, "click", () => closeOverlay(listModal)));
  $$("[data-compose-close]").forEach((element) =>
    on(element, "click", () => closeOverlay(composeModal))
  );

  on(
    searchInput,
    "input",
    debounce(() => {
      query = searchInput.value;
      renderList();
    }, 150)
  );

  on(sortButton, "click", () => {
    sortDesc = !sortDesc;
    sortLabel.textContent = sortDesc ? "时间倒序" : "时间正序";
    sortIcon.classList.toggle("is-asc", !sortDesc);
    renderList();
  });

  on(listItems, "click", (event) => {
    const button = event.target.closest("[data-find]");
    if (!button) return;
    seeOnTree(Number(button.dataset.find));
  });

  giftButtons.forEach((button) =>
    on(button, "click", () => selectGift(button.dataset.gift))
  );

  on(nextButton, "click", () => {
    if (step === 1) {
      if (!selectedGift) {
        showError(1, "请先选一件礼物。");
        return;
      }
      setStep(2);
    } else if (step === 2) {
      submit();
    }
  });
  on(backButton, "click", () => setStep(1));
  on($("[data-change]"), "click", () => setStep(1));
  on(againButton, "click", () => resetCompose());
  on(seeButton, "click", () => seeOnTree(lastSubmittedId));

  on(contentInput, "input", () => {
    updateCount();
    hideError(2);
  });
  on(nameInput, "input", () => hideError(2));
  on(contentInput, "keydown", (event) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      submit();
    }
  });

  on(resetButton, "click", () => tree?.resetView());
  on($("[data-tip-close]"), "click", hideTip);
  on(document, "keydown", onDocumentKeydown);

  /* ------------------------------------------------------------------ data */

  renderCount();
  renderList();
  blessings = await loadBlessings();
  renderCount();
  renderList();
  tree?.setBlessings(blessings);
}
