// 主執行緒這一端：建立背景畫布，優先交給背景執行緒畫（scene-worker.js）；
// 瀏覽器不支援 OffscreenCanvas 時退回在主執行緒畫（同一個播放器、同樣會自動降畫質）。
import { playScene } from './scene-player.js';

const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
const size = () => ({ width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1 });

function makeCanvas() {
  const canvas = document.createElement('canvas');
  canvas.className = 'scene-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  return canvas;
}

/** 回傳 { update, stop }；第一幀畫好才完成。signal 中止時立刻結束背景執行緒。 */
function playInWorker(name, canvas, view, signal, onLost) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./scene-worker.js', import.meta.url), { type: 'module' });
    const fail = () => { worker.terminate(); reject(new Error('scene worker failed')); };
    signal.addEventListener('abort', fail, { once: true });
    worker.onerror = fail;
    worker.onmessage = ({ data }) => {
      if (data === 'failed') fail();
      if (data === 'lost') onLost();
      if (data === 'ready') {
        signal.removeEventListener('abort', fail);
        resolve({
          update: change => worker.postMessage({ type: 'update', change }),
          stop: () => worker.postMessage({ type: 'stop' }),
        });
      }
    };
    const offscreen = canvas.transferControlToOffscreen();
    worker.postMessage({ type: 'start', name, canvas: offscreen, view }, [offscreen]);
  });
}

/**
 * 載入一個動態背景。完成時畫布已畫好第一幀，但還沒放進頁面，由呼叫端決定何時換上。
 * 回傳 { canvas, pause(), resume(), stop() }；兩種方式都失敗或 signal 中止時丟出例外。
 */
export async function mountScene(name, { signal, onLost }) {
  // 記憶體 4 GB 以下的裝置用較小的陰影貼圖並關閉反鋸齒（只有 Chromium 系瀏覽器會提供這個數字）。
  const view = () => ({ ...size(), reduced: Boolean(reduceMotion?.matches), paused: document.hidden, lowMemory: (navigator.deviceMemory ?? 8) <= 4 });
  let canvas, player, held = false, stopped = false;
  const lost = () => { if (!stopped) { stop(); onLost(); } };
  const refresh = () => player.update({ ...size(), reduced: Boolean(reduceMotion?.matches) });
  const visibility = () => player.update({ paused: held || document.hidden });
  function stop() {
    if (stopped) return;
    stopped = true;
    window.removeEventListener('resize', refresh);
    document.removeEventListener('visibilitychange', visibility);
    reduceMotion?.removeEventListener?.('change', refresh);
    player?.stop();
    canvas.remove();
  }

  if (typeof Worker === 'function' && 'transferControlToOffscreen' in HTMLCanvasElement.prototype) {
    canvas = makeCanvas();
    try { player = await playInWorker(name, canvas, view(), signal, lost); } catch { signal.throwIfAborted(); }
  }
  if (!player) {
    canvas = makeCanvas(); // 交出去過的畫布不能再用，換一張新的
    canvas.addEventListener('webglcontextlost', lost);
    player = await playScene(name, canvas, view());
    if (signal.aborted) { stop(); signal.throwIfAborted(); }
  }
  window.addEventListener('resize', refresh);
  document.addEventListener('visibilitychange', visibility);
  reduceMotion?.addEventListener?.('change', refresh);
  refresh(); visibility(); // 補上載入期間的變更
  return {
    canvas,
    pause() { held = true; visibility(); },
    resume() { held = false; visibility(); },
    stop,
  };
}
