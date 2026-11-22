/* ==========================================================================
   MacroYing Terminal — requirements 23–25
   --------------------------------------------------------------------------
   A single, global command terminal shared by every page:
     · opened from the "终端" nav tab (components.js dynamic import) or via
       the API exported at the bottom of this module;
     · frosted backdrop + centred dark window, title bar, scrollable output,
       prompt line, command history, zh / en UI;
     · command names are written without a leading slash (v0.2.0); legacy
       "/help"-style input is still accepted silently for one release;
     · `display <text>` replaces the home hero dot-matrix title through
       localStorage `ms.displayText` + an `ms:display` CustomEvent;
     · rm -rf * is a deliberate easter egg: it wipes the `ms.*` localStorage
       keys, dissolves the page, flashes the dot-matrix 404 screen and then
       hands over to the standalone root 404.html. Nothing destructive
       survives a reload;
     · the terminal tab unlock lives in sessionStorage (components.js) and is
       cleared on reload so the easter egg does not survive F5.

   Public API used by boot.js / components.js:
     terminal.init() / open() / close() / toggle() / isOpen

   QA dev hooks (harmless without the query string, documented for reviewers):
     ?terminal=1                  open the terminal after boot
     ?terminal=1&cmd=help         pre-run one or more commands for screenshots
     (repeat `cmd` params to run several commands in order; URL-encode spaces)
   ========================================================================== */

import { SITE } from "./site.js";
import { theme } from "./theme.js";
import { toast } from "./ui.js";
import { icon } from "./icons.js";
import { debounce, pick, prefersReducedMotion, wait } from "./dom.js";

const STORAGE_LANG = "ms.term.lang";
const STORAGE_DISPLAY = "ms.displayText";
const STORAGE_TERMINAL_UNLOCK = "ms.terminalUnlocked";
const MAX_COMMAND_HISTORY = 100;
const MAX_LOG_ENTRIES = 400;
const DEFAULT_LANG = "zh";

/* v0.2.0: the hero easter egg unlocks the terminal tab in sessionStorage
   (components.js STORAGE_TERMINAL). Requirement: the tab disappears after a
   page refresh, while normal in-site navigation keeps it. Module evaluation
   happens before boot.js runs initChrome(), so clearing here is early enough
   for the nav to render without the tab. */
(function clearTerminalUnlockOnReload() {
  try {
    const [entry] = performance.getEntriesByType("navigation");
    if (entry && entry.type === "reload") {
      sessionStorage.removeItem(STORAGE_TERMINAL_UNLOCK);
    }
  } catch (err) {
    /* storage or Performance API unavailable: nothing to clear */
  }
})();

/* -------------------------------------------------------------------------- */
/* Localised copy + preset lines                                              */
/* -------------------------------------------------------------------------- */

const PRAISE = {
  zh: {
    rivulet: {
      label: "Rivulet Lab · 涧想工作室",
      lines: [
        "涧想工作室的审美，像是把清水煮成了茶。",
        "Rivulet Lab 出手，代码都自带呼吸感。",
        "他们做东西总有一种从容，像溪水从不着急。",
        "别人在堆功能，涧想在雕细节。",
        "Rivulet Lab 的设计稿，放大看更耐看。",
        "一群把「差不多」当脏话的人。",
        "涧想工作室的更新日志，比很多产品本身还好看。",
        "他们的页面开起来，像推开一扇干净的窗。",
        "Rivulet Lab 说「小改一下」，通常是一次重生。",
        "如果认真有形状，大概长得像涧想工作室的仓库。",
        "Rivulet Lab 的代码注释，读起来像认真写的信。",
        "他们把「完成」当成起点，不是终点。",
        "涧想工作室的细节，藏在你不经意的那一眼里。",
        "跟 Rivulet Lab 合作，最省心的是不用反复确认。",
      ],
    },
    okteam: {
      label: "OK Team · OK 团队",
      lines: [
        "OK Team 的「OK」，其实是很不 OK 的那种好。",
        "别人喊加油，OK Team 直接把事做完了。",
        "OK Team 开会十分钟，干活十小时。",
        "靠谱这两个字，在 OK Team 那里是会写代码的。",
        "交给 OK Team 的事，可以安心去睡觉。",
        "OK Team 的进度条，从不卡在 99%。",
        "低调做事，高调交付，说的就是 OK Team。",
        "OK Team 的 Bug 列表，比脸还干净。",
        "跟他们合作过的人，都会变成回头客。",
        "OK Team 出品，连报错信息都写得比人礼貌。",
        "OK Team 的时间观念，准得像提前对过表。",
        "别人还在对齐需求，OK Team 已经开始收尾了。",
        "OK Team 的文档，能让新人当天上手。",
        "事情交给 OK Team，剩下的只是等好消息。",
      ],
    },
  },
  en: {
    rivulet: {
      label: "Rivulet Lab",
      lines: [
        "Rivulet Lab has a taste that turns plain water into tea.",
        "Everything Rivulet Lab ships seems to breathe.",
        "They move like a stream — never in a hurry, never late.",
        "While others pile on features, Rivulet polishes details.",
        "Rivulet Lab's design work only looks better up close.",
        "A team that treats “good enough” like a swear word.",
        "Rivulet Lab's changelog is better written than most products.",
        "Opening their pages feels like opening a clean window.",
        "When Rivulet Lab says “just a small tweak”, expect a rebirth.",
        "If care had a shape, it would look like their repository.",
        "Rivulet Lab writes code comments like carefully written letters.",
        "For them, “done” is a starting line, not a finish line.",
        "Rivulet Lab hides its care in the details you almost miss.",
        "Working with Rivulet Lab means never having to double-check.",
      ],
    },
    okteam: {
      label: "OK Team",
      lines: [
        "OK Team's “OK” is the very not-OK kind of good.",
        "Others shout encouragement; OK Team just ships.",
        "Ten minutes of meeting, ten hours of work.",
        "At OK Team, “reliable” is something that writes code.",
        "Hand it to OK Team and go get some sleep.",
        "OK Team's progress bars never stick at 99%.",
        "Quiet work, loud delivery.",
        "OK Team's bug tracker is cleaner than my desk.",
        "Everyone who works with them comes back for more.",
        "OK Team even writes error messages politely.",
        "OK Team's sense of time is set ahead of everyone else's clock.",
        "While others align requirements, OK Team is already wrapping up.",
        "OK Team's docs get a new hire productive on day one.",
        "Hand it to OK Team and all that is left is good news.",
      ],
    },
  },
};

const LOVE_LINES = {
  zh: [
    "你出现以后，我的世界就不再需要加载动画了。",
    "喜欢你这件事，我写进了最重要的那个变量里。",
    "如果可以，我想做你代码里那个永远不会被删除的分号。",
    "你一笑，我这边的动画就自动播放了。",
    "想和你一起，把日子过成一首循环播放的歌。",
    "世间的噪声很多，但你的名字是静音键。",
    "我攒了一整个宇宙的耐心，只为了等你说一句「在」。",
    "你是那种，让普通的一天突然有纪念意义的人。",
    "我这个人没什么特长，就是喜欢你特别长。",
    "以后的路，能不能让我占一个副驾驶的位置？",
    "你是我所有待办里，唯一一项舍不得划掉的事。",
    "想在你身边，做一棵安安静静又一直存在的树。",
    "如果思念有缓存，你一定是那个永不失效的条目。",
    "你不用刻意发光，你已经是我眼里的光源。",
  ],
  en: [
    "Since you appeared, my world no longer needs a loading animation.",
    "Loving you is the one variable I never want to optimize away.",
    "If I could be one character in your code, I'd be the semicolon you never forget.",
    "You smile, and every animation on my side starts playing.",
    "I want to turn our days into a song set to repeat.",
    "The world is loud, but your name is the mute button.",
    "I saved up a universe of patience just to hear you say “I'm here”.",
    "You're the kind of person who makes an ordinary day worth remembering.",
    "I don't have many talents — loving you is my longest one.",
    "Can I take the passenger seat for the rest of the road?",
    "You're the one to-do I never want to cross off.",
    "I'd like to be the quiet tree that is always there beside you.",
    "If missing someone had a cache, you'd be the entry that never expires.",
    "You don't need to shine — you're already the light source in my eyes.",
  ],
};

const FORTUNE_COMMENTS = {
  zh: [
    "今天人品爆棚，适合出门做点大事。",
    "状态在线，做什么都顺一点。",
    "平稳的一天，喝杯水再说。",
    "有点背，但问题不大，早点休息。",
    "今天适合低调，别跟命运对线。",
  ],
  en: [
    "Luck is off the charts today — go do something big.",
    "You are on a roll; even small things click.",
    "A steady day. Drink some water.",
    "A bit unlucky, but nothing serious — get some rest.",
    "Keep your head down today; don't argue with fate.",
  ],
};

const TEXT = {
  zh: {
    close: "关闭终端",
    dialogLabel: "MacroYing 终端",
    inputLabel: "终端命令输入",
    placeholder: "输入命令，按 Enter 执行",
    greetingBrand: `${SITE.name} · v${SITE.version}`,
    greetingMeta: `构建于 ${SITE.buildDate} · 只送大脑。`,
    greetingHint: "输入 help 查看可用命令。",
    helpTitle: "可用命令：",
    helpHint: "提示：↑ / ↓ 翻阅命令历史，Esc 关闭终端。",
    unknown: (input) => `未知命令：${input}`,
    unknownHint: "输入 help 查看可用命令。",
    internalError: "命令执行失败，请稍后再试。",
    versionLines: [
      `版本：v${SITE.version}`,
      `构建日期：${SITE.buildDate}`,
      "站点：MacroYing Site · 只送大脑。",
    ],
    status: "Alive · 貌似 MacroYing 活得好好的……",
    coreLabel: "内核：",
    browserLabel: "浏览器：",
    osLabel: "系统：",
    fortuneTitle: "今日人品",
    fortuneComments: FORTUNE_COMMENTS.zh,
    nbUnknown: (target) => (target ? `不支持的目标：${target}` : "请指定要夸的对象。"),
    nbHint: "可用：nb rivulet、nb okteam。",
    loveTo: (name) => `致 ${name}：`,
    loveMissing: "请提供一个名字，例如：love 小 Y。",
    displaySet: (text) => `已将首页点阵标题替换为「${text}」。`,
    displayReset: "已恢复默认点阵标题。",
    copyrightLines: [
      `© MacroYing 2026 · MacroYing Site v${SITE.version}`,
      "部分图标来自 Material Symbols / Simple Icons。",
      "字体：Montserrat（OFL）、JetBrains Mono（OFL）、Sarasa Gothic（OFL）。",
      "站内文字与设计版权归站主所有，转载请注明出处。",
    ],
    langSwitched: "已切换为中文。",
    langToast: "终端语言已切换为中文。",
    langUsage: "用法：lang zh 或 lang en。",
    rmWarn: "⚠ 警告：正在删除站点数据……这一步无法撤销。",
    rmDeleted: (count) => `已删除 ${count} 项本地数据。`,
    rmUsage: "这条命令不太对。用法：rm -rf *（请谨慎）。",
    doomTitle: "404 · 页面已被送走",
    doomHint: "刷新以恢复",
  },
  en: {
    close: "Close terminal",
    dialogLabel: "MacroYing Terminal",
    inputLabel: "Terminal command input",
    placeholder: "Type a command, press Enter",
    greetingBrand: `${SITE.name} · v${SITE.version}`,
    greetingMeta: `Built ${SITE.buildDate} · Send cerebra only.`,
    greetingHint: 'Type "help" to list the available commands.',
    helpTitle: "Available commands:",
    helpHint: "Tip: ↑ / ↓ walks the command history, Esc closes the terminal.",
    unknown: (input) => `Unknown command: ${input}`,
    unknownHint: 'Type "help" to list the available commands.',
    internalError: "The command failed, please try again.",
    versionLines: [
      `Version: v${SITE.version}`,
      `Build date: ${SITE.buildDate}`,
      "Site: MacroYing Site · Send cerebra only.",
    ],
    status: "Alive · MacroYing seems to be doing just fine…",
    coreLabel: "Engine: ",
    browserLabel: "Browser: ",
    osLabel: "OS: ",
    fortuneTitle: "Daily luck",
    fortuneComments: FORTUNE_COMMENTS.en,
    nbUnknown: (target) => (target ? `Unsupported target: ${target}` : "Tell me who to praise."),
    nbHint: "Try: nb rivulet or nb okteam.",
    loveTo: (name) => `Dear ${name},`,
    loveMissing: "Please provide a name, e.g. love River.",
    displaySet: (text) => `Hero dot-matrix title set to “${text}”.`,
    displayReset: "Hero dot-matrix title restored.",
    copyrightLines: [
      `© MacroYing 2026 · MacroYing Site v${SITE.version}`,
      "Some icons come from Material Symbols / Simple Icons.",
      "Fonts: Montserrat (OFL), JetBrains Mono (OFL), Sarasa Gothic (OFL).",
      "Site copy and design © MacroYing; please credit when reusing.",
    ],
    langSwitched: "Switched to English.",
    langToast: "Terminal language switched to English.",
    langUsage: "Usage: lang zh or lang en.",
    rmWarn: "⚠ Warning: deleting site data… this cannot be undone.",
    rmDeleted: (count) => `Removed ${count} local storage entries.`,
    rmUsage: "That is not quite right. Usage: rm -rf * (careful).",
    doomTitle: "404 · This page has been sent away",
    doomHint: "Refresh to restore",
  },
};

/* -------------------------------------------------------------------------- */
/* Module state                                                               */
/* -------------------------------------------------------------------------- */

const COMMANDS = [
  { name: "help", usage: "help", desc: { zh: "列出所有可用命令", en: "List every available command" }, run: cmdHelp },
  { name: "version", usage: "version", desc: { zh: "查看站点版本与构建日期", en: "Show the site version and build date" }, run: cmdVersion },
  { name: "status", usage: "status", desc: { zh: "查看站主当前状态", en: "Show the owner's current status" }, run: cmdStatus },
  { name: "core", usage: "core", desc: { zh: "查看浏览器内核与版本", en: "Show the browser engine and version" }, run: cmdCore },
  { name: "os", usage: "os", desc: { zh: "查看操作系统与版本", en: "Show the operating system and version" }, run: cmdOs },
  { name: "fortune", usage: "fortune", desc: { zh: "测一测今日人品", en: "Roll today's luck score" }, run: cmdFortune },
  { name: "nb", usage: "nb <rivulet|okteam>", desc: { zh: "随机夸一夸合作团队", en: "Praise a partner team at random" }, run: cmdNb },
  { name: "love", usage: "love <name>", desc: { zh: "对 TA 说一句情话", en: "Whisper a love line to someone" }, run: cmdLove },
  { name: "display", usage: "display <text>", desc: { zh: "替换首页点阵标题（空参数恢复默认）", en: "Replace the hero dot title (empty restores)" }, run: cmdDisplay },
  { name: "copyright", usage: "copyright", desc: { zh: "查看版权与许可信息", en: "Show copyright and licence info" }, run: cmdCopyright },
  { name: "lang", usage: "lang <zh|en>", desc: { zh: "切换终端语言", en: "Switch the terminal language" }, run: cmdLang },
  { name: "rm", usage: "rm -rf *", desc: { zh: "危险操作，请谨慎尝试", en: "A destructive easter egg. Try carefully" }, run: cmdRm },
];

const state = {
  initialized: false,
  mounted: false,
  bound: false,
  open: false,
  destroyed: false,
  busy: false,
  greeted: false,
  lang: DEFAULT_LANG,
  history: [],
  histIndex: -1,
  draft: "",
  prevFocus: null,
  lockAdded: false,
  closeTimer: 0,
  doom: null,
  doomCanvas: null,
  doomFrame: 0,
};

const els = {};

function t() {
  return TEXT[state.lang] || TEXT[DEFAULT_LANG];
}

function loadLang() {
  try {
    return localStorage.getItem(STORAGE_LANG) === "en" ? "en" : DEFAULT_LANG;
  } catch (err) {
    return DEFAULT_LANG;
  }
}

function saveLang() {
  try {
    localStorage.setItem(STORAGE_LANG, state.lang);
  } catch (err) {
    /* language still applies for this session */
  }
}

/* -------------------------------------------------------------------------- */
/* DOM construction                                                          */
/* -------------------------------------------------------------------------- */

function ensure() {
  if (state.mounted || !document.body) return;
  const host = document.createElement("div");
  host.className = "term-overlay";
  host.setAttribute("data-terminal", "");
  host.setAttribute("aria-hidden", "true");
  host.hidden = true;
  host.innerHTML = `
    <div class="term-scrim" data-term-close></div>
    <section class="term-window" role="dialog" aria-modal="true" aria-labelledby="term-title" data-cursor-invert>
      <header class="term-bar">
        <span class="term-lights" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="term-title" id="term-title">MacroYing Terminal — v${SITE.version}</span>
        <button class="term-close" type="button" data-term-close aria-label="关闭终端">${icon("close", { size: 16 })}</button>
      </header>
      <div class="term-scroll" data-term-scroll>
        <div class="term-log" data-term-log aria-live="polite"></div>
      </div>
      <form class="term-form" data-term-form autocomplete="off">
        <label class="term-prompt" for="term-input"><span class="term-prompt__user">macro@macroying</span><span class="term-prompt__path">~</span><span class="term-prompt__sym">%</span></label>
        <input class="term-input" id="term-input" data-term-input name="command" type="text"
          autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
          enterkeyhint="send" aria-label="终端命令输入" />
      </form>
    </section>
  `;
  document.body.appendChild(host);

  els.host = host;
  els.scrim = host.querySelector(".term-scrim");
  els.window = host.querySelector(".term-window");
  els.title = host.querySelector(".term-title");
  els.close = host.querySelector(".term-close");
  els.scroll = host.querySelector(".term-scroll");
  els.log = host.querySelector(".term-log");
  els.form = host.querySelector(".term-form");
  els.input = host.querySelector(".term-input");
  state.mounted = true;
}

function applyLang() {
  if (!state.mounted) return;
  const d = t();
  els.title.textContent = `MacroYing Terminal — v${SITE.version}`;
  els.close.setAttribute("aria-label", d.close);
  els.window.setAttribute("aria-label", d.dialogLabel);
  els.window.setAttribute("lang", state.lang === "zh" ? "zh-CN" : "en");
  els.input.setAttribute("aria-label", d.inputLabel);
  els.input.setAttribute("placeholder", d.placeholder);
}

function bind() {
  if (state.bound || !state.mounted) return;
  state.bound = true;

  els.host.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target && target.closest("[data-term-close]")) {
      event.preventDefault();
      closeTerminal();
    }
  });

  els.form.addEventListener("submit", (event) => {
    event.preventDefault();
    submitInput();
  });

  els.input.addEventListener("keydown", onInputKeyDown);
  document.addEventListener("keydown", onGlobalKey);
  window.addEventListener("resize", syncViewport);
  window.addEventListener("orientationchange", syncViewport);
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", syncViewport);
    window.visualViewport.addEventListener("scroll", syncViewport);
  }
}

/* -------------------------------------------------------------------------- */
/* Rendering helpers                                                         */
/* -------------------------------------------------------------------------- */

function makeLine(text, cls) {
  const node = document.createElement("p");
  node.className = cls ? `term-line ${cls}` : "term-line";
  node.textContent = text;
  return node;
}

function makeHelpRow(command, description) {
  const row = document.createElement("div");
  row.className = "term-help-row";
  const cmd = document.createElement("span");
  cmd.className = "term-help__cmd";
  cmd.textContent = command;
  const desc = document.createElement("span");
  desc.className = "term-help__desc";
  desc.textContent = description;
  row.append(cmd, desc);
  return row;
}

function appendEntry(node) {
  if (!state.mounted) ensure();
  if (!els.log) return;
  els.log.appendChild(node);
  while (els.log.children.length > MAX_LOG_ENTRIES) {
    els.log.firstElementChild.remove();
  }
  scrollToEnd();
}

function scrollToEnd() {
  if (!els.scroll) return;
  requestAnimationFrame(() => {
    if (!els.scroll) return;
    els.scroll.scrollTop = els.scroll.scrollHeight;
  });
}

function pushEcho(raw) {
  const node = document.createElement("div");
  node.className = "term-echo";
  const prompt = document.createElement("span");
  prompt.className = "term-prompt";
  prompt.innerHTML =
    '<span class="term-prompt__user">macro@macroying</span>' +
    '<span class="term-prompt__path">~</span>' +
    '<span class="term-prompt__sym">%</span>';
  const text = document.createElement("span");
  text.className = "term-echo__cmd";
  // user input is never parsed as HTML
  text.textContent = raw;
  node.append(prompt, text);
  appendEntry(node);
}

function pushOutput(items, { tone = "" } = {}) {
  const wrap = document.createElement("div");
  wrap.className = tone ? `term-output is-${tone}` : "term-output";
  for (const item of items) {
    if (item instanceof Node) {
      wrap.appendChild(item);
    } else if (typeof item === "string") {
      wrap.appendChild(makeLine(item));
    } else if (item) {
      wrap.appendChild(makeLine(item.text, item.cls));
    }
  }
  appendEntry(wrap);
  return wrap;
}

function pushError(lines) {
  pushOutput(lines, { tone: "error" });
}

function renderGreeting() {
  if (state.greeted || !state.mounted) return;
  state.greeted = true;
  const d = t();
  const box = document.createElement("div");
  box.className = "term-greeting";
  const brand = document.createElement("p");
  brand.className = "term-greeting__brand";
  brand.textContent = d.greetingBrand;
  const meta = document.createElement("p");
  meta.className = "term-greeting__meta";
  meta.textContent = d.greetingMeta;
  const hint = document.createElement("p");
  hint.className = "term-greeting__hint";
  hint.textContent = d.greetingHint;
  box.append(brand, meta, hint);
  appendEntry(box);
}

/* -------------------------------------------------------------------------- */
/* Open / close                                                              */
/* -------------------------------------------------------------------------- */

function lockScroll() {
  if (document.body.classList.contains("is-locked")) {
    state.lockAdded = false;
    return;
  }
  state.lockAdded = true;
  const gap = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
  if (gap > 0) document.body.style.paddingRight = `${gap}px`;
  document.body.classList.add("is-locked");
}

function unlockScroll() {
  if (!state.lockAdded) return;
  state.lockAdded = false;
  document.body.classList.remove("is-locked");
  document.body.style.paddingRight = "";
}

function syncViewport() {
  if (!state.mounted) return;
  if (!state.open) return;
  const viewport = window.visualViewport;
  if (!viewport) return;
  els.host.style.height = `${Math.round(viewport.height)}px`;
  els.host.style.top = `${Math.round(viewport.offsetTop)}px`;
  els.host.style.bottom = "auto";
}

function focusInput() {
  if (!els.input) return;
  try {
    els.input.focus({ preventScroll: true });
  } catch (err) {
    try {
      els.input.focus();
    } catch (err2) {
      /* ignore */
    }
  }
  const end = els.input.value.length;
  try {
    els.input.setSelectionRange(end, end);
  } catch (err) {
    /* some input types do not support selection */
  }
}

function openTerminal() {
  if (state.destroyed) return;
  if (!state.initialized) init();
  ensure();
  bind();
  if (state.open) {
    focusInput();
    return;
  }
  state.open = true;
  state.prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  lockScroll();
  clearTimeout(state.closeTimer);
  els.host.hidden = false;
  els.host.setAttribute("aria-hidden", "false");
  // force a reflow so the entry transition runs from the closed state
  void els.host.offsetWidth;
  els.host.classList.add("is-open");
  syncViewport();
  requestAnimationFrame(focusInput);
  scrollToEnd();
}

function closeTerminal() {
  if (!state.open) return;
  state.open = false;
  state.histIndex = -1;
  els.host.classList.remove("is-open");
  els.host.setAttribute("aria-hidden", "true");
  unlockScroll();

  const restore = state.prevFocus;
  state.prevFocus = null;
  if (restore && document.contains(restore)) {
    try {
      restore.focus({ preventScroll: true });
    } catch (err) {
      try {
        restore.focus();
      } catch (err2) {
        /* ignore */
      }
    }
  }

  clearTimeout(state.closeTimer);
  state.closeTimer = setTimeout(() => {
    if (!state.open && els.host) els.host.hidden = true;
  }, 360);
}

/* -------------------------------------------------------------------------- */
/* Input handling                                                            */
/* -------------------------------------------------------------------------- */

function submitInput() {
  if (!state.mounted || state.busy) return;
  const raw = els.input.value;
  if (!raw.trim()) {
    els.input.value = "";
    return;
  }
  els.input.value = "";
  state.histIndex = -1;
  state.draft = "";
  runCommand(raw);
}

function rememberHistory(raw) {
  const history = state.history;
  if (history[history.length - 1] !== raw) history.push(raw);
  if (history.length > MAX_COMMAND_HISTORY) history.splice(0, history.length - MAX_COMMAND_HISTORY);
}

function navigateHistory(direction) {
  const history = state.history;
  if (!history.length || !els.input) return;
  if (state.histIndex === -1) {
    state.draft = els.input.value;
    state.histIndex = direction < 0 ? history.length - 1 : -1;
  } else {
    state.histIndex += direction;
    if (state.histIndex < 0) state.histIndex = 0;
  }
  if (state.histIndex === -1) {
    els.input.value = state.draft;
  } else {
    if (state.histIndex >= history.length) {
      state.histIndex = -1;
      els.input.value = state.draft;
    } else {
      els.input.value = history[state.histIndex];
    }
  }
  const end = els.input.value.length;
  try {
    els.input.setSelectionRange(end, end);
  } catch (err) {
    /* ignore */
  }
}

function onInputKeyDown(event) {
  // never interfere with IME composition (Chinese / Japanese input)
  if (event.isComposing || event.keyCode === 229) return;
  switch (event.key) {
    case "Enter":
      event.preventDefault();
      submitInput();
      break;
    case "ArrowUp":
      event.preventDefault();
      navigateHistory(-1);
      break;
    case "ArrowDown":
      event.preventDefault();
      navigateHistory(1);
      break;
    case "Tab":
      // no completion for now; keep focus inside the terminal
      event.preventDefault();
      break;
    case "Escape":
      event.preventDefault();
      closeTerminal();
      break;
    default:
      break;
  }
}

function onGlobalKey(event) {
  if (event.defaultPrevented) return;
  if (event.key === "Escape" && state.open) {
    event.preventDefault();
    closeTerminal();
    return;
  }
  const hotkey = (event.ctrlKey || event.metaKey) && (event.key === "`" || event.code === "Backquote");
  if (hotkey) {
    event.preventDefault();
    if (state.open) closeTerminal();
    else openTerminal();
  }
}

/* -------------------------------------------------------------------------- */
/* Command dispatch                                                          */
/* -------------------------------------------------------------------------- */

async function runCommand(raw) {
  if (!state.mounted) return;
  const rawText = String(raw || "").trim();
  if (!rawText) return;
  // v0.2.0: command names lost their leading slash. Strip it silently so old
  // "/help"-style input still works, but never print the legacy form.
  const text = rawText.replace(/^\/+/, "").trim();
  if (!text) return;

  pushEcho(text);
  rememberHistory(text);

  const first = text.split(/\s+/)[0];
  const name = first.toLowerCase();
  const args = text.slice(first.length).trim();
  const command = COMMANDS.find((entry) => entry.name === name);

  if (!command) {
    const d = t();
    pushError([d.unknown(text), d.unknownHint]);
    return;
  }

  state.busy = true;
  try {
    await command.run(args);
  } catch (err) {
    console.error("[terminal] command failed", err);
    pushError([t().internalError]);
  } finally {
    state.busy = false;
    if (state.open) focusInput();
  }
}

/* -------------------------------------------------------------------------- */
/* Commands                                                                  */
/* -------------------------------------------------------------------------- */

function cmdHelp() {
  const d = t();
  const rows = COMMANDS.map((command) => makeHelpRow(command.usage, command.desc[state.lang]));
  pushOutput([makeLine(d.helpTitle, "is-dim"), ...rows, makeLine(d.helpHint, "is-dim")]);
}

function cmdVersion() {
  pushOutput(t().versionLines);
}

function cmdStatus() {
  pushOutput([{ text: t().status, cls: "is-good" }]);
}

function detectCore() {
  const ua = navigator.userAgent || "";
  let match = ua.match(/(?:Edg|OPR|Chrome|Chromium)\/(\d+)/);
  if (match) {
    const version = match[1];
    let browser = `Chromium ${version}`;
    if (/Edg\//.test(ua)) browser = `Edge ${version}`;
    else if (/OPR\//.test(ua)) browser = `Opera ${version}`;
    else if (/Chrome\//.test(ua)) browser = `Chrome ${version}`;
    return { engine: `Chromium ${version} / Blink`, browser };
  }
  match = ua.match(/Firefox\/(\d+)/);
  if (match) return { engine: `Firefox ${match[1]} / Gecko`, browser: `Firefox ${match[1]}` };
  match = ua.match(/Version\/([\d.]+).*Safari/);
  if (match) return { engine: `Safari ${match[1]} / WebKit`, browser: `Safari ${match[1]}` };
  return { engine: "Unknown", browser: "Unknown" };
}

function cmdCore() {
  const d = t();
  const core = detectCore();
  pushOutput([`${d.coreLabel}${core.engine}`, `${d.browserLabel}${core.browser}`]);
}

function parseOsFromUa() {
  const ua = navigator.userAgent || "";
  let match = ua.match(/Windows NT ([\d.]+)/);
  if (match) return match[1] === "10.0" ? "Windows 10 / 11" : `Windows NT ${match[1]}`;
  match = ua.match(/Mac OS X ([\d_]+)/);
  if (match) {
    const version = match[1].replace(/_/g, ".").split(".").slice(0, 2).join(".");
    return `macOS ${version}`;
  }
  match = ua.match(/Android ([\d.]+)/);
  if (match) return `Android ${match[1].split(".")[0]}`;
  match = ua.match(/(?:iPhone|iPad|iPod).*?OS ([\d_]+)/);
  if (match) {
    const version = match[1].replace(/_/g, ".").split(".").slice(0, 2).join(".");
    return `iOS ${version}`;
  }
  if (/CrOS/.test(ua)) return "ChromeOS";
  if (/Linux/.test(ua)) return "Linux";
  return "Unknown";
}

async function detectOs() {
  const data = navigator.userAgentData;
  if (data && typeof data.getHighEntropyValues === "function") {
    try {
      const values = await data.getHighEntropyValues(["platform", "platformVersion"]);
      const platform = String(values.platform || data.platform || "").toLowerCase();
      const version = String(values.platformVersion || "");
      if (platform.includes("windows")) {
        const major = Number(version.split(".")[0]);
        if (Number.isFinite(major) && major > 0) return major >= 13 ? "Windows 11" : "Windows 10";
        return "Windows";
      }
      if (platform.includes("mac")) {
        const short = version.split(".").slice(0, 2).join(".");
        return short ? `macOS ${short}` : "macOS";
      }
      if (platform.includes("android")) {
        const major = version.split(".")[0];
        return major ? `Android ${major}` : "Android";
      }
      if (platform.includes("chrome")) return version ? `ChromeOS ${version}` : "ChromeOS";
      if (platform.includes("linux")) return "Linux";
    } catch (err) {
      /* fall back to user-agent parsing below */
    }
  }
  return parseOsFromUa();
}

async function cmdOs() {
  const os = await detectOs();
  pushOutput([`${t().osLabel}${os}`]);
}

function dayHash() {
  const now = new Date();
  const key = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return { key, hash: hash >>> 0 };
}

function cmdFortune() {
  const d = t();
  const { key, hash } = dayHash();
  const score = hash % 101;
  const cells = 20;
  const filled = Math.round((score / 100) * cells);
  const bar = `${"█".repeat(filled)}${"░".repeat(cells - filled)}`;
  let bucket = 2;
  if (score >= 90) bucket = 0;
  else if (score >= 75) bucket = 1;
  else if (score >= 55) bucket = 2;
  else if (score >= 35) bucket = 3;
  else bucket = 4;
  pushOutput([
    { text: `${d.fortuneTitle} · ${key}`, cls: "is-dim" },
    { text: `${bar}  ${score} / 100`, cls: "is-fortune" },
    { text: d.fortuneComments[bucket], cls: "is-good" },
  ]);
}

function normalizeTeam(raw) {
  const value = String(raw || "").toLowerCase().replace(/\s+/g, "");
  if (!value) return null;
  if (["rivulet", "rivuletlab", "rivulet.org.cn", "涧想", "涧想工作室"].includes(value)) {
    return "rivulet";
  }
  if (["okteam", "ok-team", "ok", "ok团队"].includes(value)) return "okteam";
  return null;
}

function cmdNb(args) {
  const d = t();
  const target = normalizeTeam(args);
  if (!target) {
    pushError([d.nbUnknown(String(args || "").trim()), d.nbHint]);
    return;
  }
  const set = PRAISE[state.lang][target];
  pushOutput([
    { text: set.label, cls: "is-accent" },
    { text: `「${pick(set.lines)}」`, cls: "is-good" },
  ]);
}

function cmdLove(args) {
  const d = t();
  let name = String(args || "").trim();
  if (!name) {
    pushError([d.loveMissing]);
    return;
  }
  if (
    (name.startsWith('"') && name.endsWith('"') && name.length > 1) ||
    (name.startsWith("'") && name.endsWith("'") && name.length > 1)
  ) {
    name = name.slice(1, -1).trim();
  }
  if (!name) {
    pushError([d.loveMissing]);
    return;
  }
  pushOutput([
    { text: d.loveTo(name), cls: "is-accent" },
    { text: `「${pick(LOVE_LINES[state.lang])}」`, cls: "is-good" },
  ]);
}

function cmdDisplay(args) {
  const d = t();
  const text = String(args || "").trim();
  try {
    // Empty argument = reset: remove the key and tell the hero to fall back.
    if (text) localStorage.setItem(STORAGE_DISPLAY, text);
    else localStorage.removeItem(STORAGE_DISPLAY);
  } catch (err) {
    /* storage may be unavailable; the event still updates this page view */
  }
  try {
    window.dispatchEvent(new CustomEvent("ms:display", { detail: { text } }));
  } catch (err) {
    /* CustomEvent should always exist; never fail the command on it */
  }
  if (text) {
    pushOutput([{ text: d.displaySet(text), cls: "is-good" }]);
  } else {
    pushOutput([{ text: d.displayReset, cls: "is-dim" }]);
  }
}

function cmdCopyright() {
  pushOutput(t().copyrightLines);
}

function cmdLang(args) {
  const value = String(args || "").trim().toLowerCase();
  if (value !== "zh" && value !== "en") {
    pushError([t().langUsage]);
    return;
  }
  state.lang = value;
  saveLang();
  applyLang();
  const d = t();
  pushOutput([{ text: d.langSwitched, cls: "is-good" }]);
  toast.show(d.langToast, { type: "terminal" });
}

function cmdRm(args) {
  const value = String(args || "").trim();
  if (!/^-rf\s+\*$/i.test(value)) {
    pushError([t().rmUsage]);
    return undefined;
  }
  return destroyWorld();
}

/* -------------------------------------------------------------------------- */
/* /rm -rf * — dissolve the page and draw the dot-matrix 404                  */
/* -------------------------------------------------------------------------- */

const DOOM_GLYPHS = {
  4: ["1001", "1001", "1111", "0001", "0001"],
  0: ["1111", "1001", "1001", "1001", "1111"],
};

function wipeStorage() {
  let removed = 0;
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith("ms.")) keys.push(key);
    }
    for (const key of keys) {
      try {
        localStorage.removeItem(key);
        removed += 1;
      } catch (err) {
        /* keep going: one blocked key must not stop the show */
      }
    }
  } catch (err) {
    /* storage blocked entirely; the visual easter egg still runs */
  }
  return removed;
}

async function destroyWorld() {
  const d = t();
  pushOutput([{ text: d.rmWarn, cls: "is-warn" }]);
  scrollToEnd();
  await wait(700);

  const removed = wipeStorage();
  pushOutput([{ text: d.rmDeleted(removed), cls: "is-dim" }]);
  await wait(420);

  const hide = (node) => {
    if (!node || node.classList.contains("term-voided")) return;
    node.classList.add("term-voided");
    node.setAttribute("aria-hidden", "true");
  };

  const nav = document.querySelector(".site-nav");
  if (nav) {
    hide(nav);
    await wait(240);
  }

  const sections = Array.from(document.querySelectorAll("main > *"));
  for (const section of sections) {
    hide(section);
    await wait(120);
  }

  const leftovers = document.querySelectorAll(
    ".site-footer, .home-dock, .toast-layer, .page-transition"
  );
  leftovers.forEach(hide);
  toast.hideAll();
  await wait(560);

  state.destroyed = true;
  closeTerminal();
  await wait(300);

  if (els.input) els.input.disabled = true;
  showDoom();
  handOverToStandalone404();
}

/* v0.2.0: the standalone 404 page ships with the site, so after the in-page
   dissolve (and a brief beat of the dot screen) hand the viewer over for real.
   A short delay lets the last dissolve frame land before the page swap. */
function handOverToStandalone404() {
  let target;
  try {
    target = new URL("404.html", location.href).href;
  } catch (err) {
    return;
  }
  wait(400).then(() => {
    location.href = target;
  });
}

function drawDoom(canvas, animate) {
  if (!canvas) return;
  if (state.doomFrame) {
    cancelAnimationFrame(state.doomFrame);
    state.doomFrame = 0;
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const ink = theme.color("--dot-ink") || (theme.isDark ? "#f5f5f7" : "#1d1d1f");
  ctx.fillStyle = ink;

  const glyphs = ["4", "0", "4"];
  const rows = 5;
  const cols = 4;
  const gap = 1;
  const totalCols = cols * glyphs.length + gap * (glyphs.length - 1);
  const spacing = Math.min(width / (totalCols + 6), (height * 0.46) / (rows + 2));
  const radius = Math.max(1.4, spacing * 0.34);
  const gridW = (totalCols - 1) * spacing;
  const gridH = (rows - 1) * spacing;
  const originX = (width - gridW) / 2;
  const originY = height * 0.42 - gridH / 2;

  const dots = [];
  glyphs.forEach((glyph, glyphIndex) => {
    const map = DOOM_GLYPHS[glyph];
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (map[r][c] !== "1") continue;
        const col = glyphIndex * (cols + gap) + c;
        dots.push({
          x: originX + col * spacing,
          y: originY + r * spacing,
          delay: (col * 0.55 + r * 0.9) * 0.055,
        });
      }
    }
  });

  const paint = (progress) => {
    ctx.clearRect(0, 0, width, height);
    for (const dot of dots) {
      const local = Math.min(1, Math.max(0, (progress - dot.delay) / 0.32));
      if (local <= 0) continue;
      const eased = 1 - Math.pow(1 - local, 3);
      ctx.globalAlpha = 0.16 + 0.84 * eased;
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, radius * (0.45 + 0.55 * eased), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  if (!animate || prefersReducedMotion()) {
    paint(Number.POSITIVE_INFINITY);
    return;
  }

  paint(0);
  const start = performance.now();
  const duration = 1100;
  const tick = (now) => {
    const progress = Math.min(1, (now - start) / duration);
    paint(progress * 1.9);
    if (progress < 1) {
      state.doomFrame = requestAnimationFrame(tick);
    } else {
      state.doomFrame = 0;
    }
  };
  state.doomFrame = requestAnimationFrame(tick);
}

function showDoom() {
  if (state.doom) return;
  const d = t();
  const overlay = document.createElement("div");
  overlay.className = "term-doom";
  overlay.setAttribute("role", "alert");
  overlay.setAttribute("aria-label", d.doomTitle);

  const canvas = document.createElement("canvas");
  canvas.className = "term-doom__canvas";
  canvas.setAttribute("aria-hidden", "true");

  const copy = document.createElement("div");
  copy.className = "term-doom__copy";
  const title = document.createElement("p");
  title.className = "term-doom__title";
  title.textContent = d.doomTitle;
  const hint = document.createElement("p");
  hint.className = "term-doom__hint";
  hint.textContent = d.doomHint;
  copy.append(title, hint);
  overlay.append(canvas, copy);

  document.body.appendChild(overlay);
  state.doom = overlay;
  state.doomCanvas = canvas;

  lockScroll();
  document.documentElement.classList.add("is-doomed");
  drawDoom(canvas, true);
  requestAnimationFrame(() => overlay.classList.add("is-on"));

  theme.onChange(() => drawDoom(state.doomCanvas, false));
  window.addEventListener(
    "resize",
    debounce(() => drawDoom(state.doomCanvas, false), 180)
  );
}

/* -------------------------------------------------------------------------- */
/* Init + public API                                                         */
/* -------------------------------------------------------------------------- */

function init() {
  if (state.initialized) return;
  state.initialized = true;
  state.lang = loadLang();

  ensure();
  bind();
  applyLang();
  renderGreeting();

  // QA hook: ?terminal=1[&cmd=...] — documented in the file header.
  let params;
  try {
    params = new URLSearchParams(location.search);
  } catch (err) {
    return;
  }
  if (params.get("terminal") !== "1") return;
  const commands = params.getAll("cmd").filter((command) => command && command.trim());
  requestAnimationFrame(() => {
    openTerminal();
    if (!commands.length) return;
    wait(520).then(async () => {
      for (const command of commands) {
        await runCommand(command);
        await wait(360);
      }
    });
  });
}

export const terminal = {
  init,
  open() {
    openTerminal();
  },
  close() {
    closeTerminal();
  },
  toggle() {
    if (state.open) closeTerminal();
    else openTerminal();
  },
  get isOpen() {
    return state.open;
  },
};

export default terminal;
