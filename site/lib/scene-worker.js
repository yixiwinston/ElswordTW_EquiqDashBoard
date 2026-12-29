// 背景執行緒：動態背景的建模、著色器編譯與每一幀的繪製都在這裡做，不佔用網頁的主執行緒。
// 由 scene-host.js 啟動。
import { playScene } from './scene-player.js';

let player = null;
let pending = {}; // 場景載入期間收到的變更（例如調整視窗大小），載好再套用

self.onmessage = async ({ data }) => {
  if (data.type === 'start') {
    const { name, canvas, view } = data;
    // 顯示卡重置：請主執行緒移除畫布，退回靜態背景圖
    canvas.addEventListener('webglcontextlost', () => self.postMessage('lost'));
    try {
      player = await playScene(name, canvas, view);
      if (Object.keys(pending).length) player.update(pending);
      pending = null;
      self.postMessage('ready');
    } catch { self.postMessage('failed'); }
  } else if (data.type === 'update') {
    if (player) player.update(data.change); else Object.assign(pending ?? {}, data.change);
  } else if (data.type === 'stop') {
    player?.stop(); // 立刻釋放顯示卡資源，不等瀏覽器回收
    self.close();
  }
};
