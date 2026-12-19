/* ==========================================================================
   节日 — 礼物
   每种礼物由一组基础几何体（球、圆锥、盒子……）拼成。挂上树之前，整件礼物会
   按材质颜色烘焙成一份带顶点色的几何体，再配一份沿法线外扩的描边副本：每件
   礼物只占两次绘制调用，树上挂几十件也不掉帧。
   ========================================================================== */

import * as THREE from "../vendor/three.module.min.js?v=0.4.1";

/* ------------------------------------------------------------------ toon */

/* 三段色阶：背光 / 过渡 / 受光。NearestFilter 让明暗交界是一条干净的线，
   而不是渐变——这是三渲二最核心的那一步。 */
const GRADIENT = new Uint8Array([128, 128, 128, 255, 205, 205, 205, 255, 255, 255, 255, 255]);
let gradientMap = null;

export function toonGradient() {
  if (gradientMap) return gradientMap;
  gradientMap = new THREE.DataTexture(GRADIENT, 3, 1, THREE.RGBAFormat);
  gradientMap.minFilter = THREE.NearestFilter;
  gradientMap.magFilter = THREE.NearestFilter;
  gradientMap.generateMipmaps = false;
  gradientMap.needsUpdate = true;
  return gradientMap;
}

let sharedToon = null;

/** 全场景共用的卡通材质：颜色全部来自顶点色。 */
export function toonMaterial() {
  if (!sharedToon) {
    sharedToon = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
  }
  return sharedToon;
}

/* ---------------------------------------------------------------- outline */

const outlineMaterials = new Map();

/** 给任意几何体补一份平滑过的法线（onormal），描边着色器只认它。 */
export function addOutlineNormals(geometry) {
  const pos = geometry.attributes.position;
  const nor = geometry.attributes.normal;
  const acc = new Map();
  const keyAt = (i) =>
    `${Math.round(pos.getX(i) * 500)},${Math.round(pos.getY(i) * 500)},${Math.round(pos.getZ(i) * 500)}`;

  for (let i = 0; i < pos.count; i += 1) {
    const key = keyAt(i);
    let sum = acc.get(key);
    if (!sum) {
      sum = [0, 0, 0];
      acc.set(key, sum);
    }
    sum[0] += nor.getX(i);
    sum[1] += nor.getY(i);
    sum[2] += nor.getZ(i);
  }

  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    const sum = acc.get(keyAt(i));
    const len = Math.hypot(sum[0], sum[1], sum[2]) || 1;
    out[i * 3] = sum[0] / len;
    out[i * 3 + 1] = sum[1] / len;
    out[i * 3 + 2] = sum[2] / len;
  }
  geometry.setAttribute("onormal", new THREE.BufferAttribute(out, 3));
  return geometry;
}

/**
 * 反向外壳描边：同一份几何体沿平滑法线外扩一点，只画背面。
 * 盒子这类硬边模型按面法线外扩会在棱角处裂开，所以改用 onormal。
 */
export function outlineMaterial(color, thickness) {
  const key = `${color}|${thickness}`;
  const cached = outlineMaterials.get(key);
  if (cached) return cached;

  const material = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uThickness = { value: thickness };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 onormal;\nuniform float uThickness;")
      .replace(
        "#include <begin_vertex>",
        "vec3 transformed = position + normalize( onormal ) * uThickness;"
      );
  };
  outlineMaterials.set(key, material);
  return material;
}

/** 亮 / 暗主题切换时统一换描边颜色。 */
export function setOutlineColor(color) {
  for (const material of outlineMaterials.values()) material.color.set(color);
}

/** 一份几何体 + 描边 = 一个两层的 Group。 */
export function toonMesh(
  geometry,
  { thickness = 0.016, outlineColor = "#1d2433", castShadow = true, receiveShadow = false } = {}
) {
  if (!geometry.attributes.onormal) addOutlineNormals(geometry);
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(geometry, toonMaterial());
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  group.add(mesh);
  if (thickness > 0) {
    const line = new THREE.Mesh(geometry, outlineMaterial(outlineColor, thickness));
    line.castShadow = false;
    line.receiveShadow = false;
    group.add(line);
  }
  return group;
}

/* ------------------------------------------------------------------- bake */

/**
 * 把一组带颜色材质的网格烘焙成一份几何体（position / normal / color / onormal），
 * 并把包围盒中心移到原点。返回 { geometry, box }。
 */
export function bake(group) {
  group.updateMatrixWorld(true);

  const positions = [];
  const normals = [];
  const colors = [];
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();

  group.traverse((obj) => {
    if (!obj.isMesh) return;
    const source = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry;
    const pos = source.attributes.position;
    const nor = source.attributes.normal;
    const color = obj.material.color || new THREE.Color(0xffffff);
    normalMatrix.getNormalMatrix(obj.matrixWorld);

    for (let i = 0; i < pos.count; i += 1) {
      v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
      n.fromBufferAttribute(nor, i).applyMatrix3(normalMatrix).normalize();
      positions.push(v.x, v.y, v.z);
      normals.push(n.x, n.y, n.z);
      colors.push(color.r, color.g, color.b);
      box.expandByPoint(v);
    }

    if (source !== obj.geometry) source.dispose();
    obj.geometry.dispose();
  });

  const center = box.getCenter(new THREE.Vector3());
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] -= center.x;
    positions[i + 1] -= center.y;
    positions[i + 2] -= center.z;
  }
  box.translate(new THREE.Vector3(-center.x, -center.y, -center.z));

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  addOutlineNormals(geometry);
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  /* center 是平移之前的包围盒中心：调用方加上它就能把几何体放回设计坐标。 */
  return { geometry, box, center };
}

/* --------------------------------------------------------------- textures */

function radialTexture(size, stops) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const half = size / 2;
  const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
  stops.forEach(([offset, color]) => gradient.addColorStop(offset, color));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** 柔光晕：星星、路灯、树下的光斑都用它。 */
export function glowTexture() {
  return radialTexture(128, [
    [0, "rgba(255,255,255,1)"],
    [0.28, "rgba(255,255,255,0.5)"],
    [0.62, "rgba(255,255,255,0.12)"],
    [1, "rgba(255,255,255,0)"],
  ]);
}

/** 雪粒：一颗边缘柔和的小圆点。 */
export function dotTexture() {
  return radialTexture(64, [
    [0, "rgba(255,255,255,1)"],
    [0.45, "rgba(255,255,255,0.95)"],
    [0.8, "rgba(255,255,255,0.25)"],
    [1, "rgba(255,255,255,0)"],
  ]);
}

/* ------------------------------------------------------------------ parts */

/** 一块带颜色的零件。烘焙之后材质不再需要，所以用完即弃。 */
export function part(geometry, color, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1]) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshToonMaterial({ color }));
  mesh.position.set(position[0], position[1], position[2]);
  mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
  mesh.scale.set(scale[0], scale[1], scale[2]);
  return mesh;
}

const HALF_PI = Math.PI / 2;

function buildSwitch() {
  const g = new THREE.Group();
  const dark = "#2a2d34";
  g.add(part(new THREE.BoxGeometry(0.26, 0.115, 0.022), dark));
  g.add(part(new THREE.BoxGeometry(0.2, 0.09, 0.006), "#10141c", [0, 0, 0.013]));
  g.add(part(new THREE.BoxGeometry(0.13, 0.05, 0.004), "#7fd6ff", [0, 0, 0.017]));
  g.add(part(new THREE.BoxGeometry(0.07, 0.125, 0.03), "#00b4e6", [-0.165, 0, 0]));
  g.add(part(new THREE.BoxGeometry(0.07, 0.125, 0.03), "#ff3c28", [0.165, 0, 0]));
  g.add(part(new THREE.CylinderGeometry(0.015, 0.015, 0.012, 12), "#17181c", [-0.165, 0.024, 0.018], [HALF_PI, 0, 0]));
  g.add(part(new THREE.CylinderGeometry(0.015, 0.015, 0.012, 12), "#17181c", [0.165, -0.024, 0.018], [HALF_PI, 0, 0]));
  g.add(part(new THREE.SphereGeometry(0.008, 8, 6), "#17181c", [-0.165, -0.024, 0.016]));
  g.add(part(new THREE.SphereGeometry(0.008, 8, 6), "#17181c", [0.165, 0.024, 0.016]));
  return g;
}

function buildWhale() {
  const g = new THREE.Group();
  const blue = "#4d6bfe";
  const deep = "#3f5cf0";
  g.add(part(new THREE.SphereGeometry(0.15, 24, 18), blue, [0, 0, 0], [0, 0, 0], [1.15, 0.85, 0.95]));
  g.add(part(new THREE.SphereGeometry(0.135, 20, 14), "#f4f7ff", [0.012, -0.04, 0], [0, 0, 0], [1.1, 0.72, 0.9]));
  g.add(part(new THREE.ConeGeometry(0.07, 0.14, 12), blue, [-0.19, 0.02, 0], [0, 0, -HALF_PI], [1, 1, 0.5]));
  g.add(part(new THREE.SphereGeometry(0.05, 10, 8), blue, [-0.27, 0.06, 0], [0, 0, 0.5], [1.2, 0.45, 0.35]));
  g.add(part(new THREE.SphereGeometry(0.05, 10, 8), blue, [-0.27, -0.01, 0], [0, 0, -0.5], [1.2, 0.45, 0.35]));
  g.add(part(new THREE.SphereGeometry(0.016, 10, 8), "#1a1f3d", [0.115, 0.02, 0.1]));
  g.add(part(new THREE.SphereGeometry(0.016, 10, 8), "#1a1f3d", [0.115, 0.02, -0.1]));
  g.add(part(new THREE.SphereGeometry(0.02, 8, 6), "#ff9fb5", [0.09, -0.02, 0.118], [0, 0, 0], [1, 0.6, 0.3]));
  g.add(part(new THREE.SphereGeometry(0.02, 8, 6), "#ff9fb5", [0.09, -0.02, -0.118], [0, 0, 0], [1, 0.6, 0.3]));
  g.add(part(new THREE.SphereGeometry(0.045, 10, 8), deep, [0.02, -0.05, 0.135], [0.4, 0, 0.3], [1.3, 0.35, 0.6]));
  g.add(part(new THREE.SphereGeometry(0.045, 10, 8), deep, [0.02, -0.05, -0.135], [-0.4, 0, 0.3], [1.3, 0.35, 0.6]));
  g.add(part(new THREE.SphereGeometry(0.022, 8, 6), "#ffffff", [0.03, 0.14, 0]));
  g.add(part(new THREE.SphereGeometry(0.014, 8, 6), "#ffffff", [0.065, 0.165, 0]));
  return g;
}

function buildRedPacket() {
  const g = new THREE.Group();
  const gold = "#f6c445";
  g.add(part(new THREE.BoxGeometry(0.2, 0.28, 0.028), "#d8232a"));
  g.add(part(new THREE.BoxGeometry(0.2, 0.09, 0.032), "#b81b22", [0, 0.095, 0]));
  g.add(part(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 20), gold, [0, 0.03, 0.018], [HALF_PI, 0, 0]));
  g.add(part(new THREE.BoxGeometry(0.16, 0.008, 0.03), gold, [0, -0.105, 0]));
  return g;
}

function buildHat() {
  const g = new THREE.Group();
  const red = "#d8232a";
  g.add(part(new THREE.ConeGeometry(0.12, 0.24, 20), red));
  g.add(part(new THREE.ConeGeometry(0.045, 0.11, 12), red, [0.06, 0.13, 0], [0, 0, -0.9]));
  g.add(part(new THREE.TorusGeometry(0.118, 0.032, 10, 24), "#ffffff", [0, -0.12, 0], [HALF_PI, 0, 0]));
  g.add(part(new THREE.SphereGeometry(0.04, 12, 10), "#ffffff", [0.115, 0.16, 0]));
  return g;
}

function buildBook() {
  const g = new THREE.Group();
  const cover = "#2c3e8f";
  g.add(part(new THREE.BoxGeometry(0.185, 0.26, 0.036), "#fbf7ee", [0.004, 0, 0]));
  g.add(part(new THREE.BoxGeometry(0.2, 0.27, 0.006), cover, [0, 0, 0.021]));
  g.add(part(new THREE.BoxGeometry(0.2, 0.27, 0.006), cover, [0, 0, -0.021]));
  g.add(part(new THREE.BoxGeometry(0.008, 0.27, 0.048), "#1f2d6b", [-0.1, 0, 0]));
  g.add(part(new THREE.OctahedronGeometry(0.04, 0), "#ffd24a", [0.01, 0.03, 0.027], [0, 0, 0], [1, 1.4, 0.3]));
  g.add(part(new THREE.BoxGeometry(0.12, 0.018, 0.004), "#ffffff", [0.01, -0.07, 0.026]));
  g.add(part(new THREE.BoxGeometry(0.08, 0.012, 0.004), "#ffffff", [0.01, -0.095, 0.026]));
  return g;
}

function buildApple() {
  const g = new THREE.Group();
  g.add(part(new THREE.SphereGeometry(0.12, 24, 18), "#e0362f", [0, 0, 0], [0, 0, 0], [1, 0.92, 1]));
  g.add(part(new THREE.CylinderGeometry(0.03, 0.02, 0.02, 12), "#b3241f", [0, 0.105, 0]));
  g.add(part(new THREE.CylinderGeometry(0.008, 0.01, 0.07, 8), "#6b4a2b", [0.005, 0.135, 0], [0, 0, -0.2]));
  g.add(part(new THREE.SphereGeometry(0.04, 10, 8), "#3f9b4b", [0.05, 0.14, 0], [0, 0, 0.5], [1.3, 0.3, 0.6]));
  g.add(part(new THREE.SphereGeometry(0.022, 8, 6), "#ffd9d4", [-0.06, 0.05, 0.095], [0, 0, 0], [1, 1.4, 0.5]));
  return g;
}

function buildCoffee() {
  const g = new THREE.Group();
  const white = "#fdfdfd";
  g.add(part(new THREE.CylinderGeometry(0.085, 0.07, 0.16, 24), white));
  g.add(part(new THREE.CylinderGeometry(0.075, 0.075, 0.01, 24), "#5a3418", [0, 0.078, 0]));
  g.add(part(new THREE.TorusGeometry(0.045, 0.014, 8, 16, Math.PI), white, [0.085, 0, 0], [0, 0, -HALF_PI]));
  g.add(part(new THREE.CylinderGeometry(0.13, 0.12, 0.016, 28), "#e9e4dc", [0, -0.088, 0]));
  g.add(part(new THREE.SphereGeometry(0.02, 8, 6), "#ffffff", [-0.02, 0.13, 0], [0, 0, 0], [0.8, 1.3, 0.8]));
  g.add(part(new THREE.SphereGeometry(0.015, 8, 6), "#ffffff", [0.025, 0.165, 0], [0, 0, 0], [0.8, 1.3, 0.8]));
  return g;
}

function buildChocolate() {
  const g = new THREE.Group();
  g.add(part(new THREE.BoxGeometry(0.17, 0.24, 0.03), "#5b3220", [0, 0.03, 0]));
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 2; col += 1) {
      g.add(
        part(new THREE.BoxGeometry(0.07, 0.065, 0.014), "#7a4528", [
          -0.04 + col * 0.08,
          0.11 - row * 0.07,
          0.02,
        ])
      );
    }
  }
  g.add(part(new THREE.BoxGeometry(0.18, 0.08, 0.036), "#e8ecf2", [0, -0.09, 0]));
  g.add(part(new THREE.BoxGeometry(0.18, 0.016, 0.038), "#c9a24a", [0, -0.046, 0]));
  return g;
}

function buildSnowflake() {
  const g = new THREE.Group();
  const ice = "#e2f4ff";
  for (let i = 0; i < 3; i += 1) {
    g.add(part(new THREE.BoxGeometry(0.27, 0.026, 0.02), ice, [0, 0, 0], [0, 0, (i * Math.PI) / 3]));
  }
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI) / 3;
    const r = 0.088;
    for (const side of [-1, 1]) {
      g.add(
        part(new THREE.BoxGeometry(0.06, 0.018, 0.018), ice, [Math.cos(a) * r, Math.sin(a) * r, 0], [
          0,
          0,
          a + side * 0.9,
        ])
      );
    }
  }
  g.add(part(new THREE.OctahedronGeometry(0.032, 0), "#9fd8ff", [0, 0, 0], [0, 0, 0], [1, 1, 0.6]));
  return g;
}

/** 数据里出现未知礼物编号时的兜底：一只系着金丝带的红盒子。 */
function buildGiftBox() {
  const g = new THREE.Group();
  g.add(part(new THREE.BoxGeometry(0.2, 0.17, 0.2), "#d8232a"));
  g.add(part(new THREE.BoxGeometry(0.206, 0.176, 0.04), "#f6c445"));
  g.add(part(new THREE.BoxGeometry(0.04, 0.176, 0.206), "#f6c445"));
  g.add(part(new THREE.SphereGeometry(0.03, 10, 8), "#f6c445", [0, 0.095, 0], [0, 0, 0], [1.4, 0.6, 0.8]));
  return g;
}

/* ------------------------------------------------------------------ gifts */

export const GIFTS = [
  { id: "switch", name: "Switch", mark: "机", blurb: "一台掌机，愿你通关每一个夜晚。", build: buildSwitch },
  { id: "deepseek", name: "DeepSeek 大肥鱼", mark: "鱼", blurb: "一条蓝色的胖鱼，祝你年年有余。", build: buildWhale },
  { id: "redpacket", name: "红包", mark: "包", blurb: "一点心意，祝你诸事顺遂。", build: buildRedPacket },
  { id: "hat", name: "圣诞帽", mark: "帽", blurb: "戴上它，冬天就少一点冷。", build: buildHat },
  { id: "book", name: "《解题觉醒》", mark: "书", blurb: "愿你解出生活里的每一道难题。", build: buildBook },
  { id: "apple", name: "平安果", mark: "果", blurb: "愿你岁岁平安，夜夜好梦。", build: buildApple },
  { id: "coffee", name: "咖啡", mark: "咖", blurb: "一杯热咖啡，陪你熬过每个长夜。", build: buildCoffee },
  { id: "chocolate", name: "巧克力", mark: "巧", blurb: "愿你的日子总有一点甜。", build: buildChocolate },
  { id: "snowflake", name: "雪花", mark: "雪", blurb: "一片不会融化的雪，替你留住今天。", build: buildSnowflake },
];

export const GIFT_IDS = GIFTS.map((gift) => gift.id);

export const GIFT_MAP = new Map(GIFTS.map((gift) => [gift.id, gift]));

const FALLBACK_GIFT = { id: "gift", name: "礼物", mark: "礼", blurb: "一份没有写名字的礼物。", build: buildGiftBox };

/** 礼物编号 → 定义；未知编号回退到红盒子。 */
export function giftOf(id) {
  return GIFT_MAP.get(String(id || "")) || FALLBACK_GIFT;
}

/* -------------------------------------------------------------- thumbnails */

function thumbnailScene() {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight("#ffffff", "#c9d6ea", 1.5));
  const key = new THREE.DirectionalLight("#fff3df", 1.9);
  key.position.set(2.4, 3.6, 4);
  scene.add(key);
  return scene;
}

/**
 * 用同一套卡通材质把每种礼物渲染成一张小图（data URL），供选礼物与祝福列表使用。
 * 缩略图直接画在圣诞树自己的画布左下角再读回——整页只开一个 WebGL 上下文，
 * 读回之后才画第一帧圣诞树，所以看不到中间帧。出错时返回空 Map，调用方退回到色块。
 * @param {THREE.WebGLRenderer} renderer 圣诞树的渲染器
 * @param {number} size 缩略图边长（像素）
 */
export function renderGiftThumbnails(renderer, size = 168) {
  const out = new Map();
  try {
    const canvas = renderer.domElement;
    const sheet = document.createElement("canvas");
    sheet.width = size;
    sheet.height = size;
    const ctx = sheet.getContext("2d");
    if (!ctx) return out;

    /* 画布比缩略图小时按画布短边渲染，再拉伸到目标尺寸 */
    const px = Math.max(1, Math.min(size, canvas.width, canvas.height));
    const side = px / renderer.getPixelRatio();

    const scene = thumbnailScene();
    const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 40);
    const view = new THREE.Vector3(0.62, 0.42, 1).normalize();
    const holder = new THREE.Group();
    scene.add(holder);

    const previous = {
      autoClear: renderer.autoClear,
      clearColor: renderer.getClearColor(new THREE.Color()),
      clearAlpha: renderer.getClearAlpha(),
      shadows: renderer.shadowMap.enabled,
      target: renderer.getRenderTarget(),
      viewport: renderer.getViewport(new THREE.Vector4()),
      scissor: renderer.getScissor(new THREE.Vector4()),
      scissorTest: renderer.getScissorTest(),
    };

    renderer.setRenderTarget(null);
    renderer.shadowMap.enabled = false;
    renderer.autoClear = false;
    renderer.setScissorTest(true);
    renderer.setViewport(0, 0, side, side);
    renderer.setScissor(0, 0, side, side);
    renderer.setClearColor(0x000000, 0);

    for (const gift of [...GIFTS, FALLBACK_GIFT]) {
      const baked = bake(gift.build());
      const size3 = baked.box.getSize(new THREE.Vector3());
      const radius = Math.max(size3.x, size3.y, size3.z) / 2;
      const distance = (radius / Math.tan(THREE.MathUtils.degToRad(13))) * 1.42;
      camera.position.copy(view).multiplyScalar(distance);
      camera.lookAt(0, 0, 0);

      holder.clear();
      holder.add(toonMesh(baked.geometry, { thickness: 0.011, castShadow: false }));
      renderer.clear();
      renderer.render(scene, camera);
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(canvas, 0, canvas.height - px, px, px, 0, 0, size, size);
      out.set(gift.id, sheet.toDataURL("image/png"));
    }

    renderer.setRenderTarget(previous.target);
    renderer.shadowMap.enabled = previous.shadows;
    renderer.autoClear = previous.autoClear;
    renderer.setViewport(previous.viewport);
    renderer.setScissor(previous.scissor);
    renderer.setScissorTest(previous.scissorTest);
    renderer.setClearColor(previous.clearColor, previous.clearAlpha);
  } catch (error) {
    console.warn("[festival] 礼物缩略图不可用", error);
  }
  return out;
}
