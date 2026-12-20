// 試算表轉換規則的單元測試（不需要計算機）。規則說明見 docs/SHEET-CONVERT.md。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ADVANCED, MAIN, convertToSheet } from '../lib/sheet-convert.mjs';

const stat = (total, sources = {}) => ({ total, sources: Object.entries(sources).map(([sourceId, valuePct]) => ({ sourceId, valuePct })) });
const part = (name, extra = {}) => ({ name, type: null, enhancement: 'Lv.11', magazine: null, magazineLevel: null, ...extra });

function source(extra = {}) {
  return {
    job: 'BR',
    attack: { type: 'magical', power: 138540, max: 190161, weapon: 50692.8 },
    stats: {}, strongerPct: 42.1, heatPct: 43.3,
    criticalTierRate: raw => raw / 100, extremizationTierRate: raw => raw / 100,
    stage: { adapt: 95, critRatePenalty: 30 }, nephronRaid: true, transcendenceShare: 100, classSkills: {},
    cooldownPct: null, suppressionTitle: false,
    engravings: [1, 2, 3].map(() => ({ effect: 'unrelated', value: null })),
    beastStoneColor: '黃', values: {}, armor: ['上衣', '下衣', '手套', '鞋子'].map(name => part(name)),
    ...extra,
  };
}
const read = (result, cell, sheet = MAIN) => result.cells.find(item => item.cell === cell && item.sheet === sheet)?.value;

test('試算表會自己加的效果要先扣掉，其餘照合計', () => {
  const result = convertToSheet(source({ stats: {
    bossDamagePct: stat(200, { 'hunter-instinct': 2.5, 'environment:Effect.Environment': 2, 'class-passive:IM:boss-damage': 20, 'peak-option:Peak.Option': 45 }),
    adaptabilityPct: stat(61, { 'environment:Effect.Environment': 2 }),
    critRatePct: stat(100, { 'environment:Effect.Environment': 5, 'consumable:Effect.Consumable': 30 }),
    cooldownResetPct: stat(26, { 'color-set:藍': 8, 'circuit-board:upper': 18 }),
    critDamagePct: stat(211.5, { 'class-skill-version:DN.FieldPowerConverted': 11.5 }),
    superAdaptabilityPct: stat(12, { '標誌:Effect.Emblem': 3, 'title:Effect.Title': 5 }),
  } }));
  assert.equal(read(result, 'C21'), 175.5);
  assert.equal(read(result, 'C14'), 59);
  assert.equal(read(result, 'C17'), 65);
  assert.equal(read(result, 'C34'), 18);
  assert.equal(read(result, 'C15'), 12);
  assert.equal(read(result, 'C18'), 200);
});

test('強烈：超越照計算機的占比搬，包含預設的 100', () => {
  for (const [share, strong] of [[100, 0], [85, 15], [0, 100]]) {
    const result = convertToSheet(source({ transcendenceShare: share }));
    assert.equal(read(result, 'B4', ADVANCED), true);
    assert.equal(read(result, 'B5', ADVANCED), '強烈／超越技能傷害加成前');
    assert.equal(read(result, 'B6', ADVANCED), strong);
    assert.equal(read(result, 'B7', ADVANCED), share);
  }
});

test('場地依襲擊戰開關與減益選擇，找不到時用預設並說明', () => {
  const field = extra => convertToSheet(source(extra), 'ko');
  assert.equal(read(field({}), 'I8'), '네블론 레이드 : 글리터 보스');
  assert.equal(read(field({ nephronRaid: false }), 'I8'), '네블론 레이드 : 일반 보스');
  assert.equal(read(field({ stage: { adapt: '90', critRatePenalty: '40' } }), 'I8'), '도전모드 : 프뤼나움 레이드');
  const unknown = field({ stage: { adapt: 33, critRatePenalty: 7 } });
  assert.equal(read(unknown, 'I8'), 'Default\n(2026-12-13)');
  assert.equal(unknown.notes.length, 1);
});

test('卡匣只用在內布隆部位；沒有等級的填滿級、超級彈匣 I／II 不計入，都要說明', () => {
  const armor = [
    part('上衣', { type: '內布隆', magazine: '戰鬥彈匣Type - IV', magazineLevel: 'Lv.4' }),
    part('下衣', { magazine: '戰鬥彈匣Type - I', magazineLevel: 'Lv.6' }),
    part('手套', { type: '內布隆', magazine: '超級彈匣I', magazineLevel: 'Lv.1' }),
    part('鞋子', { type: '內布隆', magazine: '支援彈匣I', magazineLevel: 'Lv.1' }),
  ];
  const result = convertToSheet(source({ armor }));
  assert.deepEqual(['J31', 'L31'].map(cell => read(result, cell)), ['戰鬥卡匣 IV 型', 4]);
  assert.deepEqual(['J28', 'J32', 'L32'].map(cell => read(result, cell)), ['埃薩斯科爾', '不適用', '不適用']);
  assert.deepEqual(['J33', 'L33'].map(cell => read(result, cell)), ['不適用', '不適用']);
  assert.deepEqual(['J34', 'L34'].map(cell => read(result, cell)), ['支援卡匣 I 型', 6]);
  assert.equal(result.notes.length, 2);
});

test('不在選單裡的裝備填不適用並說明，沒裝備則不提示', () => {
  const result = convertToSheet(source({ values: { faceTop: '亞特瑪頭飾', ring: null } }));
  assert.equal(read(result, 'G27'), '不適用');
  assert.equal(read(result, 'G29'), '不適用');
  assert.equal(result.notes.length, 1);
});

test('巨人靈藥對應祝福巨靈丹，並提示兩邊數值不同', () => {
  const extra = source({ values: { consumable: '巨人靈藥' } });
  assert.equal(read(convertToSheet(extra), 'J18'), '祝福巨靈丹');
  assert.equal(read(convertToSheet(extra, 'ko'), 'J18'), '축복받은 거인화 물약 (영약)');
  assert.equal(convertToSheet(extra).notes.length, 1);
});

test('冷卻減少照計算機合計，上限 35%；舊版計算機沒有資料才用預設', () => {
  const cells = cooldownPct => ['C31', 'C32'].map(cell => read(convertToSheet(source({ cooldownPct })), cell));
  assert.deepEqual(cells(19), [19, 19]);
  assert.deepEqual(cells(41), [35, 35]);
  assert.deepEqual(cells(null), [32, 32]);
});

test('制壓稱號對應壓倒之勢，並扣除試算表會再加的超適應力', () => {
  const stats = { superAdaptabilityPct: stat(16, { 'stage-title:suppression': 3 }) };
  const on = convertToSheet(source({ suppressionTitle: true, stats }));
  assert.deepEqual(['G25', 'C15'].map(cell => read(on, cell)), ['壓倒之勢', 13]);
  assert.equal(read(convertToSheet(source()), 'G25'), '協奏曲');
});

test('刻印石轉成金色雕石；試算表沒有的填不適用，完全沒設定用預設', () => {
  const pairs = result => [20, 21, 22].map(row => [read(result, `D${row}`), read(result, `H${row}`)]);
  const full = convertToSheet(source({
    stats: { bossDamagePct: stat(185, { 'weapon-engraving:3': 5 }) },
    engravings: [{ effect: 'attack', value: 'enhancement' }, { effect: 'critical-damage', value: '4' }, { effect: 'boss-damage', value: '5' }],
  }));
  assert.deepEqual(pairs(full), [['魔法攻擊力(%)·雕刻', '[0.5×強化等級]'], ['致命一擊傷害', 4], ['對頭目傷害', 5]]);
  assert.equal(read(full, 'C21'), 180);
  const partial = convertToSheet(source({
    engravings: [{ effect: null, value: null }, { effect: 'defense-ignore', value: '5' }, { effect: 'all-skill-damage', value: '5' }],
  }));
  assert.deepEqual(pairs(partial), [['不適用', '不適用'], ['不適用', '不適用'], ['技能傷害', 5]]);
  assert.equal(partial.notes.length, 1);
  const none = convertToSheet(source({ engravings: [1, 2, 3].map(() => ({ effect: null, value: null })) }));
  assert.deepEqual(pairs(none), [['魔法攻擊力(%)·雕刻', 5], ['致命一擊傷害', 5], ['技能傷害', 5]]);
  assert.equal(none.cells.find(item => item.cell === 'D20').preset, true);
});

test('職業專屬增益只有烈滅幻影者與符文主宰要填', () => {
  assert.equal(read(convertToSheet(source({ job: 'FP', classSkills: { 'FP.FatalShotConverted': true } })), 'L11'), '[轉換]');
  assert.equal(read(convertToSheet(source({ job: 'FP' })), 'L11'), '一般');
  assert.equal(read(convertToSheet(source()), 'L11'), '');
});

test('同一格不會寫兩次；不認得的職業或語言直接報錯', () => {
  const ids = convertToSheet(source()).cells.map(item => `${item.sheet}!${item.cell}`);
  assert.equal(new Set(ids).size, ids.length);
  assert.throws(() => convertToSheet(source({ job: 'XX' })), /職業/);
  assert.throws(() => convertToSheet(source(), 'en'), /語言/);
});
