# 交接筆記：配裝 Dashboard

這份筆記給接手的開發者（或 Claude Code）讀，記錄專案現況、做過的決定與原因、還沒完成的事。
部署步驟請看 `docs/DEPLOY.md`；這裡不重複。`README.md` 是給玩家看的公開說明，不放內部或架站資訊。

最後更新：2026-12-14。專案在一般 Claude 對話中開發。GitHub repo 與 Pages 已上線（進度見 `docs/DEPLOY.md`「部署進度」）；GitHub App 已建立、私鑰已備妥；Discord 應用程式已建立、Redirect 已加；Cloudflare Worker 已部署並確認可回應（2026-12-06）；網站 `apiBase` 已填，待推上 main 後走一遍完整流程。

---

## 一句話說明

玩家用 Discord 登入，上傳配裝模擬器（https://as930010.github.io/damage-calculator/ ）匯出的 JSON。
Cloudflare Worker 驗證後以 GitHub App 身分開 PR，GitHub Actions 檢查並合併。
部署時用計算機本身的程式重算數值，產生 `site/data/index.json`，再發布到 GitHub Pages。

```
upload.html ──Discord 登入──► Worker（worker/src/index.js）──開 PR──► GitHub repo
                                                                      │
                validate-submission.yml：來源／格式／配額 → 計算機實算 ◄─┘
                  ├ 沒過：report job 留言原因並關閉 PR（上傳頁會顯示原因）
                  └ 通過：merge job 自動合併（需 DASH_AUTO_MERGE=true）
                                                                      │
                deploy.yml：build（唯讀，建置計算機＋build-index）→ deploy（發布 Pages）
```

## 檔案地圖

| 路徑 | 用途 |
|---|---|
| `site/index.html`, `site/app.js` | 主頁：列表（四種排序）、明細面板、背景；個人頁（網址 `#p-<owner key>`，只列一位玩家的角色與名次，可分享，資料一樣是公開的） |
| `site/upload.html`, `site/upload.js` | 上傳頁：登入、角色名稱、選檔、「我的配裝」狀態 |
| `site/lib/common.js` | 兩頁共用：DOM 小工具 `h()`、登入權杖、呼叫 API、套用背景 |
| `site/lib/submission-progress.js` | 送出後的進度判斷與查詢間隔（檢查中 → 網站更新中 → 已上榜／被退回）。上傳頁送出後自動查詢約 10 分鐘，分頁在背景時暫停 |
| `site/lib/dash-format.js` | **格式規則唯一來源**。瀏覽器、Worker、Actions 都 import 這份 |
| `site/config.js` | Worker 網址 `apiBase`、背景與圖示路徑 |
| `site/lib/class-colors.js` | 明細面板方格的職業配色（職業代碼 → 角色漸層色）；新職業要加在這裡，沒列的用預設色 |
| `site/lib/tower-scene.js` | 預設背景：塔內 3D 場景（Canvas 即時投影，由 `config.js` 的 `art.scene` 開關） |
| `site/lib/fortress-scene.js` | 另一個動態背景「帝國要塞」（WebGL2，`art.scene = 'fortress'`）：基地內斜俯角環繞，偶爾有軍機起降；時刻表 `EVENTS` 與鏡頭週期同步，改 `CAM.period` 要一起調。主題名稱與切換（「王城內」＝`tower`、「軍事基地前」＝`fortress`）在 `common.js` 的 `SCENES`，玩家的選擇存在 localStorage，`art.scene` 只是預設值 |
| `site/lib/scene-host.js`、`scene-worker.js`、`scene-player.js` | 動態背景的執行方式：場景在背景執行緒（OffscreenCanvas）建模與繪製，不佔網頁主執行緒；不支援時退回主執行緒。`scene-player.js` 控制幀率，跟不上就依 `LEVELS` 降解析度，最低仍跟不上就停在靜止畫面。場景檔只輸出 `createScene()`，**不可使用 `document`／`window`** |
| `site/art/` | 背景與插圖。`tower.svg`（3D 場景的備用圖）、`scene.svg`（舊版月夜稻草人）分別由 `scripts/make-tower.mjs`、`scripts/make-scene.mjs` 產生，不要手改；`classes/<職業代碼>.png` 是職業橫幅、`icons/<職業代碼>.png` 是從橫幅裁出的臉部頭像 |
| `worker/src/index.js` | Discord OAuth、session、速率限制（Durable Object）、開 PR、`/api/me` |
| `worker/wrangler.toml` | Worker 設定；密鑰不放這裡，用 `wrangler secret put` |
| `scripts/validate-submission.mjs` | PR 檢查第一關 |
| `scripts/check-with-calculator.mjs` | PR 檢查第二關：用計算機實算 |
| `scripts/lib/calculator.mjs` | **對計算機內部模組的依賴全部在這裡** |
| `scripts/lib/loadout-detail.mjs` | `loadoutDetail()` 是個人頁的完整裝備細節；`equipmentPanel()` 從中挑出排行與個人頁「裝備」「聖獸」區塊的重點欄位（寫進 `index.json` 的 `equipment`）；欄位名稱與單位對照計算機的裝備面板 |
| `scripts/lib/sheet-convert.mjs`、`scripts/convert-to-sheet.mjs` | 把配裝轉成外服「實戰戰力」試算表左側輸入區的內容（指令列工具，也供 KR_Calc 分數使用）。規則、暫定對應與待確認項目見 `docs/SHEET-CONVERT.md` |
| `scripts/lib/kr-score.mjs`、`scripts/lib/kr-score-data.mjs` | KR_Calc 分數：重現試算表 ver.3.0.25 的公式與職業參數（`docs/SHEET-CONVERT.md` 第 9 節） |
| `scripts/build-index.mjs` | `data/loadouts/**` → `site/data/index.json` 與 `site/data/detail/<owner>-<slot>.json`（不公開詳細數值的不產生） |
| `scripts/make-demo-data.mjs` | 用計算機的公開範例產生 10 筆示範資料到 `demo/` |
| `data/loadouts/<owner>/Dash_<slot>.json` | 投稿資料（由 Worker 寫入，不要手動加） |
| `security/` | 可重跑的攻擊測試與自檢報告（`security/README.md`）；未修補風險在本機的 `RISKS.local.md` |
| `docs/DEPLOY.md` | 架站與開發說明（部署步驟、目錄、檔案格式、本機預覽） |
| `.github/workflows/ci*.yml` | 三層 CI（快速／Worker 攻擊／前端注入） |

## 重要決定與原因

改這些之前請先理解原因。

1. **排行數字不取自上傳檔，而是部署時重算。** 上傳的 JSON 只是配裝選擇，數值由計算機的 `evaluateLoadout` 算出，玩家改 JSON 灌不了數字。
2. **玩家上傳的檔名不限，也不被採用。** 存檔名 `Dash_<slot>.json` 的 `slot` = `c` + SHA-256(角色名稱小寫 + "\n" + 備註小寫) 前 15 碼。同一組角色名稱與備註再上傳 = 更新同一份。`Dash_` 前綴規則仍在 repo 端保留。
3. **owner key = HMAC(OWNER_KEY_SECRET, Discord 數字 ID) 前 16 碼。** 用在路徑與分支名。**`OWNER_KEY_SECRET` 設定後不要再換**，換了所有人的檔案會變成別人的。
4. **公開顯示 Discord 使用者名稱與頭像**，都在登入當下由 Worker 取得，玩家不能自填，所以無法冒名。頭像網址含 Discord 數字 ID，等同公開。頁尾與上傳頁都有說明。
5. **PR 檢查只受理本 repo 的 `dash/<owner>/<slot>` 分支，且分支名要對應檔案路徑。** 這是資安自檢發現的高風險漏洞修正：否則任何人都能開格式合法的 PR 覆蓋別人的檔案。fork 的 PR 一律拒絕。
6. **速率限制用 Durable Object，不用 KV。** KV 先讀再寫，並發請求會一起通過（自檢實測有 2 個以上穿過）。
7. **workflow 權限拆開。** 會執行第三方程式（計算機建置）的 job 只有唯讀；有寫入或發布權限的 job 不執行外部程式。
8. **退回原因只採信 `github-actions[bot]` 的留言**（以 `<!-- dash-result -->` 開頭）。PR 是公開的，任何人都能留言。
9. **所有使用者文字都只經過 `textContent`。** `h()` 不會把字串當 HTML；另有 CSP（`index.html`、`upload.html` 的 meta）。
10. **登入後導回的頁面只認固定代號**（`?return=upload` → `upload.html`），不接受網址，避免開放式重新導向。
11. **配裝模擬器作者已同意開源使用**（2026-11-18 由使用者確認）。因此 PR 檢查與部署可以 checkout 並執行計算機 repo 的程式，網站也可以顯示它解碼出的裝備名稱與數值。使用者不是計算機作者；作者若調整內部模組，`scripts/lib/calculator.mjs` 需要跟著改。
12. **「不公開詳細數值」只是不在 Dashboard 顯示**（2026-12-06）。上傳頁的勾選會在信封寫入 `hideDetails: true`，`build-index` 對這種配裝只輸出職業與兩種分數（`hidden: true`），細節不進 `index.json`。但原始配裝檔仍在公開 repo 裡，上傳頁已向玩家說明；要真正保密得改成不把配裝存進公開 repo，屬架構變更。

## 名詞與數值定義

- **總增幅**：使用者定義為「純面板可提供的傷害總增幅，不算角色額外 Buff／Debuff」。目前取計算機算出的理論傷害，外部破防與無視防禦加成固定為 0、不帶入 Buff 模擬器。程式在 `scripts/lib/calculator.mjs` 的 `summarize()`（`evaluateLoadout(gameData, state, false, false, 0, 0)`）。
- **KR_Calc 分數**（2026-12-20 使用者決定）：左上角切換，預設八雲_Calc；重新整理會回到預設。值是 `index.json` 的 `kr`，部署時算好，`null` 表示換算不出來（排最後、不給名次）。前端所有分數都經過 `app.js` 的 `SCORES`／`scoreOf()`，不要直接讀 `entry.damage`。
- **致命一擊、極大化**：有非線性遞減。表上預設顯示副本內實際值（`combatRates.*.finalRate`）；點擊切換「黃字」（`baseRawStatPct`，計算機的「角色屬性合計」，不含職業被動那段遞減來源）。
- **聖獸精靈石顏色、賦靈錄**：直接取自匯出檔。
- **強者、排熱**：條件傷害（Boss 體力 > 50%／≤ 50%），取自計算機的 `attributes.conditionalDamage`，不是 `stats`（`stats` 裡固定為 0）。
- **Boss 體力條件（`bossHealthCondition`）一律忽略**，所有配裝都以完整場（強者、排熱各半場）計算（2026-12-06 使用者決定）。否則同一份裝備切換設定就能改變總增幅，強者或排熱也會被算成 0。
- **排行統一基準**（2026-12-06 使用者決定；`calculator.mjs` 的 `standardize()`）：不管匯出檔怎麼設，計算時一律套用：Boss 防禦 83.94%、聖獸技能（盔甲與兩個戒指）不參與計算、武器刻印石不計入（2026-12-20 使用者決定；試算表轉換仍會讀取刻印石）、努特的庇護（特殊靈藥）不套用。上傳的檔案本身不改，玩家不需額外操作。
- **制壓稱號**（`suppressionTitleEnabled`，計算機 v5.02.05 新增，只在玩家開啟時出現在匯出檔）：照檔案內容計算（2026-12-09 暫定，待使用者確認）。實測同一份配裝開啟後總增幅約 +3.8%（81,537,246 → 84,633,597）。若要統一基準，在 `standardize()` 處理。
- **其餘匯出檔自帶的開關**（`nephronRaidEnabled` 襲擊戰、`petSkillAttackEnabled` 寵物技能）：照檔案內容計算，檔案有開就算進總增幅（2026-11-18 使用者決定；努特靈藥原本也照檔案，12-06 改為一律不套用）。

## 目前的上限與預設值

| 項目 | 值 | 在哪裡改 |
|---|---|---|
| 檔案大小 | 32 KB | `dash-format.js` `LIMITS.maxBytes` |
| 每帳號份數 | 5（審核中也算） | `LIMITS.maxSlotsPerOwner` |
| 角色名稱／備註長度 | 24／30 字 | `LIMITS.maxCharacterLength`／`maxLabelLength` |
| Discord 帳號年齡 | ≥ 30 天 | `wrangler.toml` `MIN_ACCOUNT_AGE_DAYS` |
| 送出頻率 | 每人 60 秒 1 次、每日 10 次；全站每日 300 次 | `DAILY_LIMIT_PER_USER`／`DAILY_LIMIT_GLOBAL`；冷卻寫在 `throttle()` |
| 登入頻率 | 每 IP 每小時 30 次 | `login()` |
| 下架舊資料 | 180 天未更新不列出 | Actions 變數 `ENTRY_MAX_AGE_DAYS` |
| 停權 | 逗號分隔的 owner key | `wrangler.toml` `BLOCKED_OWNER_KEYS` |

## 還沒完成／待決定

### GitHub App 私鑰（2026-11-25 備妥）

App 已建立並安裝到本 repo（App ID `5843445`、Installation ID `183914267`，已填進 `wrangler.toml`）。
沿用手機下載的那把私鑰，已放到 repo 外的 `C:\Users\USER\Desktop\ElswordInfo\secrets\`，並轉成 PKCS#8（`app.pkcs8.pem`）。

- [ ] 部署 Worker 時（在 `worker/` 執行；PowerShell 不支援 `<`）：`cmd /c "npx wrangler secret put GITHUB_APP_PRIVATE_KEY < <secrets 路徑>\app.pkcs8.pem"`
- [ ] 部署成功後刪掉本機的 `.pem`
- 私鑰內容不要貼進對話或任何會提交的檔案。

### 其他

依重要性排序。

1. **真實環境驗證**：Discord OAuth、GitHub App、兩個 workflow（特別是 `report` job 的留言與關閉）、Durable Object 都只在本機模擬過。部署後照 `docs/DEPLOY.md`「上線前自己走一遍」測。
2. **上傳前預覽**：選檔後看不到上榜後的樣子。做法是把計算機的解碼模組打包進網站，前端直接呈現完整面板（作者已同意開源使用）。
3. **職業橫幅待確認**：60 張已放進 `site/art/classes/`（來源與改名對照見 `docs/DEPLOY.md`「背景圖與插圖」）。`BI.png` 是從 `BG.png` 推測對應，需使用者確認。素材只有 240×60，要更清楚需更大的原圖。使用權：官方對非營利引用不干涉，本站限 Discord 特定群組、無營利（2026-11-18 使用者確認），頁尾已標示版權。
4. **CI**：已接進 Actions，分三層（皆唯讀、略過只改 `data/loadouts/` 的投稿 PR）：`ci.yml` 每次都跑單元測試＋PR 閘門攻擊；`ci-worker.yml` 改到 Worker／`site/lib`／`security` 才跑 Worker 攻擊（mock＋wrangler dev）；`ci-frontend.yml` 改到 `site/` 等才建計算機並跑前端注入測試。尚未設定 branch protection 把它們設為必要檢查。
5. **管理工具**：下架某筆只能手動刪 `data/loadouts/` 的檔案（走 PR）。
6. **部署失敗沒有通知**：每日排程重建若因計算機更新而壞掉，不會有人知道。建議把 `CALCULATOR_REF` 固定到確認過的 commit。
7. **其他已知風險**：詳見本機的 `security/RISKS.local.md`（`*.local.md` 已 gitignore，不會提交；新 clone 不會有這份，需向維護者取得）。repo 是公開的，**尚未修補的漏洞細節不要寫進任何會提交的檔案**。
8. 缺 LICENSE 與正式的隱私／資料移除說明。（計算機作者與出處已標示在 `index.html`、`upload.html` 頁尾。）
9. **試算表轉換**：超級彈匣 I／II 先不計入，待詢問計算機原作者能否補上等級與效果。KR_Calc 分數上線前建議先取得試算表作者同意。其餘見 `docs/SHEET-CONVERT.md` 第 8 節。

## 常用指令

```sh
npm test                               # Worker 單元測試（Discord／GitHub 為假回應）

# 本機預覽（需先 clone 並建置計算機）
git clone https://github.com/as930010/damage-calculator ../damage-calculator
(cd ../damage-calculator && pnpm install --frozen-lockfile && pnpm run build)
npm run demo                           # 產生 demo/ 示範資料與 site/data/index.json
npm run preview                        # http://localhost:8080

node scripts/make-scene.mjs            # 重新產生背景 site/art/scene.svg

# 資安攻擊測試：步驟見 security/README.md
node security/attack.mjs               # Worker（35 項）
node security/validator-attack.mjs     # PR 閘門（16 項）
python3 security/frontend-xss.py       # 前端注入
```

上次執行結果：單元測試 3/3 通過；攻擊測試全部擋下。

## 修改時要注意

- **改格式規則只改 `site/lib/dash-format.js`**，三個執行環境會一起生效。計算機若在匯出檔新增頂層欄位，要加進 `LOADOUT_KEYS` 白名單，否則新檔會被擋。
- **計算機更新導致解碼或計算失敗**時，只需改 `scripts/lib/calculator.mjs`。
- **匯出格式 v3／v4／v5 都收**（v5 自 2026-12-09 起）。v4 是 2026-11 底起的封裝（`strings` 字典、`[索引]` 參照），v5 是 2026-12-08（計算機 v5.02.05）起的同一封裝，`schemaVersion` 從 3 變 4、裝備選項從名稱改成固定代號；`dash-format.js` 的 `ARCHIVE_SCHEMA` 要求版本與 `schemaVersion` 配對。計算機讀 v4／v5 是原樣還原、不核對裝備選項，所以 `calculator.mjs` 的 `decode()` 會把它們轉回 v3 再走一次完整檢查，避免藉 v4／v5 灌數字；不要拿掉這一步。計算機若再出新的 `formatVersion`，`dash-format.js` 的 `LOADOUT_KEYS`／`ARCHIVE_SCHEMA` 與 `decode()` 都要跟著改；`worker/test/dash-format.test.mjs` 是這道閘門的單元測試。
- **命名配置檔**（2026-12-20 起）：計算機的「匯出所選配置」產生 `damage-calculator-profile`，`dash-format.js` 的 `unwrapProfile()` 在瀏覽器與 Worker 把它換成 v4／v5 單一配裝，之後走同一套檢查；PR 閘門與 repo 仍只認單一配裝。配置名稱與比較基準刻意不帶走。「匯出全部配置」只有一份時可收，多份會請玩家改用「匯出所選配置」。計算機的檔案 `version` 再升級時要改 `PROFILE_LOADOUT_VERSION`。
- **匯出時間 `updatedAt`**（2026-12-21 起，計算機 v6.04.04）：匯出檔最外層多了這個欄位，`parseUpload()` 會拿掉，不進 repo；`validateLoadout()` 刻意不收。
- **電路板多列**：計算機把多列電路板存成一格 JSON 文字，會超過一般欄位的 64 字；`circuitRows()` 只對這種結構放寬到 1024 字。
- **裝備名稱**：v5.02.05 起計算機的狀態裡存固定代號（如 `right-ice-…`），`calculator.mjs` 用 `catalogLabel()` 換回名稱再寫進 `index.json`。升級計算機後除了比對數字，也要看裝備與稱號顯示的是不是名稱。
- **已驗證的計算機版本**：v6.03.09（2026-12-20；計算程式與資料同 commit `15553fc`）。單一配裝仍是 v5、沒有新頂層欄位，現有 4 筆投稿與 5 份匯出檔都能解碼、沒有被清掉的欄位。先前驗證過 v6.02.11（`92d55119b7380397cd13327a3a296eb4f9312438`）。
- **提高 `CALCULATOR_REF` 前先確認格式相容**：PR 檢查與部署用的是該 commit 的計算機。若釘在不認得新版匯出的舊 commit，玩家的新檔會在 PR 檢查被退回，即使 Dashboard 的格式閘門已放行。
- **改 Worker 的 API 形狀**時，同步更新 `worker/test/worker.test.mjs`、`security/mock-upstream.mjs`、`security/attack.mjs`。
- **改 workflow**時保持權限拆分：執行外部程式的 job 不可有寫入權限；檢查腳本必須取自 base 分支，PR 內容只當資料讀（不要改用 `pull_request_target` 執行 PR 程式）。
- **Worker 改用自訂網域**時，更新 `index.html` 與 `upload.html` 的 CSP `connect-src`。
- 前端不要用 `innerHTML` 插入任何資料。
- 主頁點選配裝走 `app.js` 的 `moveSelection()`，只換選取狀態、不重建列表；列的內容若開始依選取狀態變化，要一起改。
- `index.html`、`upload.html` 的 `modulepreload` 清單要和實際 import 一致。
- 不要提交：`security/.dev.vars`、`*.pem`、`*.local.md`、`node_modules/`、`.wrangler/`、`site/data/index.json`、`site/data/detail/`（已在 `.gitignore`）。

## 使用者偏好

- 介面與說明一律用繁體中文。
- 主要使用環境是 PC 1920×1080，也要能在手機上用。
- 背景（2026-12-08 改）：預設用程式即時繪製的圓形多層木造塔內部（`tower-scene.js`）：鏡頭在塔底仰視、緩慢繞塔心旋轉，樓板突出、六角燈籠自轉搖晃、天窗光柱、浮塵，要有偽 3D 的立體感。主題參考遊戲副本的燈籠廳，但全部原創繪製、不描摹官方圖。
  舊的月夜稻草人場景（`scene.svg`）保留可換回。
- 不使用遊戲官方影片或立繪做 AI 重製。
