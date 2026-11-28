/* Boot sequence shared by every page.
 *
 * The page module is imported asynchronously (not awaited at top level) so the
 * document can finish loading without waiting for every section to mount.
 * Modules that need the full page can listen for the `app:ready` event. */

import { theme } from "./core/theme.js";
import { mountChrome, initChrome } from "./core/components.js";
import { cursor } from "./core/cursor.js";
import { terminal } from "./core/terminal.js";
/* Module imports are not covered by the host's automatic cache busting: only
   files referenced from HTML get a fresh URL per deploy, nested modules keep
   their URL. They are therefore requested with the release tag below, so the
   browser and the CDN pick up the new copies. */
import { initDonate } from "./core/donate-modal.js?v=0.4.0";
import { isTouchDevice } from "./core/dom.js";

/* Bump together with the matching `?v=` in the modules that import site.js. */
const ASSET_VERSION = "0.4.0";

const root = document.documentElement;
const touch = isTouchDevice();
root.classList.toggle("is-touch", touch);
root.classList.toggle("is-desktop", !touch);

theme.init();
mountChrome();
initChrome();
cursor.init();
terminal.init();
initDonate();

const page = document.body.dataset.page || "home";

async function bootPage() {
  try {
    const module = await import(`./pages/${page}.js?v=${ASSET_VERSION}`);
    if (typeof module.init === "function") await module.init();
  } catch (err) {
    console.error(`[boot] page module "${page}" failed`, err);
  }

  // Title-dot mini screens live in JS-rendered sections, so initialise them
  // after the page module has mounted its content.
  try {
    const mod = await import("./core/dotmatrix.js");
    if (typeof mod.initTitleDots === "function") mod.initTitleDots(document);
  } catch (err) {
    console.warn("[boot] title dots unavailable", err);
  }

  root.classList.add("is-booted");
  window.dispatchEvent(new CustomEvent("app:ready"));
}

bootPage();
