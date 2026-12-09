// 匯出格式檢查（site/lib/dash-format.js 的 validateLoadout）：v3／v4／v5 都要收，版本與 schemaVersion 要配對。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { validateLoadout } from '../../site/lib/dash-format.js';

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
