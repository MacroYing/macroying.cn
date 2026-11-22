/* Home page orchestrator. Each section owns its own module + stylesheet. */

import * as hero from "../home/hero.js";
import * as dock from "../home/dock.js";
import * as profile from "../home/profile.js";
import * as works from "../home/works.js";
import * as wall from "../home/wall.js";

export async function init() {
  const order = [
    ["hero", hero],
    ["dock", dock],
    ["profile", profile],
    ["works", works],
    ["wall", wall],
  ];
  for (const [name, mod] of order) {
    try {
      if (typeof mod.init === "function") await mod.init();
    } catch (err) {
      console.error(`[home] section "${name}" failed`, err);
    }
  }
}
