/* ==========================================================================
   Home — message wall (留言墙)
   A window/frame with randomly placed messages (measured, never overlapping),
   an "all messages" dialog with search + time sorting, and a compose dialog
   that posts a new message to the cloud function in api/comment.php.

   Messages come from data/comments.json (read through the cloud function so
   the list is always fresh). Only entries whose is_displayed is not false
   appear on the wall; the dialog lists everything. Message bodies are Markdown
   rendered through core/markdown.js, which escapes all HTML before adding
   markup.
   ========================================================================== */

import { debounce, escapeHTML, on, prefersReducedMotion } from "../core/dom.js";
import { icon } from "../core/icons.js";
import { renderMarkdown } from "../core/markdown.js";
import { toast } from "../core/ui.js";

const MOUNT_SELECTOR = "#wall-mount";
const API_URL = "api/comment.php";
const DATA_URL = "data/comments.json";

/* The wall stays a readable pile: only the newest few notes are pinned. */
const MAX_NOTES = 12;
const NAME_LIMIT = 24;
const CONTENT_LIMIT = 800;
/* The site owner's messages get a 「站主」 badge next to the name. */
const OWNER_NAME = "MacroYing";

const LAYOUT_SEED = 0x5eed1a7;

/* ---------------------------------------------------------------- data */

const DATE_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/;

/** "2026-11-02" → "2026年11月2日" ("" when the value is not a date). */
function formatCnDate(iso) {
  const match = DATE_RE.exec(String(iso || "").trim());
  if (!match) return "";
  const date = `${Number(match[1])}年${Number(match[2])}月${Number(match[3])}日`;
  if (match[4] === undefined) return date;
  return `${date} ${String(Number(match[4])).padStart(2, "0")}:${match[5]}`;
}

function todayISO() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function normalizeComments(payload) {
  const list = payload && Array.isArray(payload.comments) ? payload.comments : [];
  const comments = [];

  list.forEach((item, index) => {
    if (!item || typeof item !== "object") return;
    const content = typeof item.content === "string" ? item.content.trim() : "";
    const name = typeof item.name === "string" ? item.name.trim() : "";
    if (!content || !name) return;
    /* Replies point at the file index of the message they answer. */
    const parent =
      Number.isInteger(item.parent) && item.parent >= 0 && item.parent < list.length && item.parent !== index
        ? item.parent
        : null;
    comments.push({
      /* The file index is stable: new messages are appended at the end. */
      id: `c${index}`,
      index,
      content,
      name,
      date: String(item.date || "").trim(),
      dateLabel: formatCnDate(item.date),
      /* Only an explicit false hides a message from the wall. */
      visible: item.is_displayed !== false,
      parent,
      replyToName: "",
    });
  });

  /* Resolve "回复 @谁" once the whole list is known; drop dangling parents. */
  const byIndex = new Map(comments.map((comment) => [comment.index, comment]));
  for (const comment of comments) {
    if (comment.parent === null) continue;
    const parent = byIndex.get(comment.parent);
    if (!parent) {
      comment.parent = null;
      continue;
    }
    comment.replyToName = parent.name;
  }

  return comments;
}

/** Sorts by date, then by file order (later = newer). desc = newest first. */
function sortComments(comments, desc) {
  const sorted = comments.slice().sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate !== 0) return byDate;
    return a.index - b.index;
  });
  return desc ? sorted.reverse() : sorted;
}

async function fetchPayload(url) {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function loadComments() {
  /* The cloud function is authoritative; the JSON file is the static backup. */
  const sources = [`${API_URL}?t=${Date.now()}`, DATA_URL];
  for (const url of sources) {
    try {
      return normalizeComments(await fetchPayload(url));
    } catch (error) {
      console.warn("[wall] comment data unavailable:", url, error);
    }
  }
  return [];
}

/* ---------------------------------------------------------------- helpers */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Stable-ish randomness per message, so a resize does not shuffle the wall. */
function isOwnerName(name) {
  return String(name || "").trim().toLowerCase() === OWNER_NAME.toLowerCase();
}

/** Small badge rendered after the author name on the wall and in the list. */
function ownerBadge(comment) {
  return isOwnerName(comment.name) ? '<span class="wall-owner">站主</span>' : "";
}

function noteProps(index) {
  const random = mulberry32(9001 + index * 733);
  const size = 15 + random() * 7; // 15 – 22px
  const rot = (random() * 2 - 1) * 3.2; // -3.2 – 3.2deg
  let tone = "";
  if (index % 9 === 4) tone = "accent";
  else if (index % 7 === 2) tone = "muted";
  return { size, rot, tone };
}

function noteMarkup(comment, index) {
  const props = noteProps(index);
  return `
    <div class="wall-note${props.tone ? ` wall-note--${props.tone}` : ""}" data-wall-note
      data-comment-id="${comment.id}"
      style="--fs:${props.size.toFixed(2)};--rot:${props.rot.toFixed(2)}deg;--i:${index}">
      <div class="wall-note__text">${renderMarkdown(comment.content)}</div>
      <span class="wall-note__name">— ${escapeHTML(comment.name)}${ownerBadge(comment)}</span>
    </div>`;
}

/** One row of the "all messages" list — also used for the preview. */
function messageMarkup(comment, position, { reply = true } = {}) {
  const isReply = comment.parent !== null && comment.parent !== undefined;
  const replyTo = isReply && comment.replyToName
    ? `<p class="wall-msg__replyto">${icon("reply", { size: 13 })}<span>回复 <strong>${escapeHTML(comment.replyToName)}</strong></span></p>`
    : "";
  const replyButton = reply
    ? `<button class="wall-msg__reply" type="button" data-reply-to="${comment.id}"
        aria-label="回复 ${escapeHTML(comment.name)} 的留言">${icon("reply", { size: 13 })}<span>回复</span></button>`
    : "";
  return `
    <li class="wall-msg${isReply ? " wall-msg--reply" : ""}" data-comment-id="${comment.id}">
      <span class="wall-msg__num" aria-hidden="true">${isReply ? "↳" : String(position + 1).padStart(2, "0")}</span>
      <div class="wall-msg__main">
        ${replyTo}
        <div class="wall-msg__text">${renderMarkdown(comment.content)}</div>
        <p class="wall-msg__meta">
          <span class="wall-msg__name">— ${escapeHTML(comment.name)}${ownerBadge(comment)}</span>
          ${comment.dateLabel ? `<span class="wall-msg__sep" aria-hidden="true">·</span><span class="wall-msg__date">${escapeHTML(comment.dateLabel)}</span>` : ""}
          ${replyButton}
        </p>
      </div>
    </li>`;
}

function template() {
  return `
  <header class="section-head wall-head">
    <div class="section-head__text">
      <span class="section-eyebrow">Guestbook</span>
      <h2 class="section-title">留言墙<span class="title-dot" data-title-dot><canvas></canvas></span></h2>
      <p class="section-desc wall-desc">想留句话就点下面的<span class="wall-desc__keep">「提交留言」</span>，支持 Markdown 与首页展示申请；在「所有留言」里还能直接回复别人。</p>
    </div>
  </header>

  <div class="wall" data-wall>
    <div class="wall-window" aria-label="留言墙">
      <div class="wall-window__bar">
        <span class="wall-window__dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="wall-window__title">留言墙</span>
        <span class="wall-window__meta" data-wall-total>共 0 条</span>
      </div>
      <div class="wall-window__body">
        <div class="wall-notes" data-wall-notes>
          <p class="wall-empty">正在读取留言…</p>
        </div>
      </div>
    </div>

    <div class="wall-actions">
      <button class="btn btn--soft" type="button" data-wall-open>
        ${icon("forum", { size: 18 })}<span>所有留言</span>
      </button>
      <button class="btn" type="button" data-wall-compose>
        ${icon("edit_note", { size: 18 })}<span>提交留言</span>
      </button>
    </div>

    <div class="wall-modal" data-wall-modal hidden>
      <div class="wall-modal__backdrop" data-wall-close></div>
      <div class="wall-modal__panel" role="dialog" aria-modal="true"
        aria-labelledby="wall-modal-title" tabindex="-1">
        <header class="wall-modal__head">
          <div class="wall-modal__heading">
            <p class="wall-modal__eyebrow">Guestbook</p>
            <h3 class="wall-modal__title" id="wall-modal-title">所有留言</h3>
            <p class="wall-modal__count" data-wall-list-count>共 0 条留言</p>
          </div>
          <button class="wall-modal__close" type="button" data-wall-close aria-label="关闭留言列表">
            ${icon("close", { size: 18 })}
          </button>
        </header>
        <div class="wall-toolbar">
          <label class="wall-search">
            <input class="wall-search__input" type="search" data-wall-search
              placeholder="搜索留言内容或留言者" aria-label="搜索留言内容或留言者名称" />
          </label>
          <button class="wall-sort" type="button" data-wall-sort aria-label="切换留言排序方式">
            <span data-wall-sort-label>时间倒序</span>
            <span class="wall-sort__icon" data-wall-sort-icon aria-hidden="true">${icon("expand_more", { size: 16 })}</span>
          </button>
        </div>
        <div class="wall-modal__scroll">
          <ol class="wall-modal__list" data-wall-list></ol>
          <p class="wall-empty wall-empty--inline" data-wall-nores hidden></p>
        </div>
      </div>
    </div>

    <div class="wall-modal wall-modal--compose" data-compose hidden>
      <div class="wall-modal__backdrop" data-compose-close></div>
      <div class="wall-modal__panel wall-compose" role="dialog" aria-modal="true"
        aria-labelledby="wall-compose-title" tabindex="-1">
        <header class="wall-modal__head">
          <div class="wall-modal__heading">
            <p class="wall-modal__eyebrow">Guestbook</p>
            <h3 class="wall-modal__title" id="wall-compose-title">提交留言</h3>
          </div>
          <button class="wall-modal__close" type="button" data-compose-close aria-label="关闭提交留言窗口">
            ${icon("close", { size: 18 })}
          </button>
        </header>
        <div class="wall-modal__scroll wall-compose__body">
          <div class="wall-reply-chip" data-reply-chip hidden>
            ${icon("reply", { size: 15 })}
            <span class="wall-reply-chip__text" data-reply-chip-text></span>
            <button class="wall-reply-chip__close" type="button" data-reply-cancel aria-label="取消回复">
              ${icon("close", { size: 14 })}
            </button>
          </div>
          <div class="wall-field">
            <label class="wall-field__label" for="wall-field-name">
              留言者名称<span class="wall-field__req">必填</span>
            </label>
            <input class="wall-field__input" id="wall-field-name" type="text"
              maxlength="${NAME_LIMIT}" autocomplete="nickname" placeholder="怎么称呼你？"
              data-compose-name />
          </div>
          <div class="wall-field">
            <label class="wall-field__label" for="wall-field-content">
              留言内容<span class="wall-field__req">必填</span>
            </label>
            <textarea class="wall-field__input wall-field__area" id="wall-field-content" rows="5"
              maxlength="${CONTENT_LIMIT}" placeholder="想说点什么？支持 Markdown 语法。"
              data-compose-content></textarea>
            <p class="wall-field__hint">
              <span>支持 **加粗**、*斜体*、\`代码\`、[文字](链接) 与 - 列表</span>
              <span><span data-compose-count>0</span> / ${CONTENT_LIMIT}</span>
            </p>
          </div>
          <div class="wall-toggle">
            <div class="wall-toggle__text">
              <p class="wall-toggle__title" id="wall-display-title">要求展示在首页</p>
              <p class="wall-toggle__desc">根据留言内容的优劣，此要求不一定能得到满足；即使不开启此选项，留言也可能被展示在首页。</p>
            </div>
            <button class="switch" type="button" role="switch" aria-checked="false"
              aria-labelledby="wall-display-title" data-compose-display>
              <span class="switch__thumb" aria-hidden="true"></span>
            </button>
          </div>
          <p class="wall-compose__error" data-compose-error hidden></p>
        </div>
        <footer class="wall-compose__foot">
          <p class="wall-compose__warn">
            ${icon("error", { size: 16 })}
            <span>请勿提交不良内容、非法内容或政治敏感内容，此类留言会被直接删除。</span>
          </p>
          <div class="wall-compose__actions">
            <button class="btn btn--soft" type="button" data-compose-preview>
              ${icon("article", { size: 18 })}<span>预览</span>
            </button>
            <button class="btn" type="button" data-compose-submit>
              ${icon("send", { size: 18 })}<span data-compose-submit-label>提交留言</span>
            </button>
          </div>
        </footer>
      </div>
    </div>

    <div class="wall-modal wall-modal--preview" data-preview hidden>
      <div class="wall-modal__backdrop" data-preview-close></div>
      <div class="wall-modal__panel wall-preview" role="dialog" aria-modal="true"
        aria-labelledby="wall-preview-title" tabindex="-1">
        <header class="wall-modal__head">
          <div class="wall-modal__heading">
            <p class="wall-modal__eyebrow">Preview</p>
            <h3 class="wall-modal__title" id="wall-preview-title">预览</h3>
            <p class="wall-modal__count">与「所有留言」中的格式一致，实际留言按提交时的数据渲染。</p>
          </div>
          <button class="wall-modal__close" type="button" data-preview-close aria-label="关闭预览窗口">
            ${icon("close", { size: 18 })}
          </button>
        </header>
        <div class="wall-modal__scroll">
          <ol class="wall-modal__list" data-preview-list></ol>
        </div>
        <footer class="wall-preview__foot">
          <p class="wall-preview__hint">预览不会提交留言。</p>
          <button class="btn btn--soft btn--sm" type="button" data-preview-close>返回编辑</button>
        </footer>
      </div>
    </div>
  </div>`;
}

/* ------------------------------------------------------------------- init */

export async function init() {
  const mount = document.querySelector(MOUNT_SELECTOR);
  if (!mount) return;
  /* Safe to call twice: never duplicate the section. */
  if (mount.querySelector("[data-wall]")) return;

  mount.innerHTML = template();

  const root = mount.querySelector("[data-wall]");
  const notesHost = root.querySelector("[data-wall-notes]");
  const totalLabel = root.querySelector("[data-wall-total]");
  const openListButton = root.querySelector("[data-wall-open]");
  const openComposeButton = root.querySelector("[data-wall-compose]");

  const listModal = root.querySelector("[data-wall-modal]");
  const listPanel = listModal.querySelector(".wall-modal__panel");
  const list = root.querySelector("[data-wall-list]");
  const listCount = root.querySelector("[data-wall-list-count]");
  const noResults = root.querySelector("[data-wall-nores]");
  const searchInput = root.querySelector("[data-wall-search]");
  const sortButton = root.querySelector("[data-wall-sort]");
  const sortLabel = root.querySelector("[data-wall-sort-label]");
  const sortIcon = root.querySelector("[data-wall-sort-icon]");

  const composeModal = root.querySelector("[data-compose]");
  const composePanel = composeModal.querySelector(".wall-modal__panel");
  const replyChip = root.querySelector("[data-reply-chip]");
  const replyChipText = root.querySelector("[data-reply-chip-text]");
  const nameInput = root.querySelector("[data-compose-name]");
  const contentInput = root.querySelector("[data-compose-content]");
  const contentCount = root.querySelector("[data-compose-count]");
  const displayToggle = root.querySelector("[data-compose-display]");
  const errorNote = root.querySelector("[data-compose-error]");
  const previewButton = root.querySelector("[data-compose-preview]");
  const submitButton = root.querySelector("[data-compose-submit]");
  const submitLabel = root.querySelector("[data-compose-submit-label]");

  const previewModal = root.querySelector("[data-preview]");
  const previewList = root.querySelector("[data-preview-list]");

  const reducedMotion = prefersReducedMotion();

  let comments = await loadComments();
  let notes = [];
  let noteValues = [];
  let listQuery = "";
  let listDesc = true;
  let submitting = false;

  /* Unsubmitted input survives closing the dialog until the page reloads. */
  const draft = { name: "", content: "", display: false, replyTo: null, replyName: "" };

  /* ------------------------------------------------------------- placement */

  function fallbackFlow() {
    notesHost.classList.add("is-flow");
    notesHost.style.removeProperty("--note-scale");
    notes.forEach((note) => {
      note.style.left = "";
      note.style.top = "";
      note.style.width = "";
    });
    notesHost.classList.add("is-ready");
  }

  function placeNotes() {
    if (!notesHost || !notes.length) return;
    const width = notesHost.clientWidth;
    if (width < 80) return;

    /* Small screens: an organic 1–2 column flow (no measured pile). This must
       run before the height check: an auto-height body has a 0px-tall host. */
    if (window.innerWidth < 720) {
      fallbackFlow();
      return;
    }

    notesHost.classList.remove("is-flow");
    /* Read the height after leaving flow mode: the body is fixed-height on
       desktop, so the measured frame is the real one. */
    const height = notesHost.clientHeight;
    if (height < 80) return;

    const padding = 10;
    const gap = 9;
    let success = false;

    /* Try the natural sizes first, then progressively tighter ones before
       giving up on the measured wall (never overlaps either way). */
    for (const scale of [1, 0.94, 0.89]) {
      notesHost.style.setProperty("--note-scale", String(scale));
      notes.forEach((note) => {
        note.style.left = "";
        note.style.top = "";
        note.style.width = "";
      });

      const random = mulberry32(LAYOUT_SEED);
      const placed = [];

      const measured = notes.map((note, index) => ({
        note,
        index,
        width: note.offsetWidth,
        height: note.offsetHeight,
        props: noteValues[index],
      }));

      const clashes = (bx, by, boxW, boxH) =>
        placed.some(
          (rect) =>
            bx < rect.x + rect.width + gap &&
            bx + boxW + gap > rect.x &&
            by < rect.y + rect.height + gap &&
            by + boxH + gap > rect.y
        );

      /* Larger notes are harder to fit: place them first. */
      const order = measured.slice().sort((a, b) => b.width * b.height - a.width * a.height);
      let failed = false;

      for (const item of order) {
        const rad = (Math.abs(item.props.rot) * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        /* Rotated bounding box, so nothing pokes outside the frame. */
        const boxW = item.width * cos + item.height * sin;
        const boxH = item.width * sin + item.height * cos;
        const spanX = width - boxW - padding * 2;
        const spanY = height - boxH - padding * 2;

        let slot = null;

        if (spanX > 0 && spanY > 0) {
          for (let attempt = 0; attempt < 320 && !slot; attempt += 1) {
            const bx = padding + random() * spanX;
            const by = padding + random() * spanY;
            if (!clashes(bx, by, boxW, boxH)) slot = { x: bx, y: by };
          }
          /* Deterministic grid scan before giving up on measured placement. */
          if (!slot) {
            const step = 10;
            for (let by = padding; by <= padding + spanY && !slot; by += step) {
              for (let bx = padding; bx <= padding + spanX; bx += step) {
                if (!clashes(bx, by, boxW, boxH)) {
                  slot = { x: bx, y: by };
                  break;
                }
              }
            }
          }
        }

        if (!slot) {
          failed = true;
          break;
        }

        placed.push({ x: slot.x, y: slot.y, width: boxW, height: boxH });
        /* Lock the measured width: an absolutely positioned note near the right
           edge would otherwise shrink-to-fit and re-wrap into its neighbours. */
        item.note.style.width = `${item.width}px`;
        item.note.style.left = `${(slot.x + (boxW - item.width) / 2).toFixed(2)}px`;
        item.note.style.top = `${(slot.y + (boxH - item.height) / 2).toFixed(2)}px`;
      }

      if (!failed) {
        success = true;
        break;
      }
    }

    if (!success) {
      /* Measured placement did not fit: staggered flow fallback. */
      notesHost.style.removeProperty("--note-scale");
      fallbackFlow();
      return;
    }

    notesHost.classList.add("is-ready");
  }

  /* Never leave the wall invisible if measuring throws for any reason. */
  function safePlaceNotes() {
    try {
      placeNotes();
    } catch (error) {
      console.warn("[wall] measured placement failed, using flow layout", error);
      notesHost.classList.remove("is-flow");
      notesHost.style.removeProperty("--note-scale");
      fallbackFlow();
    }
  }

  /* --------------------------------------------------------------- render */

  function renderNotes() {
    /* Replies live in the conversation list only: the wall is an organic pile
       of standalone notes, and a reply without its context would read oddly. */
    const visible = comments.filter((comment) => comment.visible && comment.parent === null);
    const latest = sortComments(visible, true).slice(0, MAX_NOTES);

    notesHost.classList.remove("is-ready", "is-flow");
    notesHost.style.removeProperty("--note-scale");
    notesHost.innerHTML = latest.length
      ? latest.map((comment, index) => noteMarkup(comment, index)).join("")
      : `<p class="wall-empty">还没有公开的留言，来留下第一句吧。</p>`;

    notes = Array.from(notesHost.querySelectorAll("[data-wall-note]"));
    noteValues = notes.map((_, index) => noteProps(index));
    /* Count every message (including replies and ones not pinned to the wall),
       so the header matches the "所有留言" total instead of only the notes. */
    totalLabel.textContent = `共 ${comments.length} 条`;

    safePlaceNotes();
  }

  /* Threads: a top-level message followed by its replies (oldest first), so a
     conversation reads in order even when the list itself is newest-first. */
  function threadedComments(sorted) {
    const byIndex = new Map(sorted.map((comment) => [comment.index, comment]));
    const repliesOf = new Map();
    const roots = [];
    for (const comment of sorted) {
      const parent = comment.parent === null ? null : byIndex.get(comment.parent);
      if (!parent) {
        roots.push(comment);
        continue;
      }
      if (!repliesOf.has(parent.index)) repliesOf.set(parent.index, []);
      repliesOf.get(parent.index).push(comment);
    }
    for (const replies of repliesOf.values()) {
      /* Replies always read oldest → newest under their parent. */
      replies.sort((a, b) => {
        const byDate = a.date.localeCompare(b.date);
        return byDate !== 0 ? byDate : a.index - b.index;
      });
    }
    const out = [];
    for (const root of roots) {
      out.push(root);
      const replies = repliesOf.get(root.index);
      if (replies) out.push(...replies);
    }
    return out;
  }

  function renderList() {
    const query = listQuery.trim().toLowerCase();
    const sorted = sortComments(comments, listDesc);
    let matched = query
      ? sorted.filter(
          (comment) =>
            comment.content.toLowerCase().includes(query) ||
            comment.name.toLowerCase().includes(query)
        )
      : threadedComments(sorted);

    list.innerHTML = matched.map((comment, index) => messageMarkup(comment, index)).join("");
    listCount.textContent = query
      ? `找到 ${matched.length} 条 / 共 ${comments.length} 条`
      : `共 ${comments.length} 条留言`;

    if (!matched.length) {
      noResults.textContent = comments.length
        ? "没有匹配的留言，换个关键词试试。"
        : "还没有留言，来留下第一句吧。";
    }
    noResults.hidden = matched.length > 0;

    sortLabel.textContent = listDesc ? "时间倒序" : "时间正序";
    sortIcon.innerHTML = icon(listDesc ? "expand_more" : "expand_less", { size: 16 });
    sortButton.setAttribute(
      "aria-label",
      listDesc ? "当前为时间倒序，点击切换为升序" : "当前为时间正序，点击切换为降序"
    );
  }

  function renderAll() {
    renderNotes();
    renderList();
  }

  /* ----------------------------------------------------------------- layers */

  const overlayStack = [];
  const lastFocus = new Map();

  function syncBodyLock() {
    const open = overlayStack.some((overlay) => !overlay.hidden);
    document.body.classList.toggle("is-locked", open);
  }

  function openOverlay(overlay, focusTarget) {
    if (!overlay) return;
    if (!overlayStack.includes(overlay)) overlayStack.push(overlay);
    if (overlay.hidden) {
      lastFocus.set(overlay, document.activeElement);
      overlay.hidden = false;
      // Repaint before adding the class so the spring transition runs.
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
      /* A re-open before the fade ends keeps the dialog on screen. */
      if (overlay.classList.contains("is-open")) return;
      overlay.hidden = true;
      /* The fade is over, so this overlay no longer holds the page: re-evaluate
         the body lock *after* hiding it, otherwise closing the last dialog
         leaves the page stuck with `is-locked` (no scrolling until reload). */
      syncBodyLock();
      const target = lastFocus.get(overlay);
      lastFocus.delete(overlay);
      /* Another dialog is still open on top: leave the focus there. */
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
      panel.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      )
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
    if (!overlay) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeOverlay(overlay);
      return;
    }
    if (event.key !== "Tab") return;
    trapFocus(overlay.querySelector(".wall-modal__panel") || overlay, event);
  }

  /* --------------------------------------------------------------- compose */

  function showError(message) {
    errorNote.textContent = message;
    errorNote.hidden = false;
  }

  function hideError() {
    errorNote.hidden = true;
    errorNote.textContent = "";
  }

  function updateCount() {
    contentCount.textContent = String(contentInput.value.length);
  }

  function setDisplay(on_) {
    draft.display = Boolean(on_);
    displayToggle.setAttribute("aria-checked", draft.display ? "true" : "false");
  }

  function renderReplyChip() {
    if (!replyChip) return;
    const active = draft.replyTo !== null && draft.replyTo !== undefined;
    replyChip.hidden = !active;
    if (!active) {
      replyChipText.textContent = "";
      return;
    }
    replyChipText.innerHTML = `回复 <strong>${escapeHTML(draft.replyName || "")}</strong>：新留言会显示在这条留言下方。`;
  }

  function startReply(target) {
    if (!target) return;
    draft.replyTo = target.parent === null ? target.index : target.parent;
    draft.replyName = target.name;
    renderReplyChip();
    openCompose();
    contentInput.focus({ preventScroll: true });
  }

  function cancelReply() {
    draft.replyTo = null;
    draft.replyName = "";
    renderReplyChip();
  }

  function readForm() {
    draft.name = nameInput.value;
    draft.content = contentInput.value;
    return {
      name: nameInput.value.trim(),
      content: contentInput.value.trim(),
      display: draft.display,
    };
  }

  function openCompose() {
    /* Restore the draft that survived the previous close. */
    nameInput.value = draft.name;
    contentInput.value = draft.content;
    setDisplay(draft.display);
    updateCount();
    renderReplyChip();
    hideError();
    openOverlay(composeModal, nameInput);
  }

  function openPreview() {
    const form = readForm();
    if (!form.name) {
      showError("请填写留言者名称。");
      nameInput.focus();
      return;
    }
    if (!form.content) {
      showError("请填写留言内容。");
      contentInput.focus();
      return;
    }
    hideError();

    const replyTarget =
      draft.replyTo === null || draft.replyTo === undefined
        ? null
        : comments.find((comment) => comment.index === draft.replyTo);
    previewList.innerHTML = messageMarkup(
      {
        id: "preview",
        content: form.content,
        name: form.name,
        dateLabel: formatCnDate(todayISO()),
        parent: replyTarget ? replyTarget.index : null,
        replyToName: replyTarget ? replyTarget.name : "",
      },
      0,
      { reply: false }
    );

    /* The preview covers the compose dialog; the draft stays behind it. */
    openOverlay(previewModal);
  }

  function setSubmitting(value) {
    submitting = value;
    submitButton.disabled = value;
    previewButton.disabled = value;
    submitLabel.textContent = value ? "提交中…" : "提交留言";
  }

  async function submitComment() {
    if (submitting) return;

    const form = readForm();
    if (!form.name) {
      showError("请填写留言者名称。");
      nameInput.focus();
      return;
    }
    if (!form.content) {
      showError("请填写留言内容。");
      contentInput.focus();
      return;
    }
    hideError();
    setSubmitting(true);

    try {
      const response = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          name: form.name,
          content: form.content,
          is_displayed: form.display,
          parent: draft.replyTo === null || draft.replyTo === undefined ? null : draft.replyTo,
        }),
      });

      let payload = null;
      try {
        payload = await response.json();
      } catch (error) {
        payload = null;
      }

      if (!response.ok || !payload || payload.ok !== true) {
        throw new Error(
          payload && payload.error ? String(payload.error) : "提交失败，请稍后再试。"
        );
      }

      draft.name = "";
      draft.content = "";
      cancelReply();
      setDisplay(false);
      nameInput.value = "";
      contentInput.value = "";
      updateCount();

      comments = await loadComments();
      renderAll();

      openOverlay(listModal);
      closeOverlay(composeModal);
      closeOverlay(previewModal);
      highlightComment(payload.comment);
      toast.show("留言已提交", {
        type: "success",
        icon: "check_circle",
        duration: 3200,
      });
    } catch (error) {
      console.warn("[wall] submit failed", error);
      showError(
        error && error.message
          ? String(error.message)
          : "提交失败，请检查网络后重试。"
      );
    } finally {
      setSubmitting(false);
    }
  }

  function highlightComment(target) {
    if (!target) return;
    const wanted = {
      content: String(target.content || "").trim(),
      name: String(target.name || "").trim(),
    };

    let match = null;
    for (const comment of comments) {
      if (comment.content !== wanted.content || comment.name !== wanted.name) continue;
      if (!match || comment.index > match.index) match = comment;
    }
    if (!match) return;

    if (listQuery) {
      listQuery = "";
      searchInput.value = "";
    }
    renderList();

    requestAnimationFrame(() => {
      const item = list.querySelector(`[data-comment-id="${match.id}"]`);
      if (!item) return;
      item.scrollIntoView({
        block: "center",
        behavior: reducedMotion ? "auto" : "smooth",
      });
      item.classList.remove("is-flash");
      void item.offsetWidth;
      item.classList.add("is-flash");
      window.setTimeout(() => item.classList.remove("is-flash"), 2800);
    });
  }

  /* ---------------------------------------------------------------- events */

  on(openListButton, "click", () => openOverlay(listModal));
  on(openComposeButton, "click", openCompose);

  root.querySelectorAll("[data-wall-close]").forEach((element) => {
    on(element, "click", () => closeOverlay(listModal));
  });
  root.querySelectorAll("[data-compose-close]").forEach((element) => {
    on(element, "click", () => {
      readForm();
      closeOverlay(composeModal);
    });
  });
  root.querySelectorAll("[data-preview-close]").forEach((element) => {
    on(element, "click", () => closeOverlay(previewModal));
  });

  on(sortButton, "click", () => {
    listDesc = !listDesc;
    renderList();
  });

  on(searchInput, "input", () => {
    listQuery = searchInput.value;
    renderList();
  });

  on(nameInput, "input", () => {
    draft.name = nameInput.value;
    if (!errorNote.hidden) hideError();
  });

  on(contentInput, "input", () => {
    draft.content = contentInput.value;
    updateCount();
    if (!errorNote.hidden) hideError();
  });

  on(list, "click", (event) => {
    const button = event.target.closest("[data-reply-to]");
    if (!button) return;
    const target = comments.find((comment) => comment.id === button.dataset.replyTo);
    if (target) startReply(target);
  });

  on(root.querySelector("[data-reply-cancel]"), "click", cancelReply);

  on(displayToggle, "click", () => setDisplay(!draft.display));
  on(previewButton, "click", openPreview);
  on(submitButton, "click", submitComment);

  on(document, "keydown", onDocumentKeydown);

  const relayout = debounce(safePlaceNotes, 160);
  on(window, "resize", relayout);

  /* --------------------------------------------------------------- kickoff */

  /* 生僻字所在的字体分包要等页面真的渲染到它才会下载，包到达后这段文字的
     字形宽度会变，贴纸尺寸随之改变。再测一次，把变化吸收进布局里，
     避免贴纸互相压住或者顶出边框。 */
  let fontRelayoutFrame = 0;
  const relayoutOnFonts = () => {
    if (fontRelayoutFrame) return;
    fontRelayoutFrame = requestAnimationFrame(() => {
      fontRelayoutFrame = 0;
      if (!notes.length) return;
      safePlaceNotes();
    });
  };

  if (document.fonts) {
    document.fonts.ready.then(relayoutOnFonts).catch(() => {});
    document.fonts.addEventListener?.("loadingdone", relayoutOnFonts);
  }

  renderAll();
}
