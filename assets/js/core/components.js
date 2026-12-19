/* Shared site chrome: navigation bar, mobile menu, footer, theme switch,
   external-link transition. Everything is rendered from this single module so
   the header and footer only ever need to be edited in one place. */

import {
  $$,
  $,
  on,
  rafThrottle,
  debounce,
  clamp,
  escapeHTML,
  prefersReducedMotion,
} from "./dom.js";
import { theme } from "./theme.js";
import { icon } from "./icons.js";
import { toast } from "./ui.js";
import { SITE } from "./site.js";

const STORAGE_TERMINAL = "ms.terminalUnlocked";
const STORAGE_CURSOR = "ms.cursor";
const STORAGE_NAV = "ms.navActive";

const NAV_TABS = [
  { page: "home", label: "首页", href: "index.html" },
  { page: "status", label: "状态", href: "status.html" },
  { page: "about", label: "关于", href: "about.html" },
  { page: "festival", label: "节日", href: "festival.html" },
];

/* `icon` files live in assets/img/sites/. `color` + `initials` are the reliable
   fallback used when the local icon file is missing or fails to decode. */
const SITES = {
  "rivulet.org.cn": { name: "Rivulet Lab", icon: "rivulet", color: "#2f6fed", initials: "R" },
  "git.rivulet.org.cn": { name: "GitSource", icon: "gitsource", color: "#374151", initials: "G" },
  "okteam.cn": { name: "OK Team", icon: "okteam", color: "#0ea5e9", initials: "OK" },
  "lipus-trw.top": { name: "Lipus Studio", icon: "lipus", color: "#7c3aed", initials: "L" },
  "space.bilibili.com": {
    name: "哔哩哔哩",
    icon: "bilibili",
    brand: "bilibili",
    color: "#fb7299",
    initials: "B",
  },
  "x.com": { name: "X", icon: "x", brand: "x", color: "#111111", initials: "X" },
  "warfr.works": { name: "WARFR", icon: "warfr", color: "#d97706", initials: "W" },
  "hcntgyfwqfu6.feishu.cn": { name: "飞书", icon: "feishu", color: "#3370ff", initials: "F" },
  "wpa.qq.com": { name: "QQ", icon: "qq", color: "#12b7f5", initials: "Q" },
  "github.com": { name: "GitHub", icon: "github", brand: "github", color: "#111111", initials: "G" },
};

const FOOTER_NAV = [
  { label: "本站首页", href: "index.html" },
  { label: "关于小站", href: "about.html" },
  { label: "站主状态", href: "status.html" },
];

const FOOTER_LINKS = [
  { label: "Rivulet Lab", href: "https://rivulet.org.cn", site: "rivulet" },
  { label: "GitSource", href: "https://git.rivulet.org.cn", site: "gitsource" },
  { label: "OK Team", href: "https://okteam.cn", site: "okteam" },
  { label: "Lipus Studio", href: "https://lipus-trw.top", site: "lipus" },
];

const FOOTER_CONTACTS = [
  {
    label: "电子邮箱",
    href: "mailto:2864297054@qq.com",
    icon: "mail",
    external: false,
  },
  {
    label: "QQ",
    href: "https://wpa.qq.com/msgrd?v=3&uin=2864297054&site=qq&menu=yes",
    icon: "qq",
    site: "qq",
  },
  {
    label: "哔哩哔哩",
    href: "https://space.bilibili.com/495059212",
    icon: "bilibili",
    site: "bilibili",
  },
  {
    label: "X",
    href: "https://x.com/macroying",
    icon: "x",
    site: "x",
  },
  {
    label: "GitHub",
    href: SITE.github || "https://github.com/MacroYing",
    icon: "github",
    site: "github",
  },
];

export function terminalUnlocked() {
  try {
    return sessionStorage.getItem(STORAGE_TERMINAL) === "1";
  } catch (err) {
    return false;
  }
}

export function unlockTerminalTab() {
  try {
    sessionStorage.setItem(STORAGE_TERMINAL, "1");
  } catch (err) {
    /* ignore */
  }
  addTerminalTab();
}

export function lockTerminalTab() {
  try {
    sessionStorage.removeItem(STORAGE_TERMINAL);
  } catch (err) {
    /* ignore */
  }
  $(".nav-tab--terminal")?.remove();
  $("[data-terminal-open]")?.remove();
  layoutIndicator();
}

/* -------------------------------------------------------------------------- */
/* Markup                                                                      */
/* -------------------------------------------------------------------------- */

function veilMarkup() {
  // Progressive blur. Every layer owns its own mask and backdrop-filter: an
  // ancestor with mask/overflow/opacity would isolate the backdrop root and
  // kill the blur in Chromium-based browsers, which is exactly what used to
  // happen when the parent .nav-veil carried mask + opacity.
  return `
    <span class="nav-veil__layer" style="--blur: 4px; --fade: 100%"></span>
    <span class="nav-veil__layer" style="--blur: 9px; --fade: 82%"></span>
    <span class="nav-veil__layer" style="--blur: 17px; --fade: 58%"></span>
    <span class="nav-veil__layer" style="--blur: 30px; --fade: 36%"></span>
    <span class="nav-veil__tint"></span>
  `;
}

function terminalTabMarkup() {
  return `<button class="nav-tab nav-tab--terminal is-new" type="button">${icon("terminal", {
    size: 15,
  })}<span>终端</span></button>`;
}

function terminalDrawerItemMarkup() {
  return `<li class="nav-drawer__item" data-drawer-item>
    <button class="nav-drawer__link nav-drawer__link--terminal" type="button" data-terminal-open>
      <span class="nav-drawer__label">终端</span>
      <span class="nav-drawer__icon" aria-hidden="true">${icon("terminal", { size: 20 })}</span>
    </button>
  </li>`;
}

function drawerItemMarkup(tab) {
  return `<li class="nav-drawer__item" data-drawer-item>
    <a class="nav-drawer__link${tab.page === currentPage() ? " is-active" : ""}"
       href="${tab.href}" data-page="${tab.page}">
      <span class="nav-drawer__label">${tab.label}</span>
    </a>
  </li>`;
}

function currentPage() {
  return document.body.dataset.page || "home";
}

function navMarkup(active) {
  const terminal = terminalUnlocked();
  return `
    <header class="site-nav" data-nav>
      <div class="nav-veil" aria-hidden="true">${veilMarkup()}</div>
      <div class="nav-inner container">
        <div class="nav-start">
          <a class="nav-avatar" href="index.html" aria-label="返回首页" title="只送大脑。">
            <img src="assets/img/avatar.jpg" alt="MacroYing 头像" width="36" height="36" />
          </a>
        </div>
        <nav class="nav-center" aria-label="主导航">
          <div class="nav-tabs">
            <span class="nav-tab-indicator" aria-hidden="true"></span>
            ${NAV_TABS.map(
              (tab) => `
              <a class="nav-tab${tab.page === active ? " is-active" : ""}" href="${tab.href}" data-page="${tab.page}">${tab.label}</a>
            `
            ).join("")}
            ${terminal ? terminalTabMarkup() : ""}
          </div>
        </nav>
        <div class="nav-end">
          <button class="nav-theme" type="button" data-theme-toggle aria-label="切换深浅色模式">
            ${icon(theme.isDark ? "light_mode" : "dark_mode", { size: 18 })}
          </button>
          <button class="nav-burger" type="button" data-nav-open aria-label="打开菜单"
            aria-expanded="false" aria-controls="nav-drawer">
            <span class="nav-burger__line" aria-hidden="true"></span>
            <span class="nav-burger__line" aria-hidden="true"></span>
          </button>
        </div>
      </div>
      <div class="nav-drawer" id="nav-drawer" data-nav-drawer aria-hidden="true">
        <div class="nav-drawer__inner">
          <nav class="nav-drawer__nav" aria-label="移动端主导航">
            <ul class="nav-drawer__list">
              ${NAV_TABS.map((tab) => drawerItemMarkup(tab)).join("")}
              ${terminal ? terminalDrawerItemMarkup() : ""}
            </ul>
          </nav>
          <p class="nav-drawer__foot">
            <span>${SITE.name}</span>
            <span class="nav-drawer__version">v${SITE.version}</span>
          </p>
        </div>
      </div>
    </header>
  `;
}

function runDays() {
  const parts = String(SITE.launchedAt || "2026-11-08")
    .split("-")
    .map(Number);
  const start = Date.UTC(parts[0] || 2026, (parts[1] || 11) - 1, parts[2] || 8);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(1, Math.floor((today - start) / 86400000) + 1);
}

function footerMarkup() {
  return `
    <footer class="site-footer" id="site-footer">
      <div class="footer-inner container">
        <div class="footer-dots" aria-hidden="true"><canvas></canvas></div>
        <p class="footer-motto">Send cerebra only.</p>
        <div class="footer-grid">
          <div class="footer-col">
            <h3 class="footer-col-title">全站导航</h3>
            <ul class="footer-list">
              ${FOOTER_NAV.map(
                (item) => `<li><a class="footer-link" href="${item.href}">${item.label}</a></li>`
              ).join("")}
              <li>
                <button class="footer-link footer-link--donate" type="button" data-donate>
                  <span class="footer-link__text">赞助站主</span>
                </button>
              </li>
            </ul>
          </div>
          <div class="footer-col">
            <h3 class="footer-col-title">友情链接</h3>
            <ul class="footer-list">
              ${FOOTER_LINKS.map(
                (item) => `
                <li><a class="footer-link" href="${item.href}" data-site="${item.site}">
                  <span class="footer-link__text">${item.label}</span>
                </a></li>`
              ).join("")}
            </ul>
          </div>
          <div class="footer-col">
            <h3 class="footer-col-title">联系/探索</h3>
            <ul class="footer-list">
              ${FOOTER_CONTACTS.map(
                (item) => `
                <li><a class="footer-link" href="${item.href}"${
                  item.site ? ` data-site="${item.site}"` : ""
                }${item.external ? ' data-no-transition="1"' : ""}>
                  ${icon(item.icon, { size: 17 })}<span class="footer-link__text">${item.label}</span>
                </a></li>`
              ).join("")}
            </ul>
          </div>
        </div>
        <div class="footer-bottom">
          <span class="footer-uptime">本站已稳定运行 <span data-run-days>${runDays()}</span> 天</span>
          <span class="footer-copyright">©MacroYing ${new Date().getFullYear()}</span>
        </div>
      </div>
    </footer>
  `;
}

/* -------------------------------------------------------------------------- */
/* Navigation indicator (FLIP: animates from the previous tab position)        */
/* -------------------------------------------------------------------------- */

let indicatorPrev = null;
let indicatorFirst = true;

function readStorage(key) {
  try {
    return sessionStorage.getItem(key);
  } catch (err) {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    sessionStorage.setItem(key, value);
  } catch (err) {
    /* ignore */
  }
}

function indicatorGeometry(tabs) {
  const active = $(".nav-tab.is-active", tabs);
  if (!active) return null;
  const host = tabs.getBoundingClientRect();
  const rect = active.getBoundingClientRect();
  return {
    page: active.dataset.page || "",
    x: rect.left - host.left - tabs.clientLeft + tabs.scrollLeft,
    w: rect.width,
  };
}

function tabGeometry(tabs, page) {
  const tab = $(`.nav-tab[data-page="${page}"]`, tabs);
  if (!tab) return null;
  const host = tabs.getBoundingClientRect();
  const rect = tab.getBoundingClientRect();
  const x = rect.left - host.left - tabs.clientLeft + tabs.scrollLeft;
  return { x, w: rect.width };
}

function layoutIndicator() {
  const tabs = $(".nav-tabs");
  const indicator = $(".nav-tab-indicator");
  if (!tabs || !indicator) return;
  const next = indicatorGeometry(tabs);
  if (!next) {
    indicator.classList.remove("is-ready");
    return;
  }

  let from = indicatorPrev;
  if (indicatorFirst) {
    indicatorFirst = false;
    const oldPage = readStorage(STORAGE_NAV);
    if (oldPage && oldPage !== next.page) {
      const old = tabGeometry(tabs, oldPage);
      if (old && old.w > 1) from = old;
    }
    writeStorage(STORAGE_NAV, next.page);
  }
  if (next.w < 1) {
    indicator.style.width = "0px";
    indicator.style.transform = "translateX(0px)";
    return;
  }

  indicator.style.width = `${next.w}px`;
  indicator.style.transform = `translateX(${next.x}px)`;

  const deltaX = from ? from.x - next.x : 0;
  const scaleX = from && next.w > 0 ? from.w / next.w : 1;
  const moved = from && (Math.abs(deltaX) > 0.5 || Math.abs(scaleX - 1) > 0.01);
  if (moved && !prefersReducedMotion()) {
    indicator.animate(
      [
        { transform: `translateX(${next.x + deltaX}px) scaleX(${scaleX})` },
        { transform: `translateX(${next.x}px) scaleX(1)` },
      ],
      {
        duration: 520,
        easing: "cubic-bezier(0.34, 1.56, 0.64, 1)",
        fill: "none",
      }
    );
  }

  indicatorPrev = next;
  indicator.classList.add("is-ready");
}

function setThemeIcon() {
  const btn = $("[data-theme-toggle]");
  if (!btn) return;
  btn.innerHTML = icon(theme.isDark ? "light_mode" : "dark_mode", { size: 18 });
  btn.setAttribute("aria-label", theme.isDark ? "切换到浅色模式" : "切换到深色模式");
}

function terminalButtonMarkup() {
  return `<button class="nav-tab nav-tab--terminal is-new" type="button">${icon("terminal", {
    size: 15,
  })}<span>终端</span></button>`;
}

function bindTerminalTab(button) {
  if (!button || button.dataset.terminalBound === "1") return;
  button.dataset.terminalBound = "1";
  button.addEventListener("click", () => {
    import("./terminal.js").then(({ terminal }) => terminal.open());
  });
}

function addTerminalTab() {
  const tabs = $(".nav-tabs");
  if (!tabs) return;
  // The terminal is a hidden extra: only surface it once the visitor has
  // unlocked it (sessionStorage), never in the default navigation.
  if (terminalUnlocked()) {
    let button = $(".nav-tab--terminal", tabs);
    if (!button) {
      tabs.insertAdjacentHTML("beforeend", terminalTabMarkup());
      button = $(".nav-tab--terminal", tabs);
    }
    bindTerminalTab(button);
    const drawerList = $(".nav-drawer__list");
    if (drawerList && !$("[data-terminal-open]", drawerList)) {
      drawerList.insertAdjacentHTML("beforeend", terminalDrawerItemMarkup());
    }
  }
  layoutIndicator();
}

/* -------------------------------------------------------------------------- */
/* Mobile drawer                                                               */
/* -------------------------------------------------------------------------- */

let drawerOpen = false;
let focusBeforeDrawer = null;

function drawerFocusables(drawer) {
  return $$('a[href], button:not([disabled])', drawer).filter(
    (el) => el.offsetParent !== null || el === drawer
  );
}

function openDrawer() {
  const nav = $(".site-nav");
  const drawer = $("[data-nav-drawer]");
  const burger = $("[data-nav-open]");
  if (!nav || !drawer || drawerOpen) return;
  drawerOpen = true;
  focusBeforeDrawer = document.activeElement;
  nav.classList.add("is-menu-open");
  drawer.classList.add("is-open");
  drawer.setAttribute("aria-hidden", "false");
  burger?.setAttribute("aria-expanded", "true");
  document.body.classList.add("is-locked");
}

function closeDrawer({ restoreFocus = true } = {}) {
  const nav = $(".site-nav");
  const drawer = $("[data-nav-drawer]");
  const burger = $("[data-nav-open]");
  if (!nav || !drawer || !drawerOpen) return;
  drawerOpen = false;
  nav.classList.remove("is-menu-open");
  drawer.classList.remove("is-open");
  drawer.setAttribute("aria-hidden", "true");
  burger?.setAttribute("aria-expanded", "false");
  document.body.classList.remove("is-locked");
  if (restoreFocus) {
    const target = focusBeforeDrawer instanceof HTMLElement ? focusBeforeDrawer : burger;
    window.setTimeout(() => target?.focus({ preventScroll: true }), 60);
  }
  focusBeforeDrawer = null;
}

function initDrawer() {
  const drawer = $("[data-nav-drawer]");
  if (!drawer) return;

  $("[data-nav-open]")?.addEventListener("click", () => {
    if (drawerOpen) closeDrawer();
    else openDrawer();
  });

  drawer.addEventListener("click", (event) => {
    const terminal = event.target.closest("[data-terminal-open]");
    if (terminal) {
      event.preventDefault();
      closeDrawer({ restoreFocus: false });
      import("./terminal.js").then(({ terminal: term }) => term.open());
      return;
    }
    if (event.target.closest("a[href]")) {
      // A real navigation is starting; don't try to restore focus afterwards.
      closeDrawer({ restoreFocus: false });
    }
  });

  on(document, "keydown", (event) => {
    if (!drawerOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeDrawer();
      return;
    }
    if (event.key !== "Tab") return;
    const focusables = drawerFocusables(drawer);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  const wide = window.matchMedia("(min-width: 721px)");
  const onChange = (event) => {
    if (event.matches) closeDrawer({ restoreFocus: false });
  };
  if (wide.addEventListener) wide.addEventListener("change", onChange);
  else wide.addListener(onChange);
}

/* -------------------------------------------------------------------------- */
/* External link transition                                                    */
/* -------------------------------------------------------------------------- */

function siteMeta(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return SITES[host] || { name: host, icon: null };
  } catch (err) {
    return { name: "外部网站", icon: null };
  }
}

function initialsMarkup(meta) {
  const initials = escapeHTML(meta.initials || (meta.name || "?").slice(0, 1).toUpperCase());
  const color = meta.color || "var(--accent)";
  return `<span class="page-transition__initial" style="--site-color:${color}">${initials}</span>`;
}

function iconMarkup(meta) {
  if (meta.brand) {
    const brand = icon(meta.brand, { size: 36 });
    if (brand) return `<span class="page-transition__brand">${brand}</span>`;
  }
  if (meta.icon) {
    return `<img src="assets/img/sites/${meta.icon}.png" alt="" loading="eager" width="44" height="44" data-site-icon />`;
  }
  return initialsMarkup(meta);
}

/* A broken/missing local icon must never leave an empty hole in the overlay. */
function wireIconFallback(container, meta) {
  const img = container.querySelector("img[data-site-icon]");
  if (!img) return;
  img.addEventListener(
    "error",
    () => {
      container.innerHTML = initialsMarkup(meta);
    },
    { once: true }
  );
}

let backdropFilterSupport = null;
function supportsBackdropFilter() {
  if (backdropFilterSupport !== null) return backdropFilterSupport;
  try {
    backdropFilterSupport = Boolean(
      window.CSS &&
        CSS.supports &&
        (CSS.supports("backdrop-filter", "blur(2px)") ||
          CSS.supports("-webkit-backdrop-filter", "blur(2px)"))
    );
  } catch (err) {
    backdropFilterSupport = false;
  }
  return backdropFilterSupport;
}

function ensureTransition() {
  let overlay = $(".page-transition");
  if (overlay) return overlay;
  overlay = document.createElement("div");
  overlay.className = "page-transition";
  overlay.setAttribute("aria-hidden", "true");
  overlay.innerHTML = `
    <div class="page-transition__veil"></div>
    <div class="page-transition__card">
      <span class="page-transition__icon"></span>
      <span class="page-transition__label"></span>
      <span class="page-transition__host"></span>
    </div>
  `;
  document.body.appendChild(overlay);

  // Frosted card when supported; otherwise an opaque card + denser veil so the
  // overlay still reads as a deliberate transition instead of see-through clutter.
  const card = overlay.querySelector(".page-transition__card");
  const veil = overlay.querySelector(".page-transition__veil");
  if (card) {
    if (supportsBackdropFilter()) {
      card.style.webkitBackdropFilter = "blur(22px) saturate(160%)";
      card.style.backdropFilter = "blur(22px) saturate(160%)";
    } else {
      card.style.background = "var(--surface)";
      if (veil) veil.style.opacity = "0.9";
    }
  }
  return overlay;
}

function isExternal(href) {
  if (!href) return false;
  if (href.startsWith("mailto:") || href.startsWith("tel:") || href.startsWith("javascript:")) {
    return false;
  }
  if (!/^https?:\/\//i.test(href)) return false;
  try {
    return new URL(href).host !== location.host;
  } catch (err) {
    return false;
  }
}

function finishTransition() {
  document.body.classList.remove("is-leaving");
  const overlay = $(".page-transition");
  if (overlay) overlay.classList.remove("is-on");
}

function initExternalLinks() {
  document.addEventListener("click", (event) => {
    const anchor = event.target.closest("a[href]");
    if (!anchor) return;
    if (event.defaultPrevented) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    if (anchor.hasAttribute("download") || anchor.dataset.noTransition) return;
    const href = anchor.getAttribute("href");
    if (!isExternal(href)) return;
    event.preventDefault();

    const meta = siteMeta(href);
    const overlay = ensureTransition();
    const iconBox = overlay.querySelector(".page-transition__icon");
    iconBox.innerHTML = iconMarkup(meta);
    wireIconFallback(iconBox, meta);
    overlay.querySelector(".page-transition__label").textContent = meta.name;
    overlay.querySelector(".page-transition__host").textContent = new URL(href).host;

    document.body.classList.add("is-leaving");
    overlay.classList.add("is-on");
    const delay = 720;
    setTimeout(() => {
      location.href = href;
    }, delay);
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) finishTransition();
  });
}

/* -------------------------------------------------------------------------- */
/* Footer dot-matrix strip + live uptime counter                               */
/* -------------------------------------------------------------------------- */

function initFooterDots() {
  const canvas = $(".footer-dots canvas");
  if (!canvas) return;
  import("./dotmatrix.js")
    .then((mod) => {
      if (typeof mod.createFooterStrip === "function") mod.createFooterStrip(canvas);
      else console.warn("[chrome] dotmatrix.createFooterStrip missing");
    })
    .catch((err) => console.warn("[chrome] footer dots unavailable", err));
}

function refreshRunDays() {
  const el = $("[data-run-days]");
  if (el) el.textContent = String(runDays());
}

function initRunDays() {
  refreshRunDays();
  // Roll the counter over just after local midnight, and whenever the tab
  // becomes visible again (phones suspend timers aggressively).
  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
  const delay = Math.max(1000, tomorrow.getTime() - now.getTime());
  window.setTimeout(() => {
    refreshRunDays();
    initRunDays();
  }, delay);
  on(document, "visibilitychange", () => {
    if (!document.hidden) refreshRunDays();
  });
}

/* -------------------------------------------------------------------------- */
/* Bottom dock auto-mount (status / about pages)                               */
/* -------------------------------------------------------------------------- */

function ensureDockStyles() {
  if (document.querySelector('link[href*="dock.css"]')) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "assets/css/dock.css";
  document.head.appendChild(link);
}

function mountDock() {
  const page = document.body.dataset.page || "home";
  if (page !== "home" && page !== "status" && page !== "about") return;
  if ($("[data-dock]")) return;
  ensureDockStyles();
  import("../home/dock.js")
    .then((mod) => mod.init())
    .catch((err) => console.warn("[chrome] dock unavailable", err));
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                  */
/* -------------------------------------------------------------------------- */

export function mountChrome() {
  if ($(".site-nav")) return;
  const active = currentPage();
  document.body.insertAdjacentHTML("afterbegin", navMarkup(active));
  document.body.insertAdjacentHTML("beforeend", footerMarkup());
  initFooterDots();
}

export function initChrome() {
  setThemeIcon();
  const activeTab = $(".nav-tab.is-active");
  if (activeTab && activeTab.getAttribute("href") && document.body.dataset.page === activeTab.dataset.page) {
    activeTab.addEventListener("click", (event) => {
      event.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }
  addTerminalTab();
  layoutIndicator();
  document.fonts?.ready.then(layoutIndicator).catch(() => {});
  window.addEventListener("resize", debounce(layoutIndicator, 100));
  window.addEventListener("load", layoutIndicator);

  const nav = $(".site-nav");
  const onScroll = rafThrottle(() => {
    const value = clamp(window.scrollY / 110, 0, 1);
    nav?.style.setProperty("--nav-veil-opacity", value.toFixed(3));
    document.body.classList.toggle("is-scrolled", window.scrollY > 8);
  });
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  const themeButton = $("[data-theme-toggle]");
  themeButton?.addEventListener("click", () => {
    theme.toggle();
    setThemeIcon();
    const svg = themeButton.querySelector("svg");
    svg?.classList.add("theme-icon-enter");
    themeButton.classList.add("theme-icon-enter");
  });
  theme.onChange(() => {
    setThemeIcon();
    layoutIndicator();
    // re-render footer dot screen colours through a theme event
    window.dispatchEvent(new CustomEvent("chrome:theme"));
  });

  initExternalLinks();
  initDrawer();
  initRunDays();
  mountDock();

  // keep the indicator aligned when the tabs change size (font swap, etc.)
  if (document.fonts?.addEventListener) {
    document.fonts.addEventListener("loadingdone", layoutIndicator);
  }

  // expose small helpers for page modules
  window.MS = window.MS || {};
  window.MS.chrome = {
    layoutIndicator,
    unlockTerminalTab,
    terminalUnlocked,
    toast,
  };
  return window.MS.chrome;
}

export { NAV_TABS, SITES, STORAGE_CURSOR, STORAGE_TERMINAL };
