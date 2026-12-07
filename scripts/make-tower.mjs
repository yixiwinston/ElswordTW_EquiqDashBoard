// 試作背景 site/art/tower.svg：圓形多層木造高塔的內部（燈籠廳）。
// 全部是程式畫的向量圖與 CSS 動畫，沒有腳本，也不使用任何外部素材（主題參考，不描摹任何圖片）。
//   node scripts/make-tower.mjs
import { writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../site/art/tower.svg');
let seed = 20261208;
const random = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const between = (min, max) => min + random() * (max - min);
const n = value => Number(value.toFixed(1));

const W = 1920, H = 1080, CX = 960, HORIZON = 820;

// ---- 圓形塔壁：一圈圈樓層。從內部往上看，越高的樓層弧線兩端翹得越高 ----
const curveOf = yC => (HORIZON - yC) * 0.5;
const arcY = (x, yC) => yC - curveOf(yC) * ((x - CX) / CX) ** 2;
const arcPath = (yC, from = -40, to = W + 40, step = 40) => {
  const pts = [];
  for (let x = from; x <= to; x += step) pts.push(`${n(x)} ${n(arcY(x, yC))}`);
  return pts;
};
const band = (yTop, yBottom) => {
  const top = arcPath(yTop), bottom = arcPath(yBottom).reverse();
  return `M${top.join('L')}L${bottom.join('L')}Z`;
};

const floors = [760, 600, 462, 342, 238, 150, 76, 14];
let walls = '', ledges = '', windows = '', pillars = '';
for (let i = 0; i < floors.length - 1; i += 1) {
  const lower = floors[i], upper = floors[i + 1];
  const depth = i / (floors.length - 2); // 0 = 最近，1 = 最遠
  const beam = 30 - depth * 18;
  walls += `<path d="${band(upper, lower)}" fill="${i % 2 ? '#22170f' : '#281b12'}"/>`;
  // 樓層邊緣：深色橫樑＋受光的上緣＋欄杆
  ledges += `<path d="${band(lower - beam, lower)}" fill="#1a110b"/>`;
  ledges += `<path d="M${arcPath(lower - beam).join('L')}" fill="none" stroke="#8a5a32" stroke-opacity="${n(0.75 - depth * 0.4)}" stroke-width="${n(3 - depth * 1.6)}"/>`;
  ledges += `<path d="M${arcPath(lower - beam - beam * 0.9).join('L')}" fill="none" stroke="#5a3a22" stroke-opacity=".6" stroke-width="${n(2.2 - depth)}"/>`;
  // 沿著圓周擺放柱子與窗戶：角度越偏，寬度越窄
  const R = 1180, cells = 15;
  for (let k = 0; k < cells; k += 1) {
    const a0 = -1.32 + (2.64 * k) / cells, a1 = -1.32 + (2.64 * (k + 1)) / cells;
    const x0 = CX + R * Math.sin(a0), x1 = CX + R * Math.sin(a1);
    if (x1 < -60 || x0 > W + 60) continue;
    const xm = (x0 + x1) / 2, cw = x1 - x0;
    const yTop = arcY(xm, upper), yBot = arcY(xm, lower) - beam * 1.9;
    const h = yBot - yTop;
    if (h < 14) continue;
    const pw = Math.max(3, cw * 0.09);
    pillars += `<path d="M${n(x0 - pw / 2)} ${n(arcY(x0, upper))}L${n(x0 + pw / 2)} ${n(arcY(x0, upper))}L${n(x0 + pw / 2)} ${n(arcY(x0, lower))}L${n(x0 - pw / 2)} ${n(arcY(x0, lower))}Z" fill="#150d08"/>`;
    // 灰泥牆面
    pillars += `<rect x="${n(x0 + pw)}" y="${n(yTop + h * 0.1)}" width="${n(cw - pw * 2)}" height="${n(h * 0.78)}" fill="#3a3322" opacity="${n(0.55 - depth * 0.3)}"/>`;
    if (random() < 0.42) continue;
    const ww = cw * 0.32, wh = h * 0.56, wx = xm - ww / 2 + between(-cw * 0.15, cw * 0.15), wy = yTop + h * 0.2;
    const lit = random() < 0.7;
    const flick = lit && random() < 0.35 ? ` class="flicker" style="animation-duration:${n(between(3, 7))}s;animation-delay:${n(-between(0, 7))}s"` : '';
    let lattice = '';
    for (let c = 1; c < 3; c += 1) lattice += `M${n(wx + (ww * c) / 3)} ${n(wy)}v${n(wh)}`;
    for (let r = 1; r < 4; r += 1) lattice += `M${n(wx)} ${n(wy + (wh * r) / 4)}h${n(ww)}`;
    windows += `<g${flick}><rect x="${n(wx)}" y="${n(wy)}" width="${n(ww)}" height="${n(wh)}" fill="${lit ? 'url(#paper)' : '#2c2418'}" opacity="${n(lit ? 0.95 - depth * 0.35 : 0.8)}"/>`
      + `<path d="${lattice}" stroke="#2a170c" stroke-width="${n(Math.max(1, ww * 0.06))}"/>`
      + `<rect x="${n(wx)}" y="${n(wy)}" width="${n(ww)}" height="${n(wh)}" fill="none" stroke="#1a0f08" stroke-width="${n(Math.max(1.5, ww * 0.08))}"/></g>`;
  }
}

// ---- 懸掛的六角燈籠：以頂端為支點輕輕搖晃，光暈明滅 ----
// 本體以燈籠頂端 (0,0) 為原點，未縮放時高約 240。
const lanternBody = `
  <path d="M-3 -14 L3 -14 L2 4 L-2 4Z" fill="#c8a26a"/>
  <path d="M-26 20 L26 20 L15 4 L-15 4Z" fill="#3c3547"/>
  <path d="M-50 42 L50 42 L32 20 L-32 20Z" fill="#433a50"/>
  <path d="M-50 42 L50 42 L46 47 L-46 47Z" fill="#c8a26a"/>
  <path d="M-36 47 L36 47 L32 152 L-32 152Z" fill="url(#lanternLight)"/>
  <path d="M-36 47 L-19 47 L-17 152 L-32 152Z M36 47 L19 47 L17 152 L32 152Z" fill="#7a3d14" opacity=".35"/>
  <path d="M-19 47 L-17 152 M19 47 L17 152 M-36 47 L-32 152 M36 47 L32 152" stroke="#9b6a3c" stroke-width="3"/>
  <path d="M0 64 L11 82 L0 100 L-11 82Z M0 108 L11 124 L0 140 L-11 124Z M-27 72 L-23 84 L-27 96 M27 72 L23 84 L27 96" fill="none" stroke="#6b3a1a" stroke-width="2.6"/>
  <path d="M-36 152 L36 152 L36 160 L-36 160Z" fill="#c8a26a"/>
  <path d="M-30 160 L30 160 L19 176 L-19 176Z" fill="#433a50"/>
  <path d="M0 176 L0 186" stroke="#b0302a" stroke-width="2"/>
  <path d="M0 184 L8 194 L0 204 L-8 194Z" fill="#4fe3e8"/>
  <circle cx="0" cy="194" r="16" fill="url(#gemGlow)"/>
  <path d="M0 204 L0 214" stroke="#b0302a" stroke-width="2.4"/>
  <circle cx="0" cy="216" r="4" fill="#b0302a"/>
  <path d="M-6 218 L6 218 L9 252 L-9 252Z" fill="#a3281f"/>
  <path d="M-3 222 L-4 250 M3 222 L4 250" stroke="#6e1712" stroke-width="1.4"/>`;
const lanterns = [
  // [x, 掛的高度(燈籠頂端 y), 縮放, 亮度]
  [600, 70, 0.34, 0.55], [1350, 40, 0.3, 0.5], [820, 150, 0.26, 0.45], [1110, 120, 0.28, 0.45], [430, 210, 0.22, 0.4], [1520, 200, 0.24, 0.4],
  [300, 30, 0.8, 1], [1630, 10, 0.9, 1], [960, 250, 0.82, 1], [1240, 30, 0.62, 0.85], [700, 10, 0.55, 0.8],
].sort((a, b) => a[2] - b[2]).map(([x, y, s, light]) => {
  const dur = n(between(5.5, 9)), delay = n(-between(0, 9));
  return `<g class="swing" style="transform-origin:${x}px -200px;animation-duration:${dur}s;animation-delay:${delay}s">`
    + `<path d="M${x} -200 L${x} ${n(y - 14 * s)}" stroke="#2a1a10" stroke-width="${n(Math.max(1, 3 * s))}"/>`
    + `<g class="flicker" style="animation-duration:${n(between(2.6, 5))}s;animation-delay:${delay}s"><circle cx="${x}" cy="${n(y + 100 * s)}" r="${n(240 * s)}" fill="url(#lanternGlow)" opacity="${light}"/></g>`
    + `<g transform="translate(${x} ${y}) scale(${s})" opacity="${n(0.55 + light * 0.45)}">${lanternBody}</g></g>`;
}).join('');

// ---- 前景兩側的落地燈柱 ----
const standing = (x, base, s) => `
<circle cx="${x}" cy="${n(base - 330 * s)}" r="${n(330 * s)}" fill="url(#lanternGlow)" class="flicker" style="animation-duration:5.4s"/>
<g transform="translate(${x} ${base}) scale(${s})">
  <path d="M-8 -640 L8 -640 L5 -616 L-5 -616Z" fill="#c8a26a"/>
  <path d="M-46 -586 L46 -586 L24 -616 L-24 -616Z" fill="#3c3547"/>
  <path d="M-92 -546 L92 -546 L58 -586 L-58 -586Z" fill="#433a50"/>
  <path d="M-92 -546 L92 -546 L86 -536 L-86 -536Z" fill="#c8a26a"/>
  <path d="M-70 -536 L70 -536 L64 -60 L-64 -60Z" fill="#2a1a12"/>
  <path d="M-34 -500 L34 -500 L32 -110 L-32 -110Z" fill="url(#lanternLight)"/>
  <path d="M-70 -536 L-34 -500 M70 -536 L34 -500 M-64 -60 L-32 -110 M64 -60 L32 -110" stroke="#9b6a3c" stroke-width="3"/>
  <path d="M0 -460 L20 -420 L0 -380 L-20 -420Z M0 -340 L20 -300 L0 -260 L-20 -300Z M0 -220 L20 -180 L0 -140 L-20 -180Z" fill="none" stroke="#6b3a1a" stroke-width="4"/>
  <path d="M-58 -490 L-58 -120 M58 -490 L58 -120" stroke="#c8a26a" stroke-width="4" stroke-opacity=".7"/>
  <path d="M-76 -60 L76 -60 L84 -30 L-84 -30Z" fill="#c8a26a"/>
  <path d="M-84 -30 L84 -30 L70 0 L-70 0Z" fill="#433a50"/>
  <path d="M0 6 L12 22 L0 38 L-12 22Z" fill="#4fe3e8"/><circle cx="0" cy="22" r="26" fill="url(#gemGlow)"/>
</g>`;

// ---- 中央八角平台：深紅台面、金色紋樣、前緣青色寶石與紅繩 ----
const P = { x: CX, y: 930, rx: 600, ry: 100, side: 70 };
const oct = (scale, rot = 22.5) => Array.from({ length: 8 }, (_, k) => {
  const a = (k * 45 + rot) * Math.PI / 180;
  return [P.x + P.rx * scale * Math.cos(a), P.y + P.ry * scale * Math.sin(a)];
});
const poly = pts => `M${pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`;
const outer = oct(1);
let platform = '';
// 前側立面（朝向鏡頭的那幾面）
for (let k = 0; k < 8; k += 1) {
  const [ax, ay] = outer[k], [bx, by] = outer[(k + 1) % 8];
  if ((ay + by) / 2 <= P.y) continue;
  platform += `<path d="M${n(ax)} ${n(ay)}L${n(bx)} ${n(by)}L${n(bx)} ${n(by + P.side)}L${n(ax)} ${n(ay + P.side)}Z" fill="${Math.abs(ax - bx) > 300 ? '#3a1a14' : '#2c140f'}" stroke="#c8a26a" stroke-width="3"/>`;
  // 紅繩：在立面上垂成弧形
  const mx = (ax + bx) / 2, my = (ay + by) / 2;
  platform += `<path d="M${n(ax)} ${n(ay + 12)}Q${n(mx)} ${n(my + P.side * 1.1)} ${n(bx)} ${n(by + 12)}" fill="none" stroke="#a3281f" stroke-width="9" stroke-linecap="round"/>`;
  platform += `<path d="M${n(ax)} ${n(ay + 12)}Q${n(mx)} ${n(my + P.side * 1.1)} ${n(bx)} ${n(by + 12)}" fill="none" stroke="#d2493a" stroke-width="3" stroke-dasharray="6 8" stroke-opacity=".7"/>`;
}
platform = `<path d="${poly(outer)}" fill="#3d1416" stroke="#d6b07a" stroke-width="5"/>` + platform;
platform += `<path d="${poly(oct(0.86))}" fill="#5a1d20" stroke="#b88a50" stroke-width="3"/>`;
platform += `<path d="${poly(oct(0.62))}" fill="none" stroke="#c8a26a" stroke-width="2.4" stroke-opacity=".8"/>`;
// 紋樣：兩個錯開的八角形＋八道放射線，是原創的幾何圖案
platform += `<path d="${poly(oct(0.46, 0))}${poly(oct(0.46, 22.5))}" fill="none" stroke="#d6b07a" stroke-width="2.4" stroke-opacity=".75"/>`;
platform += `<path d="${oct(0.62).map(([x, y]) => `M${P.x} ${P.y}L${n(x)} ${n(y)}`).join('')}" stroke="#c8a26a" stroke-width="1.6" stroke-opacity=".45"/>`;
platform += `<ellipse cx="${P.x}" cy="${P.y}" rx="${n(P.rx * 0.16)}" ry="${n(P.ry * 0.16)}" fill="none" stroke="#e3c08a" stroke-width="3"/>`;
// 頂點的寶石（只畫前半圈）
for (const [x, y] of outer) {
  if (y < P.y - 10) continue;
  platform += `<g class="gem" style="animation-delay:${n(-between(0, 4))}s"><circle cx="${n(x)}" cy="${n(y + 30)}" r="30" fill="url(#gemGlow)"/></g><path d="M${n(x)} ${n(y + 8)} L${n(x + 13)} ${n(y + 30)} L${n(x)} ${n(y + 52)} L${n(x - 13)} ${n(y + 30)}Z" fill="#4fe3e8" stroke="#c8a26a" stroke-width="3"/>`;
}

// ---- 斜射的光束、浮塵 ----
const beams = [[520, 0, 120, 1080, 0.11, 9], [1300, 0, 90, 1000, 0.08, 12], [900, 0, 70, 900, 0.06, 7]]
  .map(([x, y, w, len, o, d]) => `<path class="beam" style="animation-duration:${d}s" d="M${x} ${y}L${x + w} ${y}L${x + w + len * 0.35 + 140} ${len}L${x + len * 0.35 - 40} ${len}Z" fill="url(#beam)" opacity="${o}"/>`).join('');
const motes = Array.from({ length: 46 }, () => {
  const x = between(80, W - 80), y = between(200, 1000), r = between(1, 2.6);
  return `<circle class="mote" style="animation-duration:${n(between(14, 26))}s;animation-delay:${n(-between(0, 26))}s" cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="#ffd69a"/>`;
}).join('');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#120b10"/><stop offset=".55" stop-color="#1e140f"/><stop offset="1" stop-color="#0d0806"/></linearGradient>
  <linearGradient id="paper" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffcf7a"/><stop offset="1" stop-color="#e0892e"/></linearGradient>
  <linearGradient id="lanternLight" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff1c8"/><stop offset=".5" stop-color="#ffd890"/><stop offset="1" stop-color="#f0a24a"/></linearGradient>
  <radialGradient id="lanternGlow"><stop offset="0" stop-color="#ffc46a" stop-opacity=".55"/><stop offset=".45" stop-color="#ff9a3a" stop-opacity=".16"/><stop offset="1" stop-color="#ff9a3a" stop-opacity="0"/></radialGradient>
  <radialGradient id="gemGlow"><stop offset="0" stop-color="#7ff4f6" stop-opacity=".8"/><stop offset="1" stop-color="#3fd6e0" stop-opacity="0"/></radialGradient>
  <linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd38a"/><stop offset="1" stop-color="#ffd38a" stop-opacity="0"/></linearGradient>
  <radialGradient id="ambient" cx="50%" cy="62%" r="60%"><stop offset="0" stop-color="#ff9e4a" stop-opacity=".18"/><stop offset="1" stop-color="#ff9e4a" stop-opacity="0"/></radialGradient>
  <radialGradient id="vignette" cx="50%" cy="50%" r="75%"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".7"/></radialGradient>
</defs>
<style>
  .swing { animation: swing ease-in-out infinite alternate; }
  @keyframes swing { from { transform: rotate(-0.7deg); } to { transform: rotate(0.7deg); } }
  .flicker { animation: flicker ease-in-out infinite; }
  @keyframes flicker { 0%, 100% { opacity: 1; } 30% { opacity: .82; } 48% { opacity: .96; } 62% { opacity: .78; } }
  .gem { animation: gem 4s ease-in-out infinite; }
  @keyframes gem { 0%, 100% { opacity: .5; } 50% { opacity: 1; } }
  .beam { animation: beam ease-in-out infinite alternate; }
  @keyframes beam { from { opacity: .03; } to { opacity: .13; } }
  .mote { animation: mote linear infinite; opacity: 0; }
  @keyframes mote { 0% { opacity: 0; transform: translate(0, 0); } 20% { opacity: .7; } 80% { opacity: .5; } 100% { opacity: 0; transform: translate(40px, -180px); } }
  @media (prefers-reduced-motion: reduce) { .swing, .flicker, .gem, .beam, .mote { animation: none; } .mote { opacity: .4; } }
</style>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
${walls}
${pillars}
${windows}
${ledges}
<rect width="${W}" height="${H}" fill="url(#ambient)"/>
${beams}
${lanterns}
${standing(250, 1010, 0.95)}
${standing(1670, 1030, 1.05)}
${platform}
${motes}
<rect width="${W}" height="${H}" fill="url(#vignette)"/>
</svg>
`;
await writeFile(out, svg);
console.log(`tower.svg：${(svg.length / 1024).toFixed(1)} KB`);
