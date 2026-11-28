/* About page — version widget (dot-matrix screen background) + preferences +
   JSON-backed changelog with typed labels + donate entry. */

import { on, isTouchDevice } from "../core/dom.js";
import { toast } from "../core/ui.js";
import { cursor } from "../core/cursor.js";
import { theme } from "../core/theme.js";
import { icon } from "../core/icons.js";
import { unlockTerminalTab } from "../core/components.js";
/* Release-tagged URL: module imports are not cache-busted by the host, so this
   tag must match ASSET_VERSION in boot.js on every release. */
import { SITE } from "../core/site.js?v=0.3.4";

const CHANGELOG_URL = "changelog.json";
const TAGS = ["新增", "改动", "优化", "修复"];
const THEME_MODES = [
  { value: "light", label: "亮色" },
  { value: "dark", label: "暗色" },
  { value: "system", label: "跟随系统" },
];
/* Hidden terminal entry: five quick taps on the version chip unlock it. */
const VERSION_TAPS = 5;
const TAP_WINDOW = 1600;

const FALLBACK_RELEASES = [
  {
    version: SITE.version,
    date: SITE.buildDate,
    badge: "最新版本",
    summary: "本次更新的详细日志暂时无法读取，请刷新页面重试。",
    changes: [
      { type: "修复", text: "更新日志数据文件未能加载，页面其余内容不受影响。" },
    ],
  },
];

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizedType(type) {
  return TAGS.includes(type) ? type : "改动";
}

function releaseMarkup(release) {
  const changes = Array.isArray(release.changes) ? release.changes : [];
  const badge = release.badge
    ? `<span class="release__badge">${escapeHtml(release.badge)}</span>`
    : "";
  return `
    <article class="release" data-version="${escapeHtml(release.version)}" id="release-${escapeHtml(release.version)}">
      <div class="release__head">
        <h3 class="release__version mono">
          v${escapeHtml(release.version)}<span class="release__sep" aria-hidden="true">·</span>${escapeHtml(release.date)}
        </h3>
        ${badge}
      </div>
      ${release.summary ? `<p class="release__intro">${escapeHtml(release.summary)}</p>` : ""}
      <ul class="release__list">
        ${changes
          .map((change) => {
            const type = normalizedType(change.type);
            return `
          <li class="release__change">
            <span class="release-tag" data-type="${type}">${type}</span>
            <span class="release__text">${escapeHtml(change.text)}</span>
          </li>`;
          })
          .join("")}
      </ul>
    </article>
  `;
}

function view() {
  return `
    <div class="about-page page-enter">
      <section class="about-card" aria-labelledby="about-title">
        <div class="about-card__head">
          <img
            class="about-card__icon"
            src="assets/img/avatar.jpg"
            alt="MacroYing 的站点图标"
            width="112"
            height="112"
            decoding="async"
          />
          <div class="about-card__id">
            <h1 class="about-card__name" id="about-title">${SITE.name}</h1>
            <p class="about-card__motto">${SITE.motto.toUpperCase()}</p>
          </div>
          <span class="about-card__chip">本次更新</span>
        </div>

        <dl class="about-card__meta">
          <div class="about-row">
            <dt>当前版本</dt>
            <dd><span class="about-card__version mono" data-version-tap>v${SITE.version}</span></dd>
          </div>
          <div class="about-row">
            <dt>构建日期</dt>
            <dd class="mono">${SITE.buildDate}</dd>
          </div>
        </dl>

        <div class="about-card__foot">
          <span class="about-card__foot-note">如果这个小站让你停留了一会儿</span>
          <button class="about-donate" type="button" data-donate>
            <span>赞助站主</span>${icon("arrow_forward", { size: 15 })}
          </button>
        </div>
      </section>

      <section class="about-section" aria-labelledby="settings-title">
        <header class="about-head">
          <p class="section-eyebrow">Settings</p>
          <h2 class="section-title" id="settings-title">设置</h2>
          <p class="section-desc">以下设置仅保存在当前浏览器中，更换设备后将恢复默认值。</p>
        </header>

        <div class="settings-panel">
          <div class="setting">
            <div class="setting__text">
              <p class="setting__title" id="theme-setting-title">亮/暗色模式</p>
              <p class="setting__desc">
                在亮色、暗色之间手动切换，或跟随系统的外观设置自动变化。
              </p>
            </div>
            <div
              class="theme-slider"
              data-theme-slider
              data-mode="${theme.mode}"
              role="radiogroup"
              aria-labelledby="theme-setting-title"
            >
              <span class="theme-slider__thumb" aria-hidden="true"></span>
              ${THEME_MODES.map(
                (item) => `<button
                class="theme-slider__option"
                type="button"
                role="radio"
                aria-checked="${theme.mode === item.value ? "true" : "false"}"
                data-theme-mode="${item.value}"
              >${item.label}</button>`
              ).join("")}
            </div>
          </div>

          <div class="setting">
            <div class="setting__text">
              <p class="setting__title" id="cursor-setting-title">自定义鼠标光标</p>
              <p class="setting__desc">
                以跟随指针的毛玻璃光标替代系统指针。如不需要，可随时关闭并恢复系统默认样式。
              </p>
              <p class="setting__note" data-touch-note hidden>
                当前设备为触屏设备，此设置不会生效。
              </p>
            </div>
            <button
              class="switch"
              type="button"
              role="switch"
              aria-checked="${cursor.enabled ? "true" : "false"}"
              aria-labelledby="cursor-setting-title"
              data-cursor-switch
            >
              <span class="switch__thumb" aria-hidden="true"></span>
            </button>
          </div>
        </div>
      </section>

      <section class="about-section" aria-labelledby="changelog-title">
        <header class="about-head">
          <p class="section-eyebrow">Changelog</p>
          <h2 class="section-title" id="changelog-title">更新日志</h2>
          <p class="section-desc">按版本倒序记录新增、改动、优化与修复。</p>
        </header>

        <div class="release-list" data-releases aria-live="polite">
          <p class="release-loading">正在读取更新日志…</p>
        </div>
      </section>

      <p class="about-note">留言通过 api/comment.php 云函数写入 data/comments.json，其余内容均为静态页面；偏好设置存于当前浏览器。</p>
    </div>
  `;
}

/* -------------------------------------------------------------------------- */
/* Changelog                                                                   */
/* -------------------------------------------------------------------------- */

async function loadChangelog(host) {
  let releases = FALLBACK_RELEASES;
  try {
    const response = await fetch(CHANGELOG_URL, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (Array.isArray(data?.releases) && data.releases.length) {
      releases = data.releases;
    }
  } catch (err) {
    console.warn("[about] changelog unavailable, using fallback", err);
  }
  host.innerHTML = releases.map(releaseMarkup).join("");
  document.dispatchEvent(new CustomEvent("about:changelog", { detail: { releases } }));
}

/* -------------------------------------------------------------------------- */
/* Theme slider (亮色 / 暗色 / 跟随系统)                                        */
/* -------------------------------------------------------------------------- */

function initThemeSetting(root) {
  const slider = root.querySelector("[data-theme-slider]");
  if (!slider) return;

  const options = Array.from(slider.querySelectorAll("[data-theme-mode]"));

  const sync = () => {
    const active = theme.mode;
    slider.dataset.mode = active;
    options.forEach((option) => {
      option.setAttribute("aria-checked", option.dataset.themeMode === active ? "true" : "false");
    });
  };

  sync();
  options.forEach((option) => {
    on(option, "click", () => {
      theme.set(option.dataset.themeMode);
      sync();
    });
  });

  /* The nav bar toggle changes the mode behind our back: keep in sync. */
  theme.onChange(sync);

  slider.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const current = options.findIndex((option) => option.dataset.themeMode === theme.mode);
    const step = event.key === "ArrowRight" ? 1 : -1;
    const next = options[(current + step + options.length) % options.length];
    if (!next) return;
    theme.set(next.dataset.themeMode);
    sync();
    next.focus({ preventScroll: true });
  });
}

/* -------------------------------------------------------------------------- */
/* Hidden terminal entry — tap the version chip five times                    */
/* -------------------------------------------------------------------------- */

function initVersionTaps(root) {
  const chip = root.querySelector("[data-version-tap]");
  if (!chip) return;

  let taps = 0;
  let last = 0;

  const unlock = async () => {
    unlockTerminalTab();
    toast.show("调试终端已开启", { type: "terminal" });
    try {
      const { terminal } = await import("../core/terminal.js");
      terminal.open();
    } catch (err) {
      console.warn("[about] terminal unavailable", err);
    }
  };

  on(chip, "click", () => {
    const now = performance.now();
    taps = now - last > TAP_WINDOW ? 1 : taps + 1;
    last = now;
    if (taps < VERSION_TAPS) return;
    taps = 0;
    unlock();
  });
}

/* -------------------------------------------------------------------------- */
/* Custom cursor switch                                                        */
/* -------------------------------------------------------------------------- */

function initCursorSetting(root) {
  const toggle = root.querySelector("[data-cursor-switch]");
  const touchNote = root.querySelector("[data-touch-note]");

  if (touchNote && isTouchDevice()) touchNote.hidden = false;
  if (!toggle) return;

  const sync = () => {
    toggle.setAttribute("aria-checked", cursor.enabled ? "true" : "false");
  };

  sync();

  on(toggle, "click", () => {
    const next = !cursor.enabled;
    cursor.setEnabled(next);
    sync();
    toast.show(next ? "自定义光标已开启。" : "自定义光标已关闭，恢复系统指针。", {
      type: next ? "success" : "info",
      icon: next ? "check_circle" : "mouse",
      duration: 2400,
    });
  });
}

/* -------------------------------------------------------------------------- */
/* Entry                                                                       */
/* -------------------------------------------------------------------------- */

export function init() {
  const mount = document.getElementById("about-mount");
  if (!mount) return;

  mount.innerHTML = view();
  initThemeSetting(mount);
  initCursorSetting(mount);
  initVersionTaps(mount);
  const releases = mount.querySelector("[data-releases]");
  if (releases) loadChangelog(releases);
}
