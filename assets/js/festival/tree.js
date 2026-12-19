/* ==========================================================================
   节日 — 圣诞树场景
   一棵三渲二风格的微缩圣诞树：五层带波浪裙边的树冠、积雪、方形底座、路灯、
   长椅与睡着的猫。树上的礼物由祝福决定——每条祝福挂一件对应的礼物模型，
   点一下就能读到祝福。视角可以自由环视与缩放。
   ========================================================================== */

import * as THREE from "../vendor/three.module.min.js?v=0.4.1";
import {
  addOutlineNormals,
  bake,
  dotTexture,
  giftOf,
  glowTexture,
  outlineMaterial,
  part,
  renderGiftThumbnails,
  setOutlineColor,
  toonGradient,
  toonMesh,
} from "./gifts.js?v=0.4.1";

const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;

/* 底座雪面高度；树的各层高度都从它算起。 */
const BASE_TOP = 0.4;
const STAR_Y = 3.6;

/* 默认视角：方位角与俯仰角（俯仰角自竖直轴量起）。 */
const HOME_THETA = 0.62;
const HOME_PHI = 1.2;

/* 树冠：自下而上五层圆锥，y 为该层底边高度。 */
const TIERS = [
  { r: 1.3, h: 1.1, y: 0.42 },
  { r: 1.05, h: 1.0, y: 1.02 },
  { r: 0.82, h: 0.92, y: 1.62 },
  { r: 0.6, h: 0.84, y: 2.18 },
  { r: 0.4, h: 0.76, y: 2.7 },
];
const PETALS = [9, 8, 7, 6, 5];
const GREENS = ["#2b8756", "#31965f", "#2b8756", "#31965f", "#39a56b"];
const SNOW = "#eef4ff";

const LAMP = { x: -1.78, z: 1.72 };

/* 亮 / 暗两套光：白天是干净的日光，夜里只剩月光和几处暖光。 */
const THEMES = {
  light: {
    outline: "#1d2433",
    hemiSky: "#ffffff",
    hemiGround: "#c9d6ea",
    hemi: 1.5,
    key: "#fff3df",
    keyPower: 1.9,
    lamp: 1.2,
    star: 0.5,
    glow: 0.45,
    pool: 0.26,
    snow: "#9fb3d6",
  },
  dark: {
    outline: "#0b0f18",
    hemiSky: "#9db4e8",
    hemiGround: "#3b4666",
    hemi: 1.05,
    key: "#b9c9ff",
    keyPower: 1.05,
    lamp: 2.8,
    star: 1.4,
    glow: 0.95,
    pool: 0.5,
    snow: "#ffffff",
  },
};

/* ----------------------------------------------------------------- helpers */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 树冠外轮廓在高度 y 处的半径（取各层圆锥里最靠外的那个）。 */
function envelope(y) {
  let radius = 0;
  for (const tier of TIERS) {
    const t = (y - tier.y) / tier.h;
    if (t < 0 || t > 1) continue;
    radius = Math.max(radius, tier.r * (1 - t));
  }
  return radius;
}

/**
 * 把圆锥 / 圆台的下摆改成波浪形：越靠近底边起伏越大，凸出的瓣略微下垂。
 * topWave 让积雪带的上沿反向起伏（凹处积雪更厚）。
 */
function displace(geometry, tier, petals, depth, topWave = 0) {
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = THREE.MathUtils.clamp((y - tier.y) / tier.h, 0, 1);
    const k = (1 - t) * (1 - t);
    const angle = Math.atan2(z, x);
    const wave = Math.cos(angle * petals);
    const scale = 1 + depth * k * wave;
    const droop = -0.07 * k * (wave * 0.5 + 0.5);
    const lift = topWave && t > 0.2 ? -topWave * wave : 0;
    pos.setXYZ(i, x * scale, y + droop + lift, z * scale);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function roundedSquare(size, radius) {
  const s = size / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-s + radius, -s);
  shape.lineTo(s - radius, -s);
  shape.quadraticCurveTo(s, -s, s, -s + radius);
  shape.lineTo(s, s - radius);
  shape.quadraticCurveTo(s, s, s - radius, s);
  shape.lineTo(-s + radius, s);
  shape.quadraticCurveTo(-s, s, -s, s - radius);
  shape.lineTo(-s, -s + radius);
  shape.quadraticCurveTo(-s, -s, -s + radius, -s);
  return shape;
}

/** 圆角方板：挤出后转成水平，厚度方向朝上。 */
function slab(size, radius, depth, bevel) {
  const geometry = new THREE.ExtrudeGeometry(roundedSquare(size, radius), {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geometry.rotateX(-HALF_PI);
  return geometry;
}

function starGeometry() {
  const shape = new THREE.Shape();
  const outer = 0.2;
  const inner = 0.088;
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = (i / 10) * TAU + HALF_PI;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.014,
    bevelSegments: 1,
  });
  geometry.translate(0, 0, -0.025);
  return addOutlineNormals(geometry);
}

/* --------------------------------------------------------------- geometry */

function buildTreeGeometry() {
  const group = new THREE.Group();

  TIERS.forEach((tier, index) => {
    const cone = new THREE.ConeGeometry(tier.r, tier.h, 48, 6);
    cone.translate(0, tier.y + tier.h / 2, 0);
    group.add(part(displace(cone, tier, PETALS[index], 0.09), GREENS[index]));

    /* 每层裙边压一圈积雪：比树冠略大的圆台，用同一套起伏贴合。 */
    const band = tier.h * 0.27;
    const rTop = tier.r * (1 - band / tier.h);
    const snow = new THREE.CylinderGeometry(rTop + 0.018, tier.r + 0.04, band, 48, 2);
    snow.translate(0, tier.y + band / 2, 0);
    group.add(part(displace(snow, tier, PETALS[index], 0.09, 0.045), SNOW));
  });

  group.add(part(new THREE.CylinderGeometry(0.15, 0.19, 0.56, 16), "#8a5a3a", [0, 0.28, 0]));
  return bake(group);
}

function buildBaseGeometry() {
  const group = new THREE.Group();
  const plinth = slab(4.7, 0.34, 0.22, 0.03);
  plinth.translate(0, 0.03, 0);
  group.add(part(plinth, "#4a3b34"));
  const trim = slab(4.52, 0.3, 0.03, 0.01);
  trim.translate(0, 0.26, 0);
  group.add(part(trim, "#c9a24a"));
  const snow = slab(4.36, 0.28, 0.08, 0.03);
  snow.translate(0, 0.29, 0);
  group.add(part(snow, SNOW));
  return bake(group);
}

/* 布景：路灯、长椅和猫、雪人、几只小盒子。位置都记在 PROPS 里，
   树下摆放祝福礼物时要避开它们。 */
const PROPS = [
  { x: LAMP.x, z: LAMP.z, r: 0.2 },
  { x: 1.45, z: 1.8, r: 0.5 },
  { x: 1.85, z: -0.7, r: 0.3 },
  { x: -0.95, z: 1.72, r: 0.26 },
  { x: 0.35, z: -1.8, r: 0.26 },
];

function buildPropsGeometry() {
  const group = new THREE.Group();
  const iron = "#2c3340";
  const wood = "#9a6a44";

  const lamp = new THREE.Group();
  lamp.position.set(LAMP.x, BASE_TOP, LAMP.z);
  lamp.add(part(new THREE.CylinderGeometry(0.07, 0.085, 0.05, 14), iron, [0, 0.025, 0]));
  lamp.add(part(new THREE.CylinderGeometry(0.026, 0.03, 1.3, 10), iron, [0, 0.68, 0]));
  lamp.add(part(new THREE.BoxGeometry(0.13, 0.03, 0.13), iron, [0, 1.3, 0]));
  lamp.add(part(new THREE.ConeGeometry(0.11, 0.08, 12), iron, [0, 1.5, 0]));
  group.add(lamp);

  const bench = new THREE.Group();
  bench.position.set(1.45, BASE_TOP, 1.8);
  bench.rotation.y = Math.PI + 0.35;
  bench.add(part(new THREE.BoxGeometry(0.66, 0.035, 0.2), wood, [0, 0.17, 0]));
  bench.add(part(new THREE.BoxGeometry(0.66, 0.15, 0.03), wood, [0, 0.29, -0.1]));
  bench.add(part(new THREE.BoxGeometry(0.035, 0.17, 0.18), "#5b4030", [-0.27, 0.085, 0]));
  bench.add(part(new THREE.BoxGeometry(0.035, 0.17, 0.18), "#5b4030", [0.27, 0.085, 0]));
  /* 长椅上睡着的白猫 */
  bench.add(part(new THREE.SphereGeometry(0.075, 14, 10), "#fbfbfd", [-0.06, 0.245, 0.01], [0, 0, 0], [1.4, 0.78, 0.95]));
  bench.add(part(new THREE.SphereGeometry(0.05, 12, 10), "#fbfbfd", [0.075, 0.255, 0.02]));
  bench.add(part(new THREE.ConeGeometry(0.018, 0.04, 6), "#f1e9e2", [0.055, 0.305, 0.02]));
  bench.add(part(new THREE.ConeGeometry(0.018, 0.04, 6), "#f1e9e2", [0.1, 0.305, 0.02]));
  bench.add(part(new THREE.SphereGeometry(0.03, 8, 6), "#f1e9e2", [-0.17, 0.225, 0.03], [0, 0, 0], [1.6, 0.6, 0.8]));
  group.add(bench);

  const snowman = new THREE.Group();
  snowman.position.set(1.85, BASE_TOP, -0.7);
  snowman.rotation.y = 1.1;
  snowman.add(part(new THREE.SphereGeometry(0.17, 18, 14), "#fbfdff", [0, 0.14, 0]));
  snowman.add(part(new THREE.SphereGeometry(0.115, 16, 12), "#fbfdff", [0, 0.37, 0]));
  snowman.add(part(new THREE.TorusGeometry(0.095, 0.026, 8, 18), "#d8232a", [0, 0.275, 0], [HALF_PI, 0, 0]));
  snowman.add(part(new THREE.ConeGeometry(0.02, 0.075, 8), "#ff8a3d", [0, 0.37, 0.13], [HALF_PI, 0, 0]));
  snowman.add(part(new THREE.SphereGeometry(0.014, 8, 6), "#20242e", [-0.04, 0.405, 0.1]));
  snowman.add(part(new THREE.SphereGeometry(0.014, 8, 6), "#20242e", [0.04, 0.405, 0.1]));
  snowman.add(part(new THREE.CylinderGeometry(0.055, 0.06, 0.08, 12), iron, [0, 0.5, 0]));
  snowman.add(part(new THREE.CylinderGeometry(0.08, 0.08, 0.012, 12), iron, [0, 0.462, 0]));
  group.add(snowman);

  const boxes = [
    { size: [0.24, 0.18, 0.24], color: "#d8232a", ribbon: "#f6c445", pos: [-0.95, 0.09, 1.72], rot: 0.3 },
    { size: [0.18, 0.22, 0.18], color: "#2f8f5b", ribbon: "#ffffff", pos: [0.35, 0.11, -1.8], rot: -0.4 },
  ];
  boxes.forEach((item) => {
    const box = new THREE.Group();
    box.position.set(item.pos[0], BASE_TOP + item.pos[1], item.pos[2]);
    box.rotation.y = item.rot;
    const [w, h, d] = item.size;
    box.add(part(new THREE.BoxGeometry(w, h, d), item.color));
    box.add(part(new THREE.BoxGeometry(w + 0.008, h + 0.008, d * 0.18), item.ribbon));
    box.add(part(new THREE.BoxGeometry(w * 0.18, h + 0.008, d + 0.008), item.ribbon));
    group.add(box);
  });

  return bake(group);
}

/* 挂点：每一行都挂在一层裙边的下沿，礼物用细线垂在裙边外侧。
   ya 锚点高度（树自身坐标），n 这一行的件数，thread 细线长度。 */
const ROWS = [
  { ya: 1.02, n: 7, scale: 1.9, thread: 0.05 },
  { ya: 1.62, n: 6, scale: 1.7, thread: 0.05 },
  { ya: 2.18, n: 5, scale: 1.5, thread: 0.06 },
  { ya: 2.7, n: 3, scale: 1.25, thread: 0.06 },
  { ya: 3.1, n: 2, scale: 1.05, thread: 0.05 },
];

/**
 * 在圆周上按“最远点优先”依次挑 count 个角度（第一个落在 offset）：
 * 前几件先落在彼此最远的位置，填满之后正好均匀一圈。
 */
function spreadAngles(count, offset) {
  const steps = count * 8;
  const picked = [((offset % TAU) + TAU) % TAU];
  while (picked.length < count) {
    let best = 0;
    let bestGap = -1;
    for (let j = 0; j < steps; j += 1) {
      const angle = (j / steps) * TAU;
      let gap = Infinity;
      for (const other of picked) {
        const d = Math.abs(angle - other) % TAU;
        gap = Math.min(gap, Math.min(d, TAU - d));
      }
      if (gap > bestGap + 1e-9) {
        bestGap = gap;
        best = j;
      }
    }
    picked.push((best / steps) * TAU);
  }
  return picked;
}

function buildSlots() {
  const slots = [];

  /* 树上：先在每一行各挂一件，再回头补齐——祝福不多时也能从上到下都有东西。 */
  const rows = ROWS.map((row, rowIndex) =>
    spreadAngles(row.n, rowIndex * 0.9).map((angle) => {
      const rb = envelope(row.ya) + 0.015;
      return {
        angle,
        scale: row.scale,
        thread: row.thread,
        anchor: new THREE.Vector3(Math.sin(angle) * rb, row.ya, Math.cos(angle) * rb),
        ground: false,
      };
    })
  );
  const longest = Math.max(...rows.map((row) => row.length));
  for (let i = 0; i < longest; i += 1) {
    for (const row of rows) if (row[i]) slots.push(row[i]);
  }

  /* 树上挂满之后，多出来的祝福摆在树下的雪地上（两圈，自动避开布景）。 */
  const taken = [];
  for (const ring of [
    { r: 1.78, scale: 1.5, count: 9 },
    { r: 2.05, scale: 1.3, count: 11 },
  ]) {
    const steps = 72;
    const candidates = [];
    for (let i = 0; i < steps; i += 1) {
      const angle = (i / steps) * TAU + ring.r * 0.7;
      const x = Math.sin(angle) * ring.r;
      const z = Math.cos(angle) * ring.r;
      if (PROPS.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 0.26)) continue;
      if (taken.some((s) => Math.hypot(s.x - x, s.z - z) < 0.44)) continue;
      candidates.push({ angle, x, z });
    }
    /* 同样按最远点优先挑选，件数少时也不会挤在一侧。 */
    const chosen = [];
    while (chosen.length < ring.count && candidates.length) {
      let best = 0;
      let bestGap = -1;
      candidates.forEach((candidate, index) => {
        let gap = Infinity;
        for (const other of chosen) {
          const d = Math.abs(candidate.angle - other.angle) % TAU;
          gap = Math.min(gap, Math.min(d, TAU - d));
        }
        if (gap > bestGap + 1e-9) {
          bestGap = gap;
          best = index;
        }
      });
      chosen.push(candidates.splice(best, 1)[0]);
    }
    for (const spot of chosen) {
      const slot = { x: spot.x, z: spot.z, ring: ring.r, angle: spot.angle, scale: ring.scale, ground: true };
      taken.push(slot);
      slots.push(slot);
    }
  }

  return slots;
}

/* ------------------------------------------------------------------ scene */

export function createTree(canvas, options = {}) {
  const reducedMotion = Boolean(options.reducedMotion);
  const onPick = typeof options.onPick === "function" ? options.onPick : () => {};

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
  } catch (error) {
    console.warn("[festival] WebGL 不可用", error);
    return null;
  }

  /* 上下文丢失时 three.js 会在浏览器恢复后自行重建，这里只负责通知页面 */
  let contextLost = false;
  const onContextLost = () => {
    contextLost = true;
    options.onLost?.();
  };
  const onContextRestored = () => {
    contextLost = false;
    options.onRestored?.();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);

  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);
  const TARGET = new THREE.Vector3(0, 1.6, 0);

  /* ---- 灯光 ---- */
  const hemi = new THREE.HemisphereLight("#ffffff", "#c9d6ea", 1.5);
  scene.add(hemi);

  const key = new THREE.DirectionalLight("#fff3df", 1.9);
  key.position.set(3.4, 6.2, 4.4);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -3.8;
  key.shadow.camera.right = 3.8;
  key.shadow.camera.top = 5;
  key.shadow.camera.bottom = -3.8;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 18;
  key.shadow.bias = -0.0012;
  key.shadow.normalBias = 0.03;
  scene.add(key);
  scene.add(key.target);

  /* ---- 树与底座 ---- */
  /* bake() 会把几何体的包围盒中心移到原点，这里按它给出的 center 放回设计坐标。 */
  const treeBaked = buildTreeGeometry();
  const tree = toonMesh(treeBaked.geometry, { thickness: 0.022 });
  tree.children[0].receiveShadow = true;
  tree.position.set(treeBaked.center.x, treeBaked.center.y + BASE_TOP, treeBaked.center.z);
  scene.add(tree);

  const baseBaked = buildBaseGeometry();
  const base = toonMesh(baseBaked.geometry, { thickness: 0.024 });
  base.children[0].receiveShadow = true;
  base.position.copy(baseBaked.center);
  scene.add(base);

  const propsBaked = buildPropsGeometry();
  const props = toonMesh(propsBaked.geometry, { thickness: 0.013 });
  props.children[0].receiveShadow = true;
  props.position.copy(propsBaked.center);
  scene.add(props);

  /* ---- 星星 ---- */
  const star = new THREE.Group();
  star.position.set(0, BASE_TOP + STAR_Y, 0);
  const starGeometryValue = starGeometry();
  const starMesh = new THREE.Mesh(
    starGeometryValue,
    new THREE.MeshToonMaterial({
      color: "#ffd24a",
      emissive: "#ff9d00",
      emissiveIntensity: 0.45,
      gradientMap: toonGradient(),
    })
  );
  star.add(starMesh);
  star.add(new THREE.Mesh(starGeometryValue, outlineMaterial(THEMES.light.outline, 0.014)));

  const glow = glowTexture();
  const starGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glow,
      color: "#ffd98a",
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  starGlow.scale.setScalar(1.5);
  star.add(starGlow);
  const starLight = new THREE.PointLight("#ffd27a", 0.5, 3.2, 2);
  star.add(starLight);
  scene.add(star);

  /* ---- 路灯的灯罩、暖光 ---- */
  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.13, 0.1),
    new THREE.MeshBasicMaterial({ color: "#ffe9b8" })
  );
  glass.position.set(LAMP.x, BASE_TOP + 1.375, LAMP.z);
  scene.add(glass);

  const lampGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glow,
      color: "#ffd08a",
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  lampGlow.position.copy(glass.position);
  lampGlow.scale.setScalar(1.25);
  scene.add(lampGlow);

  const lampLight = new THREE.PointLight("#ffd39a", 1.2, 3.6, 2);
  lampLight.position.copy(glass.position);
  scene.add(lampLight);

  /* 树下雪地上一圈暖色光斑 */
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 4.2),
    new THREE.MeshBasicMaterial({
      map: glow,
      color: "#ffcf8a",
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    })
  );
  pool.rotation.x = -HALF_PI;
  pool.position.y = BASE_TOP + 0.006;
  scene.add(pool);

  /* ---- 灯串 ---- */
  const BULBS = 54;
  const bulbs = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.036, 10, 8),
    new THREE.MeshBasicMaterial({ color: "#ffffff" }),
    BULBS
  );
  /* 每颗灯泡外再罩一圈柔光，夜里像真的亮着。 */
  const haloPositions = new Float32Array(BULBS * 3);
  const haloColors = new Float32Array(BULBS * 3);
  const haloGeometry = new THREE.BufferGeometry();
  haloGeometry.setAttribute("position", new THREE.BufferAttribute(haloPositions, 3));
  haloGeometry.setAttribute("color", new THREE.BufferAttribute(haloColors, 3));
  const halo = new THREE.Points(
    haloGeometry,
    new THREE.PointsMaterial({
      map: glow,
      size: 0.36,
      transparent: true,
      opacity: 0.6,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      vertexColors: true,
    })
  );
  const bulbSeeds = [];
  {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let i = 0; i < BULBS; i += 1) {
      const s = i / (BULBS - 1);
      const y = 0.56 + s * 2.82;
      const r = envelope(y) * 1.04 + 0.02;
      const angle = s * 5.5 * TAU + 0.4;
      dummy.position.set(Math.sin(angle) * r, y, Math.cos(angle) * r);
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);
      haloPositions[i * 3] = dummy.position.x;
      haloPositions[i * 3 + 1] = dummy.position.y;
      haloPositions[i * 3 + 2] = dummy.position.z;
      color.setHSL(0.108 + (i % 3) * 0.012, 1, 0.66);
      bulbs.setColorAt(i, color);
      haloColors[i * 3] = color.r;
      haloColors[i * 3 + 1] = color.g;
      haloColors[i * 3 + 2] = color.b;
      bulbSeeds.push({ base: color.clone(), phase: i * 1.7 });
    }
    bulbs.instanceMatrix.needsUpdate = true;
  }
  bulbs.position.y = BASE_TOP;
  halo.position.y = BASE_TOP;
  scene.add(bulbs);
  scene.add(halo);

  /* ---- 雪 ---- */
  const SNOW_COUNT = 260;
  const SNOW_HEIGHT = 5.8;
  const snowPositions = new Float32Array(SNOW_COUNT * 3);
  const snowSeeds = [];
  {
    const random = mulberry32(20261225);
    for (let i = 0; i < SNOW_COUNT; i += 1) {
      const r = Math.sqrt(random()) * 3.5;
      const angle = random() * TAU;
      snowSeeds.push({
        x: Math.sin(angle) * r,
        z: Math.cos(angle) * r,
        y: random() * SNOW_HEIGHT,
        speed: 0.22 + random() * 0.3,
        phase: random() * TAU,
      });
    }
  }
  const snowGeometry = new THREE.BufferGeometry();
  snowGeometry.setAttribute("position", new THREE.BufferAttribute(snowPositions, 3));
  const snowPoints = new THREE.Points(
    snowGeometry,
    new THREE.PointsMaterial({
      map: dotTexture(),
      size: 0.085,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      color: "#ffffff",
    })
  );
  snowPoints.frustumCulled = false;
  scene.add(snowPoints);

  function updateSnow(t) {
    for (let i = 0; i < SNOW_COUNT; i += 1) {
      const seed = snowSeeds[i];
      snowPositions[i * 3] = seed.x + Math.sin(t * 0.5 + seed.phase) * 0.06;
      snowPositions[i * 3 + 1] =
        ((seed.y - t * seed.speed) % SNOW_HEIGHT + SNOW_HEIGHT) % SNOW_HEIGHT - 0.3;
      snowPositions[i * 3 + 2] = seed.z + Math.cos(t * 0.4 + seed.phase) * 0.06;
    }
    snowGeometry.attributes.position.needsUpdate = true;
  }

  /* ---- 礼物 ---- */
  const slots = buildSlots();
  const treeSlotCount = slots.filter((slot) => !slot.ground).length;
  const ornaments = [];
  const pickables = [];
  const prototypes = new Map();
  const ornamentRoot = new THREE.Group();
  ornamentRoot.position.y = BASE_TOP;
  scene.add(ornamentRoot);

  const stringGeometry = new THREE.CylinderGeometry(0.006, 0.006, 1, 5);
  const stringMaterial = new THREE.MeshToonMaterial({ color: "#e9dcc0", gradientMap: toonGradient() });
  const UP = new THREE.Vector3(0, 1, 0);

  function prototype(gift) {
    let proto = prototypes.get(gift.id);
    if (!proto) {
      const baked = bake(gift.build());
      proto = { geometry: baked.geometry, box: baked.box };
      prototypes.set(gift.id, proto);
    }
    return proto;
  }

  function clearOrnaments() {
    ornaments.forEach((ornament) => ornamentRoot.remove(ornament.anchor));
    ornaments.length = 0;
    pickables.length = 0;
  }

  function addOrnament(blessing, index, born) {
    const gift = giftOf(blessing.gift);
    const proto = prototype(gift);
    const slotIndex =
      index < treeSlotCount ? index : treeSlotCount + ((index - treeSlotCount) % (slots.length - treeSlotCount));
    const layer = index < slots.length ? 0 : Math.floor((index - treeSlotCount) / (slots.length - treeSlotCount));
    const slot = slots[slotIndex];
    const scale = slot.scale * Math.pow(0.86, layer);

    const anchor = new THREE.Group();
    const swing = new THREE.Group();
    anchor.add(swing);

    const model = toonMesh(proto.geometry, { thickness: 0.013 });
    model.scale.setScalar(scale);
    model.children[0].userData.blessingId = blessing.id;
    pickables.push(model.children[0]);

    if (slot.ground) {
      anchor.position.set(slot.x, 0, slot.z);
      anchor.rotation.y = slot.angle;
      model.position.y = -proto.box.min.y * scale;
      swing.add(model);
    } else {
      const top = proto.box.max.y * scale;
      const bottom = -proto.box.min.y * scale;
      const ym = slot.anchor.y - slot.thread - top;
      const rm =
        Math.max(envelope(ym - bottom), envelope(ym), envelope(ym + top)) + 0.16 * scale;
      const rb = Math.hypot(slot.anchor.x, slot.anchor.z);
      anchor.position.copy(slot.anchor);
      anchor.rotation.y = slot.angle;

      const toTop = new THREE.Vector3(0, ym + top - slot.anchor.y, rm - rb);
      const length = toTop.length();
      const string = new THREE.Mesh(stringGeometry, stringMaterial);
      string.position.copy(toTop).multiplyScalar(0.5);
      string.quaternion.setFromUnitVectors(UP, toTop.clone().normalize());
      string.scale.set(1, length, 1);
      swing.add(string);

      model.position.set(0, ym - slot.anchor.y, rm - rb);
      swing.add(model);
    }

    const ornament = {
      id: blessing.id,
      anchor,
      swing,
      model,
      angle: slot.angle,
      scale,
      phase: index * 2.399,
      born,
    };
    ornaments.push(ornament);
    ornamentRoot.add(anchor);
    return ornament;
  }

  /** 用祝福列表重建树上的礼物；bornId 指向的那件会带一个落下的入场动画。 */
  function setBlessings(list, bornId = null) {
    clearOrnaments();
    const now = performance.now();
    list.forEach((blessing, index) => {
      addOrnament(blessing, index, blessing.id === bornId ? now : 0);
    });
  }

  /* ---- 视角 ---- */
  const view = {
    theta: HOME_THETA,
    phi: HOME_PHI,
    radius: 13,
    targetTheta: HOME_THETA,
    targetPhi: HOME_PHI,
    targetRadius: 13,
    baseRadius: 13,
  };
  let lastInteract = -1e9;

  /* 默认视角下必须完整入画的点：底座四角（上下沿）与树顶的星星。 */
  const FIT_POINTS = [
    [-2.38, 0, -2.38],
    [2.38, 0, -2.38],
    [-2.38, 0, 2.38],
    [2.38, 0, 2.38],
    [-2.38, 0.4, -2.38],
    [2.38, 0.4, -2.38],
    [-2.38, 0.4, 2.38],
    [2.38, 0.4, 2.38],
    [0, 4.28, 0],
  ];
  const FIT_X = 0.94;
  const FIT_Y = 0.92;
  const fitCamera = new THREE.PerspectiveCamera();
  const fitPoint = new THREE.Vector3();
  const fitTarget = new THREE.Vector3();

  /** 在默认视角下，相机距离 radius、注视高度 targetY 时，画面被撑出多少（≤ 1 即完整入画）。 */
  function overflow(radius, targetY) {
    const sinPhi = Math.sin(HOME_PHI);
    fitCamera.fov = camera.fov;
    fitCamera.aspect = camera.aspect;
    fitCamera.near = camera.near;
    fitCamera.far = camera.far;
    fitCamera.updateProjectionMatrix();
    fitCamera.position.set(
      radius * sinPhi * Math.sin(HOME_THETA),
      targetY + radius * Math.cos(HOME_PHI),
      radius * sinPhi * Math.cos(HOME_THETA)
    );
    fitTarget.set(0, targetY, 0);
    fitCamera.lookAt(fitTarget);
    fitCamera.updateMatrixWorld();
    let worst = 0;
    for (const point of FIT_POINTS) {
      fitPoint.set(point[0], point[1], point[2]).project(fitCamera);
      worst = Math.max(worst, Math.abs(fitPoint.x) / FIT_X, Math.abs(fitPoint.y) / FIT_Y);
    }
    return worst;
  }

  function fitRadius() {
    /* 注视点高度与相机距离一起解：先对每个高度二分出刚好装下的距离，再取距离最小的那组。 */
    let bestRadius = Infinity;
    let bestY = TARGET.y;
    for (let y = 1.3; y <= 2.01; y += 0.05) {
      let low = 6;
      let high = 44;
      for (let i = 0; i < 16; i += 1) {
        const mid = (low + high) / 2;
        if (overflow(mid, y) > 1) low = mid;
        else high = mid;
      }
      if (high < bestRadius - 1e-3) {
        bestRadius = high;
        bestY = y;
      }
    }
    TARGET.y = bestY;
    view.baseRadius = bestRadius;
    const zoom = view.targetRadius / (view.radius || 1);
    view.targetRadius = view.baseRadius * THREE.MathUtils.clamp(zoom, 0.55, 1.8);
    if (view.radius === 13 && view.targetRadius === 13) view.radius = view.baseRadius;
  }

  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    fitRadius();
  }

  function resetView() {
    view.targetTheta = HOME_THETA + Math.round((view.theta - HOME_THETA) / TAU) * TAU;
    view.targetPhi = HOME_PHI;
    view.targetRadius = view.baseRadius;
    lastInteract = performance.now();
  }

  function focus(id) {
    const ornament = ornaments.find((item) => item.id === id);
    if (!ornament) return false;
    const current = view.targetTheta;
    view.targetTheta = ornament.angle + Math.round((current - ornament.angle) / TAU) * TAU + 0.28;
    view.targetPhi = 1.18;
    /* 只轻轻靠近一点：0.78 倍会按注视点放大，树尖和底座近角都会被画布裁掉。 */
    view.targetRadius = view.baseRadius * 0.98;
    lastInteract = performance.now() + 4000;
    return true;
  }

  /* ---- 交互 ---- */
  const pointers = new Map();
  let press = null;
  let pinch = 0;

  function pick(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(pickables, false);
    return hits.length ? hits[0].object.userData.blessingId : null;
  }

  function onPointerDown(event) {
    canvas.setPointerCapture?.(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    lastInteract = performance.now();
    if (pointers.size === 1) {
      press = { x: event.clientX, y: event.clientY, at: event.timeStamp, moved: false };
    } else if (pointers.size === 2) {
      const [a, b] = Array.from(pointers.values());
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
      if (press) press.moved = true;
    }
  }

  function onPointerMove(event) {
    const previous = pointers.get(event.pointerId);
    if (!previous) {
      if (event.pointerType === "mouse") {
        canvas.style.cursor = pick(event.clientX, event.clientY) ? "pointer" : "";
      }
      return;
    }
    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    previous.x = event.clientX;
    previous.y = event.clientY;
    lastInteract = performance.now();

    if (pointers.size === 1) {
      if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6) press.moved = true;
      view.targetTheta -= dx * 0.0062;
      view.targetPhi = THREE.MathUtils.clamp(view.targetPhi - dy * 0.005, 0.5, 1.5);
    } else if (pointers.size === 2) {
      const [a, b] = Array.from(pointers.values());
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch > 0 && distance > 0) {
        const next = view.targetRadius * (pinch / distance);
        view.targetRadius = THREE.MathUtils.clamp(next, view.baseRadius * 0.55, view.baseRadius * 1.8);
      }
      pinch = distance;
    }
  }

  function onPointerUp(event) {
    const wasSingle = pointers.size === 1;
    pointers.delete(event.pointerId);
    canvas.releasePointerCapture?.(event.pointerId);
    lastInteract = performance.now();
    if (wasSingle && press && !press.moved && event.timeStamp - press.at < 600) {
      const id = pick(event.clientX, event.clientY);
      if (id) onPick(id);
    }
    if (pointers.size === 0) press = null;
    pinch = 0;
  }

  function onWheel(event) {
    event.preventDefault();
    lastInteract = performance.now();
    const next = view.targetRadius * Math.exp(event.deltaY * 0.0012);
    view.targetRadius = THREE.MathUtils.clamp(next, view.baseRadius * 0.55, view.baseRadius * 1.8);
  }

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });

  /* ---- 主题 ---- */
  function setTheme(dark) {
    const theme = dark ? THEMES.dark : THEMES.light;
    setOutlineColor(theme.outline);
    hemi.color.set(theme.hemiSky);
    hemi.groundColor.set(theme.hemiGround);
    hemi.intensity = theme.hemi;
    key.color.set(theme.key);
    key.intensity = theme.keyPower;
    lampLight.intensity = theme.lamp;
    starLight.intensity = theme.star;
    lampGlow.material.opacity = theme.glow;
    starGlow.material.opacity = theme.glow * 1.15;
    pool.material.opacity = theme.pool;
    snowPoints.material.color.set(theme.snow);
    snowPoints.material.opacity = dark ? 0.85 : 0.92;
    halo.material.opacity = dark ? 0.75 : 0.5;
  }

  /* ---- 渲染循环 ---- */
  let raf = 0;
  let last = performance.now();
  let elapsed = 0;
  let onScreen = true;
  const colorScratch = new THREE.Color();

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!onScreen || document.hidden) {
      last = now;
      return;
    }
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    elapsed += dt;

    if (!reducedMotion && now - lastInteract > 3500) view.targetTheta += dt * 0.09;

    const k = 1 - Math.exp(-dt * 9);
    view.theta += (view.targetTheta - view.theta) * k;
    view.phi += (view.targetPhi - view.phi) * k;
    view.radius += (view.targetRadius - view.radius) * k;

    const sinPhi = Math.sin(view.phi);
    camera.position.set(
      TARGET.x + view.radius * sinPhi * Math.sin(view.theta),
      TARGET.y + view.radius * Math.cos(view.phi),
      TARGET.z + view.radius * sinPhi * Math.cos(view.theta)
    );
    camera.lookAt(TARGET);

    /* 细微动效按 12 帧步进：像逐格拍出来的定格动画。 */
    const step = reducedMotion ? 0 : Math.floor(elapsed * 12) / 12;

    if (!reducedMotion) {
      updateSnow(step);
      for (const ornament of ornaments) {
        ornament.swing.rotation.z = Math.sin(step * 1.4 + ornament.phase) * 0.05;
        ornament.swing.rotation.x = Math.cos(step * 1.1 + ornament.phase) * 0.03;
        if (ornament.born) {
          const age = (now - ornament.born) / 700;
          if (age >= 1) {
            ornament.model.scale.setScalar(ornament.scale);
            ornament.born = 0;
          } else {
            const s = 1 + 2.2 * Math.pow(age - 1, 3) + 1.2 * Math.pow(age - 1, 2);
            ornament.model.scale.setScalar(Math.max(0.001, ornament.scale * s));
          }
        }
      }
      for (let i = 0; i < BULBS; i += 1) {
        const seed = bulbSeeds[i];
        const level = 0.86 + 0.14 * Math.sin(step * 2.2 + seed.phase);
        colorScratch.copy(seed.base).multiplyScalar(level);
        bulbs.setColorAt(i, colorScratch);
        haloColors[i * 3] = colorScratch.r * level;
        haloColors[i * 3 + 1] = colorScratch.g * level;
        haloColors[i * 3 + 2] = colorScratch.b * level;
      }
      bulbs.instanceColor.needsUpdate = true;
      haloGeometry.attributes.color.needsUpdate = true;
      starMesh.rotation.y = elapsed * 0.5;
      starGlow.material.rotation = -elapsed * 0.2;
    }

    if (!contextLost) renderer.render(scene, camera);
  }

  /* 初始帧：先把礼物缩略图画在画布角落读回，再画圣诞树 */
  updateSnow(0);
  setTheme(Boolean(options.dark));
  resize();
  view.radius = view.baseRadius;
  view.targetRadius = view.baseRadius;
  const thumbnails = options.thumbnails
    ? renderGiftThumbnails(renderer, Number(options.thumbnails) || 168)
    : new Map();
  renderer.render(scene, camera);

  const observer =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(() => {
          resize();
        })
      : null;
  observer?.observe(canvas);

  const visibility =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(
          (entries) => {
            onScreen = entries.some((entry) => entry.isIntersecting);
          },
          { threshold: 0.02 }
        )
      : null;
  visibility?.observe(canvas);

  raf = requestAnimationFrame(frame);

  return {
    setBlessings,
    setTheme,
    resetView,
    focus,
    pick,
    thumbnails,
    get count() {
      return ornaments.length;
    },
    dispose() {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      visibility?.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      renderer.dispose();
    },
  };
}
