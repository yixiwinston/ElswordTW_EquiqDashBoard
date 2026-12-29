// 上傳頁：確認 Discord 登入後，填角色名稱、選計算機匯出的 JSON（檔名不限）送出，並管理自己已上傳的配裝。
import { CONFIG } from './config.js';
import { $, api, applyArt, clearSession, h, loginUrl, restoreSession } from './lib/common.js';
import { AVATAR_PATTERN, LIMITS, cleanText, parseUpload } from './lib/dash-format.js';
import { POLL_SECONDS, publishedTimes, submissionStage } from './lib/submission-progress.js';

const STATUS_TEXT = { live: '已上榜', pending: '審核中', rejected: '被退回' };
const DRAFT_KEY = 'dash-draft';
const state = {
  session: null,
  me: null,                 // { entries: [{ slot, character, label, live, status, reason }], maxSlots }
  check: null,              // 目前選的檔案的檢查結果
  busy: false,
  result: null,             // 最近一次送出／刪除的結果訊息
  target: null,             // 按「更新」選中的既有配裝；角色名稱或備註改掉就取消
  meError: '',              // 「我的配裝」讀不到的原因
  published: null,          // 網站上目前的配裝：id → 投稿時間；null = 還沒讀到
  waiting: new Map(),       // 送出後等待上榜的配裝：slot → { before, removing, stage }
};

const sameText = (a, b) => cleanText(a, 64).toLowerCase() === cleanText(b, 64).toLowerCase();
/** 更新既有配裝且它目前有內容（上榜或審核中）時，可以不選檔案、只改公開設定。 */
const canKeepLoadout = () => !!state.target && (state.target.live || state.target.status === 'pending');

const call = (path, options) => api(state.session, path, options, expire);

function logout() {
  clearSession();
  stopPolling();
  Object.assign(state, { session: null, me: null, meError: '', check: null, result: null, target: null });
  state.waiting.clear();
  render();
}

function showNotice(message) {
  $('notice').textContent = message;
  $('notice').hidden = !message;
}

/** 登入過期：先把填到一半的表單留在這個分頁，重新登入後自動帶回，不用重填重選。 */
function expire() {
  if (!state.session) return;
  const form = document.querySelector('form.upload');
  if (form) {
    const { character, label, hideDetails } = form.elements;
    const draft = { owner: state.session.ownerKey, character: character.value, label: label.value, hideDetails: hideDetails.checked, content: state.check?.content };
    try { if (draft.character || draft.content) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* 存不了就只能重填 */ }
  }
  logout();
  showNotice('登入已過期，請重新用 Discord 登入。剛才填的內容會自動帶回。');
}

function restoreDraft(form) {
  let draft = null;
  try {
    draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY));
    sessionStorage.removeItem(DRAFT_KEY);
  } catch { /* 沒有可用的草稿 */ }
  if (!draft || draft.owner !== state.session.ownerKey) return;
  form.elements.character.value = draft.character ?? '';
  form.elements.label.value = draft.label ?? '';
  form.elements.hideDetails.checked = draft.hideDetails === true;
  if (typeof draft.content === 'string') state.check = { ...checkContent(draft.content), restored: true };
}

// ---------- 送出後的進度 ----------

let pollTimer = 0;
let pollCount = 0;
let pollDue = false; // 分頁在背景時到期的查詢，等玩家切回來再做

const idOf = slot => `${state.session.ownerKey}/${slot}`;
const publishedAt = slot => state.published?.get(idOf(slot)) ?? null;

function stopPolling() {
  clearTimeout(pollTimer);
  pollTimer = 0;
  pollDue = false;
}

function schedulePoll(restart = false) {
  if (restart) pollCount = 0;
  stopPolling();
  if (!state.waiting.size || pollCount >= POLL_SECONDS.length) return;
  pollTimer = setTimeout(() => { if (document.hidden) pollDue = true; else poll(); }, POLL_SECONDS[pollCount] * 1000);
  pollCount += 1;
}

async function loadPublished() {
  try {
    const response = await fetch('./data/index.json', { cache: 'no-cache' });
    if (response.ok) state.published = publishedTimes(await response.json());
  } catch { /* 下次查詢再試 */ }
}

/** 開始追蹤一份配裝。before 是送出前網站上的版本，要在送出之前就讀好。 */
function track(slot, removing = false, before = publishedAt(slot)) {
  state.waiting.set(slot, { before, removing, stage: 'checking' });
  schedulePoll(true);
}

async function poll() {
  pollDue = false;
  const { session } = state;
  if (!session) return;
  // 全部都通過檢查後，只需要看網站更新了沒，不再呼叫 Worker。
  const needMe = [...state.waiting.values()].some(item => item.stage === 'checking');
  await Promise.all([needMe && loadMine(), loadPublished()]);
  if (state.session !== session) return; // 查詢期間登出或過期
  for (const [slot, item] of state.waiting) {
    // 這次沒讀到清單或網站資料就不下結論，下次再看。
    if (!state.me || !state.published) break;
    const entry = state.me.entries.find(one => one.slot === slot);
    item.stage = submissionStage(item, entry, publishedAt(slot));
    if (item.stage === 'done') {
      state.waiting.delete(slot);
      state.result = item.removing ? { ok: true, message: '已從列表移除。' }
        : { ok: true, message: `「${entry.character}」已上榜，網站上是最新的內容。`, link: `./#e-${idOf(slot).replace('/', '-')}` };
    } else if (item.stage === 'rejected') {
      state.waiting.delete(slot);
      state.result = { ok: false, message: `「${entry.character || '這份配裝'}」沒有通過檢查：${entry.reason}` };
    }
  }
  if (pollCount >= POLL_SECONDS.length) for (const item of state.waiting.values()) item.slow = true;
  renderMine();
  renderCheck();
  schedulePoll();
}

document.addEventListener('visibilitychange', () => { if (!document.hidden && pollDue) poll(); });

async function loadMine() {
  if (!state.session || !CONFIG.apiBase) return;
  const { session } = state;
  try {
    const me = await call('/api/me');
    if (state.session !== session) return;
    state.me = me;
    state.meError = '';
  } catch (error) {
    if (state.session !== session) return;
    state.meError = error.message; // 保留上次讀到的清單
  }
  renderMine();
  renderMatch();
}

/** 打開頁面時：讀清單與網站現況；若有還在檢查的投稿，接著追蹤。 */
async function openMine() {
  await Promise.all([loadMine(), loadPublished()]);
  if (!state.session) return;
  for (const entry of state.me?.entries ?? []) if (entry.status === 'pending' && !state.waiting.has(entry.slot)) track(entry.slot);
}

function checkContent(content) {
  const { errors, loadout } = parseUpload(content);
  // 送出換算後的單一配裝，不送原始檔：命名配置檔裡的配置名稱與比較基準不離開玩家的瀏覽器。
  return { errors, loadout, content: loadout && JSON.stringify(loadout) };
}

async function chooseFile(file) {
  state.check = null;
  state.result = null;
  if (file) {
    if (file.size > LIMITS.maxBytes) state.check = { errors: [`檔案超過 ${LIMITS.maxBytes / 1024} KB。如果是「匯出全部配置」的檔案，請改用「匯出所選配置」。`] };
    else {
      try { state.check = checkContent(await file.text()); } catch { state.check = { errors: ['讀不到這個檔案，請重新選擇。'] }; }
    }
  }
  renderCheck();
}

async function submit(form) {
  state.busy = true;
  state.result = null;
  renderCheck();
  try {
    if (!state.published) await loadPublished();
    const keep = !state.check && canKeepLoadout();
    const result = await call('/api/submit', {
      method: 'POST',
      body: JSON.stringify({
        ...(keep ? {} : { content: state.check.content }),
        character: cleanText(form.elements.character.value, LIMITS.maxCharacterLength),
        label: cleanText(form.elements.label.value, LIMITS.maxLabelLength),
        hideDetails: form.elements.hideDetails.checked,
      }),
    });
    state.result = { ok: true, message: result.status === 'updated' ? '已更新審核中的投稿。' : '已送出，通常 2 分鐘內上榜。這個頁面會自動更新進度，不用重新整理。' };
    state.check = null;
    state.target = null;
    form.reset();
    renderTarget();
    renderMatch();
    track(result.slot);
    loadMine();
  } catch (error) {
    state.result = { ok: false, message: error.unreachable ? `${error.message}這次可能已經送達，請先看下方「我的配裝」再決定要不要重送。` : error.message, details: error.details };
    if (error.unreachable) loadMine();
  }
  state.busy = false;
  renderCheck();
}

async function remove(entry, button) {
  // 瀏覽器的確認對話框在部分環境不能用，所以改成「再按一次確認」。
  if (button.dataset.armed !== 'yes') { button.dataset.armed = 'yes'; button.textContent = '確定刪除？'; return; }
  button.disabled = true;
  try {
    await call(`/api/entries/${encodeURIComponent(entry.slot)}`, { method: 'DELETE' });
    state.result = { ok: true, message: '已送出刪除請求，通常 2 分鐘內會從列表移除。' };
    track(entry.slot, true);
  } catch (error) {
    state.result = { ok: false, message: error.message };
  }
  shownMine = ''; // 強制重畫，把按鈕還原
  await loadMine();
  renderCheck();
}

/** 「我的配裝」的更新按鈕：把角色名稱、備註、公開設定帶進上方表單。 */
function startUpdate(entry) {
  const form = document.querySelector('form.upload');
  if (!form) return;
  state.target = entry;
  state.result = null;
  form.elements.character.value = entry.character;
  form.elements.label.value = entry.label;
  form.elements.hideDetails.checked = entry.hidden === true;
  renderTarget();
  renderMatch();
  renderCheck();
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  form.elements.file.focus({ preventScroll: true });
}

/** 角色名稱或備註被改成別的，就不再是更新那一份。 */
function checkTarget(form) {
  if (state.target && !(sameText(form.elements.character.value, state.target.character) && sameText(form.elements.label.value, state.target.label))) {
    state.target = null;
    renderTarget();
    renderCheck();
  }
}

/** 送出前先說明這次是更新哪一份，或份數已滿，不必等伺服器退回才知道。 */
function renderMatch() {
  const box = $('match');
  if (!box) return;
  const { character, label } = document.querySelector('form.upload').elements;
  const entries = state.me?.entries ?? [];
  const same = entries.find(entry => sameText(entry.character, character.value) && sameText(entry.label, label.value));
  const used = entries.filter(entry => entry.live || entry.status === 'pending').length;
  let text = '';
  if (cleanText(character.value, 64) && !state.target) {
    if (same) text = '你已經有這個角色名稱與備註的配裝，送出後會更新那一份。';
    else if (state.me && used >= state.me.maxSlots) text = `你已經有 ${used} 份配裝，不能再新增。請先刪除一份，或用相同的角色名稱與備註更新。`;
  }
  if (box.textContent !== text) box.textContent = text;
  box.hidden = !text;
}

function renderTarget() {
  const box = $('target');
  if (!box) return;
  const { target } = state;
  const file = document.querySelector('form.upload')?.elements.file;
  box.hidden = !target;
  if (!target) return box.replaceChildren();
  box.replaceChildren(
    h('div', {}, h('strong', {}, `正在更新：${target.character || '（未命名）'}`), target.label && `　${target.label}`),
    h('div', { class: 'muted' }, canKeepLoadout()
      ? '可以選新的配裝檔；不選檔案的話，只會套用下面的「不公開詳細數值」設定，配裝內容維持原樣。'
      : '這份配裝目前沒有可沿用的內容，請選擇檔案重新上傳。'),
    h('button', { class: 'btn link', type: 'button', onclick: () => { state.target = null; document.querySelector('form.upload')?.reset(); state.check = null; renderTarget(); renderMatch(); renderCheck(); } }, '取消更新'));
}

// ---------- 畫面 ----------

function renderAccount() {
  if (!state.session) return $('account').replaceChildren();
  const avatar = h('div', { class: 'avatar small', 'aria-hidden': 'true' }, h('span', {}, [...state.session.name][0]?.toUpperCase() ?? '?'));
  if (AVATAR_PATTERN.test(state.session.avatar)) {
    const image = h('img', { alt: '', referrerPolicy: 'no-referrer', onload: () => avatar.classList.add('has-image'), onerror: () => image.remove() });
    image.src = state.session.avatar;
    avatar.append(image);
  }
  return $('account').replaceChildren(avatar, h('span', { class: 'handle' }, state.session.name),
    h('button', { class: 'btn link', type: 'button', onclick: logout }, '登出'));
}

/** 檔案檢查結果、送出按鈕狀態與結果訊息。表單本身不重繪，已填的角色名稱才不會被洗掉。 */
function renderCheck() {
  const box = $('check');
  if (!box) return;
  const { check, result, busy } = state;
  const parts = [];
  if (check?.errors.length) {
    parts.push(h('div', { class: 'check bad', role: 'alert' }, '這個檔案不能上傳：', h('ul', {}, check.errors.slice(0, 6).map(error => h('li', {}, error)))));
  } else if (check) {
    parts.push(h('div', { class: 'check ok', role: 'status' }, `${check.restored ? '已帶回登入前選的檔案。' : ''}格式正確：職業 ${check.loadout.Job}，${Object.keys(check.loadout.values).length} 個欄位。`));
  }
  if (result) {
    parts.push(h('div', { class: `check ${result.ok ? 'ok' : 'bad'}`, role: result.ok ? 'status' : 'alert' }, result.message,
      result.link && h('a', { href: result.link }, '看我的配裝'),
      result.details && h('ul', {}, result.details.map(detail => h('li', {}, detail)))));
  }
  box.replaceChildren(...parts);
  // 檔案已經讀好（含重新登入後帶回的）或可沿用舊內容時，不要求再選一次。
  document.querySelector('form.upload').elements.file.required = !canKeepLoadout() && !check?.content;
  const button = $('send');
  const keep = !check && canKeepLoadout();
  button.disabled = busy || (keep ? false : (!check || check.errors.length > 0));
  button.textContent = busy ? '送出中…' : keep ? '只更新公開設定' : state.target ? '送出更新' : '送出審核';
}

function renderForm() {
  if (!CONFIG.apiBase) {
    return $('upload').replaceChildren(h('p', { class: 'muted' }, '這個站台還沒有接上登入服務（config.js 的 apiBase 未設定），暫時無法上傳。'));
  }
  if (!state.session) {
    return $('upload').replaceChildren(
      h('p', { class: 'muted' }, '上傳前請先登入。登入只用來確認你的 Discord 帳號（名稱與頭像），不會取得其他權限。'),
      h('div', { class: 'actions' }, h('a', { class: 'btn discord', href: loginUrl('upload') }, '用 Discord 登入')));
  }
  $('upload').replaceChildren(
    h('form', { class: 'upload', onsubmit: event => { event.preventDefault(); submit(event.currentTarget); }, oninput: event => { checkTarget(event.currentTarget); renderMatch(); } },
      h('div', { id: 'target', class: 'target', hidden: true }),
      h('div', { class: 'field' }, h('label', { for: 'character' }, '角色名稱（遊戲內 ID）'),
        h('input', { id: 'character', name: 'character', type: 'text', maxLength: LIMITS.maxCharacterLength, required: true, autocomplete: 'off' })),
      h('div', { class: 'field' }, h('label', { for: 'file' }, '配裝檔案（配裝模擬器匯出的 .json）', h('span', { class: 'drop-hint' }, '，也可以直接把檔案拖進這個頁面')),
        h('input', { id: 'file', name: 'file', type: 'file', accept: '.json,application/json', required: true, onchange: event => chooseFile(event.target.files[0]) })),
      h('div', { class: 'field' }, h('label', { for: 'label' }, '備註（選填；同一個角色想放第二份配裝時用來區分，例如「襲擊戰用」）'),
        h('input', { id: 'label', name: 'label', type: 'text', maxLength: LIMITS.maxLabelLength })),
      h('div', { class: 'field toggle' },
        h('label', {}, h('input', { id: 'hideDetails', name: 'hideDetails', type: 'checkbox' }), ' 不公開詳細數值'),
        h('span', { class: 'muted' }, 'Dashboard 上只顯示分數（八雲_Calc 與 KR_Calc）；攻擊力、角色數值、裝備等細節不會顯示。注意：原始配裝檔仍會存放在公開的 GitHub 儲存庫，懂得查看的人還是看得到。之後想改，在下方「我的配裝」按「更新」即可。')),
      h('p', { id: 'match', class: 'muted', role: 'status', hidden: true }),
      h('div', { id: 'check', class: 'upload' }),
      h('p', { class: 'muted' }, `會連同你的 Discord 使用者名稱（${state.session.name}）與頭像一起公開顯示。`),
      h('div', { class: 'actions' }, h('button', { id: 'send', class: 'btn primary', type: 'submit', disabled: true }, '送出審核'))));
  state.target = null;
  restoreDraft(document.querySelector('form.upload'));
  renderTarget();
  renderMatch();
  return renderCheck();
}

let shownMine = '';

function renderMine() {
  const entries = state.me?.entries ?? [];
  const view = JSON.stringify([!!state.session, state.me, state.meError, [...state.waiting]]);
  if (view === shownMine) return; // 沒有變化就不重畫，自動更新才不會打斷「確定刪除？」
  shownMine = view;
  $('mine-panel').hidden = !state.session || !(entries.length || state.meError);
  const failed = state.meError && h('div', { class: 'check bad', role: 'alert' }, `目前讀不到最新狀態：${state.meError}`,
    h('div', {}, h('button', { class: 'btn', type: 'button', onclick: openMine }, '再試一次')));
  if (!entries.length) {
    $('mine-title').textContent = '我的配裝';
    return $('mine').replaceChildren(...(failed ? [failed] : []));
  }
  const used = entries.filter(entry => entry.live || entry.status === 'pending').length;
  $('mine-title').textContent = `我的配裝（${used} / ${state.me.maxSlots}）`;
  $('mine').replaceChildren(...(failed ? [failed] : []), h('ul', { class: 'mine-list' }, entries.map(entry => h('li', {},
    h('div', { class: 'mine-entry' },
      h('span', {}, h('strong', {}, entry.character || '（未命名）'), entry.label && h('span', { class: 'muted' }, `　${entry.label}`), ' ',
        h('span', { class: `status ${updating(entry) ? 'pending' : entry.status}` }, updating(entry) ? '網站更新中' : STATUS_TEXT[entry.status] ?? entry.status),
        entry.hidden && h('span', { class: 'status' }, '不公開細節'),
        entry.status !== 'live' && entry.live && h('span', { class: 'muted' }, '（舊版仍在榜上）')),
      entry.status === 'rejected' && h('span', { class: 'reason' }, `原因：${entry.reason}`),
      state.waiting.get(entry.slot)?.slow ? h('span', { class: 'muted' }, '這次比平常久，已停止自動更新，請晚點重新整理再看。')
        : entry.status === 'pending' && h('span', { class: 'muted' }, state.waiting.get(entry.slot)?.removing ? '刪除處理中，通常 2 分鐘內完成。' : '自動檢查中，通常 2 分鐘內上榜。'),
      updating(entry) && h('span', { class: 'muted' }, '已通過檢查，約 1 分鐘內會顯示在網站上。')),
    h('div', { class: 'actions' },
      h('button', { class: 'btn link', type: 'button', onclick: () => startUpdate(entry) }, '更新'),
      entry.live && h('button', { class: 'btn link', type: 'button', onclick: event => remove(entry, event.currentTarget) }, '刪除'))))));
}

/** 已通過檢查，但網站還沒換成新內容。 */
const updating = entry => entry.status === 'live' && state.waiting.get(entry.slot)?.stage === 'publishing';

// ---------- 拖放檔案 ----------

const hasFiles = event => event.dataTransfer?.types.includes('Files');
document.addEventListener('dragover', event => {
  if (!hasFiles(event)) return;
  event.preventDefault(); // 沒有表單時也擋下，否則瀏覽器會離開這頁去打開檔案
  document.body.classList.toggle('dropping', !!$('file'));
});
document.addEventListener('dragleave', event => { if (!event.relatedTarget) document.body.classList.remove('dropping'); });
document.addEventListener('drop', event => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  document.body.classList.remove('dropping');
  const input = $('file');
  if (!input || state.busy) return;
  if (event.dataTransfer.files.length !== 1) {
    state.check = { errors: ['一次只能放一個檔案。'] };
    renderCheck();
    return;
  }
  input.files = event.dataTransfer.files;
  chooseFile(input.files[0]);
});

function render() {
  renderAccount();
  renderForm();
  renderMine();
}

applyArt();
$('calculator-link').href = CONFIG.calculatorUrl;
$('max-slots').textContent = LIMITS.maxSlotsPerOwner;
const restored = restoreSession();
state.session = restored.session;
showNotice(restored.loginError);
render();
openMine();
