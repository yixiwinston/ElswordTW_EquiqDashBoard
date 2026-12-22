// 動態背景「帝國要塞」：夜間軍事基地，以 WebGL2 即時繪製。
// 鏡頭在基地內以斜俯角緩慢環繞：北側是指揮堡壘、中央是停機坪、南側是閱兵高台；偶爾有軍機起降。
// 全部是程式產生的幾何形狀與色塊，不使用任何外部素材。
//
// 用法：config.js 設 art.scene = 'fortress'，由 common.js 的 applyArt() 載入並呼叫 mountFortressScene()。
// 回傳的函式可停止動畫並移除畫布。瀏覽器不支援 WebGL2 時丟出例外，頁面會留著 config.js 的 background 圖。
//
// 座標：x 向右、y 向上、z 向北（堡壘方向）。

const TAU = Math.PI * 2;
const FPS = 30;
const MAX_PIXEL_RATIO = 1.25;

const CAM = {
  height: 16,
  pitch: -0.11,          // 俯角（弧度）
  pitchSwing: 0.03,
  period: 200,           // 繞一圈幾秒
  dwell: 0.45,           // 0＝等速；越大，面向堡壘時轉得越慢
  startYaw: -0.55,
  fov: 52 * Math.PI / 180,
};

// ---------- 配色 ----------
const hex = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16) / 255);
const C = {
  dark: hex('#152B32'), mid: hex('#274851'), light: hex('#45656E'), pale: hex('#5F828B'),
  tarmac: hex('#364750'), runway: hex('#3B4B54'), line: hex('#8FA0A2'), yellow: hex('#B98F35'),
  cyan: hex('#3FD0F0'), ice: hex('#BDF3FF'), green: hex('#7CFF4A'), warm: hex('#FFC54A'),
  red: hex('#B8231F'), redHi: hex('#E8392C'), redDark: hex('#5A1618'), white: hex('#F3F6F2'), black: hex('#0B1418'),
  hull: hex('#56707F'), hullDark: hex('#2F434F'), hullBlue: hex('#2F4A78'), tank: hex('#35505A'), magenta: hex('#FF3F8E'),
};

function rng(seed) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, k) => a + (b - a) * k;

// ---------- 模型工具 ----------
// 頂點格式：位置 3、法線 3、顏色 3、效果 3（自發光、飄動幅度、裝甲板紋路大小；0＝無）。
const STRIDE = 12;
const FLAT = [0, 0, 0];
const ARMOR = [0, 0, 1];
const LIT = [1, 0, 0];

class Mesh {
  constructor() { this.v = []; this.glows = []; this.beams = []; this.shadows = []; }

  /** 凸多邊形；waves 可給每個頂點各自的飄動幅度。 */
  poly(pts, color, fx = FLAT, waves = null) {
    const [a, b, c] = pts;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const len = Math.hypot(...n) || 1;
    n = n.map(x => x / len);
    const put = i => this.v.push(...pts[i], ...n, ...color, fx[0], waves ? waves[i] : fx[1], fx[2]);
    for (let i = 1; i < pts.length - 1; i += 1) { put(0); put(i); put(i + 1); }
  }

  /** 把數圈點數相同的輪廓依序接起來，頭尾封口。 */
  loft(rings, color, fx = FLAT) {
    for (let r = 0; r < rings.length - 1; r += 1) {
      const A = rings[r], B = rings[r + 1];
      for (let i = 0; i < A.length; i += 1) {
        const j = (i + 1) % A.length;
        // 有些環會縮成一點，挑不退化的三點算法線。
        this.poly([A[i], A[j], B[j]], color, fx);
        this.poly([A[i], B[j], B[i]], color, fx);
      }
    }
    this.poly(rings[0], color, fx);
    this.poly(rings[rings.length - 1], color, fx);
  }

  /** 方塊：x、z 為中心，y 為底；top 是頂面相對底面的縮放，shift 是頂面平移，cut 是四角斜切量。 */
  block(x, y, z, w, h, d, color, { top = [1, 1], shift = [0, 0], cut = 0, fx = FLAT } = {}) {
    const ring = (cx, cz, a, b, yy) => {
      const c = Math.min(cut, a * 0.8, b * 0.8);
      if (!c) return [[cx - a, yy, cz - b], [cx + a, yy, cz - b], [cx + a, yy, cz + b], [cx - a, yy, cz + b]];
      return [[cx - a + c, yy, cz - b], [cx + a - c, yy, cz - b], [cx + a, yy, cz - b + c], [cx + a, yy, cz + b - c],
        [cx + a - c, yy, cz + b], [cx - a + c, yy, cz + b], [cx - a, yy, cz + b - c], [cx - a, yy, cz - b + c]];
    };
    this.loft([ring(x, z, w / 2, d / 2, y), ring(x + shift[0], z + shift[1], (w / 2) * top[0], (d / 2) * top[1], y + h)], color, fx);
  }

  /** 把平面輪廓沿 offset 方向推出厚度。 */
  slab(outline, offset, color, fx = FLAT) {
    this.loft([outline, outline.map(p => [p[0] + offset[0], p[1] + offset[1], p[2] + offset[2]])], color, fx);
  }

  /** 旋轉體：profile 每段 [半徑, 高度, 顏色, 效果]，顏色與效果用於「這一點到下一點」。 */
  lathe(cx, cz, profile, seg = 32) {
    for (let k = 0; k < profile.length - 1; k += 1) {
      const [r0, y0, color, fx = FLAT] = profile[k], [r1, y1] = profile[k + 1];
      for (let i = 0; i < seg; i += 1) {
        const a = (i / seg) * TAU, b = ((i + 1) / seg) * TAU;
        const p = (r, t, y) => [cx + r * Math.sin(t), y, cz + r * Math.cos(t)];
        const quad = [p(r0, a, y0), p(r0, b, y0), p(r1, b, y1), p(r1, a, y1)];
        this.poly(r0 < 0.01 ? quad.slice(1) : quad, color, fx);
      }
    }
  }

  glow(x, y, z, size, color, power = 1, { ground = false, phase = -1, aspect = 1 } = {}) {
    this.glows.push({ x, y, z, w: size * aspect, h: size, color, power, ground, phase });
  }
  shadow(x, z, w, h, power = 0.6) { this.shadows.push({ x, y: 0.03, z, w, h, color: [1, 1, 1], power, ground: true, phase: -1 }); }
  beam(a, b, wa, wb, color, power) { this.beams.push({ a, b, wa, wb, color, power }); }

  /** 把另一個模型複製進來（重複物件只建一次）。 */
  add(m, x, y, z, yaw = 0, s = 1) {
    const c = Math.cos(yaw), n = Math.sin(yaw);
    const rot = (px, pz) => [px * c + pz * n, -px * n + pz * c];
    for (let i = 0; i < m.v.length; i += STRIDE) {
      const p = rot(m.v[i], m.v[i + 2]), q = rot(m.v[i + 3], m.v[i + 5]);
      this.v.push(x + p[0] * s, y + m.v[i + 1] * s, z + p[1] * s, q[0], m.v[i + 4], q[1]);
      for (let k = 6; k < STRIDE; k += 1) this.v.push(m.v[i + k]);
    }
    const move = g => { const p = rot(g.x, g.z); return { ...g, x: x + p[0] * s, y: g.y * (g.ground ? 1 : s) + y, z: z + p[1] * s, w: g.w * s, h: g.h * s }; };
    this.glows.push(...m.glows.map(move));
    this.shadows.push(...m.shadows.map(move));
  }
}

// ---------- 重複物件 ----------
/** 機身剖面：斜切角的八邊形。 */
const hullRing = (hw, hh, yc, z) => {
  const c = 0.45;
  return [[-hw * c, yc - hh, z], [hw * c, yc - hh, z], [hw, yc - hh * c, z], [hw, yc + hh * c, z],
    [hw * c, yc + hh, z], [-hw * c, yc + hh, z], [-hw, yc + hh * c, z], [-hw, yc - hh * c, z]];
};

/** 雙尾翼戰機的機身（機頭朝 +z）。引擎莢艙另外做，起飛時才能轉向。 */
const NACELLE = { x: 4.3, y: 2.7, z: -0.7 };
function jetBody() {
  const m = new Mesh();
  m.loft([hullRing(0.55, 0.45, 2.5, -5.6), hullRing(1.1, 0.85, 2.4, -3.4), hullRing(1.35, 1.1, 2.3, -0.4),
    hullRing(1.15, 1.1, 2.15, 2.4), hullRing(0.8, 0.8, 1.95, 4.6), hullRing(0.28, 0.3, 1.7, 6.4)], C.hull);
  // 座艙罩
  m.loft([hullRing(0.4, 0.2, 3.1, 1.4), hullRing(0.62, 0.55, 3.05, 2.4), hullRing(0.55, 0.45, 2.8, 3.8), hullRing(0.2, 0.15, 2.4, 5)], hex('#1B3A48'), [0.35, 0, 0]);
  m.block(0, 3.45, 2.5, 0.12, 0.16, 1.8, C.pale);
  m.block(0, 3.2, 3.1, 1.12, 0.36, 0.08, C.hullDark);
  // 機身接縫、機腹深色板、機鼻塗裝：讓暗面有層次
  for (const [z, hw, hh, yc] of [[-3.4, 1.1, 0.85, 2.4], [-1.9, 1.23, 0.98, 2.35], [-0.4, 1.35, 1.1, 2.3], [1.1, 1.24, 1.1, 2.22], [2.4, 1.15, 1.1, 2.15], [4.6, 0.8, 0.8, 1.95]]) {
    m.loft([hullRing(hw + 0.02, hh + 0.02, yc, z - 0.04), hullRing(hw + 0.02, hh + 0.02, yc, z + 0.04)], C.hullDark);
  }
  m.block(0, 1.12, 0, 1.1, 0.2, 5, C.black, { top: [1.2, 1] });
  m.loft([hullRing(0.5, 0.52, 1.79, 5.6), hullRing(0.3, 0.32, 1.71, 6.42)], C.redDark);
  // 背脊與進氣口
  m.block(0, 3.2, -1.6, 1.5, 0.75, 4, C.hullBlue, { top: [0.6, 0.85], shift: [0, -0.2], cut: 0.3 });
  for (const s of [-1, 1]) {
    m.block(s * 1.35, 1.7, 0.9, 0.7, 1.1, 2.6, C.hullDark, { top: [0.8, 0.8] });
    m.block(s * 1.35, 1.9, 2.22, 0.5, 0.6, 0.06, C.warm, { fx: LIT });
    // 翼根投影、翼面接縫、襟翼、掛彈
    const wing = (a, za, b, zb, wd, tone) => { const y = v => 2.63 + (v - 1.1) * 0.1034; m.poly([[s * a, y(a), za], [s * b, y(b), zb], [s * b, y(b), zb - wd], [s * a, y(a), za - wd]], tone); };
    m.poly([[s * 1.1, 2.64, 1.3], [s * 1.75, 2.71, 1], [s * 1.55, 2.69, -2.2], [s * 1.1, 2.64, -2.3]], C.hullDark.map(c => c * 0.7));
    m.poly([[s * 3.3, 2.87, 0.4], [s * 3.95, 2.94, 0.2], [s * 3.95, 2.94, -1.6], [s * 3.1, 2.85, -1.8]], C.hullDark.map(c => c * 0.85));
    wing(1.2, -1.5, 3.9, -1.1, 0.07, C.hullDark);
    wing(1.8, 0.9, 3.3, 0.45, 0.06, C.hullDark);
    for (const a of [2, 2.7]) wing(a, 0.85, a + 0.06, 0.85, 2.7, C.hullDark);
    m.loft([hullRing(0.16, 0.16, 2, -1.3), hullRing(0.18, 0.18, 2, 0.6), hullRing(0.03, 0.03, 2, 1.2)].map(q => q.map(([a, b, c]) => [a + s * 2.5, b, c])), C.pale);
    m.block(s * 2.5, 2.1, -0.4, 0.12, 0.4, 0.9, C.hullDark);
    // 主翼、前翼、垂直尾翼
    m.slab([[s * 1.1, 2.35, 1.4], [s * 4, 2.65, 0.3], [s * 4, 2.65, -1.7], [s * 1.1, 2.35, -2.4]], [0, 0.26, 0], C.hull);
    m.slab([[s * 1.6, 2.64, 0.5], [s * 3.4, 2.84, -0.1], [s * 3.4, 2.84, -0.6], [s * 1.6, 2.64, -0.2]], [0, 0.03, 0], C.redHi, [0.3, 0, 0]);
    m.slab([[s * 0.7, 1.7, 4.6], [s * 2.3, 1.35, 3.2], [s * 2.2, 1.35, 2.6], [s * 0.8, 1.7, 3.2]], [0, 0.14, 0], C.hullDark);
    m.slab([[s * 0.8, 2.8, -3], [s * 1.7, 5.3, -5], [s * 1.7, 5.3, -6.1], [s * 0.8, 2.8, -5.6]], [s * 0.16, 0, 0], C.hullBlue);
    m.block(s * 1.78, 5.2, -5.6, 0.2, 0.18, 0.9, C.cyan, { fx: LIT });
    // 起落架
    m.block(s * 1.2, 0, -1.6, 0.22, 1.5, 0.3, C.hullDark);
    m.block(s * 1.2, 0, -1.6, 0.6, 0.4, 0.9, C.black);
  }
  m.block(0, 0, 3.4, 0.2, 1.3, 0.25, C.hullDark);
  m.block(0, 0, 3.4, 0.45, 0.4, 0.8, C.black);
  m.block(0, 0.95, 4.4, 0.28, 0.28, 2.6, C.black);
  m.block(0, 2.25, -5.75, 0.7, 0.5, 0.1, C.warm, { fx: LIT });
  m.glow(0, 2.5, -6, 1.7, C.warm, 0.45);
  return m;
}
/** 引擎莢艙：以轉軸為原點，噴口朝 -y。 */
function jetNacelle() {
  const m = new Mesh();
  const ring = (hw, hd, y, dz = 0) => [[-hw, y, -hd * 0.5 + dz], [-hw * 0.5, y, -hd + dz], [hw * 0.5, y, -hd + dz], [hw, y, -hd * 0.5 + dz],
    [hw, y, hd * 0.5 + dz], [hw * 0.5, y, hd + dz], [-hw * 0.5, y, hd + dz], [-hw, y, hd * 0.5 + dz]];
  m.loft([ring(0.5, 0.65, -1.9), ring(0.75, 1, -1), ring(0.78, 1.15, 0.7), ring(0.5, 0.8, 1.9)], C.hull);
  m.loft([ring(0.3, 0.55, 1.7, -0.1), ring(0.14, 0.3, 3.7, -0.55)], C.hullDark);
  m.loft([ring(0.42, 0.55, -2.15), ring(0.46, 0.6, -1.9)], C.warm, LIT);
  m.block(0, -0.4, 1.12, 0.5, 1.1, 0.1, C.warm, { fx: LIT });
  m.block(0, 0.95, 0, 1.6, 0.18, 2.2, C.redDark);
  m.block(0, -1.05, 0, 1.56, 0.1, 2.06, C.hullDark, { cut: 0.4 });
  m.block(0, 0.1, 0, 1.6, 0.08, 2.24, C.hullDark, { cut: 0.4 });
  for (const s of [-1, 1]) for (let i = 0; i < 3; i += 1) m.block(s * 0.77, -0.75 + i * 0.26, 0, 0.1, 0.12, 0.9, C.black); // 散熱柵
  return m;
}
function parkedJet(body, nacelle) {
  const m = new Mesh();
  m.add(body, 0, 0, 0);
  for (const s of [-1, 1]) {
    m.add(nacelle, s * NACELLE.x, NACELLE.y, NACELLE.z);
    m.glow(s * NACELLE.x, 0.7, NACELLE.z, 1.8, C.warm, 0.6);
    m.glow(s * NACELLE.x, 0.05, NACELLE.z, 3, C.warm, 0.32, { ground: true });
  }
  m.shadow(0, 0, 5.4, 6.8, 0.6);
  return m;
}

function tank() {
  const m = new Mesh();
  m.block(0, 0.6, 0, 3.4, 1.1, 6.4, C.tank, { top: [0.85, 0.72], shift: [0, -0.4] });
  for (const s of [-1, 1]) {
    m.block(s * 2, 0, 0, 1.1, 1.3, 6.8, C.dark, { top: [1, 0.8] });
    m.block(s * 2, 1.3, -0.2, 1.3, 0.25, 5.4, C.light);
    m.block(s * 1.2, 1.05, 3.02, 0.7, 0.18, 0.1, C.cyan, { fx: LIT });
    m.block(s * 2.62, 0.75, 0, 0.06, 0.14, 3.6, C.cyan, { fx: [0.8, 0, 0] });
    m.block(s * 0.42, 2.2, 3.1, 0.24, 0.24, 4, C.black);
  }
  m.block(0, 1.7, -0.6, 2.7, 1.1, 3.4, C.light, { top: [0.65, 0.6], cut: 0.5 });
  m.block(0, 2.8, -1, 0.7, 0.3, 0.8, C.dark);
  m.glow(0, 1.2, 3.2, 1.8, C.cyan, 0.4, { aspect: 1.4 });
  m.shadow(0, 0, 4, 5, 0.7);
  return m;
}

/**
 * 垂直軍旗：下端尖角。布面有織紋（著色器）、菱格暗紋、金色雙框線、下緣山形紋與流蘇，
 * 中央是抽象徽記（圓章、菱形與兩道展翼）。所有圖樣都用布面座標 (u, v) 定位，會跟著布一起飄。
 */
function banner(m, x, top, z, w, h, color, { emblem = true, sway = 0.5, glow = 0.45} = {}) {
  const rows = 14, cols = 6, tip = w * 0.45, gold = hex('#C8963A');
  const len = u => h + tip * (1 - Math.abs(u));
  const at = (u, v, dz = 0) => [x + (u * w) / 2, top - v * len(u), z + dz];
  // 正反兩面各貼一層圖樣
  const decal = (uv, tone, e, lift) => { for (const d of [-lift, lift]) m.poly(uv.map(([u, v]) => at(u, v, d)), tone, [e, 0, 0], uv.map(q => q[1] * sway)); };
  const strip = (u0, v0, u1, v1, tone, e, lift) => decal([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], tone, e, lift);
  for (let i = 0; i < rows; i += 1) {
    const v0 = i / rows, v1 = (i + 1) / rows, waves = [v0, v0, v1, v1].map(v => v * sway);
    for (let c = 0; c < cols; c += 1) {
      const u0 = -1 + (2 * c) / cols, u1 = u0 + 2 / cols;
      m.poly([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], color, [glow, 0, 0], waves);
    }
    for (const k of [-1, 1]) {
      strip(k, v0, k * 0.9, v1, C.redHi, 0.7, 0.05);
      strip(k * 0.84, Math.max(v0, 0.035), k * 0.8, Math.min(v1, 0.955), gold, 0.55, 0.05);
    }
  }
  // 上緣金色布條、下緣沿著尖角走的滾邊
  strip(-1, 0, 1, 0.022, gold, 0.5, 0.06);
  for (const k of [-1, 1]) {
    decal([[0, 0.985], [k, 0.98], [k, 1], [0, 1]], gold, 0.6, 0.07);
    decal([[0, 0.945], [k * 0.84, 0.945], [k * 0.84, 0.955], [0, 0.955]], gold, 0.55, 0.05);
  }
  // 菱格暗紋：避開徽記的位置
  const shade = color.map(c => c * 0.62), step = 0.4, vs = (step * w) / 2 / h;
  for (let v = 0.075, n = 0; v < 0.9; v += vs, n += 1) for (let u = -0.6 + (n % 2) * 0.2; u < 0.65; u += step) {
    if (emblem && Math.hypot(u * w * 0.5, (v - 0.36) * h) < w * 0.43) continue;
    decal([[u, v - vs * 0.42], [u + 0.085, v], [u, v + vs * 0.42], [u - 0.085, v]], shade, glow, 0.04);
  }
  // 下緣兩道山形紋
  for (const [v, t, tone] of [[0.79, 0.02, gold], [0.835, 0.01, C.redHi]]) for (const k of [-1, 1]) {
    decal([[0, v + 0.035], [k * 0.7, v], [k * 0.7, v + t], [0, v + 0.035 + t]], tone, 0.55, 0.06);
  }
  // 流蘇
  for (const [u, l] of [[-0.95, 0.55], [0, 0.95], [0.95, 0.55]]) {
    const b = at(u, 1), d = 0.09;
    for (const q of [[[-d, 0], [d, 0], [d * 1.7, -l], [-d * 1.7, -l]]]) m.poly(q.map(([a, c]) => [b[0] + a, b[1] + c, b[2]]), gold, [0.5, 0, 0], [1, 1, 1.12, 1.12].map(k => k * sway));
  }
  // 吊環與橫桿端飾
  for (const u of [-0.8, 0, 0.8]) m.block(x + (u * w) / 2, top - 0.1, z, 0.22, 0.5, 0.3, gold);
  if (!emblem) return;
  const cy = top - h * 0.36, s = w * 0.3;
  const place = (pts, tone, e, lift) => decal(pts.map(([a, b]) => {
    const u = (a * s * 2) / w;
    return [u, (top - (cy + b * s)) / len(u)];
  }), tone, e, lift);
  const arc = (r, a) => [r * Math.sin(a), r * Math.cos(a)];
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * TAU, b = ((i + 1) / 16) * TAU;
    place([[0, 0], arc(1.22, a), arc(1.22, b)], color.map(c => c * 0.42), 0.4, 0.07); // 深色圓章
    place([arc(1.2, a), arc(1.2, b), arc(1.3, b), arc(1.3, a)], gold, 0.6, 0.09);
    if (i % 2) place([arc(1.36, a - 0.05), arc(1.36, a + 0.05), arc(1.5, a)], gold, 0.6, 0.09);
  }
  place([[0, 0.55], [0.26, 0], [0, -0.75], [-0.26, 0]], C.white, 0.9, 0.11);
  place([[0, 0.55], [0.26, 0], [0, -0.75]], hex('#C3CDD0'), 0.85, 0.13); // 半邊較暗，徽記有折面感
  for (const k of [-1, 1]) {
    place([[k * 0.34, 0.1], [k, 0.8], [k * 0.86, 0.2], [k * 0.36, -0.28]], C.white, 0.9, 0.11);
    place([[k * 0.35, -0.09], [k * 0.93, 0.5], [k * 0.86, 0.2], [k * 0.36, -0.28]], hex('#C3CDD0'), 0.85, 0.13);
    place([[k * 0.32, -0.4], [k * 0.78, 0.02], [k * 0.62, -0.42], [k * 0.2, -0.78]], C.white, 0.9, 0.11);
  }
}

/** 跑道邊的紅色指示燈：矮燈座＋燈罩，亮度由光暈呼吸（phase ≥ 100，見 GLOW_VS）。 */
function runwayLamp(m, x, z, phase) {
  m.block(x, 0, z, 1.3, 0.35, 1.3, C.dark, { top: [0.8, 0.8], cut: 0.3 });
  m.block(x, 0.35, z, 0.5, 0.5, 0.5, C.light);
  m.block(x, 0.85, z, 0.8, 0.75, 0.8, C.red.map(c => c * 0.75), { top: [0.6, 0.6], cut: 0.2, fx: [0.8, 0, 0] });
  m.block(x, 1.6, z, 0.6, 0.12, 0.6, C.dark);
  m.glow(x, 1.25, z, 0.95, hex('#FF8A70'), 1.3, { phase });
  m.glow(x, 1.25, z, 3.2, hex('#FF2A1C'), 0.95, { phase });
  m.glow(x, 0.05, z, 4.6, hex('#FF2A1C'), 0.6, { ground: true, phase });
}

function wallTower() {
  const m = new Mesh();
  m.block(0, 0, 0, 8, 21, 8, C.mid, { top: [0.72, 0.72], cut: 1, fx: ARMOR });
  m.block(0, 21, 0, 8, 2.6, 8, C.dark, { cut: 1.2, fx: ARMOR });
  m.block(0, 23.6, 0, 3, 2, 3, C.mid, { top: [0.5, 0.5] });
  for (const s of [-1, 1]) {
    m.block(0, 5, s * 3.72, 0.7, 10, 0.3, C.green, { shift: [0, -s * 0.52], fx: LIT });
    m.glow(0, 10, s * 4.4, 5, C.green, 0.28);
    m.block(0, 22, s * 4.02, 4, 0.5, 0.1, C.cyan, { fx: LIT });
  }
  m.glow(0, 26, 0, 1.6, C.redHi, 0.8, { phase: 0 });
  return m;
}

// ---------- far：山脈由天空著色器畫；這裡是城牆與牆外的低矮城區 ----------
function buildFar(m, rand) {
  const tower = wallTower();
  const run = (x0, z0, x1, z1, inward) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 25), alongX = z0 === z1;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    m.block(cx, 0, cz, alongX ? len : 5, 13, alongX ? 5 : len, C.mid, { top: alongX ? [1, 0.7] : [0.7, 1], fx: ARMOR });
    m.block(cx, 13, cz, alongX ? len : 4.4, 1.2, alongX ? 4.4 : len, C.dark);
    for (let i = 0; i <= n; i += 1) {
      const x = lerp(x0, x1, i / n), z = lerp(z0, z1, i / n);
      m.add(tower, x, 0, z, alongX ? 0 : Math.PI / 2);
      if (i === n) break;
      for (let k = 0; k < 5; k += 1) { // 城牆扶壁
        const f = (i + (k + 0.5) / 5) / n, off = 2.6 * inward;
        m.block(lerp(x0, x1, f) + (alongX ? 0 : off), 0, lerp(z0, z1, f) + (alongX ? off : 0), 1.6, 12, 1.6, C.light, { top: [0.6, 0.6], shift: alongX ? [0, -off * 0.25] : [-off * 0.25, 0] });
      }
      for (let k = 1; k < 5; k += 1) {
        const f = (i + k / 5) / n, off = 2.35 * inward;
        const px = lerp(x0, x1, f) + (alongX ? 0 : off), pz = lerp(z0, z1, f) + (alongX ? off : 0);
        m.block(px, 9.4, pz, 0.6, 0.6, 0.6, C.green, { fx: LIT });
        m.glow(px, 9.7, pz, 1.8, C.green, 0.45);
      }
    }
  };
  run(-116, -98, -116, 102, 1);
  run(116, -98, 116, 102, -1);
  run(-116, 102, -66, 102, -1);
  run(66, 102, 116, 102, -1);
  run(-116, -98, -26, -98, 1);
  run(26, -98, 116, -98, 1);
  // 城區：越遠越高，才能從牆頭露出來
  for (let i = 0; i < 260; i += 1) {
    const a = rand() * TAU, r = 150 + rand() * 150;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    if (Math.abs(x) < 92 && z > 60 && z < 200) continue;
    const h = 9 + rand() * rand() * 34, w = 9 + rand() * 13, d = 9 + rand() * 13;
    m.block(x, 0, z, w, h, d, C.mid, { top: [0.9, 0.9] });
    if (rand() < 0.5) m.block(x, h, z, w * 0.45, 3 + rand() * 5, d * 0.45, C.dark);
    if (rand() < 0.55) {
      const len = Math.hypot(x, z);
      const px = x - (x / len) * w * 0.75, pz = z - (z / len) * d * 0.75, y = h * (0.7 + rand() * 0.2);
      m.block(px, y, pz, 1, 0.7, 1, C.warm, { fx: LIT });
      m.glow(px, y, pz, 3.2, C.warm, 0.5, { phase: rand() * TAU });
    }
  }
}

// ---------- landmark：指揮堡壘 ----------
/** 正面入口：半圓拱形機庫（波浪鋼板拱棚），裡面停一架檢修中的戰機。與堡壘共用座標，開口朝 -z。 */
function buildHangar(m, { body, nacelle }) {
  const N = 28, R_IN = 18, R_OUT = 20.4, MOUTH = -9, BACK = 25;
  const at = (r, i, z) => { const a = (Math.PI * i) / N; return [r * Math.cos(a), r * Math.sin(a), z]; };
  const tube = (rad, z0, z1, color, fx = FLAT) => { for (let i = 0; i < N; i += 1) m.poly([at(rad, i, z0), at(rad, i + 1, z0), at(rad, i + 1, z1), at(rad, i, z1)], color, fx); };
  const ring = (r0, r1, z, color, fx = FLAT) => { for (let i = 0; i < N; i += 1) m.poly([at(r0, i, z), at(r0, i + 1, z), at(r1, i + 1, z), at(r1, i, z)], color, fx); };
  const dim = (c, k) => c.map(v => v * k);

  // 外殼：一節一節的波浪鋼板，凸肋與凹面交錯
  for (let z = MOUTH; z < 0; z += 1.5) {
    tube(R_OUT, z, z + 0.9, C.light);
    tube(R_OUT - 0.35, z + 0.9, z + 1.5, C.dark);
    for (const q of [z, z + 0.9]) ring(R_OUT - 0.35, R_OUT, q, C.mid);
  }
  // 拱口的層層收邊與青藍燈條
  ring(R_IN + 0.9, R_OUT + 0.5, MOUTH - 0.6, C.pale);
  tube(R_OUT + 0.5, MOUTH - 0.6, MOUTH + 0.5, C.light);
  tube(R_IN + 0.9, MOUTH - 0.6, MOUTH + 0.4, C.dark);
  ring(R_IN + 0.35, R_IN + 0.9, MOUTH + 0.2, C.cyan, LIT);
  ring(R_IN, R_IN + 0.35, MOUTH + 0.1, C.dark);
  // 拱棚與後方牆面之間的填充
  const edge = (i) => { const a = (Math.PI * i) / N, c = Math.cos(a), t = Math.sin(a), k = Math.min(25 / Math.max(1e-6, Math.abs(c)), 22.5 / Math.max(1e-6, t)); return [c * k, t * k, -0.5]; };
  for (let i = 0; i < N; i += 1) {
    const a = edge(i), b = edge(i + 1), pts = [at(R_OUT - 0.4, i, -0.5), a];
    if (Math.abs(Math.abs(a[0]) - 25) < 1e-6 !== Math.abs(Math.abs(b[0]) - 25) < 1e-6) pts.push([Math.sign(a[0] + b[0]) * 25, 22.5, -0.5]);
    m.poly([...pts, b, at(R_OUT - 0.4, i + 1, -0.5)], C.mid, ARMOR);
  }
  // 拱腳的黃黑警示塊
  for (const s of [-1, 1]) for (let k = 0; k < 5; k += 1) m.block(s * 19.6, k * 0.8, MOUTH - 0.75, 2.2, 0.8, 0.5, k % 2 ? C.black : C.warm, { fx: [0.45, 0, 0] });

  // 內部：越深越亮，視線才會被帶進去
  const inner = hex('#5C8C99');
  for (let z = MOUTH + 0.4, k = 0; z < BACK; z += 3.4, k += 1) {
    const e = 0.3 + k * 0.035;
    tube(R_IN, z, z + 2.7, dim(inner, 0.6 + k * 0.05), [e, 0, 0]);
    tube(R_IN - 0.7, z + 2.7, z + 3.4, dim(inner, 0.36), [e, 0, 0]); // 肋拱
    ring(R_IN - 0.7, R_IN, z + 2.7, dim(inner, 0.95), [e, 0, 0]);
    for (const i of [8, 14, 20]) { // 頂燈
      const p = at(R_IN - 0.9, i, z + 1.3);
      m.block(p[0], p[1] - 0.2, p[2], 2.2, 0.3, 1.5, hex('#E8FBFF'), { fx: LIT });
      if (k % 2) m.glow(p[0], p[1] - 0.5, p[2], 4.5, hex('#BFEFFF'), 0.26);
    }
  }
  m.poly(Array.from({ length: N + 1 }, (_, i) => at(R_IN, i, BACK)), dim(inner, 0.95), [0.6, 0, 0]);
  for (const s of [-1, 1]) {
    m.block(s * 5, 0, BACK - 0.6, 9, 10.5, 0.4, dim(inner, 0.62), { fx: [0.6, 0, 0] });
    m.block(s * 5, 10.9, BACK - 0.6, 8, 0.5, 0.4, C.cyan, { fx: LIT });
    for (let k = 1; k < 4; k += 1) m.block(s * 5, k * 2.6, BACK - 0.9, 9, 0.25, 0.2, dim(inner, 0.4), { fx: [0.6, 0, 0] });
  }
  // 地坪與引導線
  m.block(0, 0, 8, 35.6, 0.12, 34, hex('#4A6068'), { fx: [0.25, 0, 0] });
  for (const x of [-9, 0, 9]) m.block(x, 0.12, 7, x ? 0.3 : 0.55, 0.03, 32, C.yellow, { fx: [0.6, 0, 0] });

  // 檢修中的戰機：架高、一具引擎拆下放在推車上
  const lit = src => { const c = new Mesh(); c.v = src.v.slice(); for (let i = 9; i < c.v.length; i += STRIDE) c.v[i] = Math.max(c.v[i], 0.5); return c; };
  const S = 1.45, X = 0, Y = 2, Z = 3, yaw = Math.PI - 0.55;
  const local = (x, y, z) => [X + (x * Math.cos(yaw) + z * Math.sin(yaw)) * S, Y + y * S, Z + (-x * Math.sin(yaw) + z * Math.cos(yaw)) * S];
  m.add(lit(body), X, Y, Z, yaw, S);
  m.add(lit(nacelle), ...local(-NACELLE.x, NACELLE.y, NACELLE.z), yaw, S);
  const bare = local(NACELLE.x - 0.4, NACELLE.y - 0.5, NACELLE.z);
  m.block(...bare, 1, 1, 1.8, C.warm, { fx: [0.7, 0, 0] }); // 露出的接頭
  for (const q of [[-1.2, 0, -1.6], [1.2, 0, -1.6], [0, 0, 3.4]]) { const j = local(...q); m.block(j[0], 0.1, j[2], 1.7, 2, 1.7, C.yellow, { top: [0.45, 0.45], fx: [0.4, 0, 0] }); }
  m.block(-12, 0.1, -1.5, 3.4, 1, 4.4, C.red, { fx: [0.35, 0, 0] });
  m.add(lit(nacelle), -12, 4, -1.5, 0.4, 1.35);
  // 維修梯台、吊車、工具車
  for (const [x, z, h] of [[10.8, 6, 6.4], [-6.5, 11, 7.5]]) {
    for (const a of [-1, 1]) for (const b of [-1, 1]) m.block(x + a * 1.8, 0.1, z + b * 1.3, 0.28, h, 0.28, C.warm, { fx: [0.4, 0, 0] });
    m.block(x, h, z, 4.4, 0.3, 3.2, C.pale, { fx: [0.3, 0, 0] });
    for (const y of [1.2, 2.2]) m.block(x, h + y * 0.8, z - 1.5, 4.2, 0.16, 0.16, C.warm, { fx: [0.5, 0, 0] });
    for (let k = 1; k < 6; k += 1) m.block(x, (h * k) / 6, z - 1.4, 3.4, 0.16, 0.3, C.pale, { fx: [0.3, 0, 0] });
  }
  m.block(0, 14.6, 5, 21, 0.9, 1.1, C.warm, { fx: [0.5, 0, 0] });
  m.block(-4, 13.6, 5, 1.8, 1, 1.8, C.dark, { fx: [0.2, 0, 0] });
  m.block(-4, 9, 5, 0.18, 4.8, 0.18, C.pale, { fx: [0.4, 0, 0] });
  for (const [x, z, c] of [[13, -3.5, C.red], [6.8, -4.5, C.hullBlue], [-13.6, 6, C.red]]) {
    m.block(x, 0.3, z, 2.4, 1.7, 1.5, c, { fx: [0.35, 0, 0] });
    m.block(x, 2, z, 2.6, 0.2, 1.7, C.pale, { fx: [0.35, 0, 0] });
  }
  // 工作燈
  for (const [x, z] of [[8.6, -3], [-8, -4]]) {
    m.block(x, 0.1, z, 0.2, 4.4, 0.2, C.black);
    m.block(x, 4.4, z, 1.6, 0.9, 0.5, hex('#FFE9B0'), { fx: LIT });
    m.glow(x, 4.8, z, 3.6, C.warm, 0.5);
    m.glow(x * 0.7, 0.2, z + 3, 7, C.warm, 0.35, { ground: true });
  }
  m.glow(0, 9, MOUTH - 1, 25, C.cyan, 0.13, { aspect: 1.3 });
  m.glow(0, 0.1, MOUTH - 7, 24, hex('#8FE4F5'), 0.42, { ground: true });
}

function buildLandmark(world, templates) {
  const m = new Mesh(); // 以閘門前緣中央為原點，最後整座縮放搬到定位
  // 基座與閘門
  for (const s of [-1, 1]) {
    m.block(s * 34, 0, 18, 28, 13, 40, C.mid, { top: [0.96, 0.92], cut: 3, fx: ARMOR });
    m.block(s * 30, 13, 20, 24, 11, 34, C.light, { top: [0.9, 0.9], cut: 3, fx: ARMOR });
    // 門柱
    m.block(s * 25.5, 0, -1, 6, 25, 9, C.mid, { top: [0.75, 0.8], shift: [-s * 0.8, 1], cut: 1, fx: ARMOR });
    m.block(s * 25.2, 2, -5.4, 0.7, 17, 0.5, C.ice, { shift: [-s * 0.4, 0.9], fx: LIT });
  }
  m.block(0, 21.5, 5, 50, 5.5, 15, C.mid, { top: [0.88, 0.8], cut: 2, fx: ARMOR });
  m.block(0, 24, -2.2, 30, 0.7, 0.4, C.cyan, { fx: LIT });
  buildHangar(m, templates);

  // 穹頂：多層扁圓往上收
  const cz = 24, B = [0.9, 0, 0];
  m.lathe(0, cz, [
    [36, 20, C.mid, ARMOR], [37, 27, C.dark], [33.5, 28, C.cyan, B], [33.5, 30, C.light, ARMOR], [31, 34, C.mid],
    [28.5, 35, C.cyan.map(c => c * 0.8), B], [27.5, 37.5, C.light, ARMOR], [23, 42, C.pale, ARMOR], [18, 45, C.dark],
    [20.5, 45.6, C.mid], [20.5, 47.4, C.dark], [15.5, 47.8, C.cyan.map(c => c * 0.8), B], [15.2, 49.4, C.light, ARMOR],
    [11, 53, C.pale], [8, 54.4, C.dark], [10.5, 55, C.mid], [10.5, 56.4, C.dark], [5, 56.8, C.mid, ARMOR],
    [3.4, 64, C.light], [4.6, 64.6, C.dark], [4.2, 66, C.mid], [1.8, 67, C.dark], [0.9, 74, C.light], [0, 80, C.light],
  ]);
  for (const [r, y, n] of [[20.8, 46.5, 22], [10.8, 55.7, 12], [32.4, 32, 34]]) for (let i = 0; i < n; i += 1) {
    const a = ((i + 0.5) / n) * TAU;
    if (Math.cos(a) > 0.3) continue; // 背面看不到
    const x = r * Math.sin(a), z = cz + r * Math.cos(a);
    m.block(x, y - 0.4, z, 0.8, 0.8, 0.8, C.warm, { fx: LIT });
    if (y > 40) m.glow(x, y, z, 2.4, C.warm, 0.4);
  }
  // 環形挑簷下的托架
  for (let i = 0; i < 30; i += 1) {
    const a = ((i + 0.5) / 30) * TAU;
    if (Math.cos(a) > 0.3) continue;
    const q = (rad, y, w) => [rad * Math.sin(a + w), y, cz + rad * Math.cos(a + w)];
    m.slab([q(36.2, 21, -0.02), q(39, 27, -0.02), q(33.6, 32.4, -0.02), q(33, 27, -0.02)], [Math.cos(a) * 1.5, 0, -Math.sin(a) * 1.5], C.light);
  }
  // 穹頂直肋
  for (let i = -4; i <= 4; i += 1) {
    const a = Math.PI + i * 0.3, p = (r, y, w) => [[r * Math.sin(a - w), y, cz + r * Math.cos(a - w)], [r * Math.sin(a + w), y, cz + r * Math.cos(a + w)]];
    const lo = p(28.2, 37.6, 0.025), hi = p(18.4, 45.1, 0.03);
    m.poly([lo[0], lo[1], hi[1], hi[0]], C.dark);
  }
  // 中央的紅紫色菱形燈
  const gem = [[0, 45.5], [2.3, 41], [0, 36], [-2.3, 41]];
  m.slab(gem.map(([x, y]) => [x * 1.6, 41 + (y - 41) * 1.35, cz - 29]), [0, 0, 1.4], C.dark);
  m.poly(gem.map(([x, y]) => [x, y, cz - 29.4]), C.magenta, LIT);
  m.poly([gem[0], gem[1], gem[3]].map(([x, y]) => [x * 0.6, 41 + (y - 41) * 0.6, cz - 29.6]), [1, 0.72, 0.85], LIT);
  m.glow(0, 41, cz - 30, 9, C.magenta, 0.6, { phase: 1 });
  // 天線
  for (const s of [-1, 1]) {
    m.block(s * 6, 56, cz, 0.7, 10, 0.7, C.dark, { top: [0.3, 0.3] });
    m.glow(s * 6, 66.5, cz, 3, C.warm, 0.9);
    m.block(s * 3.8, 65, cz - 2, 1, 1, 1, C.warm, { fx: LIT });
  }
  m.glow(0, 80, cz, 4, C.redHi, 0.9, { phase: 2 });
  m.block(0, 64.6, cz - 3.6, 4, 1.8, 3, C.dark, { top: [0.85, 0.85], cut: 0.5 }); // 人影站的平台

  // 翼樓、塔柱與綠色燈條
  for (const s of [-1, 1]) {
    m.block(s * 66, 0, 24, 40, 24, 32, C.mid, { top: [0.97, 0.9], cut: 4, fx: ARMOR });
    m.block(s * 64, 24, 25, 38, 4.5, 28, C.dark, { top: [0.9, 0.9], cut: 4, fx: ARMOR });
    m.block(s * 60, 28.5, 26, 22, 4, 20, C.mid, { top: [0.8, 0.8], cut: 3, fx: ARMOR });
    m.block(s * 66, 21.5, 7.6, 30, 0.6, 0.4, C.cyan, { fx: LIT });
    // 立面：挑簷、壁柱、窗槽，投影會落在這些凹凸上
    m.block(s * 67, 19, 6.6, 36, 1.3, 4.4, C.light, { cut: 0.6 });
    m.block(s * 67, 0, 6.4, 37, 3, 4.6, C.dark, { top: [1, 0.7] });
    for (let i = 0; i < 6; i += 1) m.block(s * (63.4 + i * 4.9), 0, 6.6, 1.4, 19, 3.4, C.light, { top: [0.8, 0.75], shift: [0, 0.4] });
    for (let i = 0; i < 7; i += 1) m.block(s * (52 + i * 4.6), 25.6, 11, 2.6, 1.5, 0.6, C.black);
    m.block(s * 64, 28.5, 13, 32, 0.9, 5, C.light);
    m.block(s * 35, 12.4, -2, 25, 1.4, 4, C.light, { cut: 0.6 });
    for (let i = 0; i < 4; i += 1) {
      m.block(s * (31.5 + i * 4.4), 0, -2.6, 1.5, 12.4, 3, C.light, { top: [0.8, 0.8] });
      m.block(s * (33.7 + i * 4.4), 4.5, -2.1, 1.8, 5, 0.5, C.black);
    }
    for (const [x, h, w] of [[46, 50, 7], [57, 41, 5]]) {
      m.block(s * x, 0, 6, w, h, 9, C.mid, { top: [0.8, 0.7], cut: 0.8, fx: ARMOR });
      m.slab([[s * x - w * 0.4, h, 3], [s * x + w * 0.4, h, 3], [s * x + s * w * 0.4, h + 4, 3]], [0, 0, 5], C.dark);
      m.block(s * x, h * 0.42, 1.95, w * 0.28, h * 0.5, 0.5, C.green, { shift: [0, 1.0], fx: LIT });
      m.glow(s * x, h * 0.66, 1, 11, C.green, 0.34, { aspect: 0.7 });
    }
    for (let i = 0; i < 4; i += 1) {
      const x = s * (66 + i * 5);
      m.block(x, 6, 7.4, 1.6, 12, 0.5, C.green.map(c => c * 0.8), { shift: [0, 0.6], fx: [0.9, 0, 0] });
    }
    m.glow(s * 74, 10, 6, 13, C.green, 0.3, { aspect: 1.4 });
  }
  world.solid.add(m, 0, 0, 100, 0, 0.86);
}

// ---------- mid：瞭望塔、機隊、戰車 ----------
const JET_X = [22, 37];
const JET_Z = [2, 17, 32, 47, 62, 77];
// 會起降的四架；它們的停機格不放靜態戰機。
const FLYERS = { A: [22, 2], B: [-22, 2], C: [-22, 17], D: [22, 17] };

function buildMid(m, templates, rand) {
  const busy = new Set(Object.values(FLYERS).map(String));
  for (const s of [-1, 1]) {
    for (const x of JET_X) for (const z of JET_Z) if (!busy.has(String([s * x, z]))) m.add(templates.parked, s * x, 0, z, Math.PI);
    // 離堡壘越遠相位越晚，呼吸會像波浪一樣從堡壘往高台推進
    for (let i = 0; i < 13; i += 1) runwayLamp(m, s * 14.4, -3 + i * 7.5, 100 + (12 - i) * 0.55);
    for (const z of JET_Z) m.glow(s * 29.5, 0.05, z + 7, 6, C.warm, 0.2, { ground: true });
    // 外側戰車：朝向中央跑道或朝南，成排不完全一致才不會太呆板
    const t = tank();
    for (let c = 0; c < 6; c += 1) for (let z = -62; z < 92; z += 11) {
      if (z > -34 && z < -4 && c < 1) continue;
      m.add(t, s * (52 + c * 9.5), 0, z + (c % 2) * 3, Math.PI + s * 0.35, 0.95 + rand() * 0.1);
    }
    for (let z = -60; z < 90; z += 24) m.glow(s * 66, 0.05, z, 13, C.warm, 0.17, { ground: true });
    // 瞭望塔
    const x = s * 30, z = 90;
    m.block(x, 0, z, 9, 4, 9, C.mid, { top: [0.7, 0.7], cut: 1.5, fx: ARMOR });
    m.block(x, 4, z, 4, 20, 4, C.dark, { top: [0.7, 0.7], cut: 0.8 });
    m.lathe(x, z, [[2, 22, C.dark], [5.4, 25, C.cyan, LIT], [5.4, 26, C.mid], [4.4, 28, C.dark], [1, 29.4, C.light], [0, 38, C.light]], 14);
    m.lathe(x, z, [[2, 13, C.dark], [3.8, 14.4, C.cyan, LIT], [3.8, 15, C.mid], [1.8, 17, C.dark]], 12);
    m.glow(x, 25.5, z, 8, C.cyan, 0.4, { aspect: 1.5 });
    m.glow(x, 38, z, 2.2, C.redHi, 0.9, { phase: s });
  }
  // 南門：鏡頭轉到背對堡壘時的端景
  for (const s of [-1, 1]) {
    m.block(s * 19, 0, -98, 14, 30, 14, C.mid, { top: [0.75, 0.75], cut: 2, fx: ARMOR });
    m.block(s * 19, 30, -98, 14, 4, 14, C.dark, { cut: 3, fx: ARMOR });
    m.block(s * 19, 34, -98, 5, 9, 5, C.mid, { top: [0.4, 0.4] });
    m.glow(s * 19, 43.5, -98, 3, C.warm, 0.9);
    m.block(s * 19, 31.6, -90.9, 9, 0.8, 0.3, C.cyan, { fx: LIT });
    banner(m, s * 19, 27, -89.6, 6, 15, C.red, { sway: 0.5 });
    m.block(s * 9.5, 1, -92.4, 0.7, 16, 0.5, C.green, { fx: LIT });
    m.glow(s * 9.5, 9, -92, 8, C.green, 0.35, { aspect: 0.7 });
  }
  m.block(0, 18, -98, 28, 7, 10, C.mid, { top: [0.9, 0.8], fx: ARMOR });
  for (let i = 0; i < 6; i += 1) m.block(0, i * 3, -96, 24, 2.7, 1, i % 2 ? C.dark : C.mid);
  m.poly([[0, 24], [2, 21.5], [0, 19], [-2, 21.5]].map(([x, y]) => [x, y, -92.6]), C.magenta, LIT);
  m.glow(0, 21.5, -92, 6, C.magenta, 0.5, { phase: 3 });
}

// ---------- foreground：閱兵高台、彎臂、紅旗、兩側裝甲塔樓 ----------
function buildForeground(m) {
  const TOP = 5, z0 = -36, z1 = -25, zc = (z0 + z1) / 2;
  m.block(0, 0, zc, 74, 3.6, 13, C.dark, { top: [0.98, 0.94], cut: 1.5, fx: ARMOR });
  m.block(0, 3.6, zc, 72, TOP - 3.6, 13.4, C.mid, { cut: 1.8, fx: ARMOR });
  // 暗紅地毯與紋飾
  const plate = (x, z, w, d, y, color, e = 0.1) => m.poly([[x - w / 2, y, z - d / 2], [x + w / 2, y, z - d / 2], [x + w / 2, y, z + d / 2], [x - w / 2, y, z + d / 2]], color, [e, 0, 0]);
  plate(0, zc, 62, 8.4, TOP + 0.05, hex('#3E1014'), 0.35);
  for (const s of [-1, 1]) {
    plate(0, zc + s * 3.9, 61, 0.22, TOP + 0.1, C.redHi, 0.6);
    plate(0, zc + s * 3.4, 61, 0.1, TOP + 0.1, C.red, 0.6);
  }
  for (let i = -5; i <= 5; i += 1) {
    const x = i * 5.4, r = i ? 1.3 : 2.4;
    const ring = k => [[x, TOP + 0.1, zc - r * k], [x + r * k * 1.3, TOP + 0.1, zc], [x, TOP + 0.1, zc + r * k], [x - r * k * 1.3, TOP + 0.1, zc]];
    const A = ring(1), B = ring(0.72);
    for (let k = 0; k < 4; k += 1) m.poly([A[k], A[(k + 1) % 4], B[(k + 1) % 4], B[k]], hex('#8E1D1A'), [0.6, 0, 0]);
    m.poly(ring(0.34).map(p => [p[0], p[1] + 0.01, p[2]]), C.red, [0.6, 0, 0]);
  }
  // 正反兩面的梯形綠燈槽
  for (const [z, dir] of [[z0 - 1.05, -1], [z1 + 1.05, 1]]) for (let i = -4; i <= 4; i += 1) {
    if (!i) continue;
    const x = i * 7.2;
    m.poly([[x - 2.1, 1, z + dir * 0.02], [x + 2.1, 1, z + dir * 0.02], [x + 1.5, 2.5, z - dir * 0.05], [x - 1.5, 2.5, z - dir * 0.05]], C.green, LIT);
    m.glow(x, 1.6, z + dir * 0.4, 3.4, C.green, 0.42, { aspect: 1.3 });
    m.glow(x, 0.05, z + dir * 2.5, 4, C.green, 0.34, { ground: true });
  }
  // 中央指揮台
  m.block(0, TOP, z1 - 1.2, 8, 1.2, 2, C.dark, { top: [0.85, 0.7], cut: 0.4 });
  m.block(0, TOP + 1.2, z1 - 1.2, 2, 0.9, 1.4, C.red, { top: [0.6, 0.6], fx: [0.4, 0, 0] });

  for (const s of [-1, 1]) {
    // 弧形彎臂：先外傾再向內彎，內緣有白青色光條
    const P = [[21, 0], [18.8, 3.6], [15.8, 7], [12.6, 10], [10.2, 12.4]].map(([x, y]) => [s * x, TOP + y * 0.82]);
    const W = [2.4, 2.2, 1.9, 1.5, 0.7];
    for (let i = 0; i < P.length - 1; i += 1) {
      const ring = k => {
        const w = W[k];
        return [[P[k][0] - s * w * 0.45, P[k][1] - w * 0.45, -28.4 - w * 0.5], [P[k][0] + s * w * 0.6, P[k][1] + w * 0.6, -28.4 - w * 0.5],
          [P[k][0] + s * w * 0.6, P[k][1] + w * 0.6, -28.4 + w * 0.5], [P[k][0] - s * w * 0.45, P[k][1] - w * 0.45, -28.4 + w * 0.5]];
      };
      const A = ring(i), B = ring(i + 1);
      m.loft([A, B], i % 2 ? C.mid : C.light);
      // 上緣與兩側的光條
      m.poly([A[1], A[2], B[2], B[1]].map((p, k) => [p[0] + s * 0.05, p[1] + 0.07, lerp(p[2], -28.4, 0.45)]), C.ice, LIT);
      for (const [a, b, dz] of [[0, 1, -0.05], [3, 2, 0.05]]) {
        const q = (R, k) => [lerp(R[a][0], R[b][0], k), lerp(R[a][1], R[b][1], k), R[a][2] + dz];
        m.poly([q(A, 0.1), q(A, 0.28), q(B, 0.28), q(B, 0.1)], C.cyan, LIT);
      }
      m.glow((P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2, -28.4, 4, C.cyan, 0.32);
    }
    m.block(s * 21.5, TOP, -28.4, 5, 2, 5, C.dark, { top: [0.7, 0.7], cut: 0.8 });

    // 斜置的大型綠燈
    const lx = s * 28.5;
    m.slab([[lx - 3, TOP + 0.6, -34.6], [lx + 3, TOP + 0.6, -34.6], [lx + 2.6, TOP + 3.2, -33.2], [lx - 2.6, TOP + 3.2, -33.2]], [0, -0.3, 1.6], C.dark);
    m.poly([[lx - 2.6, TOP + 0.85, -34.75], [lx + 2.6, TOP + 0.85, -34.75], [lx + 2.2, TOP + 3, -33.6], [lx - 2.2, TOP + 3, -33.6]], C.green.map(c => c * 0.72), LIT);
    for (const k of [-1, 0, 1]) m.poly([[lx + k * 1.4 - 0.5, TOP + 1.1, -34.8], [lx + k * 1.4 + 0.3, TOP + 1.1, -34.8], [lx + k * 1.4 + 0.7, TOP + 2.7, -33.95], [lx + k * 1.4 - 0.1, TOP + 2.7, -33.95]], C.white, [0.8, 0, 0]);
    m.glow(lx, TOP + 1.8, -35, 7, C.green, 0.45, { aspect: 1.3 });
    // 黑色小旗
    m.block(s * 34, TOP, -34, 0.18, 7, 0.18, C.black);
    const flag = (u, v) => [s * 34 - s * u * 4, TOP + 6.8 - v * 2.2 - u * 0.5, -34];
    for (let i = 0; i < 4; i += 1) m.poly([flag(i / 4, 0), flag((i + 1) / 4, 0), flag((i + 1) / 4, 1), flag(i / 4, 1)], C.black, FLAT, [i, i + 1, i + 1, i].map(k => k * 0.12));

    // 軍旗：每側兩面，掛在同一座旗架上
    const px = s * 24.5, pz = -23;
    m.block(px, 0, pz, 3.4, 9, 3.4, C.mid, { top: [0.6, 0.6], cut: 0.7, fx: ARMOR });
    m.block(px, 9, pz, 1.1, 16, 1.1, C.dark, { top: [0.6, 0.6] });
    m.block(px, 23.4, pz, 9.4, 0.5, 0.6, C.light);
    m.block(px, 24.8, pz, 1.2, 0.8, 1.2, C.warm, { fx: LIT });
    m.glow(px, 25.2, pz, 3.4, C.warm, 0.7);
    m.block(px, 2, pz - 1.6, 0.5, 5, 0.3, C.redHi, { shift: [0, 0.4], fx: LIT });
    for (const k of [-1, 1]) banner(m, px + k * 2.6, 23.4, pz - 0.7, 3.9, 13.5, C.red, { sway: 0.6 });
    m.glow(px, 17, pz - 1, 10, C.redHi, 0.13);
    m.shadow(px, pz, 4, 4, 0.7);
  }

  // 兩側的多層裝甲塔樓
  for (const s of [-1, 1]) {
    const x = s * 41, z = -14;
    m.shadow(x, z, 14, 14, 0.8);
    m.block(x, 0, z, 18, 6, 18, C.dark, { top: [0.9, 0.9], cut: 3, fx: ARMOR });
    m.block(x, 6, z, 14, 13, 14, C.mid, { top: [0.92, 0.92], cut: 2.4, fx: ARMOR });
    m.block(x, 19, z, 13, 5, 13, C.light, { top: [1.45, 1.45], cut: 2.2, fx: ARMOR });
    m.block(x, 24, z, 19, 5.4, 19, C.mid, { cut: 3.4, fx: ARMOR });
    m.block(x, 29.4, z, 19, 3, 19, C.light, { top: [0.72, 0.72], cut: 3.4, fx: ARMOR });
    m.block(x, 32.4, z, 9, 5, 9, C.dark, { top: [0.6, 0.6], cut: 2 });
    m.block(x, 37.4, z, 1, 9, 1, C.light, { top: [0.2, 0.2] });
    m.glow(x, 46.5, z, 2.6, C.redHi, 0.9, { phase: s });
    for (const [dx, dz] of [[0, -1], [0, 1], [-s, 0]]) {
      const bar = (y, r, w, h, color) => m.block(x + dx * r, y, z + dz * r, dx ? 0.3 : w, h, dx ? w : 0.3, color, { fx: LIT });
      bar(27.6, 9.55, 11, 0.9, C.cyan);
      bar(25.2, 9.55, 7, 0.4, C.cyan);
      for (const k of [-1, 1]) {
        const ox = dx ? 0 : k * 4.4, oz = dx ? k * 4.4 : 0;
        m.block(x + dx * 7 + ox, 8.4, z + dz * 7 + oz, dx ? 0.4 : 2.2, 0.6, dx ? 2.2 : 0.4, C.ice, { fx: LIT });
        m.block(x + dx * 6.9 + ox, 11.4, z + dz * 6.9 + oz, dx ? 0.4 : 2.2, 0.6, dx ? 2.2 : 0.4, C.cyan, { fx: LIT });
      }
      m.glow(x + dx * 10, 27.5, z + dz * 10, 9, C.cyan, 0.34, { aspect: 1.4 });
      m.glow(x + dx * 11, 0.05, z + dz * 11, 9, C.cyan, 0.18, { ground: true });
    }
    // 四角扶壁與正面的斜切裝甲，讓塔身有層次
    for (const kx of [-1, 1]) for (const kz of [-1, 1]) {
      m.block(x + kx * 6.6, 0, z + kz * 6.6, 3.4, 17, 3.4, C.dark, { top: [0.7, 0.7], shift: [-kx * 0.5, -kz * 0.5], cut: 0.8 });
      m.block(x + kx * 6.2, 17, z + kz * 6.2, 2, 7.4, 2, C.pale, { top: [1, 1], shift: [kx * 2.2, kz * 2.2], cut: 0.4 });
    }
    m.block(x - s * 7.1, 13.4, z, 0.9, 6.4, 5, C.light, { top: [1, 0.55] });
    m.block(x - s * 7.6, 15, z, 0.3, 3, 1.1, C.redHi, { fx: LIT });
    // 暗紅垂幔
    for (const dz of [-1, 1]) banner(m, x, 24, z + dz * 9, 4.6, 14, C.redDark.map(c => c * 1.5), { emblem: false, sway: 0.35, glow: 0.3 });
  }
}

// ---------- 地面 ----------
function buildGround() {
  const g = new Mesh();
  const rect = (x0, z0, x1, z1, color, fx = FLAT) => g.poly([[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]], color, fx);
  rect(-900, -900, 900, 900, C.dark);
  rect(-116, -98, 116, 104, C.tarmac, [0, 0, 1.6]);
  rect(-12.5, -96, 12.5, 92, C.runway, [0, 0, 1.2]);
  for (const s of [-1, 1]) {
    rect(s * 0.45, -96, s * 0.8, 92, C.yellow, [0.25, 0, 0]);
    rect(s * 11.7, -96, s * 12.1, 92, C.line);
    rect(s * 45.4, -96, s * 45.8, 92, C.line);
    for (let z = -94; z < 90; z += 9) rect(s * 6.1, z, s * 6.5, z + 4.5, C.line);
    // 停機格
    for (const x of JET_X) for (const z of JET_Z) {
      const cx = s * x;
      for (const k of [-1, 1]) {
        rect(cx + k * 6.6, z - 6.6, cx + k * 6.9, z - 2.5, C.yellow, [0.15, 0, 0]);
        rect(cx + k * 6.6, z + 2.5, cx + k * 6.9, z + 6.6, C.yellow, [0.15, 0, 0]);
      }
      rect(cx - 0.15, z - 7, cx + 0.15, z + 6.6, C.yellow, [0.1, 0, 0]);
    }
    // 斑馬線
    for (let i = 0; i < 10; i += 1) rect(s * (15 + i * 3), -9.5, s * (16.6 + i * 3), -7, C.line);
  }
  return g;
}

// ---------- 堡壘頂端的人影 ----------
const FIGURE = { height: 3, pos: [0, 57.1, 117.6] }; // 身高（公尺）與腳底位置
const FIGURE_SPAN = 1.14; // 貼圖邊長相對身高
/** 鏡頭快轉到堡壘正前方時消散；等堡壘離開畫面才重新出現，下一圈又看得到。yaw 介於 ±π。 */
const figurePresence = yaw => (yaw < 0 ? smooth(-0.04, -0.17, yaw) : smooth(1.2, 1.6, yaw));

/** 披軍裝披風、戴歐式大盤帽的剪影。座標：x 置中，y 0（腳底）到 100（帽頂）。 */
function figureTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d'), k = 256 / (100 * FIGURE_SPAN);
  const shape = pts => {
    g.beginPath();
    pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](128 + x * k, 256 - y * k));
    g.closePath(); g.fill();
  };
  shape([[-14, 94], [-11, 98], [-2, 100], [9, 99], [14, 95], [9, 90.5], [-9, 90.5]]); // 帽冠
  shape([[-8, 91], [8, 91], [8, 88], [-8, 88]]);                                     // 帽牆
  shape([[-8.5, 88.8], [8.5, 88.8], [10.5, 85.8], [0, 86.8], [-10.5, 85.8]]);        // 帽簷
  shape([[-5.6, 89], [5.6, 89], [5.4, 82], [2.4, 78], [-2.4, 78], [-5.4, 82]]);      // 頭
  shape([[-9, 83.5], [-4.5, 79], [4.5, 79], [9, 83.5], [11, 74], [-11, 74]]);        // 立領
  shape([[-20, 75.5], [-9, 78.5], [9, 78.5], [20, 75.5], [21, 71], [-21, 71]]);      // 肩章
  shape([[-19, 74], [19, 74], [21, 58], [24, 38], [33, 16], [41, 7], [30, 9], [25, 4], [17, 8], [10, 4], [3, 9], [-5, 4], [-12, 8], [-19, 3], [-25, 6], [-22, 30], [-20.5, 55]]); // 披風
  for (const s of [-1, 1]) shape([[s * 2, 12], [s * 9, 12], [s * 8.5, 0], [s * 1.5, 0]]); // 長靴
  return c;
}

// ---------- 軍機起降時刻表 ----------
// 一輪 800 秒＝鏡頭繞四圈（CAM.period 改了這裡要跟著調）。時刻配合鏡頭方向：面向堡壘時看得到起飛與進場，
// 背對堡壘時看得到軍機飛遠。三機編隊一起離開、之後一架一架回來，輪尾全部歸位，停機格永遠對得上。
const CYCLE = 800;
const EVENTS = [
  [6, 'off', 'BCD'], [40, 'land', 'D'], [104, 'off', 'A'], [178, 'land', 'C'],
  [212, 'land', 'B'], [240, 'land', 'A'], [304, 'off', 'B'], [376, 'land', 'B'],
  [406, 'off', 'A'], [440, 'land', 'A'], [504, 'off', 'BCD'], [578, 'land', 'B'],
  [612, 'land', 'C'], [640, 'land', 'D'], [704, 'off', 'B'], [776, 'land', 'B'],
];
const T_OFF = 22, T_LAND = 23, HOVER = 27;
const FORMATION = { A: [0, 2], B: [0, 2], C: [-10, 13], D: [10, 13] }; // 起飛後在跑道上空的集合位置

/** 某架戰機在 time 的姿態；不在場時回傳 null。 */
function flightPose(id, time) {
  let age = Infinity, event = -1;
  EVENTS.forEach(([at, , ids], i) => {
    if (!ids.includes(id)) return;
    const a = (((time - at) % CYCLE) + CYCLE) % CYCLE;
    if (a < age) { age = a; event = i; }
  });
  const [sx, sz] = FLYERS[id];
  const pose = { x: sx, y: 0, z: sz, yaw: Math.PI, pitch: 0, roll: 0, tilt: 0, power: 0.15, moving: false };
  const kind = EVENTS[event][1], side = event % 4 < 2 ? 1 : -1;
  if (kind === 'off') {
    if (age > T_OFF) return null;
    const [hx, hz] = FORMATION[id], over = smooth(4.5, 9.5, age), t = Math.max(0, age - 9);
    const s = 4.5 * t * t, root = Math.hypot(s, 90), slope = (1.1 * s) / root;
    pose.x = lerp(sx, hx, over) + side * 1.1 * (root - 90);
    pose.z = lerp(sz, hz, over) - s;
    pose.y = HOVER * smooth(1.8, 9, age) + s * 0.2;
    pose.yaw = Math.atan2(side * slope, -1);
    pose.pitch = -0.16 * smooth(8, 10, age) * (1 - smooth(11, 13, age)) + 0.16 * smooth(11, 14, age);
    pose.roll = side * 0.5 * smooth(8, 90, s) * (1 - smooth(200, 420, s)) - Math.sign(hx - sx) * 0.14 * Math.sin(Math.PI * over);
    pose.tilt = smooth(9, 12.5, age);
    pose.power = 0.15 + 0.85 * smooth(0, 2, age);
  } else {
    if (age > T_LAND) return pose;
    const t = Math.max(0, 12 - age), s = 3.6 * t * t, root = Math.hypot(s, 70), slope = (1.3 * s) / root;
    const over = smooth(11.6, 16, age);
    pose.x = lerp(0, sx, over) + side * 1.3 * (root - 70);
    pose.z = sz + s;
    pose.y = HOVER * (1 - smooth(14, 21, age)) + s * 0.16;
    pose.yaw = Math.atan2(-side * slope, -1);
    pose.pitch = 0.2 * smooth(5, 9, age) * (1 - smooth(11.5, 14, age));
    pose.roll = side * 0.4 * smooth(20, 90, s) * (1 - smooth(250, 480, s)) - Math.sign(sx) * 0.14 * Math.sin(Math.PI * over);
    pose.tilt = 1 - smooth(7.5, 11.5, age);
    pose.power = 1 - 0.85 * smooth(20.5, 23, age);
  }
  pose.moving = true;
  // 懸停時的輕微晃動
  const airborne = smooth(0.5, 6, pose.y);
  pose.y += 0.25 * airborne * Math.sin(time * 1.7 + sz);
  pose.roll += 0.02 * airborne * Math.sin(time * 1.3 + sz);
  return pose;
}

// ---------- 矩陣（欄優先） ----------
const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) for (let k = 0; k < 4; k += 1) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
const move = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const rotX = a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); };
const rotY = a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
const rotZ = a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); };
const apply = (m, x, y, z) => [0, 1, 2].map(r => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]);

// ---------- 著色器 ----------
const HEAD = `#version 300 es
precision highp float;
uniform vec3 uCam; uniform vec2 uRes; uniform float uT;
const vec3 SUN = normalize(vec3(-.42,.78,-.46));
const vec3 HAZE = vec3(.205,.315,.345);
float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vignette(){ vec2 q = gl_FragCoord.xy/uRes - .5; return 1. - smoothstep(.32,.85,length(q))*.6; }
`;
const VERT_HEAD = HEAD.replace(/float vignette[^\n]*\n/, '');

const SOLID_VS = `${VERT_HEAD}
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec3 c; layout(location=3) in vec3 fx;
uniform mat4 uVP, uM;
out vec3 vW, vN, vC; out vec3 vFx; out float vCloth;
void main(){
  vec4 w = uM*vec4(p,1.); vCloth = 0.;
  if(fx.y > 0.){
    float ph = uT*1.25 + w.x*.3 + w.z*.2 - w.y*.38;
    w.z += fx.y*(sin(ph)+.35*sin(ph*2.3+1.)); w.x += fx.y*.3*sin(uT*.8 + w.y*.25);
    vCloth = (cos(ph)*.75 + sin(ph*2.3+1.)*.4 + sin(w.x*3.1 + w.y*.22 + ph*.5)*.55)*min(1.,fx.y*3.);
  }
  vW = w.xyz; vN = mat3(uM)*n; vC = c; vFx = fx; gl_Position = uVP*w;
}`;
const SOLID_FS = `${HEAD}
in vec3 vW, vN, vC; in vec3 vFx; in float vCloth; out vec4 o;
uniform highp sampler2DShadow uSun; uniform mat4 uSunVP; uniform float uSunTexel;
/** 1＝照得到光，0＝在影子裡。離鏡頭近的地方多取幾點，邊緣才不會鋸齒。 */
float sun(vec3 n, float d){
  vec3 s = (uSunVP*vec4(vW + n*.22,1.)).xyz*.5+.5;
  if(any(lessThan(s,vec3(0.))) || any(greaterThan(s,vec3(1.)))) return 1.;
  s.z -= .0006; float a = 0.;
  for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++) a += texture(uSun, vec3(s.xy+vec2(i,j)*uSunTexel*1.3, s.z));
  return a/9.;
}
void main(){
  vec3 toCam = uCam - vW; float d = length(toCam);
  vec3 n = normalize(vN); if(dot(n,toCam) < 0.) n = -n;
  // 三階色塊明暗，不做平滑光影
  float l = dot(n, SUN);
  float band = l > .62 ? 1.22 : l > .18 ? .92 : l > -.25 ? .68 : .48;
  vec3 col = vC*band*(.62 + .38*smoothstep(0.,16.,vW.y + 5.*step(.7,n.y)));
  // 建築物彼此的落影；背光面原本就暗，不再加深
  bool indoor = vW.z > 92.6 && vW.z < 122. && length(vW.xy) < 15.9; // 機庫內部只有室內燈，不吃外面的光影
  if(vFx.y <= 0. && !indoor) col *= 1. - .56*(1.-sun(n,d))*smoothstep(-.05,.2,l);
  // 牆腳的接觸陰影
  col *= 1. - .3*(1.-step(.7,abs(n.y)))*(1.-smoothstep(0.,2.6,vW.y));
  // 裝甲板接縫與每塊板的細微色差
  if(vFx.z > 0.){
    vec2 uv = abs(n.y) > .75 ? vW.xz : vec2(abs(n.x) > abs(n.z) ? vW.z : vW.x, vW.y);
    vec2 g = uv/(vec2(7.,11.)*vFx.z), e = fwidth(g);
    g.x += .16*sin(floor(g.x)*2.4); g.y += hash(vec2(floor(g.x),7.))*3.;
    vec2 f = abs(fract(g)-.5);
    float seam = max(smoothstep(.5-e.x*1.4-.012,.5-e.x*.4,f.x), smoothstep(.5-e.y*1.4-.012,.5-e.y*.4,f.y));
    float detail = 1. - smoothstep(.12,.45,max(e.x,e.y));
    col *= 1. + detail*((hash(floor(g))-.5)*.13 - seam*.26);
  }
  // 閘門的青藍環境光、地面反上來的暖光
  vec3 L = vec3(0.,14.,92.) - vW; float dl = length(L);
  col += (vC*.6+.06)*vec3(.12,.62,.78)*max(dot(n,L/dl),0.)*1.5/(1.+dl*dl/1100.);
  col += vC*vec3(.5,.34,.12)*max(-n.y*.5+.35,0.)*.7*(1.-smoothstep(0.,7.,vW.y));
  col = mix(col, vC*1.12, vFx.x);
  if(vFx.y > 0.){ // 旗面：褶皺分三階明暗，近看有細織紋
    float s = vCloth*1.3; col *= 1. + .24*(smoothstep(.25,.4,s) - smoothstep(-.25,-.4,s)) - .14*smoothstep(-.8,-.95,s);
    vec2 t = vec2(vW.x+vW.y, vW.x-vW.y)*7.; float k = 1. - smoothstep(.2,.7,max(fwidth(t.x),fwidth(t.y)));
    col *= 1. + k*.09*(step(.5,fract(t.x)) + step(.5,fract(t.y)) - 1.);
  }
  float fog = 1. - exp(-pow(d/265.,1.45));
  fog = max(fog, .34*(1.-smoothstep(0.,20.,vW.y))*smoothstep(45.,150.,d));
  col = mix(col, HAZE, fog*(1.-.5*vFx.x));
  o = vec4(col*vignette() + (hash(gl_FragCoord.xy)-.5)/200., 1.);
}`;

// 投影：同一份模型壓平到地面，只塗黑
const SHADOW_FS = `${HEAD}
in vec3 vW; out vec4 o; uniform float uAlpha;
void main(){ o = vec4(0.,0.,0.,uAlpha*exp(-distance(uCam,vW)/260.)); }`;

const DEPTH_FS = `${HEAD}
void main(){}`;

const NOISE = `
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }`;

// 人影：剪影貼圖，消散時被雜訊蝕穿並往上飄成黑煙。座標單位是公尺，原點在腳底。
const FIGURE_VS = `${VERT_HEAD}
layout(location=0) in vec2 p; uniform mat4 uVP; uniform vec3 uR, uPos; out vec2 q;
void main(){ q = vec2(p.x*8., p.y*8.+6.); gl_Position = uVP*vec4(uPos + uR*q.x + vec3(0.,q.y,0.), 1.); }`;
const FIGURE_FS = `${HEAD}${NOISE}
in vec2 q; out vec4 o; uniform sampler2D uTex; uniform float uShow, uSpan;
float shape(vec2 p, float lod){ return step(0.,p.y)*textureLod(uTex, vec2(p.x/uSpan+.5, p.y/uSpan), lod).a; }
void main(){
  float gone = 1.-uShow, n = clamp((fbm(q*1.5+vec2(uT*.25,-uT*.6))-.22)/.5,0.,1.);
  vec2 p = q;
  p.x -= smoothstep(2.2,.2,q.y)*(.06+.10*smoothstep(0.,.8,q.x))*sin(uT*2.1-q.y*2.6); // 披風擺動
  vec2 drift = vec2(1.1,1.7)*gone*gone*(.4+n);
  float keep = smoothstep(gone*1.3-.25, gone*1.3, n);
  float lod = log2(max(1.,fwidth(q.x)/uSpan*256.));
  float a = shape(p-drift*.5, lod), body = a*keep;
  // 黑煙：比人影大，邊散邊往上、往旁邊擴開
  vec2 sp = (p-drift*vec2(1.3,1.9)+vec2(n-.5,0.)*1.4)/(1.+1.5*gone);
  float smoke = shape(sp, max(lod,4.6))*smoothstep(.2,.75,n)*sin(3.14159*pow(gone,.7))*1.9;
  float aura = shape(p-vec2(0.,.25*n), max(lod,4.5))*.45*uShow*n;
  float rim = a*(1.-shape(p+vec2(.06,-.06), lod));
  vec3 col = vec3(.008,.012,.016) + vec3(.10,.17,.19)*rim*uShow;
  float t = clamp(max(body, max(smoke,aura)),0.,1.);
  o = vec4(col*t, t);
}`;

const SKY_VS = `${VERT_HEAD}
layout(location=0) in vec2 p; out vec2 q; void main(){ q = p; gl_Position = vec4(p,1.,1.); }`;
const SKY_FS = `${HEAD}${NOISE}
in vec2 q; out vec4 o; uniform vec3 uR,uU,uF; uniform vec2 uTan;
// 山稜：沿方位角的折線雜訊，頭尾相接
float r1(float a,float n,float seed){ float x=a*n,i=floor(x); return mix(hash(vec2(mod(i,n),seed)),hash(vec2(mod(i+1.,n),seed)),x-i); }
void main(){
  vec3 d = normalize(uF + uR*q.x*uTan.x + uU*q.y*uTan.y);
  float h = d.y;
  vec3 col = mix(vec3(.25,.36,.39), vec3(.078,.11,.142), smoothstep(-.02,.5,h));
  // 層狀烏雲：三階色塊
  vec2 p = d.xz/(max(h,0.)+.16)*vec2(1.1,1.1) + vec2(uT*.006,uT*.003);
  float w = fbm(p*.9), c = fbm(p*vec2(1.3,1.9)+w*1.5+3.);
  float e = .012 + .03*smoothstep(.3,.0,h);
  vec3 dark = mix(vec3(.115,.165,.19), vec3(.05,.075,.1), smoothstep(0.,.45,h));
  col = mix(col, mix(col,dark,.55), smoothstep(.40-e,.40+e,c));
  col = mix(col, dark, smoothstep(.50-e,.50+e,c));
  col = mix(col, dark*1.22, smoothstep(.61-e,.61+e,c));
  // 雲隙在地平線透出的青灰光
  float gap = smoothstep(.42,.30,c)*exp(-abs(h-.13)*9.);
  col += vec3(.19,.25,.22)*gap;
  col = mix(col, HAZE*1.12, exp(-max(h,0.)*13.)*.75);
  // 兩層山脈剪影
  float a = atan(d.x,d.z)/6.2831853+.5;
  float far = .035+.10*r1(a,17.,1.)+.035*r1(a,53.,2.)+.012*r1(a,151.,3.);
  float near = .015+.075*r1(a,23.,4.)+.028*r1(a,71.,5.)+.01*r1(a,190.,6.);
  float px = fwidth(h);
  col = mix(col, mix(HAZE*1.0, vec3(.115,.185,.225), smoothstep(-.02,.10,h)), smoothstep(px,-px,h-far));
  col = mix(col, mix(HAZE*.95, vec3(.07,.13,.155), smoothstep(-.02,.075,h)), smoothstep(px,-px,h-near));
  o = vec4(col*vignette() + (hash(gl_FragCoord.xy)-.5)/140., 1.);
}`;

const GLOW_VS = `${VERT_HEAD}
layout(location=0) in vec2 p; layout(location=1) in vec3 i; layout(location=2) in vec2 s; layout(location=3) in vec4 c; layout(location=4) in vec2 k;
uniform mat4 uVP; uniform vec3 uR,uU; out vec2 q; out vec4 vC;
void main(){
  vec3 w = i + (k.x > .5 ? vec3(p.x*s.x,0.,p.y*s.y) : uR*p.x*s.x + uU*p.y*s.y);
  // 朝鏡頭拉近一點，光暈才不會被發光體自己切掉一半
  if(k.x < .5){ vec3 v = uCam-i; w += normalize(v)*min(s.y*.5, length(v)*.3); }
  float pulse = k.y > 99. ? .05+.95*pow(.5+.5*sin(uT*2.1-(k.y-100.)),1.8) : k.y < -.5 && k.y > -1.5 ? 1. : .62+.38*sin(uT*1.6+k.y*2.);
  q = p; vC = vec4(c.rgb, c.a*pulse*exp(-distance(uCam,i)/420.)); gl_Position = uVP*vec4(w,1.);
}`;
const GLOW_FS = `${HEAD}
in vec2 q; in vec4 vC; out vec4 o; uniform float uShadow;
void main(){
  float a = max(0.,1.-length(q)); a *= a;
  if(uShadow > .5) o = vec4(0.,0.,0.,min(1.,a*2.2)*vC.a);
  else o = vec4(vC.rgb*a*vC.a*vignette(), 0.);
}`;

const BEAM_VS = `${VERT_HEAD}
layout(location=0) in vec2 p; layout(location=1) in vec3 a; layout(location=2) in vec3 b; layout(location=3) in vec2 s; layout(location=4) in vec4 c;
uniform mat4 uVP; out vec2 q; out vec4 vC;
void main(){
  float t = p.y*.5+.5; vec3 m = mix(a,b,t);
  vec3 side = normalize(cross(b-a, uCam-m)+vec3(1e-5));
  q = vec2(p.x,t); vC = c; gl_Position = uVP*vec4(m + side*p.x*mix(s.x,s.y,t),1.);
}`;
const BEAM_FS = `${HEAD}
in vec2 q; in vec4 vC; out vec4 o;
void main(){ float a = pow(1.-abs(q.x),1.3)*pow(1.-q.y,1.5); o = vec4(vC.rgb*a*vC.a*vignette(),0.); }`;

export function mountFortressScene(options = {}) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: options.zIndex ?? '-2', pointerEvents: 'none', display: 'block' });
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, stencil: true, powerPreference: 'low-power' });
  if (!gl) throw new Error('WebGL2 unavailable');

  const program = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    const at = {};
    return { p, at: name => (name in at ? at[name] : (at[name] = gl.getUniformLocation(p, name))) };
  };
  const solid = program(SOLID_VS, SOLID_FS), sky = program(SKY_VS, SKY_FS), glow = program(GLOW_VS, GLOW_FS), beam = program(BEAM_VS, BEAM_FS);
  const shade = program(SOLID_VS, SHADOW_FS), figure = program(FIGURE_VS, FIGURE_FS);

  // ---------- 建立場景 ----------
  const rand = rng(20261223);
  const body = jetBody(), nacelle = jetNacelle();
  const world = { solid: new Mesh() };
  buildFar(world.solid, rand);
  buildLandmark(world, { body, nacelle });
  buildMid(world.solid, { parked: parkedJet(body, nacelle) }, rand);
  buildForeground(world.solid);
  // 低空薄霧
  for (let i = 0; i < 26; i += 1) {
    const a = rand() * TAU, r = 70 + rand() * 50;
    world.solid.glow(Math.sin(a) * r, 5 + rand() * 6, Math.cos(a) * r, 20 + rand() * 14, hex('#6F98A0'), 0.055, { aspect: 2.6, phase: rand() * TAU });
  }

  const upload = m => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(m.v), gl.STATIC_DRAW);
    for (let i = 0; i < 4; i += 1) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, STRIDE * 4, i * 12); }
    return { vao, count: m.v.length / STRIDE };
  };
  const meshes = { ground: upload(buildGround()), world: upload(world.solid), body: upload(body), nacelle: upload(nacelle) };

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  /** 每個實體一份參數、共用同一個方形的批次。sizes 是各屬性的分量數。 */
  const batch = sizes => {
    const vao = gl.createVertexArray(), buffer = gl.createBuffer(), stride = sizes.reduce((a, b) => a + b, 0);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    let offset = 0;
    sizes.forEach((n, i) => {
      gl.enableVertexAttribArray(i + 1); gl.vertexAttribPointer(i + 1, n, gl.FLOAT, false, stride * 4, offset * 4); gl.vertexAttribDivisor(i + 1, 1);
      offset += n;
    });
    let count = 0;
    return {
      set(data, usage) { gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), usage); count = data.length / stride; },
      draw() { if (count) { gl.bindVertexArray(vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count); } },
    };
  };
  const packGlow = g => [g.x, g.y, g.z, g.w, g.h, ...g.color, g.power, g.ground ? 1 : 0, g.phase];
  const packBeam = b => [...b.a, ...b.b, b.wa, b.wb, ...b.color, b.power];
  const GLOW = [3, 2, 4, 2], BEAM = [3, 3, 2, 4];
  const batches = { glows: batch(GLOW), shadows: batch(GLOW), liveGlows: batch(GLOW), liveShadows: batch(GLOW), beams: batch(BEAM) };
  batches.glows.set(world.solid.glows.flatMap(packGlow), gl.STATIC_DRAW);
  batches.shadows.set(world.solid.shadows.flatMap(packGlow), gl.STATIC_DRAW);
  world.solid = null; // 已上傳到顯示卡，釋放記憶體
  // ---------- 陰影貼圖：場景與光都不動，載入時算一次 ----------
  const SUN_SIZE = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), window.innerWidth < 768 ? 2048 : 4096);
  const sunVP = (() => {
    const len = Math.hypot(0.42, 0.78, 0.46), f = [0.42 / len, -0.78 / len, 0.46 / len]; // 光前進的方向
    const rl = Math.hypot(f[2], f[0]), rt = [f[2] / rl, 0, -f[0] / rl];
    const up = [f[1] * rt[2] - f[2] * rt[1], f[2] * rt[0] - f[0] * rt[2], f[0] * rt[1] - f[1] * rt[0]];
    const box = [rt, up, f].map(axis => {
      let lo = Infinity, hi = -Infinity;
      for (const x of [-124, 124]) for (const y of [0, 72]) for (const z of [-110, 160]) { const v = axis[0] * x + axis[1] * y + axis[2] * z; lo = Math.min(lo, v); hi = Math.max(hi, v); }
      return [lo, hi];
    });
    const o = new Float32Array(16);
    [rt, up, f].forEach((axis, row) => {
      const [lo, hi] = box[row];
      for (let i = 0; i < 3; i += 1) o[i * 4 + row] = (2 * axis[i]) / (hi - lo);
      o[12 + row] = -(hi + lo) / (hi - lo);
    });
    o[15] = 1;
    return o;
  })();
  {
    const tex = gl.createTexture(), fbo = gl.createFramebuffer(), prog = program(SOLID_VS, DEPTH_FS);
    gl.activeTexture(gl.TEXTURE1); // 固定佔用 1 號，0 號留給人影
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SUN_SIZE, SUN_SIZE);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.viewport(0, 0, SUN_SIZE, SUN_SIZE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2);
    gl.useProgram(prog.p);
    gl.uniformMatrix4fv(prog.at('uVP'), false, sunVP); gl.uniformMatrix4fv(prog.at('uM'), false, IDENTITY);
    gl.bindVertexArray(meshes.world.vao); gl.drawArrays(gl.TRIANGLES, 0, meshes.world.count);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.useProgram(solid.p);
    gl.uniform1i(solid.at('uSun'), 1); gl.uniform1f(solid.at('uSunTexel'), 1 / SUN_SIZE); gl.uniformMatrix4fv(solid.at('uSunVP'), false, sunVP);
    gl.activeTexture(gl.TEXTURE0);
  }

  const figureTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, figureTex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, figureTexture());
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const skyVao = gl.createVertexArray();
  gl.bindVertexArray(skyVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // ---------- 鏡頭 ----------
  let W = 1, H = 1;
  const resize = () => {
    const scale = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    W = canvas.width = Math.max(1, Math.round(window.innerWidth * scale));
    H = canvas.height = Math.max(1, Math.round(window.innerHeight * scale));
    gl.viewport(0, 0, W, H);
  };
  const camera = time => {
    const theta = CAM.startYaw + (time / CAM.period) * TAU;
    const yaw = theta - CAM.dwell * Math.sin(theta);
    const pitch = CAM.pitch + CAM.pitchSwing * Math.sin(time * 0.07);
    const f = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    const r = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
    // 面向堡壘時退到高台後方（場景 A 的視角），其他方向收回停機坪中央，從兩座塔樓之間穿過。
    const back = 18 + 36 * ((1 + Math.cos(yaw)) / 2) ** 2;
    const pos = [-Math.sin(yaw) * 9, CAM.height + 1.2 * Math.sin(time * 0.05), -Math.cos(yaw) * back];
    const aspect = W / H;
    // 直式螢幕（手機）放大垂直視角，避免畫面太窄。
    const ty = Math.tan(CAM.fov / 2) * (aspect >= 1 ? 1 : 1.25), tx = ty * aspect;
    const N = 0.5, F = 1400, dot = v => v[0] * pos[0] + v[1] * pos[1] + v[2] * pos[2];
    const A = (F + N) / (F - N), B = (-2 * F * N) / (F - N);
    const vp = new Float32Array(16);
    for (let i = 0; i < 3; i += 1) { vp[i * 4] = r[i] / tx; vp[i * 4 + 1] = u[i] / ty; vp[i * 4 + 2] = f[i] * A; vp[i * 4 + 3] = f[i]; }
    vp[12] = -dot(r) / tx; vp[13] = -dot(u) / ty; vp[14] = -dot(f) * A + B; vp[15] = -dot(f);
    return { pos, r, u, f, tx, ty, vp, yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)) };
  };

  // ---------- 一幀 ----------
  const draw = time => {
    const cam = camera(time);
    const use = prog => {
      gl.useProgram(prog.p);
      gl.uniform3fv(prog.at('uCam'), cam.pos); gl.uniform2f(prog.at('uRes'), W, H); gl.uniform1f(prog.at('uT'), time);
      gl.uniformMatrix4fv(prog.at('uVP'), false, cam.vp);
      gl.uniform3fv(prog.at('uR'), cam.r); gl.uniform3fv(prog.at('uU'), cam.u); gl.uniform3fv(prog.at('uF'), cam.f);
    };
    const mesh = (m, matrix) => { gl.uniformMatrix4fv(solid.at('uM'), false, matrix); gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.count); };

    // 會動的東西：探照燈與軍機
    const beams = [], glows = [], shadows = [], jets = [];
    for (const s of [-1, 1]) {
      const sway = Math.sin(time * 0.16 + s) * 7;
      beams.push(packBeam({ a: [s * 25, 1, 91], b: [s * (42 + sway), 78, 86], wa: 0.9, wb: 8, color: C.warm, power: 0.62 }));
      beams.push(packBeam({ a: [s * 100, 14, 96], b: [s * (92 - sway * 4), 130, 80 + sway * 3], wa: 1, wb: 11, color: hex('#8FD8E8'), power: 0.2 }));
      beams.push(packBeam({ a: [s * 19, 34, -98], b: [s * (34 - sway * 2), 120, -90], wa: 0.8, wb: 9, color: C.warm, power: 0.28 }));
      glows.push(packGlow({ x: s * 25, y: 1.5, z: 90, w: 5, h: 5, color: C.warm, power: 0.9, phase: -1 }));
    }
    const presence = figurePresence(cam.yaw);
    if (presence > 0) { // 背後的冷光，讓全黑的人影從夜空裡浮出來
      const [x, y, z] = FIGURE.pos;
      glows.push(packGlow({ x, y: y + FIGURE.height * 0.6, z: z + 1, w: FIGURE.height * 3, h: FIGURE.height * 2.6, color: hex('#8FC4CC'), power: 1.1 * presence, phase: -1 }));
    }
    for (const id of Object.keys(FLYERS)) {
      const p = flightPose(id, time);
      if (!p) continue;
      const M = mul(move(p.x, p.y, p.z), mul(rotY(p.yaw), mul(rotX(-p.pitch), rotZ(p.roll))));
      const cast = 1 - smooth(6, 60, p.y);
      jets.push([meshes.body, M, cast]);
      const flick = 0.9 + 0.1 * Math.sin(time * 31 + p.z);
      for (const s of [-1, 1]) {
        const E = mul(M, mul(move(s * NACELLE.x, NACELLE.y, NACELLE.z), rotX(p.tilt * Math.PI / 2)));
        jets.push([meshes.nacelle, E, cast]);
        const a = apply(E, 0, -2, 0), b = apply(E, 0, -2 - 7 * p.power * flick, 0);
        const k = p.power * flick;
        if (p.moving) {
          beams.push(packBeam({ a, b, wa: 0.75, wb: 0.35, color: C.warm, power: 1.3 * k }));
          beams.push(packBeam({ a, b: a.map((v, i) => lerp(v, b[i], 0.55)), wa: 0.4, wb: 0.1, color: C.white, power: 1.2 * k }));
        }
        glows.push(packGlow({ x: a[0], y: a[1], z: a[2], w: 1.6 + 2.4 * k, h: 1.6 + 2.4 * k, color: C.warm, power: 0.45 + 0.6 * k, phase: -1 }));
        // 噴口照亮地面
        const near = k * (1 - smooth(0, 24, p.y)) * (1 - p.tilt);
        glows.push(packGlow({ x: a[0], y: 0.05, z: a[2], w: 3 + 6 * near + p.y * 0.2, h: 3 + 6 * near + p.y * 0.2, color: C.warm, power: 0.2 + 0.6 * near, ground: true, phase: -1 }));
        // 翼尖航行燈
        const lamp = apply(M, s * 5.1, NACELLE.y + 1, NACELLE.z);
        const blink = p.moving && (time * 1.1 + (s > 0 ? 0.5 : 0)) % 1 < 0.16 ? 1.5 : 0.25;
        glows.push(packGlow({ x: lamp[0], y: lamp[1], z: lamp[2], w: 1.8, h: 1.8, color: s > 0 ? C.green : C.redHi, power: blink, phase: -1 }));
      }
      if (p.moving) {
        // 貼地吹起的塵霧
        const dust = p.power * (1 - smooth(1, 15, p.y)) * (1 - p.tilt);
        if (dust > 0.02) for (let i = 0; i < 12; i += 1) {
          const u = (time * 0.75 + i * 0.083) % 1, a = i * 2.4 + Math.floor(time * 0.75 + i * 0.083);
          const r = 4 + u * 11;
          glows.push(packGlow({ x: p.x + Math.sin(a) * r, y: 0.8 + u * 1.6, z: p.z + Math.cos(a) * r, w: 3 + u * 5, h: 1.6 + u * 2, color: hex('#8A9C98'), power: 0.32 * dust * (1 - u), phase: -1 }));
        }
      }
      const fade = 1 - smooth(4, 45, p.y);
      if (fade > 0) shadows.push(packGlow({ x: p.x, y: 0.03, z: p.z, w: 5.4 + p.y * 0.15, h: 6.8 + p.y * 0.15, color: [1, 1, 1], power: 0.6 * fade, ground: true, phase: -1 }));
    }
    batches.beams.set(beams.flat(), gl.DYNAMIC_DRAW);
    batches.liveGlows.set(glows.flat(), gl.DYNAMIC_DRAW);
    batches.liveShadows.set(shadows.flat(), gl.DYNAMIC_DRAW);

    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    // sky
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    use(sky);
    gl.uniform2f(sky.at('uTan'), cam.tx, cam.ty);
    gl.bindVertexArray(skyVao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // 地面標線彼此共平面：照順序疊上去，不比深度
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.ALWAYS);
    use(solid);
    mesh(meshes.ground, IDENTITY);
    gl.depthFunc(gl.LEQUAL);
    // 地面陰影
    gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    use(glow);
    gl.uniform1f(glow.at('uShadow'), 1);
    gl.disable(gl.DEPTH_TEST);
    batches.shadows.draw(); batches.liveShadows.draw();
    // 起降中的軍機投影（靜態物件的影子在陰影貼圖裡）：三個略微不同的光源角度疊起來，離地越高邊緣越散；模板緩衝避免同一架重複變暗
    use(shade);
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.EQUAL, 0, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
    for (const k of [0.82, 1, 1.18]) {
      gl.clear(gl.STENCIL_BUFFER_BIT);
      const flat = new Float32Array([1, 0, 0, 0, 0.54 * k, 0, 0.59 * k, 0, 0, 0, 1, 0, 0, 0.04, 0, 1]);
      const cast = (m, matrix, alpha) => {
        gl.uniform1f(shade.at('uAlpha'), alpha); gl.uniformMatrix4fv(shade.at('uM'), false, matrix);
        gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.count);
      };
      for (const [m, matrix, a] of jets) if (a > 0) cast(m, mul(flat, matrix), 0.4 * a);
    }
    gl.disable(gl.STENCIL_TEST);
    gl.enable(gl.DEPTH_TEST);
    // far → landmark → mid → foreground：由深度緩衝決定遮擋
    gl.depthMask(true); gl.disable(gl.BLEND);
    use(solid);
    mesh(meshes.world, IDENTITY);
    for (const [m, matrix] of jets) mesh(m, matrix);
    // glow
    gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    use(beam);
    batches.beams.draw();
    use(glow);
    gl.uniform1f(glow.at('uShadow'), 0);
    batches.glows.draw(); batches.liveGlows.draw();
    if (presence > 0) {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      use(figure);
      gl.uniform3fv(figure.at('uPos'), FIGURE.pos); gl.uniform1f(figure.at('uShow'), presence);
      gl.uniform1f(figure.at('uSpan'), FIGURE.height * FIGURE_SPAN);
      gl.bindTexture(gl.TEXTURE_2D, figureTex);
      gl.bindVertexArray(skyVao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  };

  // ---------- 播放控制 ----------
  const STILL = 16; // 「減少動態效果」時的靜止畫面
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const fixed = () => options.time ?? (reduceMotion?.matches ? STILL : null);
  let raf = 0, last = 0, clock = 0, running = true;
  const loop = now => {
    raf = requestAnimationFrame(loop);
    if (now - last < 1000 / FPS - 2) return;
    clock += Math.min(0.1, (now - last) / 1000); // 分頁切走再回來時從原處繼續，不跳格
    last = now;
    draw(clock);
  };
  const play = () => {
    cancelAnimationFrame(raf);
    if (!running) return;
    if (fixed() !== null) { draw(fixed()); return; }
    if (!document.hidden) raf = requestAnimationFrame(loop);
  };
  const onResize = () => { resize(); draw(fixed() ?? clock); };
  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', play);
    reduceMotion?.removeEventListener?.('change', play);
    canvas.remove();
    gl.getExtension('WEBGL_lose_context')?.loseContext(); // 切換主題時立刻釋放顯示卡資源
  };
  canvas.addEventListener('webglcontextlost', stop); // 顯示卡重置：退回靜態背景圖
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', play);
  reduceMotion?.addEventListener?.('change', play);
  resize();
  draw(fixed() ?? 0);
  (options.parent ?? document.body).prepend(canvas);
  play();
  return stop;
}
