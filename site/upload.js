// 上傳頁：確認 Discord 登入後，填角色名稱、選計算機匯出的 JSON（檔名不限）送出，並管理自己已上傳的配裝。
import { CONFIG } from './config.js';
import { $, api, applyArt, clearSession, h, loginUrl, restoreSession } from './lib/common.js';
import { AVATAR_PATTERN, LIMITS, cleanText, parseUpload } from './lib/dash-format.js';

const STATUS_TEXT = { live: '已上榜', pending: '審核中', rejected: '被退回' };
const state = {
  session: null,
  me: null,                 // { entries: [{ slot, character, label, live, status, reason }], maxSlots }
  check: null,              // 目前選的檔案的檢查結果
  busy: false,
  result: null,             // 最近一次送出／刪除的結果訊息
  target: null,             // 按「更新」選中的既有配裝；角色名稱或備註改掉就取消
};

const sameText = (a, b) => cleanText(a, 64).toLowerCase() === cleanText(b, 64).toLowerCase();
/** 更新既有配裝且它目前有內容（上榜或審核中）時，可以不選檔案、只改公開設定。 */
const canKeepLoadout = () => !!state.target && (state.target.live || state.target.status === 'pending');

const call = (path, options) => api(state.session, path, options, logout);

function logout() {
  clearSession();
  state.session = null;
  state.me = null;
  render();
}

async function loadMine() {
  if (!state.session || !CONFIG.apiBase) return;
  try { state.me = await call('/api/me'); } catch { state.me = null; }
  renderMine();
}

async function chooseFile(file) {
  state.check = null;
  state.result = null;
  if (file) {
    if (file.size > LIMITS.maxBytes) state.check = { errors: [`檔案超過 ${LIMITS.maxBytes / 1024} KB。如果是「匯出全部配置」的檔案，請改用「匯出所選配置」。`] };
    else {
      const content = await file.text();
      const { errors, loadout } = parseUpload(content);
      // 送出換算後的單一配裝，不送原始檔：命名配置檔裡的配置名稱與比較基準不離開玩家的瀏覽器。
      state.check = { errors, loadout, content: loadout && JSON.stringify(loadout) };
    }
  }
  renderCheck();
}

async function submit(form) {
  state.busy = true;
  state.result = null;
  renderCheck();
  try {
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
    state.result = { ok: true, message: result.status === 'updated' ? '已更新審核中的投稿。' : '已送出。系統會自動檢查，結果會顯示在下方「我的配裝」。' };
    state.check = null;
    state.target = null;
    form.reset();
    renderTarget();
    loadMine();
  } catch (error) {
    state.result = { ok: false, message: error.message, details: error.details };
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
    state.result = { ok: true, message: '已送出刪除請求，幾分鐘後會從列表移除。' };
  } catch (error) {
    state.result = { ok: false, message: error.message };
  }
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

function renderTarget() {
  const box = $('target');
  if (!box) return;
  const { target } = state;
  const file = document.querySelector('form.upload')?.elements.file;
  if (file) file.required = !canKeepLoadout();
  box.hidden = !target;
  if (!target) return box.replaceChildren();
  box.replaceChildren(
    h('div', {}, h('strong', {}, `正在更新：${target.character || '（未命名）'}`), target.label && `　${target.label}`),
    h('div', { class: 'muted' }, canKeepLoadout()
      ? '可以選新的配裝檔；不選檔案的話，只會套用下面的「不公開詳細數值」設定，配裝內容維持原樣。'
      : '這份配裝目前沒有可沿用的內容，請選擇檔案重新上傳。'),
    h('button', { class: 'btn link', type: 'button', onclick: () => { state.target = null; document.querySelector('form.upload')?.reset(); renderTarget(); renderCheck(); } }, '取消更新'));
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
    parts.push(h('div', { class: 'check ok', role: 'status' }, `格式正確：職業 ${check.loadout.Job}，${Object.keys(check.loadout.values).length} 個欄位。`));
  }
  if (result) {
    parts.push(h('div', { class: `check ${result.ok ? 'ok' : 'bad'}`, role: result.ok ? 'status' : 'alert' }, result.message,
      result.details && h('ul', {}, result.details.map(detail => h('li', {}, detail)))));
  }
  box.replaceChildren(...parts);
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
    h('form', { class: 'upload', onsubmit: event => { event.preventDefault(); submit(event.currentTarget); }, oninput: event => checkTarget(event.currentTarget) },
      h('div', { id: 'target', class: 'target', hidden: true }),
      h('div', { class: 'field' }, h('label', { for: 'character' }, '角色名稱（遊戲內 ID）'),
        h('input', { id: 'character', name: 'character', type: 'text', maxLength: LIMITS.maxCharacterLength, required: true, autocomplete: 'off' })),
      h('div', { class: 'field' }, h('label', { for: 'file' }, '配裝檔案（配裝模擬器匯出的 .json）'),
        h('input', { id: 'file', name: 'file', type: 'file', accept: '.json,application/json', required: true, onchange: event => chooseFile(event.target.files[0]) })),
      h('div', { class: 'field' }, h('label', { for: 'label' }, '備註（選填；同一個角色想放第二份配裝時用來區分，例如「襲擊戰用」）'),
        h('input', { id: 'label', name: 'label', type: 'text', maxLength: LIMITS.maxLabelLength })),
      h('div', { class: 'field toggle' },
        h('label', {}, h('input', { id: 'hideDetails', name: 'hideDetails', type: 'checkbox' }), ' 不公開詳細數值'),
        h('span', { class: 'muted' }, 'Dashboard 上只顯示分數（八雲_Calc 與 KR_Calc）；攻擊力、角色數值、裝備等細節不會顯示。注意：原始配裝檔仍會存放在公開的 GitHub 儲存庫，懂得查看的人還是看得到。之後想改，在下方「我的配裝」按「更新」即可。')),
      h('div', { id: 'check', class: 'upload' }),
      h('p', { class: 'muted' }, `會連同你的 Discord 使用者名稱（${state.session.name}）與頭像一起公開顯示。`),
      h('div', { class: 'actions' }, h('button', { id: 'send', class: 'btn primary', type: 'submit', disabled: true }, '送出審核'))));
  state.target = null;
  renderTarget();
  return renderCheck();
}

function renderMine() {
  const entries = state.me?.entries ?? [];
  $('mine-panel').hidden = !state.session || !entries.length;
  if (!entries.length) return;
  const used = entries.filter(entry => entry.live || entry.status === 'pending').length;
  $('mine-title').textContent = `我的配裝（${used} / ${state.me.maxSlots}）`;
  $('mine').replaceChildren(h('ul', { class: 'mine-list' }, entries.map(entry => h('li', {},
    h('div', { class: 'mine-entry' },
      h('span', {}, h('strong', {}, entry.character || '（未命名）'), entry.label && h('span', { class: 'muted' }, `　${entry.label}`), ' ',
        h('span', { class: `status ${entry.status}` }, STATUS_TEXT[entry.status] ?? entry.status),
        entry.hidden && h('span', { class: 'status' }, '不公開細節'),
        entry.status !== 'live' && entry.live && h('span', { class: 'muted' }, '（舊版仍在榜上）')),
      entry.status === 'rejected' && h('span', { class: 'reason' }, `原因：${entry.reason}`),
      entry.status === 'pending' && h('span', { class: 'muted' }, '通過檢查後幾分鐘內會出現在列表。')),
    h('div', { class: 'actions' },
      h('button', { class: 'btn link', type: 'button', onclick: () => startUpdate(entry) }, '更新'),
      entry.live && h('button', { class: 'btn link', type: 'button', onclick: event => remove(entry, event.currentTarget) }, '刪除'))))));
}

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
$('notice').textContent = restored.loginError;
$('notice').hidden = !restored.loginError;
render();
loadMine();
