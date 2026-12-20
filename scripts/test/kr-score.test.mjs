// KR_Calc 分數的單元測試（不需要計算機）。期望值都是把同樣內容填進試算表 ver.3.0.25 後讀到的結果。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLASS_DATA } from '../lib/kr-score-data.mjs';
import { readCells, scoreInput } from '../lib/kr-score.mjs';
import { ADVANCED, CLASSES, MAIN } from '../lib/sheet-convert.mjs';

const cells = (main, strong) => [
  ...Object.entries(main).map(([cell, value]) => ({ sheet: MAIN, cell, value })),
  { sheet: ADVANCED, cell: 'B6', value: strong }, { sheet: ADVANCED, cell: 'B7', value: 100 - strong },
];
const near = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}`);

// 試算表範本自帶的內容（페이탈 팬텀，強烈：超越 15：85）。
const TEMPLATE = {
  C6: '페이탈 팬텀', I8: '네블론 레이드 : 글리터 보스', L11: '체인지', L15: '미사용',
  C11: 170165, C12: 233065, C13: 56379, C14: 60, C15: 18, C17: 86.4, C18: 191.5, C19: 65.88, C20: 60, C21: 208.7, C22: 102.7,
  C24: 45, C25: 45, C26: 48.5, C27: 0, C29: 103, C30: 133, C31: 32, C32: 32, C33: 118, C34: 0,
  H11: 10, H12: 0, H13: 0, H15: '사용', H16: '이상',
  F17: '격려 재사용 시간 감소', H17: 15, F18: '격려 재사용 시간 감소', H18: 15,
  D20: '마법 공격력 (%)', H20: 5, D21: '크리티컬 데미지', H21: 5, D22: '스킬 데미지', H22: 5,
  J17: '엘 하우스(강화)', J18: '천상의 디저트파티', J19: '사용', J20: '투지의 물약', J21: '적용2-녹엑사 (팟모스뎀, 팟물마 10)',
  J22: '미적용', J23: '아리엘의 스페셜 기프트 마크', G24: 'Dogma', G25: '압도', G27: '침식된 가시뿔', G28: '정예 글리터의 안면갑',
  G29: '거울 세계의 조각', G30: '글리터의 훈장', G32: '황색', G33: '엑사&네블론 - 연산', G34: '유수', H34: '유니크',
  J26: '사룡무', L26: 12, J27: '네블론', L27: 12, J28: '네블론', L28: 11, J29: '네블론', L29: 12, J30: '네블론', L30: 11,
  J31: '하이퍼 [오버플로우]', L31: 6, J32: '하이퍼 [엑셀레이션]', L32: 6,
  J33: '해당사항 없음', L33: '해당사항 없음', J34: '해당사항 없음', L34: '해당사항 없음',
};

test('試算表範本：分數、傷害指數與基準分母都一致', () => {
  const { score, own, base } = scoreInput(readCells(cells(TEMPLATE, 15)));
  near(score, 423411783.9, 0.1);
  near(own.index, 444051900.3, 0.1);
  near(base.index, 425969921.2, 0.1);
});

test('另一個職業（Code: Antithese，物理、無內布隆）與試算表一致', () => {
  const { score } = scoreInput(readCells(cells({
    ...TEMPLATE, C6: '코드:안티테제', I8: '네블론 레이드 : 일반 보스', L11: '',
    C11: 118916, C12: 162002, C13: 42197.4, C14: 56, C15: 8, C17: 95.8, C18: 215.5, C19: 67, C20: 55.2, C21: 181, C22: 48.5,
    C24: 20.05, C25: 19, C26: 27.5, C29: 90, C30: 120.7, C33: 108.5,
    D20: '물리 공격력 (%)', J17: '수색대원의 결의', G27: '마에스트로 헤일로', G28: '바리욘의 털장식', G30: '해당사항 없음',
    L26: 11, ...Object.fromEntries([27, 28, 29, 30].flatMap(row => [[`J${row}`, '엑사스케일'], [`L${row}`, 11]])),
    J31: '해당사항 없음', J32: '해당사항 없음',
  }, 0)));
  near(score, 98014089, 1);
});

test('每個可轉換的職業都有參數，也算得出合理的分數', () => {
  for (const [name] of Object.values(CLASSES)) {
    assert.ok(Object.hasOwn(CLASS_DATA, name), name);
    const { score } = scoreInput(readCells(cells({ ...TEMPLATE, C6: name, L11: ['룬 마스터', '페이탈 팬텀'].includes(name) ? '체인지' : '' }, 0)));
    assert.ok(score > 1e8 && score < 1e9, `${name} ${score}`);
  }
});

test('不認得的選項會報錯，不會默默當成沒有效果', () => {
  for (const [cell, value] of [['G24', '없는 칭호'], ['I8', '?'], ['J31', '?'], ['C11', undefined], ['G30', '?'], ['H34', '?']]) {
    assert.throws(() => scoreInput(readCells(cells({ ...TEMPLATE, [cell]: value }, 0))), /KR_Calc/);
  }
});
