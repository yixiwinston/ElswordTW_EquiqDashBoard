// 預設動態背景：圓形多層木造塔的內部，以 Canvas 即時做 3D 投影。
// 鏡頭在塔底仰角往上看，繞塔心緩慢旋轉；樓層、燈籠、浮塵都有真實的遠近與視差。
// 全部是程式畫的幾何形狀，不使用任何外部素材。
//
// 用法：config.js 設 art.scene = 'tower'，由 common.js 的 applyArt() 載入並呼叫 mountTowerScene()。
// 回傳的函式可停止動畫並移除畫布。

const TAU = Math.PI * 2;

// ---------- 場景參數 ----------
const R = 10;            // 塔的內半徑
const TIER = 3;          // 每層高度
const TIERS = 11;        // 層數
const TOP = TIER * TIERS;
const SEG = 28;          // 一圈分幾格
const BALCONY = 0.75;    // 樓板往內突出的深度
const CAM = {
  orbit: 2.6,            // 鏡頭離塔心的距離
  height: 1.4,
  pitch: 0.42,           // 仰角（弧度，約 24°）
  pitchSwing: 0.06,
  period: 150,           // 繞一圈幾秒
  fov: 74 * Math.PI / 180,
};
const FPS = 30;
const MAX_PIXEL_RATIO = 1.25;

// 固定種子的亂數，每次畫面一致。
function rng(seed) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
}

// ---------- 靜態幾何：開場時算一次 ----------
function buildWorld() {
  const rand = rng(20261208);
  const between = (a, b) => a + rand() * (b - a);
  const cells = [];
  for (let t = 0; t < TIERS; t += 1) {
    for (let s = 0; s < SEG; s += 1) {
      const window = rand() < 0.62 ? { lit: rand() < 0.78, flicker: rand() < 0.3 ? between(0, TAU) : null, offset: between(-0.12, 0.12) } : null;
      cells.push({ tier: t, seg: s, window, gem: s % 2 === 0, plaster: between(0.85, 1.1) });
    }
  }
  const lanterns = [];
  const place = (count, rMin, rMax, yMin, yMax, sMin, sMax) => {
    for (let i = 0; i < count; i += 1) {
      lanterns.push({
        r: between(rMin, rMax), a: between(0, TAU), y: between(yMin, yMax),
        size: between(sMin, sMax), spin: between(-0.15, 0.15), phase: between(0, TAU),
        swing: between(0.05, 0.12), flicker: between(0, TAU), cord: between(2.5, 6),
      });
    }
  };
  place(5, 3.5, 7, 7, 13, 0.75, 1);       // 比較低、比較大
  place(10, 3, 8, 10, 22, 0.7, 1);
  place(14, 2, 8.6, 18, TOP - 3, 0.55, 0.85);
  const motes = Array.from({ length: 90 }, () => ({
    r: Math.sqrt(rand()) * (R - 1), a: between(0, TAU), y: between(0, 16),
    speed: between(0.12, 0.35), size: between(0.025, 0.06), phase: between(0, TAU),
  }));
  return { cells, lanterns, motes };
}

// ---------- 小工具 ----------
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const rgb = (c, k = 1, alpha = 1) => `rgba(${Math.round(Math.min(255, c[0] * k))},${Math.round(Math.min(255, c[1] * k))},${Math.round(Math.min(255, c[2] * k))},${alpha})`;
const cyl = (r, a, y) => [r * Math.sin(a), y, r * Math.cos(a)];
const lerp3 = (p, q, k) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k];

const COLOR = {
  wallA: [44, 30, 20], wallB: [52, 36, 24], plaster: [86, 76, 52], pillar: [24, 15, 9],
  paper: [255, 196, 110], paperDark: [56, 44, 30], lattice: [44, 24, 12],
  beamUnder: [30, 19, 12], beamFront: [104, 66, 38], gold: [214, 172, 112], rail: [70, 44, 26],
  rope: [176, 44, 34], gem: [90, 232, 238], slate: [64, 56, 82], lantern: [255, 226, 160],
  floor: [26, 16, 12], ceiling: [20, 13, 10], sky: [255, 214, 150],
};

export function mountTowerScene(options = {}) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: options.zIndex ?? '-2', pointerEvents: 'none', display: 'block' });
  (options.parent ?? document.body).prepend(canvas);
  const ctx = canvas.getContext('2d');
  const world = buildWorld();
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');

  let W = 0, H = 0, focal = 0, scale = 1;
  const resize = () => {
    scale = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    W = Math.max(1, Math.round(window.innerWidth * scale));
    H = Math.max(1, Math.round(window.innerHeight * scale));
    canvas.width = W; canvas.height = H;
    // 直式螢幕（手機）用水平視角換算，避免畫面太窄。
    const vertical = W >= H ? CAM.fov : 2 * Math.atan(Math.tan(CAM.fov / 2) * 1.25);
    focal = H / (2 * Math.tan(vertical / 2));
  };
  resize();

  // ---------- 鏡頭 ----------
  let cam, right, up, fwd;
  const setCamera = time => {
    const yaw = (time / CAM.period) * TAU;
    const pitch = CAM.pitch + CAM.pitchSwing * Math.sin(time * 0.05);
    fwd = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    right = [Math.cos(yaw), 0, -Math.sin(yaw)];
    up = [fwd[1] * right[2] - fwd[2] * right[1], fwd[2] * right[0] - fwd[0] * right[2], fwd[0] * right[1] - fwd[1] * right[0]];
    // 站在塔心後方，視線穿過塔心看向對面，所以旋轉時近處的物件有視差。
    cam = [-Math.sin(yaw) * CAM.orbit, CAM.height, -Math.cos(yaw) * CAM.orbit];
  };
  const NEAR = 0.15;
  const toCam = p => {
    const v = [p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]];
    return [v[0] * right[0] + v[1] * right[1] + v[2] * right[2], v[0] * up[0] + v[1] * up[1] + v[2] * up[2], v[0] * fwd[0] + v[1] * fwd[1] + v[2] * fwd[2]];
  };
  const proj = c => [W / 2 + (c[0] / c[2]) * focal, H / 2 - (c[1] / c[2]) * focal];
  // 把多邊形切掉鏡頭後方的部分（近平面裁切），回傳螢幕座標；整個在畫面外則回傳 null。
  const clipPoly = pts => {
    let cs = pts.map(toCam);
    if (cs.every(c => c[2] < NEAR)) return null;
    if (cs.some(c => c[2] < NEAR)) {
      const out = [];
      for (let i = 0; i < cs.length; i += 1) {
        const a = cs[i], b = cs[(i + 1) % cs.length];
        if (a[2] >= NEAR) out.push(a);
        if ((a[2] >= NEAR) !== (b[2] >= NEAR)) out.push(lerp3(a, b, (NEAR - a[2]) / (b[2] - a[2])));
      }
      cs = out;
    }
    const sp = cs.map(proj);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of sp) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    if (maxX < 0 || minX > W || maxY < 0 || minY > H) return null;
    return sp;
  };
  const fillPoly = (pts, color) => {
    const sp = clipPoly(pts);
    if (!sp) return false;
    ctx.beginPath();
    ctx.moveTo(sp[0][0], sp[0][1]);
    for (let i = 1; i < sp.length; i += 1) ctx.lineTo(sp[i][0], sp[i][1]);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    return true;
  };
  const strokeLine = (pts, color, width) => {
    const cs = pts.map(toCam);
    if (cs.some(c => c[2] < NEAR)) return;
    const sp = cs.map(proj);
    const depth = cs.reduce((s, c) => s + c[2], 0) / cs.length;
    ctx.beginPath();
    ctx.moveTo(sp[0][0], sp[0][1]);
    for (let i = 1; i < sp.length; i += 1) ctx.lineTo(sp[i][0], sp[i][1]);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.6, (width * focal) / depth);
    ctx.stroke();
  };
  const dist = p => Math.hypot(p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]);
  // 越遠越暗：做出塔內的空氣感。
  const fog = d => Math.max(0.18, Math.min(1.05, 1.25 - d / 34));
  // 面朝鏡頭的程度：斜著看的面比較暗，用來加強立體感。
  const facing = (center, normal) => {
    const v = [cam[0] - center[0], cam[1] - center[1], cam[2] - center[2]];
    const len = Math.hypot(...v);
    return (v[0] * normal[0] + v[1] * normal[1] + v[2] * normal[2]) / len;
  };

  // ---------- 畫各部件 ----------
  const da = TAU / SEG;
  const wallCell = (cell, time) => {
    const a0 = cell.seg * da, a1 = a0 + da, am = a0 + da / 2;
    const y0 = cell.tier * TIER, y1 = y0 + TIER;
    const center = cyl(R, am, (y0 + y1) / 2);
    const k = fog(dist(center)) * (0.55 + 0.45 * Math.max(0, facing(center, [-Math.sin(am), 0, -Math.cos(am)])));
    const base = cell.tier % 2 ? COLOR.wallA : COLOR.wallB;
    if (!fillPoly([cyl(R, a0, y0), cyl(R, a1, y0), cyl(R, a1, y1), cyl(R, a0, y1)], rgb(base, k))) return;
    // 灰泥牆面
    const pa0 = a0 + da * 0.1, pa1 = a1 - da * 0.1, py0 = y0 + 0.35, py1 = y1 - 0.25;
    fillPoly([cyl(R - 0.01, pa0, py0), cyl(R - 0.01, pa1, py0), cyl(R - 0.01, pa1, py1), cyl(R - 0.01, pa0, py1)], rgb(COLOR.plaster, k * 0.7 * cell.plaster));
    // 窗戶：紙窗＋木格
    if (cell.window) {
      const w = cell.window;
      const wa0 = am - da * 0.2 + w.offset * da, wa1 = am + da * 0.2 + w.offset * da, wy0 = y0 + 0.85, wy1 = y1 - 0.6;
      let glow = 1;
      if (w.flicker !== null) glow = 0.75 + 0.25 * Math.sin(time * 1.7 + w.flicker) * Math.sin(time * 0.9 + w.flicker * 2);
      const color = w.lit ? rgb(COLOR.paper, Math.max(k, 0.5) * glow) : rgb(COLOR.paperDark, k);
      const rr = R - 0.02;
      if (fillPoly([cyl(rr, wa0, wy0), cyl(rr, wa1, wy0), cyl(rr, wa1, wy1), cyl(rr, wa0, wy1)], color)) {
        const lc = rgb(COLOR.lattice, 1);
        for (let i = 0; i <= 3; i += 1) { const a = wa0 + ((wa1 - wa0) * i) / 3; strokeLine([cyl(rr - 0.01, a, wy0), cyl(rr - 0.01, a, wy1)], lc, i % 3 ? 0.035 : 0.07); }
        for (let i = 0; i <= 4; i += 1) { const y = wy0 + ((wy1 - wy0) * i) / 4; strokeLine([cyl(rr - 0.01, wa0, y), cyl(rr - 0.01, wa1, y)], lc, i % 4 ? 0.035 : 0.07); }
      }
    }
    // 柱子：比牆面往內凸一點，有側面
    const pw = da * 0.06;
    fillPoly([cyl(R, a0 - pw, y0), cyl(R - 0.25, a0 - pw * 0.8, y0), cyl(R - 0.25, a0 - pw * 0.8, y1), cyl(R, a0 - pw, y1)], rgb(COLOR.pillar, k * 0.8));
    fillPoly([cyl(R - 0.25, a0 - pw * 0.8, y0), cyl(R - 0.25, a0 + pw * 0.8, y0), cyl(R - 0.25, a0 + pw * 0.8, y1), cyl(R - 0.25, a0 - pw * 0.8, y1)], rgb(COLOR.pillar, k * 1.5));
  };

  // 樓板：底面（從下往上看得到）、前緣立面、欄杆、紅繩與寶石
  const balcony = (cell, time) => {
    const a0 = cell.seg * da, a1 = a0 + da, am = a0 + da / 2;
    const y = (cell.tier + 1) * TIER, r2 = R - BALCONY, thick = 0.4;
    const k = fog(dist(cyl(r2, am, y)));
    fillPoly([cyl(R, a0, y), cyl(R, a1, y), cyl(r2, a1, y), cyl(r2, a0, y)], rgb(COLOR.beamUnder, k));
    // 底面的橫向托樑
    strokeLine([cyl(R, am, y - 0.01), cyl(r2, am, y - 0.01)], rgb(COLOR.pillar, 1), 0.08);
    const front = [cyl(r2, a0, y), cyl(r2, a1, y), cyl(r2, a1, y + thick), cyl(r2, a0, y + thick)];
    const f = 0.5 + 0.5 * Math.max(0, facing(cyl(r2, am, y + thick / 2), [-Math.sin(am), 0, -Math.cos(am)]));
    fillPoly(front, rgb(COLOR.beamFront, k * f));
    strokeLine([cyl(r2, a0, y), cyl(r2, a1, y)], rgb(COLOR.gold, k), 0.045);
    strokeLine([cyl(r2, a0, y + thick), cyl(r2, a1, y + thick)], rgb(COLOR.gold, k * 0.8), 0.03);
    // 欄杆
    const top = y + thick + 0.75;
    strokeLine([cyl(r2 + 0.05, a0, top), cyl(r2 + 0.05, a1, top)], rgb(COLOR.rail, k * 1.2), 0.07);
    for (let i = 0; i < 4; i += 1) { const a = a0 + (da * i) / 4; strokeLine([cyl(r2 + 0.05, a, y + thick), cyl(r2 + 0.05, a, top)], rgb(COLOR.rail, k), 0.04); }
    // 紅繩垂在前緣下方
    const rope = [];
    for (let i = 0; i <= 6; i += 1) { const u = i / 6; rope.push(cyl(r2 - 0.02, a0 + da * u, y - 0.05 - Math.sin(u * Math.PI) * 0.55)); }
    if (cell.seg % 2 === 0) strokeLine(rope, rgb(COLOR.rope, Math.max(0.45, k * 0.85)), 0.05);
    if (cell.gem) {
      const g = cyl(r2 - 0.04, a0, y + thick / 2);
      const c = toCam(g);
      if (c[2] > NEAR) {
        const [sx, sy] = proj(c), s = (0.16 * focal) / c[2];
        const pulse = 0.6 + 0.4 * Math.sin(time * 1.3 + cell.seg);
        glowAt(sx, sy, s * 3.2, `rgba(90,232,238,${0.35 * pulse * k})`);
        ctx.beginPath(); ctx.moveTo(sx, sy - s); ctx.lineTo(sx + s * 0.65, sy); ctx.lineTo(sx, sy + s); ctx.lineTo(sx - s * 0.65, sy); ctx.closePath();
        ctx.fillStyle = rgb(COLOR.gem, 0.7 + 0.3 * pulse); ctx.fill();
      }
    }
  };

  const glowAt = (x, y, radius, color) => {
    if (radius < 1) return;
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    const prev = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    ctx.globalCompositeOperation = prev;
  };

  // 六角燈籠：真正的六角柱，會慢慢自轉，所以看得到不同面的明暗
  const lantern = (L, time) => {
    const sway = L.swing * Math.sin(time * 0.6 + L.phase);
    const swayB = L.swing * 0.6 * Math.cos(time * 0.45 + L.phase);
    const cx = L.r * Math.sin(L.a) + sway * L.cord * 0.15, cz = L.r * Math.cos(L.a) + swayB * L.cord * 0.15;
    const s = L.size, top = L.y;
    const spin = L.phase + time * L.spin;
    const ring = (radius, y) => Array.from({ length: 6 }, (_, i) => { const a = spin + (i * TAU) / 6; return [cx + radius * Math.sin(a), y, cz + radius * Math.cos(a)]; });
    const d = dist([cx, top, cz]);
    const k = fog(d);
    // 吊繩
    strokeLine([[cx - sway * L.cord * 0.15, Math.min(TOP, top + L.cord), cz - swayB * L.cord * 0.15], [cx, top + 0.2 * s, cz]], 'rgba(30,18,10,0.9)', 0.025);
    const levels = {
      finial: ring(0.05 * s, top + 0.22 * s), roofTop: ring(0.17 * s, top), roofMid: ring(0.32 * s, top - 0.16 * s),
      eave: ring(0.6 * s, top - 0.36 * s), bodyTop: ring(0.4 * s, top - 0.42 * s), bodyBot: ring(0.36 * s, top - 1.35 * s),
      capBot: ring(0.2 * s, top - 1.55 * s),
    };
    const flick = 0.85 + 0.15 * Math.sin(time * 3.1 + L.flicker) * Math.sin(time * 1.9 + L.flicker * 3);
    // 光暈先畫在後面
    const center = toCam([cx, top - 0.9 * s, cz]);
    if (center[2] > NEAR) {
      const [sx, sy] = proj(center);
      glowAt(sx, sy, (2.6 * s * focal) / center[2], `rgba(255,170,80,${0.32 * flick * Math.max(0.4, k)})`);
    }
    const band = (A, B, colorFn) => {
      for (let i = 0; i < 6; i += 1) {
        const p = [A[i], A[(i + 1) % 6], B[(i + 1) % 6], B[i]];
        const mid = lerp3(lerp3(p[0], p[1], 0.5), lerp3(p[2], p[3], 0.5), 0.5);
        const normal = [mid[0] - cx, 0, mid[2] - cz];
        const len = Math.hypot(normal[0], normal[2]) || 1;
        const f = facing(mid, [normal[0] / len, 0, normal[2] / len]);
        if (f <= 0.02) continue; // 背面不畫
        colorFn(p, f);
      }
    };
    band(levels.finial, levels.roofTop, (p, f) => fillPoly(p, rgb(COLOR.gold, k * (0.5 + 0.5 * f))));
    band(levels.roofTop, levels.roofMid, (p, f) => fillPoly(p, rgb(COLOR.slate, k * (0.45 + 0.6 * f))));
    band(levels.roofMid, levels.eave, (p, f) => fillPoly(p, rgb(COLOR.slate, k * (0.4 + 0.7 * f))));
    // 屋簷下方（從下往上看得到的底面）
    fillPoly(levels.eave, rgb([40, 34, 52], k));
    band(levels.bodyTop, levels.bodyBot, (p, f) => {
      fillPoly(p, rgb(mix(COLOR.lantern, [240, 150, 70], 1 - f), flick * (0.65 + 0.4 * f)));
      strokeLine([p[0], p[3]], rgb(COLOR.gold, k * 0.9), 0.03 * s);
      // 每一面中央的菱形紋
      const q = (u, v) => lerp3(lerp3(p[0], p[1], u), lerp3(p[3], p[2], u), v);
      strokeLine([q(0.5, 0.2), q(0.78, 0.4), q(0.5, 0.6), q(0.22, 0.4), q(0.5, 0.2)], 'rgba(120,62,24,0.85)', 0.022 * s);
      strokeLine([q(0.5, 0.62), q(0.72, 0.76), q(0.5, 0.9), q(0.28, 0.76), q(0.5, 0.62)], 'rgba(120,62,24,0.7)', 0.018 * s);
    });
    strokeLine([...levels.bodyTop, levels.bodyTop[0]], rgb(COLOR.gold, k), 0.04 * s);
    strokeLine([...levels.bodyBot, levels.bodyBot[0]], rgb(COLOR.gold, k), 0.04 * s);
    band(levels.bodyBot, levels.capBot, (p, f) => fillPoly(p, rgb(COLOR.slate, k * (0.4 + 0.6 * f))));
    fillPoly(levels.capBot, rgb([36, 30, 46], k));
    // 寶石與流蘇
    const gem = toCam([cx, top - 1.72 * s, cz]);
    if (gem[2] > NEAR) {
      const [gx, gy] = proj(gem), g = (0.1 * s * focal) / gem[2];
      glowAt(gx, gy, g * 3, `rgba(90,232,238,${0.45 * k})`);
      ctx.beginPath(); ctx.moveTo(gx, gy - g); ctx.lineTo(gx + g * 0.7, gy); ctx.lineTo(gx, gy + g); ctx.lineTo(gx - g * 0.7, gy); ctx.closePath();
      ctx.fillStyle = rgb(COLOR.gem, 0.6 + 0.4 * k); ctx.fill();
    }
    strokeLine([[cx, top - 1.55 * s, cz], [cx, top - 1.62 * s, cz]], rgb(COLOR.rope, k), 0.02 * s);
    strokeLine([[cx, top - 1.84 * s, cz], [cx + sway * 0.1, top - 2.3 * s, cz + swayB * 0.1]], rgb(COLOR.rope, Math.max(0.5, k)), 0.09 * s);
  };

  // ---------- 一幀 ----------
  const draw = time => {
    setCamera(time);
    ctx.fillStyle = '#0d0806';
    ctx.fillRect(0, 0, W, H);

    // 地板（通常不在畫面內，鏡頭下壓時才看得到）
    const ring = (r, y) => Array.from({ length: SEG }, (_, i) => cyl(r, i * da, y));
    fillPoly(ring(R, 0), rgb(COLOR.floor));

    // 塔頂：深色頂板＋中央天窗的光，形成仰視的消失點
    fillPoly(ring(R, TOP), rgb(COLOR.ceiling));
    const sky = toCam([0, TOP + 0.01, 0]);
    if (sky[2] > NEAR) {
      fillPoly(ring(2.4, TOP - 0.01), rgb(COLOR.sky, 0.75));
      const [sx, sy] = proj(sky);
      glowAt(sx, sy, (9 * focal) / sky[2], 'rgba(255,200,130,0.35)');
    }

    // 牆面（在圓柱內部，彼此不會互相遮擋，任意順序都行）
    for (const cell of world.cells) wallCell(cell, time);

    // 樓板與燈籠：依距離由遠到近畫（畫家演算法）
    const items = [];
    for (const cell of world.cells) {
      if (cell.tier === TIERS - 1) continue;
      const am = (cell.seg + 0.5) * da;
      items.push({ d: dist(cyl(R - BALCONY / 2, am, (cell.tier + 1) * TIER)), draw: () => balcony(cell, time) });
    }
    for (const L of world.lanterns) {
      items.push({ d: dist([L.r * Math.sin(L.a), L.y - 0.7 * L.size, L.r * Math.cos(L.a)]), draw: () => lantern(L, time) });
    }
    items.sort((a, b) => b.d - a.d);
    for (const item of items) item.draw();

    // 天窗灑下的光柱
    if (sky[2] > NEAR) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const pulse = 0.5 + 0.5 * Math.sin(time * 0.25);
      for (let i = 0; i < 3; i += 1) {
        const a = i * 2.1 + time * 0.02;
        const p = [cyl(2.2, a, TOP), cyl(2.2, a + 0.5, TOP), cyl(6.5, a + 0.9, 2), cyl(6.5, a + 0.2, 2)];
        fillPoly(p, `rgba(255,205,140,${0.025 + 0.025 * pulse})`);
      }
      ctx.restore();
    }

    // 浮塵：慢慢往上飄，有遠近大小
    for (const m of world.motes) {
      const y = (m.y + time * m.speed) % 16;
      const a = m.a + 0.15 * Math.sin(time * 0.2 + m.phase);
      const c = toCam(cyl(m.r, a, y));
      if (c[2] < 0.4) continue;
      const [sx, sy] = proj(c);
      const size = (m.size * focal) / c[2];
      const alpha = Math.min(1, y / 2, (16 - y) / 3) * 0.7 * (0.6 + 0.4 * Math.sin(time * 2 + m.phase));
      if (alpha <= 0) continue;
      ctx.fillStyle = `rgba(255,214,154,${alpha})`;
      ctx.beginPath(); ctx.arc(sx, sy, Math.max(0.6, size), 0, TAU); ctx.fill();
    }

    // 暗角
    const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.65)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  };

  // ---------- 播放控制 ----------
  let raf = 0, last = 0, running = true;
  const start = performance.now() - 20000; // 從第 20 秒開始，避免開場畫面太規則
  const loop = now => {
    raf = requestAnimationFrame(loop);
    if (now - last < 1000 / FPS) return;
    last = now;
    draw((now - start) / 1000);
  };
  const play = () => {
    cancelAnimationFrame(raf);
    if (!running) return;
    if (reduceMotion?.matches || document.hidden) { draw(20); return; }
    raf = requestAnimationFrame(loop);
  };
  const onResize = () => { resize(); if (reduceMotion?.matches) draw(20); };
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', play);
  reduceMotion?.addEventListener?.('change', play);
  play();

  return () => {
    running = false;
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', play);
    reduceMotion?.removeEventListener?.('change', play);
    canvas.remove();
  };
}
