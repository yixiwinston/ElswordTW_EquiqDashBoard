// 匯出格式檢查（site/lib/dash-format.js 的 validateLoadout）：v3／v4／v5 都要收，版本與 schemaVersion 要配對。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { LIMITS, parseUpload, validateLoadout } from '../../site/lib/dash-format.js';

// v4／v5 的封裝：重複文字放進 strings，values 以 [索引] 參照。
const archive = (formatVersion, schemaVersion, extra = {}) => ({
  format: 'damage-calculator-loadout', formatVersion, schemaVersion, fieldMapVersion: 1, valueCodecVersion: 1,
  strings: ['Dogma', 'DaB'], Job: 'DaB', values: { 4: [0], 23: [1], 9: 1224876114 },
  lowerwearAlternativeEnabled: false, masterBeastSpiritStoneColor: '黃', petSkillAttackEnabled: true,
  nutProtectionPotionEnabled: false, nephronRaidEnabled: false, transcendenceSkillDamageSharePct: 100, ...extra,
});

test('v3：舊版匯出（fixture）仍然通過', async () => {
  const entry = JSON.parse(await readFile(new URL('./fixtures/Dash_main.json', import.meta.url), 'utf8'));
  assert.deepEqual(validateLoadout(entry.loadout ?? entry), []);
});

test('v4：schemaVersion 3 通過', () => {
  assert.deepEqual(validateLoadout(archive(4, 3)), []);
});

test('v5：schemaVersion 4 通過', () => {
  assert.deepEqual(validateLoadout(archive(5, 4)), []);
});

test('版本與 schemaVersion 必須配對', () => {
  assert.ok(validateLoadout(archive(5, 3)).some(message => message.includes('schemaVersion')));
  assert.ok(validateLoadout(archive(4, 4)).some(message => message.includes('schemaVersion')));
  assert.ok(validateLoadout(archive(5, undefined)).some(message => message.includes('schemaVersion')));
});

test('未知的版本仍然拒絕', () => {
  assert.ok(validateLoadout(archive(6, 5)).length > 0);
  assert.ok(validateLoadout(archive(99, 4)).length > 0);
});

test('制壓稱號：布林值通過，其他型別拒絕', () => {
  assert.deepEqual(validateLoadout(archive(5, 4, { suppressionTitleEnabled: true })), []);
  assert.ok(validateLoadout(archive(5, 4, { suppressionTitleEnabled: 'yes' })).length > 0);
});

test('v5：字典索引超出範圍或夾帶未知欄位會被拒絕', () => {
  assert.ok(validateLoadout(archive(5, 4, { values: { 4: [9] } })).length > 0);
  assert.ok(validateLoadout(archive(5, 4, { surprise: 1 })).some(message => message.includes('不支援的欄位')));
});

// 「匯出所選配置」的檔案：快照放在 snapshots，profiles[0].loadout 是索引；baseline 是比較基準。
const profileFile = (extra = {}) => {
  const { format, formatVersion, fieldMapVersion, valueCodecVersion, strings, ...snapshot } = archive(5, 4);
  return {
    format: 'damage-calculator-profile', version: 3, schemaVersion: 1, fieldMapVersion, valueCodecVersion, strings, activeProfileId: null,
    snapshots: [snapshot, { base: 0, set: { 4: 'title-x' }, remove: [] }],
    profiles: [{ id: 'p1', name: '不公開的配置名稱', loadout: 0, baseline: 1, createdAt: '2026-12-04T16:42:06.135Z', updatedAt: '2026-12-20T11:32:33.863Z' }], ...extra,
  };
};
const upload = file => parseUpload(JSON.stringify(file));

test('匯出所選配置：換成單一配裝，名稱與比較基準不帶走', () => {
  const { errors, loadout } = upload(profileFile());
  assert.deepEqual(errors, []);
  assert.deepEqual(loadout, archive(5, 4));
  assert.deepEqual(upload(loadout).errors, []);
});

test('匯出所選配置：舊的 version 2 對應 v4', () => {
  const file = profileFile({ version: 2 });
  file.snapshots[0].schemaVersion = 3;
  const { errors, loadout } = upload(file);
  assert.deepEqual(errors, []);
  assert.equal(loadout.formatVersion, 4);
  assert.ok(upload(profileFile({ version: 2 })).errors.some(message => message.includes('schemaVersion')));
});

test('匯出全部配置：只有一份可以收，多份請玩家改用匯出所選配置', () => {
  assert.deepEqual(upload(profileFile({ format: 'damage-calculator-profiles' })).errors, []);
  const { profiles } = profileFile();
  const many = upload(profileFile({ format: 'damage-calculator-profiles', profiles: [...profiles, ...profiles] }));
  assert.match(many.errors[0], /2 份配置.*匯出所選配置/);
  assert.equal(many.loadout, undefined);
});

test('命名配置檔：損壞、未知版本或夾帶內容都會被拒絕', () => {
  for (const extra of [{ version: 4 }, { version: 'toString' }, { schemaVersion: 2 }, { snapshots: null }, { profiles: [] }, { profiles: [null] }, { profiles: [{ loadout: 9 }] }, { profiles: [{ loadout: '0' }] }, { profiles: [{ loadout: 1 }] }, { strings: undefined }, { strings: ['<b>', 'x'] }]) {
    assert.ok(upload(profileFile(extra)).errors.length > 0, JSON.stringify(extra));
  }
  const file = profileFile();
  file.snapshots[0].surprise = 1;
  assert.ok(upload(file).errors.some(message => message.includes('不支援的欄位')));
});

test('電路板多列資料可以超過一般字數，其他長文字仍然拒絕', () => {
  const rows = count => JSON.stringify(Array.from({ length: count }, () => ({ attribute: '單技傷%', percentageValue: 0.06 })));
  assert.ok(rows(3).length > LIMITS.maxStringLength);
  assert.deepEqual(validateLoadout(archive(5, 4, { values: { 294: rows(3) } })), []);
  assert.deepEqual(validateLoadout(archive(5, 4, { strings: [rows(3)], values: { 294: [0], 297: [0] } })), []);
  const long = 'x'.repeat(80);
  for (const bad of [long, `["${long}"]`, rows(60), JSON.stringify([{ attribute: long, percentageValue: 0 }]),
    JSON.stringify([{ attribute: '單技傷%', percentageValue: 9, }, { attribute: '單技傷%', percentageValue: 0 }]),
    JSON.stringify([{ attribute: '單技傷%', percentageValue: 0, note: long }]), `[${' '.repeat(80)}]`, `[${'['.repeat(80)}`]) {
    assert.ok(validateLoadout(archive(5, 4, { values: { 294: bad } })).length > 0, bad);
  }
});

test('匯出時間 updatedAt：格式正確就拿掉，不進 repo；格式不對照樣拒絕', () => {
  const { errors, loadout } = upload(archive(5, 4, { updatedAt: '2026-12-29T16:00:00.000Z' }));
  assert.deepEqual(errors, []);
  assert.deepEqual(loadout, archive(5, 4));
  for (const updatedAt of ['<b>', 5, null, { a: 1 }]) assert.ok(upload(archive(5, 4, { updatedAt })).errors.length > 0);
});

test('超越技能占比：可到兩位小數，超出範圍或更多位數會被拒絕', () => {
  for (const share of [0, 60, 62.5, 33.33, 100]) assert.deepEqual(validateLoadout(archive(5, 4, { transcendenceSkillDamageSharePct: share })), []);
  for (const share of [-1, 100.01, 1.234, '60', null]) assert.ok(validateLoadout(archive(5, 4, { transcendenceSkillDamageSharePct: share })).length > 0);
});
