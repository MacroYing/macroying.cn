/* Bottom dock — floating BGM player + section / version navigator.
 *
 * Pages (auto-mounted by core/components.js for status & about, by the home
 * page module for home):
 *   home   — two states. At the top the bar shows track info + the circular
 *            play/progress button; after ~75% of #intro leaves the viewport it
 *            morphs into the compact bar (current section + album cover).
 *            The section button expands a section menu upward.
 *   status — always compact: BGM player with the album cover.
 *   about  — v0.3.1: starts as the home-style player (state A: cover + track +
 *            circular progress button). Once the changelog covers ~3/4 of the
 *            viewport it morphs into the compact bar whose left button is the
 *            “版本目录” (label = the version currently in view). Scrolling back
 *            up morphs it back into the player.
 *
 * Concentric geometry (exact — see dock.css)
 * ------------------------------------------
 *   State A: bar height 72px, border 1px → content 70px; album side 52px,
 *            gap = 9px on every edge; bar radius R = 26px;
 *            album radius = R − gap = 17px.
 *   State B: bar height 68px, content 66px; album 52px, gap = 7px;
 *            bar radius R = 24px; album radius = R − gap = 17px.
 *   The album therefore keeps the same 17px radius in both states — a rounded
 *   rectangle whose corners are exactly R_outer − gap from the dock frame. It is
 *   never scaled, so the FLIP between states is a pure translation.
 *   v0.4.0: there is a single play key for every state. It FLIPs from the
 *   right-hand ring position (state A) onto the album cover (states B / menu)
 *   with the same spring/duration as the album, so playback control never
 *   disappears and reappears. The cover itself has no border or ring.
 *
 * The single shared `audio` singleton from ../core/audio.js is the only audio
 * source. Nothing starts playing on load — playback always needs a gesture.
 */

import {
  $,
  $$,
  on,
  rafThrottle,
  debounce,
  clamp,
  escapeHTML,
  prefersReducedMotion,
} from "../core/dom.js";
import { audio } from "../core/audio.js";
import { icon } from "../core/icons.js";

const TRACK = { title: "Shape of You", artist: "Ed Sheeran" };

const MORPH_MS = 640;
const SPRING = "cubic-bezier(0.34, 1.56, 0.64, 1)";
const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
const COMPACT_RATIO = 0.75; // ~75% of #intro above the viewport top
const BROWSE_ENTER = 0.75; // changelog covers ≥75% of the viewport → version dir
const BROWSE_EXIT = 0.58;
const HINT_KEY = "ms.musicHintSeen";

const RING_RADIUS = 21; // 42px ring inside the 48px button
const RING_CIRC = 2 * Math.PI * RING_RADIUS;
const ALBUM_SIZE = 52; // square cover side — identical in both states

let root = null;
let bar = null;
let album = null;
let albumImg = null;
let slotA = null;
let slotB = null;
let sectionBtn = null;
let sectionLabel = null;
let pageLabel = null;
let menu = null;
let playBtn = null;
let playIcon = null;
let playBar = null;
let slotPlayA = null;
let slotPlayB = null;
let trackTitle = null;
let trackArtist = null;
let floatTitle = null;
let floatArtist = null;
let hintEl = null;
let hintIcon = null;
let hintText = null;

let PAGE = "home";
let sections = [];
let tabs = [];
let currentSectionId = "";
let pendingSection = null;
let state = "a";
let mounted = false;
// Width and height morph as two WAAPI animations so the height can switch to a
// non-overshooting curve while shrinking (the album is clipped by the bar, so a
// spring undershoot would visibly cut its edges).
let barAnimations = [];
let hintTimer = 0;
let pendingSeek = null; // scrub target captured before metadata was available
let browseMode = false;
let menuScrollY = 0; // scroll position captured when the menu opened
let releases = [];
let releasesBuilt = 0;
let spyRetries = 0;
let aboutObserver = null;

const scrub = {
  active: false,
  moved: false,
  ignoreClick: false,
  ratio: -1,
  pointerId: -1,
  startX: 0,
  startY: 0,
};

/* -------------------------------------------------------------------------- */
/* Markup                                                                      */
/* -------------------------------------------------------------------------- */

function sectionTabMarkup(section, index) {
  return `<a class="dock-tab" href="#${section.id}" data-target="${section.id}">
    <span class="dock-tab__index" aria-hidden="true">${String(index + 1).padStart(2, "0")}</span>
    <span class="dock-tab__label">${escapeHTML(section.name)}</span>
  </a>`;
}

function template() {
  const tabMarkup = sections.map(sectionTabMarkup).join("");

  return `
    <div class="dock-bar" data-dock-bar>
      <div class="dock-row dock-row--a" data-row-a>
        <span class="dock-slot dock-slot--a" data-slot-a aria-hidden="true"></span>
        <div class="dock-meta">
          <p class="dock-meta__title" data-track-title>${escapeHTML(TRACK.title)}</p>
          <p class="dock-meta__artist" data-track-artist>${escapeHTML(TRACK.artist)}</p>
        </div>
        <span class="dock-slot dock-slot--play" data-slot-play-a aria-hidden="true"></span>
      </div>

      <div class="dock-row dock-row--b" data-row-b>
        <div class="dock-lead">
          <span class="dock-page-label" data-page-label></span>
          <button class="dock-section" type="button" data-section-btn aria-expanded="false" aria-controls="dock-menu">
            <span class="dock-section__label" data-section-label>Intro</span>
            <span class="dock-chevron" aria-hidden="true">${icon("chevron_right", { size: 18 })}</span>
          </button>
        </div>
        <div class="dock-cover-area">
          <span class="dock-slot dock-slot--b" data-slot-b aria-hidden="true"></span>
        </div>
      </div>

      <nav class="dock-menu" id="dock-menu" data-menu aria-label="页面章节">${tabMarkup}</nav>

      <div class="dock-album" data-album>
        <div class="dock-disc" data-disc>
          <img class="dock-disc__img" data-album-img src="assets/img/album.jpg"
            alt="${escapeHTML(TRACK.title)} 专辑封面" width="720" height="720" draggable="false" />
          <!-- v0.4.0: no frame around the cover; the shared play key lands
               here when the dock is compact. -->
          <div class="dock-disc__overlay" data-disc-overlay>
            <span class="dock-slot dock-slot--cover" data-slot-play-b aria-hidden="true"></span>
          </div>
        </div>
      </div>

      <!-- v0.4.0: ONE play control for both dock states. It FLIPs from the
           right-hand ring of the player (state A) onto the album cover
           (states B / menu) instead of two buttons swapping abruptly. -->
      <button class="dock-play" type="button" data-play aria-label="播放背景音乐" aria-pressed="false">
        <span class="dock-play__inner">
          <svg class="dock-play__ring" viewBox="0 0 48 48" aria-hidden="true">
            <circle class="dock-play__track" cx="24" cy="24" r="${RING_RADIUS}"></circle>
            <circle class="dock-play__bar" cx="24" cy="24" r="${RING_RADIUS}" data-play-bar></circle>
          </svg>
          <span class="dock-play__icon" data-play-icon></span>
        </span>
      </button>
    </div>

    <div class="dock-hint" data-hint role="status" aria-live="polite" aria-hidden="true">
      <span class="dock-hint__icon" data-hint-icon aria-hidden="true"></span>
      <span class="dock-hint__text" data-hint-text></span>
    </div>

    <div class="dock-float" data-float aria-hidden="true">
      <span class="dock-float__title" data-float-title></span>
      <span class="dock-float__artist" data-float-artist></span>
    </div>
  `;
}

/* -------------------------------------------------------------------------- */
/* Album placement (FLIP between the two slots)                                */
/* -------------------------------------------------------------------------- */

function isMorphing() {
  return barAnimations.length > 0;
}

function stopMorph() {
  const running = barAnimations;
  barAnimations = [];
  running.forEach((animation) => animation.cancel());
}

function activeSlot() {
  return state === "a" ? slotA : slotB;
}

function positionAlbum(immediate = false) {
  if (!album || !bar) return;
  // While the bar's size animation is running the album's target has already
  // been set for the new state; re-measuring would read a mid-flight rect.
  if (isMorphing()) {
    if (immediate) {
      window.setTimeout(() => {
        if (!isMorphing()) positionAlbum(true);
      }, MORPH_MS + 60);
    }
    return;
  }
  const barRect = bar.getBoundingClientRect();
  const style = getComputedStyle(bar);
  const borderLeft = parseFloat(style.borderLeftWidth) || 0;
  const borderTop = parseFloat(style.borderTopWidth) || 0;
  const base = album.offsetWidth || ALBUM_SIZE;
  const slot = activeSlot();
  if (!slot) return;
  const rect = slot.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return;

  const x = rect.left + rect.width / 2 - (barRect.left + borderLeft + base / 2);
  const y = rect.top + rect.height / 2 - (barRect.top + borderTop + base / 2);
  const transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;

  if (immediate) {
    album.style.transition = "none";
    album.style.transform = transform;
    void album.offsetWidth; // commit the un-transitioned value
    album.style.transition = "";
  } else {
    album.style.transform = transform;
  }
}

/* -------------------------------------------------------------------------- */
/* Play key placement (single control, FLIPs between ring slot and cover)      */
/* -------------------------------------------------------------------------- */

const PLAY_BASE = 48; // CSS width/height of .dock-play; state B scales it down

function positionPlay(immediate = false) {
  if (!playBtn || !bar) return;
  const barRect = bar.getBoundingClientRect();
  const style = getComputedStyle(bar);
  const borderLeft = parseFloat(style.borderLeftWidth) || 0;
  const borderTop = parseFloat(style.borderTopWidth) || 0;
  // Where the key has to land. State A uses its ring slot in row A; state B /
  // menu must use the row-B album slot — slotPlayB lives inside the album,
  // which is mid-FLIP at this point, so measuring it would read the old
  // position and drop the key where the album came from.
  const anchor = state === "a" ? slotPlayA : slotB;
  const sizeEl = state === "a" ? slotPlayA : slotPlayB;
  if (!anchor || !sizeEl) return;
  const rect = anchor.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return;
  const scale = (sizeEl.offsetWidth || PLAY_BASE) / PLAY_BASE;
  const x = rect.left + rect.width / 2 - (barRect.left + borderLeft) - PLAY_BASE / 2;
  const y = rect.top + rect.height / 2 - (barRect.top + borderTop) - PLAY_BASE / 2;
  const transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;

  if (immediate) {
    playBtn.style.transition = "none";
    playBtn.style.transform = transform;
    void playBtn.offsetWidth; // commit the un-transitioned value
    playBtn.style.transition = "";
  } else {
    playBtn.style.transform = transform;
  }
}

/* -------------------------------------------------------------------------- */
/* State machine (A ↔ B ↔ expanded menu)                                      */
/* -------------------------------------------------------------------------- */

function setState(next, { immediate = false } = {}) {
  if (!root || next === state) return;
  const instant = immediate || prefersReducedMotion() || !mounted;

  // Measure the *visual* size first so an interrupted animation continues from
  // where it left off instead of snapping.
  const fromRect = bar.getBoundingClientRect();
  stopMorph();

  state = next;
  root.dataset.state = next;
  sectionBtn.setAttribute("aria-expanded", String(next === "menu"));
  if (next === "a") root.classList.remove("is-cover-hover");

  const toRect = bar.getBoundingClientRect();
  const shrinking = toRect.height < fromRect.height - 4;
  positionAlbum(instant);
  positionPlay(instant);

  if (!instant) {
    const widthAnimation = bar.animate(
      [{ width: `${fromRect.width}px` }, { width: `${toRect.width}px` }],
      { duration: MORPH_MS, easing: SPRING }
    );
    const heightAnimation = bar.animate(
      [{ height: `${fromRect.height}px` }, { height: `${toRect.height}px` }],
      { duration: MORPH_MS, easing: shrinking ? EASE_OUT : SPRING }
    );
    barAnimations = [widthAnimation, heightAnimation];

    let finished = 0;
    const settle = () => {
      finished += 1;
      if (finished < 2) return;
      barAnimations = barAnimations.filter(
        (animation) => animation !== widthAnimation && animation !== heightAnimation
      );
    };
    widthAnimation.onfinish = settle;
    widthAnimation.oncancel = settle;
    heightAnimation.onfinish = settle;
    heightAnimation.oncancel = settle;
  }

  // A pointer can already be resting on the cover while it slides over.
  if (next !== "a" && album && album.matches(":hover")) {
    root.classList.add("is-cover-hover");
  }
}

function isCompact() {
  return state === "b" || state === "menu";
}

function canOpenMenu() {
  if (PAGE === "home") return true;
  return PAGE === "about" && browseMode;
}

/* -------------------------------------------------------------------------- */
/* Scrollspy (home)                                                            */
/* -------------------------------------------------------------------------- */

function computeCompact() {
  const intro = document.getElementById("intro");
  if (!intro) return window.scrollY > window.innerHeight * 0.5;
  const rect = intro.getBoundingClientRect();
  const height = rect.height || intro.offsetHeight || window.innerHeight;
  return -rect.top >= height * COMPACT_RATIO;
}

function computeCurrentSection() {
  if (!sections.length) return "";
  const doc = document.documentElement;
  const atBottom = window.innerHeight + window.scrollY >= doc.scrollHeight - 8;
  if (atBottom) return sections[sections.length - 1].id;

  const line = Math.max(140, window.innerHeight * 0.38);
  let current = sections[0].id;
  for (const section of sections) {
    if (section.el.getBoundingClientRect().top <= line) current = section.id;
    else break;
  }
  return current;
}

function setCurrentSection(id) {
  if (!id || id === currentSectionId) return;
  currentSectionId = id;
  const section = sections.find((item) => item.id === id);
  if (section && sectionLabel) sectionLabel.textContent = section.name;
  for (const tab of tabs) {
    const isCurrent = tab.dataset.target === id;
    tab.classList.toggle("is-current", isCurrent);
    if (isCurrent) tab.setAttribute("aria-current", "location");
    else tab.removeAttribute("aria-current");
  }
}

function updateScrollspy() {
  let current = computeCurrentSection();
  if (pendingSection) {
    if (current === pendingSection.id || performance.now() > pendingSection.until) {
      pendingSection = null;
    } else {
      // Keep the label on the requested section while the native smooth scroll
      // is still passing over the sections in between.
      current = pendingSection.id;
    }
  }
  setCurrentSection(current);
}

function setPendingSection(id) {
  pendingSection = { id, until: performance.now() + 1800 };
}

/* -------------------------------------------------------------------------- */
/* About page: changelog takeover + version directory                          */
/* -------------------------------------------------------------------------- */

function changelogSection() {
  const title = document.getElementById("changelog-title");
  if (title) {
    const section = title.closest(".about-section") || title.closest("section");
    if (section) return section;
  }
  const list = document.querySelector(".release-list");
  return list ? list.closest(".about-section") || list.closest("section") : null;
}

function computeBrowse() {
  const section = changelogSection();
  if (!section) return browseMode;
  const rect = section.getBoundingClientRect();
  const viewport = window.innerHeight || 1;
  const visible = Math.min(rect.bottom, viewport) - Math.max(rect.top, 0);
  const ratio = visible / viewport;
  if (!browseMode && ratio >= BROWSE_ENTER) return true;
  if (browseMode && ratio < BROWSE_EXIT) return false;
  return browseMode;
}

function updateBrowse() {
  if (PAGE !== "about") return;
  const next = computeBrowse();
  if (next !== browseMode) {
    browseMode = next;
    root.dataset.browse = next ? "1" : "0";
    if (sectionBtn) sectionBtn.hidden = !next;
    if (next) root.classList.remove("is-cover-hover");
  }

  if (state === "menu") {
    if (!next) closeMenu({ restoreFocus: false });
    return;
  }
  // Player ↔ version directory, mirrored by the same morph as the home page.
  const target = next ? "b" : "a";
  if (state !== target) setState(target);
}

/* Articles rendered by about.js: article.release[data-version][id=release-<v>].
   Tolerant fallback: any .release element, version/date parsed from its head. */
function readReleases() {
  const nodes = $$(".release[data-version]").length
    ? $$(".release[data-version]")
    : $$(".release");
  return nodes.map((el) => {
    const versionNode = el.querySelector(".release__version");
    const text = versionNode ? versionNode.textContent.trim() : "";
    const version =
      el.dataset.version || (text.match(/v?(\d+\.\d+\.\d+)/) || [])[1] || "";
    const date = (text.match(/\d{4}-\d{2}-\d{2}/) || [])[0] || "";
    if (!el.id && version) el.id = `release-${version}`;
    return { el, version, date, id: el.id };
  });
}

function buildVersionMenu() {
  releases = readReleases();
  releasesBuilt = releases.length;
  menu.setAttribute("aria-label", "版本目录");
  menu.innerHTML = releases.length
    ? releases
        .map(
          (item, index) => `<a class="dock-tab" href="#${escapeHTML(item.id)}"
            data-target="${escapeHTML(item.id)}" data-version="${escapeHTML(item.version)}">
            <span class="dock-tab__index" aria-hidden="true">${String(index + 1).padStart(2, "0")}</span>
            <span class="dock-tab__label">v${escapeHTML(item.version || "—")}</span>
            ${item.date ? `<span class="dock-tab__date">${escapeHTML(item.date)}</span>` : ""}
          </a>`
        )
        .join("")
    : `<p class="dock-menu__empty">暂无可浏览的版本记录</p>`;
  tabs = $$(".dock-tab", root);
  updateVersionSpy();
}

function updateVersionSpy() {
  if (PAGE !== "about") return;
  /* The changelog renders asynchronously: if the articles arrived before the
     observers were wired up, pick them up here instead of waiting for a
     mutation that already happened — and keep retrying briefly if the fetch is
     still in flight (the label must never stay on the generic “版本目录”). */
  if (!releases.length) {
    releases = readReleases();
    releasesBuilt = releases.length;
    if (!releases.length && spyRetries < 24) {
      spyRetries += 1;
      window.setTimeout(() => {
        if (PAGE === "about" && !releases.length) updateVersionSpy();
      }, 250);
    }
  }
  const line = Math.max(140, window.innerHeight * 0.38);
  let currentId = "";
  for (const item of releases) {
    if (item.el.getBoundingClientRect().top <= line) currentId = item.id;
  }
  if (!currentId && releases.length) currentId = releases[0].id;
  for (const tab of tabs) {
    const isCurrent = tab.dataset.target === currentId;
    tab.classList.toggle("is-current", isCurrent);
    if (isCurrent) tab.setAttribute("aria-current", "location");
    else tab.removeAttribute("aria-current");
  }
  /* Collapsed label: name the release currently in view instead of a generic
     “版本目录”, so the compact bar always says where you are. */
  if (sectionLabel && sectionBtn && !sectionBtn.hidden) {
    const active = releases.find((item) => item.id === currentId);
    sectionLabel.textContent = active && active.version ? `v${active.version}` : "版本目录";
  }
}

function updateAbout() {
  if (PAGE !== "about") return;
  updateBrowse();
  const nextCount = $$(".release").length;
  if (nextCount !== releasesBuilt) {
    if (state === "menu") {
      buildVersionMenu();
      syncMenuHeight();
    } else {
      releases = readReleases();
      releasesBuilt = nextCount;
    }
  }
  updateVersionSpy();
}

/* -------------------------------------------------------------------------- */
/* Menu                                                                        */
/* -------------------------------------------------------------------------- */

function syncMenuHeight() {
  // Menu is bottom-anchored above the 66px row: bar height = 70 + menu + 10.
  const menuHeight = menu.offsetHeight || menu.scrollHeight;
  const target = 70 + menuHeight + 10;
  root.style.setProperty("--dock-menu-h", `${target}px`);
  return target;
}

function openMenu() {
  if (!canOpenMenu()) return;
  menuScrollY = window.scrollY;
  if (PAGE === "about") buildVersionMenu();
  else tabs = $$(".dock-tab", root);
  syncMenuHeight();
  setState("menu");
  if (PAGE === "about") updateVersionSpy();
}

function closeMenu({ restoreFocus = false } = {}) {
  if (state !== "menu") return;
  setState("b");
  if (restoreFocus) {
    window.setTimeout(() => {
      sectionBtn.focus({ preventScroll: true });
    }, 60);
  }
}

/* -------------------------------------------------------------------------- */
/* Labels                                                                      */
/* -------------------------------------------------------------------------- */

function setPageLabel() {
  if (PAGE === "status") {
    pageLabel.textContent = "状态";
    sectionBtn.hidden = true;
  } else if (PAGE === "about") {
    /* No “关于” label any more: the about dock starts as the music player and
       only swaps to the version directory once the changelog takes over. */
    sectionBtn.hidden = true;
    sectionLabel.textContent = "版本目录";
  }
}

/* -------------------------------------------------------------------------- */
/* Audio wiring                                                                */
/* -------------------------------------------------------------------------- */

function setRingRatio(ratio) {
  const value = clamp(ratio, 0, 1);
  if (playBar) playBar.style.strokeDashoffset = String(RING_CIRC * (1 - value));
}

function syncProgress() {
  if (scrub.active) return;
  const el = audio.el;
  const duration = Number.isFinite(audio.duration) && audio.duration > 0
    ? audio.duration
    : el.duration;
  const time = Number.isFinite(el.currentTime) ? el.currentTime : audio.time;
  if (!Number.isFinite(duration) || duration <= 0) {
    setRingRatio(0);
    return;
  }
  setRingRatio(time / duration);
}

function updateTrack() {
  if (!trackTitle) return;
  trackTitle.textContent = TRACK.title;
  trackArtist.textContent = TRACK.artist;
  if (floatTitle) floatTitle.textContent = TRACK.title;
  if (floatArtist) floatArtist.textContent = TRACK.artist;
  if (albumImg) albumImg.alt = `${TRACK.title} 专辑封面`;
  const label = audio.playing
    ? `暂停背景音乐：${TRACK.title}`
    : `播放背景音乐：${TRACK.title}`;
  if (playBtn) playBtn.setAttribute("aria-label", label);
}

function updateControls() {
  if (!root || !playBtn) return;
  const playing = audio.playing;
  const iconName = playing ? "pause" : "play_arrow";
  root.classList.toggle("is-playing", playing);
  if (playIcon) playIcon.innerHTML = icon(iconName, { size: 22 });
  playBtn.setAttribute("aria-label", playing ? "暂停背景音乐" : "播放背景音乐");
  playBtn.setAttribute("aria-pressed", String(playing));
  updateTrack();
}

function togglePlay() {
  hideHint();
  audio.toggle();
}

function seekByRatio(ratio) {
  if (!Number.isFinite(audio.el.duration) || audio.el.duration <= 0) return;
  const clamped = clamp(ratio, 0, 1);
  audio.seekRatio(clamped);
  setRingRatio(clamped);
}

function seekBy(seconds) {
  const duration = audio.el.duration;
  if (!Number.isFinite(duration) || duration <= 0) return;
  seekByRatio((audio.el.currentTime + seconds) / duration);
}

/* -------------------------------------------------------------------------- */
/* Circular progress-ring scrub (state A)                                      */
/* -------------------------------------------------------------------------- */

function ratioFromPointer(event) {
  const rect = playBtn.getBoundingClientRect();
  const dx = event.clientX - (rect.left + rect.width / 2);
  const dy = event.clientY - (rect.top + rect.height / 2);
  let angle = Math.atan2(dx, -dy); // 0 at 12 o'clock, positive clockwise
  if (angle < 0) angle += Math.PI * 2;
  return angle / (Math.PI * 2);
}

function ensureMetadata() {
  if (audio.ready) return;
  try {
    audio.el.load();
  } catch (err) {
    /* ignore — playback will load on demand */
  }
}

function endScrub(event) {
  if (!scrub.active) return;
  scrub.active = false;
  if (playBtn) playBtn.classList.remove("is-holding");
  if (root) root.classList.remove("is-scrubbing");
  if (scrub.pointerId >= 0 && playBtn) {
    try {
      playBtn.releasePointerCapture(scrub.pointerId);
    } catch (err) {
      /* pointer already released */
    }
  }
  scrub.pointerId = -1;
  if (scrub.moved) {
    scrub.ignoreClick = true;
    if (scrub.ratio >= 0) {
      // Metadata may not be loaded yet (preload="none"); remember the target
      // and apply it once the duration is known.
      if (Number.isFinite(audio.el.duration) && audio.el.duration > 0) {
        audio.seekRatio(scrub.ratio);
      } else {
        pendingSeek = scrub.ratio;
      }
    }
    window.setTimeout(() => {
      scrub.ignoreClick = false;
    }, 350);
  }
  scrub.moved = false;
  if (event && event.pointerType === "mouse") hideHint();
}

function bindRing() {
  playBtn.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    scrub.active = true;
    scrub.moved = false;
    scrub.ratio = -1;
    scrub.pointerId = event.pointerId;
    scrub.startX = event.clientX;
    scrub.startY = event.clientY;
    playBtn.classList.add("is-holding");
    try {
      playBtn.setPointerCapture(event.pointerId);
    } catch (err) {
      /* capture may be unavailable */
    }
    ensureMetadata();
    hideHint();
  });

  playBtn.addEventListener("pointermove", (event) => {
    if (!scrub.active || event.pointerId !== scrub.pointerId) return;
    if (!scrub.moved) {
      if (Math.hypot(event.clientX - scrub.startX, event.clientY - scrub.startY) < 5) return;
      scrub.moved = true;
      root.classList.add("is-scrubbing");
    }
    const ratio = ratioFromPointer(event);
    scrub.ratio = ratio;
    setRingRatio(ratio);
    audio.seekRatio(ratio);
  });

  on(playBtn, "pointerup", endScrub);
  on(playBtn, "pointercancel", endScrub);
  on(playBtn, "lostpointercapture", () => {
    if (scrub.active) endScrub();
  });

  playBtn.addEventListener("click", () => {
    if (scrub.ignoreClick) {
      scrub.ignoreClick = false;
      return;
    }
    togglePlay();
  });

  playBtn.addEventListener("keydown", (event) => {
    const step = event.shiftKey ? 15 : 5;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      seekBy(step);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      seekBy(-step);
    } else if (event.key === "Home") {
      event.preventDefault();
      seekByRatio(0);
    } else if (event.key === "End") {
      event.preventDefault();
      seekByRatio(1);
    }
  });
}

/* -------------------------------------------------------------------------- */
/* Hint bubble (first-ever visit BGM hint + inline audio errors)                */
/* -------------------------------------------------------------------------- */

function hintSeen() {
  try {
    return localStorage.getItem(HINT_KEY) === "1";
  } catch (err) {
    return true;
  }
}

function markHintSeen() {
  try {
    localStorage.setItem(HINT_KEY, "1");
  } catch (err) {
    /* private mode — the hint may show again */
  }
}

function showHint(text, { type = "info", duration = 5000, iconName = "music_note" } = {}) {
  if (!hintEl) return;
  hintText.textContent = text;
  hintIcon.innerHTML = icon(type === "error" ? "error" : iconName, { size: 15 });
  hintEl.classList.toggle("is-error", type === "error");
  hintEl.classList.add("is-in");
  hintEl.removeAttribute("aria-hidden");
  window.clearTimeout(hintTimer);
  hintTimer = window.setTimeout(hideHint, duration);
}

function hideHint() {
  if (!hintEl) return;
  hintEl.classList.remove("is-in");
  hintEl.setAttribute("aria-hidden", "true");
  window.clearTimeout(hintTimer);
  hintTimer = 0;
}

function scheduleHint() {
  if (PAGE !== "home" || hintSeen()) return;
  window.setTimeout(() => {
    if (audio.started || state !== "a" || hintSeen()) return;
    markHintSeen();
    showHint("点击播放背景音乐", { duration: 5000, iconName: "music_note" });
  }, 1100);
}

/* -------------------------------------------------------------------------- */
/* Menu + cover hover                                                          */
/* -------------------------------------------------------------------------- */

function bindMenu() {
  sectionBtn.addEventListener("click", () => {
    if (state === "menu") closeMenu({ restoreFocus: false });
    else openMenu();
  });

  // Home tabs are real anchors: native smooth scrolling relies on
  // html { scroll-behavior: smooth } and scroll-padding-top from base.css.
  // About version tabs scroll the corresponding release into view.
  menu.addEventListener("click", (event) => {
    const tab = event.target.closest(".dock-tab");
    if (!tab) return;
    const target = tab.dataset.target;
    if (PAGE === "about" || tab.dataset.version) {
      event.preventDefault();
      const el = target ? document.getElementById(target) : null;
      if (el) {
        el.scrollIntoView({
          behavior: prefersReducedMotion() ? "auto" : "smooth",
          block: "start",
        });
      }
      releases = readReleases();
      updateVersionSpy();
      closeMenu({ restoreFocus: true });
      return;
    }
    if (target) {
      setPendingSection(target);
      setCurrentSection(target);
    }
    closeMenu({ restoreFocus: true });
  });

  on(document, "keydown", (event) => {
    if (event.key === "Escape" && state === "menu") {
      event.preventDefault();
      closeMenu({ restoreFocus: true });
    }
  });

  on(document, "pointerdown", (event) => {
    if (state === "menu" && !root.contains(event.target)) closeMenu();
  });

  const farPointer = rafThrottle((event) => {
    if (state !== "menu") return;
    const rect = root.getBoundingClientRect();
    const dx = event.clientX < rect.left
      ? rect.left - event.clientX
      : Math.max(0, event.clientX - rect.right);
    const dy = event.clientY < rect.top
      ? rect.top - event.clientY
      : Math.max(0, event.clientY - rect.bottom);
    if (Math.hypot(dx, dy) > 150) closeMenu();
  });
  on(document, "pointermove", farPointer, { passive: true });
}

function bindCover() {
  album.addEventListener("pointerenter", () => {
    if (isCompact()) root.classList.add("is-cover-hover");
  });
  album.addEventListener("pointerleave", () => root.classList.remove("is-cover-hover"));
  album.addEventListener("focusin", () => {
    if (isCompact()) root.classList.add("is-cover-hover");
  });
  album.addEventListener("focusout", (event) => {
    if (!album.contains(event.relatedTarget)) root.classList.remove("is-cover-hover");
  });
  /* The play key floats above the album: keep the cover scrim while it is
     hovered, and let a tap on the rest of the cover toggle playback too. */
  playBtn.addEventListener("pointerenter", () => {
    if (isCompact()) root.classList.add("is-cover-hover");
  });
  playBtn.addEventListener("pointerleave", () => {
    if (!album.matches(":hover")) root.classList.remove("is-cover-hover");
  });
  album.addEventListener("click", (event) => {
    if (!isCompact() || event.target.closest("[data-play]")) return;
    togglePlay();
  });
}

function bindAudio() {
  audio.on("play", () => {
    updateControls();
    hideHint();
  });
  audio.on("pause", updateControls);
  audio.on("time", syncProgress);
  audio.on("seek", syncProgress);
  audio.on("loaded", () => {
    syncProgress();
    updateTrack();
    if (pendingSeek !== null) {
      audio.seekRatio(pendingSeek);
      pendingSeek = null;
    } else if (scrub.active && scrub.ratio >= 0) {
      audio.seekRatio(scrub.ratio);
    }
  });
  audio.on("error", () => {
    updateControls();
    showHint("暂时无法播放背景音乐，请稍后再试", { type: "error", duration: 4200 });
  });
}

/* -------------------------------------------------------------------------- */
/* Scroll frame                                                                */
/* -------------------------------------------------------------------------- */

function onScrollFrame() {
  if (PAGE === "home") {
    const compact = computeCompact();
    updateScrollspy();
    if (state === "menu") {
      // Only a real scroll dismisses the directory; layout syncs (fonts,
      // ResizeObserver) also call this frame and must not close it.
      if (Math.abs(window.scrollY - menuScrollY) > 2) {
        const target = compact ? "b" : "a";
        closeMenu({ restoreFocus: false });
        if (state !== target) setState(target);
      }
      return;
    }
    const next = compact ? "b" : "a";
    if (state !== next) setState(next);
    return;
  }

  if (PAGE === "about") {
    const next = computeBrowse();
    if (next !== browseMode) updateBrowse();
    if (state === "menu") {
      if (Math.abs(window.scrollY - menuScrollY) > 2) closeMenu({ restoreFocus: false });
      return;
    }
    const target = browseMode ? "b" : "a";
    if (state !== target) setState(target);
    updateVersionSpy();
  }
}

/* -------------------------------------------------------------------------- */
/* Init                                                                        */
/* -------------------------------------------------------------------------- */

function resolveRefs() {
  bar = $("[data-dock-bar]", root);
  album = $("[data-album]", root);
  albumImg = $("[data-album-img]", root);
  slotA = $("[data-slot-a]", root);
  slotB = $("[data-slot-b]", root);
  sectionBtn = $("[data-section-btn]", root);
  sectionLabel = $("[data-section-label]", root);
  pageLabel = $("[data-page-label]", root);
  menu = $("[data-menu]", root);
  playBtn = $("[data-play]", root);
  playIcon = $("[data-play-icon]", root);
  playBar = $("[data-play-bar]", root);
  slotPlayA = $("[data-slot-play-a]", root);
  slotPlayB = $("[data-slot-play-b]", root);
  trackTitle = $("[data-track-title]", root);
  trackArtist = $("[data-track-artist]", root);
  floatTitle = $("[data-float-title]", root);
  floatArtist = $("[data-float-artist]", root);
  hintEl = $("[data-hint]", root);
  hintIcon = $("[data-hint-icon]", root);
  hintText = $("[data-hint-text]", root);
  tabs = $$(".dock-tab", root);
}

function syncLayout() {
  if (PAGE === "about") updateAbout();
  onScrollFrame();
  positionAlbum(true);
  positionPlay(true);
}

function watchAbout() {
  if (PAGE !== "about") return;
  on(document, "about:changelog", () => {
    updateAbout();
    positionAlbum(true);
  });
  // Fallback for the async render (and for page reloads / cached responses).
  const main = document.querySelector("main");
  if (!main || !("MutationObserver" in window)) return;
  aboutObserver = new MutationObserver(debounce(() => updateAbout(), 180));
  aboutObserver.observe(main, { childList: true, subtree: true });
}

export async function init() {
  if (document.querySelector("[data-dock]")) return;

  PAGE = document.body.dataset.page || "home";
  if (PAGE !== "home" && PAGE !== "status" && PAGE !== "about") return;

  document.body.classList.add("has-dock");

  if (PAGE === "home") {
    sections = $$("[data-section]")
      .filter((el) => el.id)
      .map((el) => ({ id: el.id, name: el.dataset.section || el.id, el }));
  }

  root = document.createElement("div");
  root.className = "home-dock";
  root.setAttribute("data-dock", "");
  root.setAttribute("role", "region");
  root.setAttribute("aria-label", "背景音乐播放器");
  root.dataset.dockPage = PAGE;
  root.dataset.state = "a";
  root.dataset.browse = "0";
  root.innerHTML = template();
  document.body.appendChild(root);

  resolveRefs();
  setPageLabel();

  // Progress rings: circumference once, then progress only moves the offset.
  playBar.style.strokeDasharray = String(RING_CIRC);
  setRingRatio(0);
  updateControls();

  // Initial state: home and about restore the compact state when the page
  // loaded at an anchor / scroll offset (about: only when the changelog is
  // already in view); status is always the full BGM player (state A).
  const initial =
    PAGE === "home"
      ? computeCompact()
        ? "b"
        : "a"
      : PAGE === "status"
        ? "a"
        : computeBrowse()
          ? "b"
          : "a";
  state = initial;
  root.dataset.state = initial;
  sectionBtn.setAttribute("aria-expanded", "false");

  if (PAGE === "home") updateScrollspy();
  if (PAGE === "about") {
    updateBrowse();
    releases = readReleases();
    releasesBuilt = releases.length;
  }

  positionAlbum(true);
  positionPlay(true);
  mounted = true;

  requestAnimationFrame(() => {
    root.classList.add("is-ready");
    if (!prefersReducedMotion()) {
      // Opacity only: a transform here would skew the slot measurements if a
      // layout sync lands during the entrance.
      bar.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 460,
        easing: "cubic-bezier(0.16, 1, 0.3, 1)",
      });
    }
  });

  bindRing();
  bindMenu();
  bindCover();
  bindAudio();
  scheduleHint();
  watchAbout();

  on(window, "scroll", rafThrottle(onScrollFrame), { passive: true });

  const onResize = debounce(() => {
    if (PAGE === "about") updateAbout();
    onScrollFrame();
    positionAlbum(true);
    positionPlay(true);
  }, 140);
  on(window, "resize", onResize, { passive: true });

  if ("ResizeObserver" in window) {
    const observer = new ResizeObserver(debounce(syncLayout, 120));
    const main = document.querySelector("main");
    if (main) observer.observe(main);
    const intro = document.getElementById("intro");
    if (intro) observer.observe(intro);
  }

  if (document.readyState === "complete") {
    syncLayout();
  } else {
    on(window, "load", syncLayout);
  }
  on(window, "app:ready", syncLayout);
  document.fonts?.ready
    .then(() => {
      positionAlbum(true);
      positionPlay(true);
    })
    .catch(() => {});

  // QA helper (mirrors the ?theme= one): ?dock=b|menu|hover scrolls past the
  // hero (home) or to the changelog (about) and forces a state so headless
  // screenshots can capture the compact / expanded layouts.
  const qa = new URLSearchParams(location.search).get("dock");
  if (!qa) return;

  if (PAGE === "home") {
    requestAnimationFrame(() => {
      const intro = document.getElementById("intro");
      const target = intro
        ? Math.round(intro.offsetHeight * 0.85)
        : Math.round(window.innerHeight * 0.85);
      const html = document.documentElement;
      const previousBehavior = html.style.scrollBehavior;
      html.style.scrollBehavior = "auto";
      window.scrollTo(0, target);
      html.style.scrollBehavior = previousBehavior;
      if (state !== "b") setState("b");
      if (qa === "menu") window.setTimeout(openMenu, MORPH_MS + 120);
      else if (qa === "hover") window.setTimeout(() => root.classList.add("is-cover-hover"), MORPH_MS + 120);
    });
    return;
  }

  if (PAGE === "about") {
    const tries = { n: 0 };
    const step = () => {
      tries.n += 1;
      const first = $(".release[data-version]") || $(".release");
      if (!first && tries.n < 14) {
        window.setTimeout(step, 250);
        return;
      }
      if (!first) return;
      updateAbout();
      const html = document.documentElement;
      const previousBehavior = html.style.scrollBehavior;
      html.style.scrollBehavior = "auto";
      first.scrollIntoView({ block: "start" });
      window.scrollBy(0, -120);
      html.style.scrollBehavior = previousBehavior;
      updateAbout();
      if (qa === "menu") window.setTimeout(() => openMenu(), 300);
      else if (qa === "hover") window.setTimeout(() => root.classList.add("is-cover-hover"), 300);
    };
    on(document, "about:changelog", () => window.setTimeout(step, 120));
    window.setTimeout(step, 400);
    return;
  }
}
