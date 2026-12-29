import { CONFIG } from './config.js';
import { $, applyArt, clearSession, h, restoreSession } from './lib/common.js';
import { classColors } from './lib/class-colors.js';
import { AVATAR_PATTERN } from './lib/dash-format.js';

const number = new Intl.NumberFormat('zh-TW');
const dateTime = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short' });
const date = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium' });
const shortDate = new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric' });
/**
 * 兩種分數，部署時都算好放在 index.json；左上角的按鈕只切換顯示哪一個。
 * value 是 null 代表這份配裝換算不出來（排最後，不給名次）。
 */
const SCORES = {
  yakumo: {
    name: '總增幅', caption: '總增幅（純面板，不含 Buff／Debuff）', value: entry => entry.damage,
    note: () => '數值由配裝模擬器重新計算：Boss 防禦統一 83.94%、聖獸技能、武器刻印石與努特的靈藥不計入，其餘關卡設定依各自檔案；不同職業之間僅供參考。',
  },
  kr: {
    name: '實戰戰力', caption: '實戰戰力（KR_Calc，含統一的寵物、藥水與隊伍增益預設值）', value: entry => entry.kr ?? null,
    note: () => `分數依韓服試算表「실질전투력」${state.index?.krSheetVersion ? ` ver.${state.index.krSheetVersion}` : ''} 的公式換算。寵物、秘傳原石、藥水、隊伍增益等八雲_Calc 沒有的項目，所有人都用同一組預設值；和總增幅的單位不同，不能互相比較。`,
  },
};
const state = {
  index: null,
  score: 'yakumo', // 目前顯示的分數（SCORES 的鍵）
  classFilter: 'all',
  sort: 'discord',
  rawRates: new Set(), // 目前切到「黃字」顯示的數值（致命一擊／極大化）
  query: '',
  selected: null,  // 目前打開明細的配裝 id（owner/slot）
  altLowerwear: false, // 防具的下衣格目前顯示強/排褲
  owner: null,     // 個人頁正在看的玩家（ownerKey）；null = 排行
  details: new Map(), // 裝備細節：id → 區塊陣列；null = 讀取中；false = 讀不到
  openSections: new Set(), // 展開中的細節區塊
  session: null,   // { token, name, avatar, ownerKey }
};

function showNotice(message) {
  $('notice').textContent = message;
  $('notice').hidden = !message;
}

const scoreOf = entry => SCORES[state.score].value(entry);
const scoreText = entry => scoreOf(entry) === null ? '無法換算' : number.format(scoreOf(entry));
const byScore = (a, b) => (scoreOf(b) ?? -1) - (scoreOf(a) ?? -1);

function renderScoreToggle() {
  for (const button of document.querySelectorAll('#score-toggle button')) button.setAttribute('aria-pressed', String(button.value === state.score));
  $('score-note').textContent = SCORES[state.score].note();
  $('sort').querySelector('[value="damage"]').textContent = `依${SCORES[state.score].name}`;
}

// ---------- 總覽與排行 ----------

/** 右上角：未登入顯示登入按鈕；已登入顯示名稱與前往上傳頁的連結。上傳與管理都在 upload.html。 */
function renderAccount() {
  const upload = h('a', { class: 'btn', href: './upload.html' }, state.session ? '上傳／管理我的配裝' : '上傳我的配裝');
  const mine = state.session?.ownerKey && h('a', { class: 'btn', href: `#p-${state.session.ownerKey}` }, '我的 Dashboard');
  $('account').replaceChildren(...(state.session
    ? [h('span', { class: 'handle' }, state.session.name), mine, upload, h('button', { class: 'btn link', type: 'button', onclick: () => { clearSession(); state.session = null; renderAccount(); render(); } }, '登出')]
    : [upload]).filter(Boolean));
}

function renderTiles() {
  const { entries, classes, generatedAt } = state.index;
  const players = new Set(entries.map(entry => entry.id.split('/')[0])).size;
  const latest = entries.reduce((max, entry) => Math.max(max, Date.parse(entry.submittedAt)), 0);
  const tiles = [
    [number.format(entries.length), '份配裝'],
    [number.format(players), '位玩家'],
    [number.format(classes.length), '個職業'],
    [latest ? shortDate.format(latest) : '—', '最近一次投稿'],
  ];
  $('tiles').replaceChildren(...tiles.map(([value, label]) =>
    h('div', { class: 'tile' }, h('div', { class: 'value num' }, value), h('div', { class: 'label' }, label))));
  $('updated').textContent = `資料更新於 ${dateTime.format(new Date(generatedAt))}`;
}

function renderClassFilter() {
  const counts = new Map();
  for (const entry of state.index.entries) counts.set(entry.job, (counts.get(entry.job) ?? 0) + 1);
  const chip = (id, label, count) => h('button', {
    class: 'chip', type: 'button', 'aria-pressed': String(state.classFilter === id),
    onclick: () => { state.classFilter = id; renderClassFilter(); renderRanking({ keepDetail: true }); },
  }, label, h('span', { class: 'count' }, count));
  $('class-filter').replaceChildren(
    chip('all', '全部', state.index.entries.length),
    ...state.index.classes.map(item => chip(item.id, item.name, counts.get(item.id) ?? 0)));
}

function visibleEntries() {
  const query = state.query.trim().toLowerCase();
  const entries = state.index.entries.filter(entry =>
    (state.classFilter === 'all' || entry.job === state.classFilter)
    && (!query || `${entry.player} ${entry.character} ${entry.label} ${entry.slot}`.toLowerCase().includes(query)));
  const text = new Intl.Collator('zh-TW', { numeric: true });
  const byPlayer = (a, b) => text.compare(a.player, b.player) || ownerOf(a).localeCompare(ownerOf(b));
  const byClass = (a, b) => text.compare(className(a.job), className(b.job));
  const bySlot = (a, b) => text.compare(a.slot, b.slot);
  const byCharacter = (a, b) => text.compare(a.character, b.character);
  const by = {
    discord: (a, b) => byPlayer(a, b) || byClass(a, b) || byCharacter(a, b),
    character: (a, b) => byCharacter(a, b) || byPlayer(a, b),
    class: (a, b) => byClass(a, b) || byPlayer(a, b) || byCharacter(a, b),
    damage: byScore,
  }[state.sort];
  return entries.sort(by);
}

function statValue(attribute, value) {
  const text = number.format(value);
  return attribute.unit === 'percent' ? `${text}%` : text;
}

// ---------- 明細面板 ----------

const wide = matchMedia('(min-width: 1200px)');
const ENTRY_HASH = /^#e-([0-9a-f]{16})-([A-Za-z0-9_-]{1,32})$/;
const PROFILE_HASH = /^#p-([0-9a-f]{16})$/;
const ownerOf = entry => entry.id.split('/')[0];
const hashOf = entry => `#e-${entry.id.replace('/', '-')}`;
const className = job => state.index.classes.find(item => item.id === job)?.name ?? job;

/** 職業圖：'icon' 是列表列首的方形臉部頭像，'banner' 是明細面板的整張橫幅；載入失敗就顯示職業代碼字樣。 */
function classArt(job, variant = 'icon') {
  const box = h('div', { class: `class-art ${variant}`, 'aria-hidden': 'true' }, h('span', {}, variant === 'banner' ? className(job) : job));
  const dir = variant === 'banner' ? CONFIG.art?.classArtDir : CONFIG.art?.classIconDir;
  if (dir && /^[A-Za-z]{1,8}$/.test(job)) {
    const source = `${dir}${job}.png`;
    const image = h('img', { alt: '', loading: 'lazy', onload: () => box.classList.add('has-image'), onerror: () => image.remove() });
    image.src = source;
    box.append(image);
  }
  return box;
}

/** Discord 頭像；沒有頭像或載入失敗時顯示使用者名稱的第一個字。 */
function avatar(entry) {
  const box = h('div', { class: 'avatar', 'aria-hidden': 'true' }, h('span', {}, [...entry.player][0]?.toUpperCase() ?? '?'));
  // index.json 理論上已驗過，這裡再驗一次：只載入 Discord CDN 的頭像，不對任意網址發請求。
  if (typeof entry.avatar === 'string' && AVATAR_PATTERN.test(entry.avatar)) {
    const image = h('img', { alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', onload: () => box.classList.add('has-image'), onerror: () => image.remove() });
    image.src = entry.avatar;
    box.append(image);
  }
  return box;
}

function select(id, { scroll = false, updateHash = true } = {}) {
  state.selected = id;
  // 個人頁的網址固定是 #p-…（分享的是「這位玩家」），切換角色不改網址。
  if (state.owner) {
    renderProfile();
    return;
  }
  const entry = state.index.entries.find(item => item.id === id);
  if (updateHash) history.replaceState(null, '', entry ? hashOf(entry) : location.pathname + location.search);
  // 選到的配裝若被目前的職業篩選或搜尋擋住，就放寬條件讓它出現在列表裡。
  if (entry && !visibleEntries().includes(entry)) {
    state.classFilter = 'all';
    state.query = '';
    $('search').value = '';
    renderClassFilter();
  }
  // 列表內容沒變時只換選取狀態，不重建整份列表：反應快，鍵盤焦點也不會跑掉。
  if (!moveSelection(entry)) renderRanking();
  if (scroll && entry) document.getElementById(`row-${entry.id}`)?.scrollIntoView({ block: wide.matches ? 'nearest' : 'start', behavior: 'smooth' });
}

/** 依網址決定畫面：#p-<owner> 是個人頁，其餘是排行（#e-… 另外打開那一筆）。 */
function route() {
  const owner = PROFILE_HASH.exec(location.hash)?.[1] ?? null;
  const entered = owner !== null && owner !== state.owner;
  state.owner = owner;
  $('tiles').hidden = $('ranking-panel').hidden = owner !== null;
  $('profile').hidden = owner === null;
  const match = ENTRY_HASH.exec(location.hash);
  const id = match && `${match[1]}/${match[2]}`;
  if (id && state.index.entries.some(entry => entry.id === id)) select(id, { scroll: true, updateHash: false });
  else render();
  if (entered) scrollTo(0, 0);
}

function render() {
  if (state.owner) renderProfile(); else renderRanking();
}

/** 一列數值。致命一擊、極大化預設顯示副本內實際機率，點擊切換成黃字總和。 */
function statRow(entry, attribute) {
  const rate = entry.rates?.[attribute.key];
  if (!rate) return h('div', {}, h('dt', {}, attribute.name), h('dd', {}, statValue(attribute, entry.stats[attribute.key])));
  const raw = state.rawRates.has(attribute.key);
  return h('div', { class: 'rate' }, h('dt', {}, attribute.name),
    h('dd', {}, h('button', {
      type: 'button', 'aria-pressed': String(raw), class: raw ? 'raw' : '',
      title: raw ? '目前顯示黃字總和，點一下看副本內實際值' : '目前顯示副本內實際值，點一下看黃字總和',
      onclick: () => { if (raw) state.rawRates.delete(attribute.key); else state.rawRates.add(attribute.key); render(); },
    }, h('span', { class: 'tag' }, raw ? '黃字' : '副本內'), `${number.format(raw ? rate.raw : rate.actual)}%`)));
}

/** 右側常駐面板（寬螢幕才看得到）。keep：同一份配裝已經在畫面上就不重畫，打字搜尋時才不會每個字都重建一次。 */
let shownDetail = null;
function renderDetailPanel(entry, emptyText, { keep = false } = {}) {
  const id = wide.matches && entry ? entry.id : null;
  if (keep && id && id === shownDetail) return;
  shownDetail = id;
  $('detail-panel').replaceChildren(id ? renderDetail(entry) : h('p', { class: 'empty' }, emptyText));
}

function renderDetail(entry) {
  const hidden = entry.hidden === true;
  const stats = hidden ? [] : state.index.attributes.filter(attribute => entry.stats[attribute.key] !== undefined && entry.stats[attribute.key] !== null);
  const facts = hidden ? [] : [
    entry.attackType === 'magical' ? '魔法職業' : '物理職業',
    `攻擊力 ${number.format(entry.attackPower)}`,
    entry.title && `稱號 ${entry.title}`,
    entry.beastStoneColor !== undefined && `聖獸精靈石 ${entry.beastStoneColor ?? '未選'}`,
    entry.stage.adapt !== null && `適應力 ${entry.stage.adapt}%`,
    entry.stage.bossDefense !== null && `Boss 防禦 ${entry.stage.bossDefense}%`,
    entry.clearedFields > 0 && `${entry.clearedFields} 個欄位因遊戲資料更新而未採計`,
  ].filter(Boolean);
  // 同一位玩家的所有配裝，依職業、檔名排序，當成分頁切換。
  const siblings = state.index.entries.filter(item => ownerOf(item) === ownerOf(entry))
    .sort((a, b) => a.job.localeCompare(b.job) || a.slot.localeCompare(b.slot));
  const colors = classColors(entry.job);
  return h('div', { class: colors ? 'detail tinted' : 'detail', style: colors && `--job-from:${colors.from};--job-to:${colors.to}` },
    classArt(entry.job, 'banner'),
    h('header', { class: 'detail-head' },
      avatar(entry),
      h('div', { class: 'detail-title' },
        h('div', { class: 'character' }, entry.character),
        state.owner
          ? h('div', { class: 'handle' }, entry.player)
          : h('a', { class: 'handle player-link', href: `#p-${ownerOf(entry)}`, title: '看這位玩家的個人頁' }, entry.player)),
      h('div', { class: 'uploaded' }, '最後上傳', h('time', { dateTime: entry.submittedAt }, dateTime.format(new Date(entry.submittedAt))))),
    h('div', { class: 'headline' },
      h('div', {}, h('div', { class: 'big num' }, scoreText(entry)), h('div', { class: 'muted' }, SCORES[state.score].caption)),
      h('div', { class: 'who' }, h('span', { class: 'badge' }, className(entry.job)), entry.label && h('span', { class: 'label' }, entry.label))),
    !state.owner && siblings.length > 1 && h('div', { class: 'tabs', role: 'group', 'aria-label': `${entry.player} 的所有角色` },
      siblings.map(item => h('button', {
        class: 'chip', type: 'button', 'aria-pressed': String(item.id === entry.id), onclick: () => select(item.id, { scroll: true }),
      }, item.character, h('span', { class: 'count' }, className(item.job))))),
    // 玩家選擇不公開詳細數值：index.json 本來就沒有細節，這裡只放說明。
    hidden && h('p', { class: 'hidden-note' }, '這位玩家選擇不公開詳細數值，只顯示分數。'),
    !hidden && h('div', { class: 'facts' }, facts.map(fact => h('span', {}, fact))),
    !hidden && h('section', {}, h('h3', {}, '角色數值'),
      h('p', { class: 'muted' }, '致命一擊與極大化有遞減，表上是副本內的實際機率；點一下切換成黃字總和。'),
      h('dl', { class: 'stats' }, stats.map(attribute => statRow(entry, attribute)))),
    !hidden && entry.spiritRecord?.length > 0 && h('section', {}, h('h3', {}, '賦靈錄'),
      h('div', { class: 'tabs' }, entry.spiritRecord.map(job => h('span', { class: 'badge' }, className(job))))),
    !hidden && h('section', {}, h('h3', {}, '裝備'), renderGear(entry)),
    !hidden && entry.equipment?.beast.length > 0 && h('section', {}, h('h3', {}, '聖獸'),
      h('p', { class: 'muted' }, '聖獸技能不計入總增幅。'), equipmentCards(entry.equipment.beast)),
    !hidden && state.owner && renderFullDetail(entry));
}

// ---------- 裝備細節（只在個人頁） ----------

/** [名稱, 內容, 補充] 一列。 */
const detailRow = ([name, value, note]) => h('div', {}, h('dt', {}, name), h('dd', {}, value, note && h('span', { class: 'row-note' }, note)));

const cardBody = card => [h('h4', {}, card.title), h('dl', { class: 'detail-rows' }, card.rows.map(detailRow))];
const equipmentCards = cards => h('div', { class: 'detail-cards' }, cards.map(card => h('div', { class: 'gear-card' }, cardBody(card))));

/** 防具固定擺成：左上上衣、右上下衣、左下手套、右下鞋子；有強/排褲的玩家在下衣格切換。 */
function armorGrid(armor) {
  const plain = card => h('div', { class: 'gear-card' }, card ? cardBody(card) : h('p', { class: 'muted' }, '未填寫'));
  if (!Object.keys(armor).length) return null;
  return h('div', { class: 'armor-grid' },
    plain(armor.upper),
    armor.lowerwear && armor.lowerwearAlternative ? lowerwearCard(armor.lowerwear, armor.lowerwearAlternative) : plain(armor.lowerwear ?? armor.lowerwearAlternative),
    plain(armor.gloves), plain(armor.shoes));
}

/** 下衣與強/排褲疊在同一格，切換時只換樣式、不重畫，淡入淡出才看得到，格子高度也不會跳動。 */
function lowerwearCard(main, alternative) {
  const faces = [main, alternative].map(card => h('div', { class: 'swap-face' }, cardBody(card)));
  const button = h('button', { type: 'button', class: 'swap-button', onclick: () => { state.altLowerwear = !state.altLowerwear; sync(); } });
  const sync = () => {
    faces.forEach((face, i) => {
      const shown = (i === 1) === state.altLowerwear;
      face.classList.toggle('shown', shown);
      face.inert = !shown;
    });
    button.textContent = state.altLowerwear ? '⇄ 看下衣' : '⇄ 看強/排褲';
  };
  sync();
  return h('div', { class: 'gear-card swap-card' }, faces, button);
}

async function loadDetail(id) {
  state.details.set(id, null);
  try {
    const response = await fetch(`./data/detail/${id.replace('/', '-')}.json`, { cache: 'no-cache' });
    if (!response.ok) throw new Error(String(response.status));
    const { sections } = await response.json();
    if (!Array.isArray(sections)) throw new Error('format');
    state.details.set(id, sections);
  } catch {
    state.details.set(id, false);
  }
  render();
}

function renderFullDetail(entry) {
  if (!state.details.has(entry.id)) queueMicrotask(() => { if (!state.details.has(entry.id)) loadDetail(entry.id); });
  const sections = state.details.get(entry.id);
  return h('section', { class: 'full-detail' },
    h('h3', {}, '裝備細節'),
    sections === false ? h('p', { class: 'muted' }, '這份配裝的細節讀不到，請稍後重新整理。')
      : !sections ? h('p', { class: 'muted' }, '載入中…')
        : sections.map(section => h('details', {
          open: state.openSections.has(section.id),
          ontoggle: event => { if (event.target.open) state.openSections.add(section.id); else state.openSections.delete(section.id); },
        },
          h('summary', {}, section.title),
          h('div', { class: 'detail-cards' }, section.cards.map(card => h('div', { class: 'gear-card' },
            h('h4', {}, card.title),
            h('dl', { class: 'detail-rows' }, card.rows.map(detailRow)),
            card.note && h('p', { class: 'card-note' }, card.note)))))));
}

// 右冰、飾品分左右兩欄：左欄是頭部與武飾，其餘放右欄。
const LEFT_COLUMN_SLOTS = new Set(['武飾', '臉上', '臉中', '臉下', '耳環', '戒指A']);

/** 武器卡片左欄最下面的魔法石，一行一種。 */
const weaponStones = equipment => (equipment?.weaponStones.length > 0 ? h('dl', { class: 'gear-rows' }, h('div', {}, h('dt', {}, '魔法石'),
  h('dd', {}, h('ul', { class: 'gear-names' }, equipment.weaponStones.map(stone => h('li', {}, stone)))))) : null);

/** 武器卡片右欄的刻印石與變換；魔力石預設摺疊，展開狀態換一位玩家也會保留。 */
function weaponExtra(equipment) {
  if (!equipment) return null;
  return h('div', {},
    h('dl', { class: 'detail-rows' }, equipment.weapon.map(detailRow)),
    equipment.powerStones.length > 0 && h('details', {
      open: state.openSections.has('powerStones'),
      ontoggle: event => { if (event.target.open) state.openSections.add('powerStones'); else state.openSections.delete('powerStones'); },
    }, h('summary', {}, '魔力石'), h('dl', { class: 'detail-rows' }, equipment.powerStones.map(detailRow))));
}

/**
 * 裝備版面：上排「連身時裝＋左冰｜右冰套效」兩格，武器自己一排，下面是右冰、飾品兩張雙欄表，中間是防具各部位。
 * 冰武放在右冰表右欄第一列。資料沒有的格子不顯示。
 */
function renderGear(entry) {
  const group = id => entry.gear.find(item => item.id === id);
  const card = (id, content) => {
    const data = group(id);
    return data?.items.length ? h('div', { class: `gear-card gear-${id}` }, h('h4', {}, data.name), content(data.items)) : null;
  };
  const names = items => h('ul', { class: 'gear-names' }, items.map(item => h('li', {}, item.item)));
  const rows = items => h('dl', { class: 'gear-rows' }, items.map(item => item
    ? h('div', {}, h('dt', {}, item.slot), h('dd', {}, item.item))
    : h('div', { class: 'spacer', 'aria-hidden': 'true' }, h('dt', {}, ' '))));
  // extra：放在右欄最上面的列（右冰的冰武）；左欄空出同樣列數，讓武飾與支援對齊。
  const columns = (items, extra = []) => h('div', { class: 'gear-columns' },
    rows([...extra.map(() => null), ...items.filter(item => LEFT_COLUMN_SLOTS.has(item.slot))]),
    rows([...extra, ...items.filter(item => !LEFT_COLUMN_SLOTS.has(item.slot))]));
  // 冰武併進右冰表，標成「武器」。
  const iceWeapon = (group('iceWeapon')?.items ?? []).map(item => ({ slot: '武器', item: item.item }));
  const stack = [card('costume', names), card('leftIce', names)].filter(Boolean);
  const top = [
    stack.length ? h('div', { class: 'gear-stack' }, stack) : null,
    card('rightIceSets', names),
    card('weapon', items => h('div', { class: 'gear-columns' },
      h('div', {}, rows(items), weaponStones(entry.equipment)), weaponExtra(entry.equipment))),
  ].filter(Boolean);
  return h('div', { class: 'gear' },
    top.length ? h('div', { class: 'gear-top' }, top) : null,
    entry.equipment ? armorGrid(entry.equipment.armor) : null,
    card('rightIce', items => columns(items, iceWeapon)),
    card('accessories', columns));
}

/** 只更新「目前選取」的那兩列與明細。目標不在現有列表裡就回傳 false，改由 renderRanking 重建。 */
function moveSelection(entry) {
  const row = entry && document.getElementById(`row-${entry.id}`);
  if (entry && !row) return false;
  const old = $('ranking').querySelector('[aria-current="true"]');
  const top = row?.getBoundingClientRect().top;
  if (old) {
    old.setAttribute('aria-expanded', 'false');
    old.removeAttribute('aria-current');
    old.nextElementSibling?.remove();
  }
  if (row) {
    row.firstElementChild.setAttribute('aria-expanded', 'true');
    row.firstElementChild.setAttribute('aria-current', 'true');
    if (!wide.matches) row.append(renderDetail(entry));
    // 手機：上面那一份收合後，讓剛點的這一列留在手指下，不要被捲出畫面。
    scrollBy({ top: row.getBoundingClientRect().top - top, behavior: 'instant' });
  }
  renderDetailPanel(entry, EMPTY_DETAIL);
  return true;
}

const EMPTY_DETAIL = '點左邊任一列看配裝明細。';

function renderRanking({ keepDetail = false } = {}) {
  const entries = visibleEntries();
  // 寬螢幕右側面板固定顯示一份；還沒選就先顯示目前列表的第一名。
  if (wide.matches && !entries.some(entry => entry.id === state.selected) && !state.index.entries.some(entry => entry.id === state.selected)) {
    state.selected = entries[0]?.id ?? null;
  }
  const selected = state.index.entries.find(entry => entry.id === state.selected);
  const top = Math.max(1, ...entries.map(entry => scoreOf(entry) ?? 0));

  // 分組排列時，每換一位玩家（或一個職業）插入一列小標題。
  const groupOf = { discord: entry => [ownerOf(entry), entry.player], class: entry => [entry.job, className(entry.job)] }[state.sort];
  let lastGroup;
  $('ranking').classList.toggle('grouped', !!groupOf);
  $('ranking').replaceChildren(...entries.flatMap((entry, i) => {
    const current = entry.id === state.selected;
    const [groupKey, groupName] = groupOf?.(entry) ?? [];
    const heading = groupOf && groupKey !== lastGroup
      ? h('li', { class: 'group' }, groupName, h('span', { class: 'count' }, entries.filter(item => groupOf(item)[0] === groupKey).length)) : null;
    lastGroup = groupKey;
    return [heading, h('li', { class: 'entry', id: `row-${entry.id}` },
      h('button', {
        type: 'button', 'aria-expanded': String(current), 'aria-current': current ? 'true' : undefined,
        // 窄螢幕再點一次收合；寬螢幕右側面板常駐，不收合。
        onclick: () => select(entry.id === state.selected && !wide.matches ? null : entry.id),
      },
        // 列首：依 Discord ID 排時放頭像，依職業／遊戲內 ID 排時放職業圖示，依分數排時放名次。
        state.sort === 'discord' ? avatar(entry) : state.sort === 'damage' ? h('span', { class: 'rank num' }, scoreOf(entry) === null ? '—' : i + 1) : classArt(entry.job),
        h('span', { class: 'who' },
          h('span', { class: 'name' }, entry.character),
          h('span', { class: 'badge' }, className(entry.job)),
          state.sort !== 'discord' && h('span', { class: 'label handle' }, entry.player),
          entry.label && h('span', { class: 'label' }, entry.label),
          entry.hidden && h('span', { class: 'badge muted-badge', title: '不公開詳細數值' }, '僅分數')),
        h('span', { class: 'damage num' }, scoreText(entry)),
        h('span', { class: 'bar', 'aria-hidden': 'true' }, h('span', { style: `width:${((scoreOf(entry) ?? 0) / top * 100).toFixed(1)}%` }))),
      current && !wide.matches && renderDetail(entry))].filter(Boolean);
  }));
  renderDetailPanel(selected, EMPTY_DETAIL, { keep: keepDetail });
  $('empty').hidden = entries.length > 0;
  $('empty').textContent = state.index.entries.length ? '沒有符合條件的配裝。' : '還沒有人上傳配裝，成為第一個吧。';
}

// ---------- 個人頁 ----------

/** 名次：目前的分數比自己高的筆數 + 1（同分同名次）。 */
function rankIn(entries, entry) {
  if (scoreOf(entry) === null) return '—';
  return `第 ${entries.filter(item => scoreOf(item) > scoreOf(entry)).length + 1}／${entries.length} 名`;
}

function backToRanking() {
  history.pushState(null, '', location.pathname + location.search);
  route();
}

function profileCard(entry) {
  const current = entry.id === state.selected;
  const sameClass = state.index.entries.filter(item => item.job === entry.job);
  return h('li', {},
    h('button', {
      type: 'button', class: 'card', 'aria-expanded': String(current), 'aria-current': current ? 'true' : undefined,
      onclick: () => select(current && !wide.matches ? null : entry.id),
    },
      classArt(entry.job, 'banner'),
      h('span', { class: 'who' },
        h('span', { class: 'name' }, entry.character),
        h('span', { class: 'badge' }, className(entry.job)),
        entry.label && h('span', { class: 'label' }, entry.label),
        entry.hidden && h('span', { class: 'badge muted-badge' }, '僅分數')),
      h('span', { class: 'damage num' }, scoreText(entry)),
      h('span', { class: 'ranks muted num' },
        h('span', {}, `全站 ${rankIn(state.index.entries, entry)}`),
        h('span', {}, `同職業 ${rankIn(sameClass, entry)}`))),
    current && !wide.matches && renderDetail(entry));
}

function renderProfile() {
  const entries = state.index.entries.filter(entry => ownerOf(entry) === state.owner)
    .sort(byScore);
  const back = h('button', { class: 'btn', type: 'button', onclick: backToRanking }, '← 回排行');
  if (wide.matches && !entries.some(entry => entry.id === state.selected)) state.selected = entries[0]?.id ?? null;
  const selected = entries.find(entry => entry.id === state.selected);

  if (!entries.length) {
    const own = state.owner === state.session?.ownerKey;
    $('profile').replaceChildren(back,
      h('p', { class: 'empty' }, own ? '你還沒有上榜的配裝。剛送出的要等審核與部署完成，狀態在上傳頁查看。' : '找不到這位玩家的配裝。'),
      ...(own ? [h('p', { class: 'empty' }, h('a', { class: 'btn', href: './upload.html' }, '前往上傳頁'))] : []));
  } else {
    // 名稱與頭像取最近一次上傳的那筆。
    const latest = entries.reduce((a, b) => Date.parse(b.submittedAt) > Date.parse(a.submittedAt) ? b : a);
    $('profile').replaceChildren(
      h('div', { class: 'profile-head' },
        avatar(latest),
        h('div', { class: 'detail-title' },
          h('h2', {}, latest.player),
          h('p', { class: 'muted' }, `${entries.length} 個角色`)),
        back),
      h('ul', { class: 'cards' }, entries.map(profileCard)));
  }
  renderDetailPanel(selected, '沒有可顯示的配裝。');
}

// ---------- 啟動 ----------

async function start() {
  // index.json 由 GitHub Actions 在每次合併後重建；no-cache 讓瀏覽器每次都向伺服器確認版本。
  // 先要資料，動態背景等列表畫好才載入，網路慢時列表才不會被背景拖住。
  const request = fetch('./data/index.json', { cache: 'no-cache' });
  request.catch(() => {}); // 失敗在下面處理
  let listed;
  applyArt(new Promise(resolve => { listed = resolve; }));
  const restored = restoreSession();
  state.session = restored.session;
  showNotice(restored.loginError);
  renderAccount();
  $('search').addEventListener('input', event => { state.query = event.target.value; renderRanking({ keepDetail: true }); });
  $('sort').addEventListener('change', event => { state.sort = event.target.value; renderRanking({ keepDetail: true }); });

  $('score-toggle').addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.value === state.score || !state.index) return;
    state.score = button.value;
    renderScoreToggle();
    render();
  });

  try {
    const response = await request;
    if (!response.ok) throw new Error(String(response.status));
    state.index = await response.json();
  } catch {
    state.index = { generatedAt: new Date().toISOString(), attributes: [], classes: [], entries: [] };
    showNotice('目前讀不到排行資料，請稍後重新整理。');
  }
  renderTiles();
  renderScoreToggle();
  renderClassFilter();
  route();
  document.body.classList.remove('loading');
  listed();
  addEventListener('hashchange', route);
  wide.addEventListener('change', render);
}

start();
