// 部署前改這裡。apiBase 留空時網站仍可瀏覽，只是登入與上傳會停用。
export const CONFIG = {
  // Cloudflare Worker 的網址，結尾不要斜線，例如 https://loadout-dashboard-api.yourname.workers.dev
  apiBase: 'https://loadout-dashboard-api.loadout-dashboard-worker.workers.dev',
  calculatorUrl: 'https://as930010.github.io/damage-calculator/',

  // 佈景：'auto' 跟隨系統；用深色背景圖時建議固定 'dark'。
  theme: 'dark',
  art: {
    // 整頁背景圖（固定不捲動、等比例填滿）。留空就是純色背景。
    // 有設定 scene 時，這張只在 3D 場景載入前或載入失敗時看得到。
    // 其他可換的：'./art/scene.svg'（月夜稻草人，scripts/make-scene.mjs）、'./art/background.svg'（靜態）。
    background: './art/tower.svg',
    // 即時 3D 動態背景的預設主題：'tower' = 王城內、'fortress' = 軍事基地前。玩家可以在主頁左上角自己切換，選擇會記在瀏覽器。
    // 留空就只用上面的 background，也不顯示主題選擇。
    scene: 'tower',
    // 背景上蓋一層頁面底色的濃度（0–1）。圖越花、數字越要大，文字才看得清楚。
    backgroundDim: 0.3,
    // 頁首右側的插圖（寬螢幕才顯示）。留空不顯示。
    hero: '',
    // 職業橫幅所在資料夾，檔名＝職業代碼.png（大小寫要和計算機一致，如 DaB.png）。
    // 明細面板顯示整張橫幅；找不到圖就顯示代碼字樣。留空停用。
    classArtDir: './art/classes/',
    // 列表列首的方形職業頭像（從橫幅裁出臉部），檔名規則同上。
    classIconDir: './art/icons/',
  },
};
