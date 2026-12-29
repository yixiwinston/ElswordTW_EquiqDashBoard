// 動態背景的播放器：控制幀率、暫停，並在裝置跟不上時自動降畫質。
// 不碰 document／window，所以背景執行緒（scene-worker.js）和網頁主執行緒（scene-host.js 的備援）共用這一份。
//
// 場景模組（tower-scene.js、fortress-scene.js）都輸出 createScene(canvas, view)，回傳：
//   { start, still, resize(W, H), draw(time), dispose() }
//   start＝動畫從第幾秒開始；still＝「減少動態效果」時靜止在第幾秒。

const LOADERS = {
  tower: () => import('./tower-scene.js'),
  fortress: () => import('./fortress-scene.js'),
};

// 畫質階梯：跟不上就往下一階。ratio 是「畫布像素／CSS 像素」的上限。
const LEVELS = [
  { ratio: 1.25, fps: 30 },
  { ratio: 1, fps: 30 },
  { ratio: 0.75, fps: 30 },
  { ratio: 0.6, fps: 20 },
];
const SAMPLES = 20;       // 看幾幀的中位數才決定
const WARMUP = 3;         // 剛開始或剛換畫質的頭幾幀不算
const TOO_SLOW = 1.4;     // 實際間隔超過目標的幾倍算跟不上
const HOPELESS_MS = 120;  // 最低畫質仍慢於這個間隔（約 8 fps）就停在靜止畫面

/** 下一個真的比較省的畫質；沒有就回傳 -1。螢幕倍率低時，前面幾階的實際解析度可能相同。 */
export function nextLevel(level, dpr) {
  const cost = i => Math.min(dpr, LEVELS[i].ratio) ** 2 * LEVELS[i].fps;
  for (let i = level + 1; i < LEVELS.length; i += 1) if (cost(i) < cost(level)) return i;
  return -1;
}

/**
 * 載入場景並開始播放；畫好第一幀才完成。
 * view：{ width, height, dpr, reduced, paused, lowMemory }（寬高是 CSS 像素）。
 */
export async function playScene(name, canvas, view) {
  view = { ...view };
  const { createScene } = await LOADERS[name]();
  const scene = await createScene(canvas, view);
  let level = 0, raf = 0, last = 0, clock = scene.start, stopped = false, frozen = false;
  let gaps = [], skip = WARMUP;

  const resize = () => {
    const ratio = Math.min(view.dpr || 1, LEVELS[level].ratio);
    scene.resize(Math.max(1, Math.round(view.width * ratio)), Math.max(1, Math.round(view.height * ratio)));
    skip = WARMUP; gaps = [];
  };
  const drawNow = () => scene.draw(view.reduced ? scene.still : clock);

  const adapt = gap => {
    if (skip > 0) { skip -= 1; return; }
    gaps.push(gap);
    if (gaps.length < SAMPLES) return;
    const median = gaps.sort((a, b) => a - b)[SAMPLES >> 1];
    gaps = [];
    if (median <= (1000 / LEVELS[level].fps) * TOO_SLOW) return;
    const next = nextLevel(level, view.dpr || 1);
    if (next >= 0) { level = next; resize(); } else if (median > HOPELESS_MS) frozen = true;
  };
  const loop = now => {
    raf = 0;
    if (stopped) return;
    const gap = now - last;
    if (gap >= 1000 / LEVELS[level].fps - 2) {
      clock += Math.min(0.1, gap / 1000); // 暫停後從原處繼續，不跳格
      last = now;
      adapt(gap);
      scene.draw(clock);
    }
    if (!frozen) raf = requestAnimationFrame(loop);
  };
  const play = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (stopped || view.paused) return;
    if (view.reduced || frozen) { drawNow(); return; }
    skip = WARMUP; gaps = [];
    raf = requestAnimationFrame(loop);
  };

  resize();
  drawNow();
  play();
  return {
    update(change) {
      if (stopped) return;
      Object.assign(view, change);
      if ('width' in change) { resize(); drawNow(); }
      play();
    },
    stop() {
      if (stopped) return;
      stopped = true;
      if (raf) cancelAnimationFrame(raf);
      scene.dispose();
    },
  };
}
