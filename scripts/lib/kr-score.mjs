// KR_Calc 分數：重現「실질전투력 ver.3.0.25」試算表（製作：마음담은편지）的「實戰戰力」。
// 輸入是 convertToSheet(source, 'ko') 的儲存格，等於把同一份內容填進試算表左側。
// 只支援轉換工具會填出的選項；出現不認得的選項就丟出錯誤，不猜數值。
// 分數 = 玩家的傷害指數 ÷ 該職業基準配裝的傷害指數 × 固定係數。說明見 docs/SHEET-CONVERT.md 第 9 節。

import { CLASS_DATA, REF_FIELDS } from './kr-score-data.mjs';
import { convertToSheet, MAIN, ADVANCED } from './sheet-convert.mjs';

const SCORE_SCALE = 406170279;
const CLASS_DEFAULTS = {
  magical: false, supporter: false, hpLinked: false, cooldownCap: 0.35, critUpper: 0, critLower: 0,
  critRaw: 0, critMult: 0, critAdd: 0, critDmgAdd: 0, critHit: 0, maxRaw: 0, maxMult: 0, maxAdd: 0,
  boss: 0, strong: 0, transcend: 0, critDmgMult: 0, hpUpper: 1, hpLower: 1, nonCrit: 0,
};

// 有「一般／轉換」可選的職業。
const CLASS_SKILLS = {
  '룬 마스터': { 일반: { critMult: 0.1, critDmgMult: 0.4 / 3 }, 체인지: { critDmgMult: 0.2 } },
  '페이탈 팬텀': { 일반: { final: 1.2 }, 체인지: { final: 1.2, critRaw: 0.1 } },
};

const NONE = ['해당사항 없음', '미사용', '미적용', '미착용', ''];
const none = Object.fromEntries(NONE.map(name => [name, {}]));
// 道具與增益的效果。final／critDmg 是倍率，其他是加算；raw 為遞減前。
const FACE_TOP = { ...none, '마목의 면류관': { final: 1.1 }, '침식된 가시뿔': { final: 1.1536 },
  '마에스트로 헤일로': { final: 1.1025, critDmg: 1.02 }, '혼의 왕관': { final: 1.05 } };
const FACE_BOTTOM = { ...none, '정예 글리터의 안면갑': { final: 1.06 }, '바리욘의 털장식': { final: 1.05 } };
const RING = { ...none, '거울 세계의 조각': { final: 1.04 }, '온전한 에너지 변환 장치': { final: 1.03 } };
const TITLE = { ...none, 순리: { final: 1.18 }, Dogma: { final: 1.25 } };
const SWITCH_TITLE = { ...none, 콘체르토: { final: 1.2 }, 압도: { final: 1.2, superAdapt: 0.03 } };
const TOWN = { ...none, '엘 하우스(강화)': { critRaw: 0.05, maxRaw: 0.05, boss: 0.02 }, '온천 버프': { critRaw: 0.05, maxRaw: 0.05 },
  '수색대원의 결의': { adapt: 0.02, boss: 0.02 }, '공존의 축제 버프': { adapt: 0.03, final: 1.05 } };
const ELIXIR = { ...none, '천상의 디저트파티': { final: 1.05 }, '적응의 영약': { adapt: 0.03 }, '축복받은 거인화 물약 (영약)': { critRaw: 0.15 } };
const DARK_GATE = { 사용: { final: 1.05 }, 미사용: {} };
const POTION = { ...none, '투지의 물약': { final: 1.3 } };
const EVENT = none;
const MARK = { ...none, '아리엘의 스페셜 기프트 마크': {} };
const ARTIFACT = { ...none, 황색: { final: 1.04, critMult: 1.08, maxMult: 1.08 }, 녹색: { final: 1.04 } };
// party*：隊伍增益，跟玩家自己填的、輔助裝備的取最大值。denominator：試算表對基準分母的修正。
const ARMOR_SET = { ...none, '엑사&네블론 - 연산': { final: 1.2, partyCrit: 0.1 },
  '엑사&네블론 - 순환': { final: 1.12, partyCrit: 0.1, reset: 0.08, acceleration: 1.1 },
  '엑사&네블론 - 복원': { partyAttack: 0.1, restored: true, denominator: 15 / 17 } };
const SUPPORT_GEAR = { ...none, '적용2-녹엑사 (팟모스뎀, 팟물마 10)': { partySkill: 0.1, partyAttack: 0.1 } };
const GRADES = ['유니크', '엘리트', '레어', '일반'];
const ATMA = {
  화염: grade => ({ final: [1.2, 1.16, 1.13, 1.1][grade] }),
  초목: grade => ({ critDmg: [1.3, 1.26, 1.23, 1.2][grade] }),
  유수: grade => ({ final: [1.2, 1.16, 1.13, 1.1][grade], reset: [0.1, 1 / 15, 1 / 24, 1 / 60][grade] }),
};
const FORCE = { 미사용: 0, 유니크: -0.24, 엘리트: -0.21, 레어: -0.18 };

// 場地：[魔界減益, 致命一擊抵抗, 是否為格雷特類首領]
const FIELDS = {
  'Default\n(2026-12-13)': [0.95, 0.3, true],
  '네블론 레이드 : 글리터 보스': [0.95, 0.3, true], '네블론 레이드 : 일반 보스': [0.95, 0.3, false],
  '도전모드 : 프뤼나움 레이드': [0.9, 0.4, false], '도전모드 : 바니미르 레이드 (2던)': [0.9, 0.35, false],
  '심연 레이드 (4던)': [0.9, 0.3, false], '심연 레이드 (2, 3던)': [0.9, 0.2, false], '심연 레이드 (1던)': [0.9, 0.1, false],
  '엘리아노드 (=마계 x)': [0, 0, false], '커스텀 : 마계 디버프 95 지역 (=강철성벽)': [0.95, 0, false],
  ...Object.fromEntries([90, 80, 70, 60, 50, 40, 30, 20, 10].map(pct => [`커스텀 : 마계 디버프 ${pct} 지역`, [pct / 100, 0, false]])),
};

const WEAPONS = ['암귀무', '사룡무'];
const WEAPON_ENHANCEMENT = [0, 1.03, 1.06, 1.09, 1.16, 1.23, 1.3, 1.45, 1.6, 1.75, 2.15, 2.55, 2.95, 3.35];
const ARMOR_TYPES = ['네블론', '엑사스케일'];
const CARTRIDGE_GROUPS = [[/^하이퍼 /, 'hyper'], [/^서포트 /, 'support'], [/^(배틀|클래식) /, 'battle']];
const CARTRIDGE_DAMAGE = [0, 0.005, 0.01, 0.015, 0.02, 0.025, 0.03];
// 加速卡匣：[冷卻減少, 再次發動秒數]，依等級。
const ACCELERATION = [[0, 1], [0.01, 10], [0.015, 9], [0.02, 8], [0.025, 7], [0.03, 5], [0.05, 4]];
const ACCELERATION_SCALE = 3.64;
const SUPPORT_BASE = 0.12;
const MEDAL = { hyper: [1, 1.005, 1.01], support: [1, 1.01, 1.015], battle: [1, 1.005, 1.01] };

// 遞減分段：[遞減前起點, 面板起點, 斜率]，最後一段到頂為 100%。
const CRIT_TIERS = [[0.4, 0.4, 0.8], [0.75, 0.68, 0.6], [1.05, 0.86, 0.4], [1.4, 1, 0]];
const MAXIMIZE_TIERS = [[0.4, 0.4, 0.75], [0.8, 0.7, 0.5], [1.2, 0.9, 0.25], [1.6, 1, 0]];

// 金色雕石：觸發率 25%、每條 85% 有效；攻擊力只算跟職業相同的類型。
const ENGRAVING_RATE = 0.25 * 0.85;
const ENGRAVING_KINDS = {
  '물리 공격력 (%)': 'physical', '마법 공격력 (%)': 'magical', '스킬 데미지': 'skill', '크리티컬 데미지': 'critDmg', '보스 피해': 'boss',
};
const DPS_EFFICIENCY = 0.24;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const product = list => list.reduce((total, value) => total * value, 1);

function choose(table, name, label) {
  if (!Object.hasOwn(table, name)) throw new Error(`KR_Calc：不認得的${label}「${name}」`);
  return table[name];
}
function diminish(raw, tiers) {
  if (raw >= tiers[3][0]) return 1;
  const tier = tiers.findLast(([start]) => raw >= start);
  return tier ? tier[1] + (raw - tier[0]) * tier[2] : raw;
}
function undiminish(rate, tiers) {
  if (rate === 1) return tiers[3][0];
  const tier = tiers.slice(0, 3).findLast(([, shown]) => rate >= shown);
  return tier ? tier[0] + (rate - tier[1]) / tier[2] : rate;
}

/** 面板顯示的武器攻擊力是捨去後的整數，試算表會依強化倍率還原小數。 */
function restoreWeapon(shown, enhancement) {
  const multiplier = WEAPON_ENHANCEMENT[enhancement];
  if (!(shown > 0) || !Number.isInteger(shown) || !multiplier) return shown;
  const base = Math.trunc(shown / multiplier);
  return base * multiplier === shown ? shown : (base + 1) * multiplier;
}

/** 傷害指數。玩家與基準配裝用同一條公式；回傳中間值供測試與試算表逐項比對。 */
export function damageIndex(input) {
  const job = { ...CLASS_DEFAULTS, ...choose(CLASS_DATA, input.job, '職業') };
  const skill = Object.hasOwn(CLASS_SKILLS, input.job) ? choose(CLASS_SKILLS[input.job], input.classSkill, '職業專屬增益') : {};
  const [debuff, critResist, glitterBoss] = choose(FIELDS, input.field, '副本');
  const set = choose(ARMOR_SET, input.armorSet, '套裝');
  const support = choose(SUPPORT_GEAR, input.supportGear, '輔助裝備增益');
  const grade = GRADES.indexOf(input.atmaGrade);
  if (!NONE.includes(input.atma) && grade < 0) throw new Error(`KR_Calc：不認得的亞特瑪等級「${input.atmaGrade}」`);
  const effects = [
    choose(FACE_TOP, input.faceTop, '臉上飾品'), choose(FACE_BOTTOM, input.faceBottom, '臉下飾品'),
    choose(RING, input.ring, '戒指'), choose(TITLE, input.title, '稱號'), choose(SWITCH_TITLE, input.switchTitle, '短暫換上的稱號'),
    choose(TOWN, input.town, '城鎮增益'), choose(ELIXIR, input.elixir, '藥劑增益'), choose(DARK_GATE, input.darkGate, '黑暗之門'),
    choose(POTION, input.potion, '藥水增益'), choose(EVENT, input.event, '活動增益'), choose(MARK, input.mark, '馬克'),
    choose(ARTIFACT, input.artifact, '神器'), set, NONE.includes(input.atma) ? {} : choose(ATMA, input.atma, '亞特瑪')(grade), skill,
  ];
  const sum = key => effects.reduce((total, effect) => total + (effect[key] ?? 0), 0);
  const multiply = key => product(effects.map(effect => effect[key] ?? 1));
  if (!WEAPONS.includes(input.weaponType)) throw new Error(`KR_Calc：不認得的武器「${input.weaponType}」`);
  for (const part of input.armor) if (!ARMOR_TYPES.includes(part.type)) throw new Error(`KR_Calc：不認得的防具「${part.type}」`);

  // ---------- 卡匣：只算內布隆防具上的，同種類取最高等級 ----------
  const cartridges = new Map();
  for (const { type, cartridge, cartridgeLevel } of input.armor) {
    if (type !== '네블론' || NONE.includes(cartridge) || !(cartridgeLevel >= 1 && cartridgeLevel <= 6)) continue;
    cartridges.set(cartridge, Math.max(cartridges.get(cartridge) ?? 0, cartridgeLevel));
  }
  const counts = { hyper: 0, support: 0, battle: 0 };
  for (const name of cartridges.keys()) {
    const group = CARTRIDGE_GROUPS.find(([pattern]) => pattern.test(name))?.[1];
    if (!group || name === '하이퍼 [서플라이]') throw new Error(`KR_Calc：不認得的卡匣「${name}」`);
    counts[group] = Math.min(2, counts[group] + 1);
  }
  const cartridgeDamage = name => CARTRIDGE_DAMAGE[cartridges.get(name) ?? 0];
  const supportBonus = name => (1 + SUPPORT_BASE + (job.supporter ? cartridgeDamage(name) : 0)) / (1 + SUPPORT_BASE);

  // ---------- 耳環 ----------
  let earring = 1, medalCrit = 1;
  if (input.earring === '글리터의 훈장') {
    earring = 1.06 * MEDAL.hyper[counts.hyper] * MEDAL.support[counts.support] * (glitterBoss ? 1.03 : 1);
    medalCrit = MEDAL.battle[counts.battle];
  } else if (input.earring === '안테나 이어링') earring = set.restored ? 1.0816 : 1.04;
  else choose(none, input.earring, '耳環');

  // ---------- 寵物鼓舞 ----------
  const growth = input.petGrowth;
  const normalUptime = Math.min(1, 24 * (growth ? 1.5 : 1) / (180 * (1 - (growth ? 1 / 3 : 0) - input.petCooldown)));
  const specialUptime = Math.min(1, 30 * (growth ? 1.5 : 1) / (90 * (1 - (growth ? 1 / 3 : 0) - input.petCooldown))) * (input.petAuto ? 1 : 1 / 3);

  // ---------- 金色雕石：同種類取平均 ----------
  const engraved = { physical: [], magical: [], skill: [], critDmg: [], boss: [] };
  for (const { option, value } of input.engravings) {
    if (NONE.includes(option)) continue;
    const amount = value === '[0.5*강화수치]' ? 0.005 * input.weaponEnhancement : value / 100;
    if (!Number.isFinite(amount)) throw new Error(`KR_Calc：不認得的金色雕石數值「${value}」`);
    engraved[choose(ENGRAVING_KINDS, option, '金色雕石')].push(amount * ENGRAVING_RATE);
  }
  const average = key => engraved[key].reduce((a, b) => a + b, 0) / Math.max(1, engraved[key].length);

  // ---------- 攻擊力與極大化 ----------
  const pct = key => input[key] / 100;
  const spread = 2 * (input.max - input.attack);
  const statAttack = spread / (1.1 * input.weapon) - 1;
  const armor = i => 1 + input.armor[i].enhancement * 0.01 + 0.02;   // 上衣：傷害；下衣：致命一擊；鞋子：極大化
  const maximize = Math.min(1, diminish(undiminish(pct('maximize'), MAXIMIZE_TIERS) + job.maxRaw + sum('maxRaw'), MAXIMIZE_TIERS)
    * (1 + job.maxMult) * armor(3) * multiply('maxMult') + job.maxAdd);
  const attack = input.attack + 0.5 * spread * maximize;

  // ---------- HP 條件 ----------
  const tene = Math.min(pct('tene'), 0.08);
  const upper = (1 + pct('hpHigh')) * (1 + pct('hpFull')) * (1 + (tene > 0.05 ? tene * (10 * tene - 0.5) / 0.5 : 0));
  const lower = (1 + pct('hpLow')) * (1 + pct('hpFull')) * (1 + (tene <= 0.05 ? 20 * tene * tene : tene));
  const hp = (upper * job.hpUpper + lower * job.hpLower) / (job.hpUpper + job.hpLower);
  const hpLinked = job.hpLinked ? (1 + statAttack + 0.2) / (1 + statAttack) : 1;

  // ---------- 致命一擊 ----------
  const critBeforeAdd = diminish(undiminish(pct('crit'), CRIT_TIERS) + job.critRaw + sum('critRaw'), CRIT_TIERS)
    * (1 + job.critMult + (skill.critMult ?? 0)) * armor(1) * (choose(ARTIFACT, input.artifact, '神器').critMult ?? 1);
  const critBase = clamp(critBeforeAdd + job.critAdd - critResist, 0, 1);
  const critAveraged = critBase + Math.min(critBeforeAdd * 0.652, 1 - critBase) * normalUptime;
  const crit = critAveraged + (1 - critAveraged) * job.nonCrit;
  const partyCrit = 1 + Math.max(0, pct('partyCrit'), set.partyCrit ?? 0, support.partyCrit ?? 0);
  const critBaseDamage = 1.5 * (1 + job.critDmgMult) * (1 + (skill.critDmgMult ?? 0)) * multiply('critDmg') * partyCrit * medalCrit * (1 + average('critDmg'));
  const critHit = (critBaseDamage + pct('critDmg') - 1.5 + job.critDmgAdd) * (1 + job.critHit);
  const critSegment = (upper * job.hpUpper * job.critUpper + lower * job.hpLower * job.critLower) / (upper * job.hpUpper + lower * job.hpLower);
  const critical = 1 + crit * (critHit * (1 + critSegment) - 1);

  // ---------- 其他倍率 ----------
  const share = input.strongShare;
  const strong = 1 + pct('strong') + job.strong, transcend = 1 + pct('transcend') + job.transcend;
  const skillDamage = share * strong + (1 - share) * transcend;
  const boss = 1 + pct('boss') + job.boss + 0.025 + sum('boss') + average('boss');
  const adapt = Math.min(0.6, pct('adapt') + sum('adapt')) + pct('superAdapt') + sum('superAdapt');
  const final = multiply('final') * earring * armor(0)
    * supportBonus('서포트 1형') * supportBonus('서포트 2형')
    * (1 + Math.min(0.1, Math.max(0, pct('partyAttack'), set.partyAttack ?? 0, support.partyAttack ?? 0)))
    * (1 + Math.min(0.18, Math.max(0, pct('partySkill'), set.partySkill ?? 0, support.partySkill ?? 0)));
  const finalTotal = final * (1 + 0.07 * specialUptime) * (1 + average(job.magical ? 'magical' : 'physical')) * (1 + average('skill'))
    * (1 + cartridgeDamage('하이퍼 [오버플로우]'));

  // ---------- 冷卻換算 ----------
  const reset = 1 / (1 - pct('reset') - sum('reset'));
  const common = (1 + DPS_EFFICIENCY * (reset - 1)) * (1 + DPS_EFFICIENCY * (multiply('acceleration') - 1));
  const [reduction, interval] = ACCELERATION[cartridges.get('하이퍼 [엑셀레이션]') ?? 0];
  const cooldown = key => {
    const left = 1 - Math.min(pct(key), job.cooldownCap);
    return (1 + DPS_EFFICIENCY * ((1 + ACCELERATION_SCALE * reduction / (interval * left)) / left - 1)) * common;
  };
  const rate = (share * strong * cooldown('strongCooldown') + (1 - share) * transcend * cooldown('transcendCooldown')) / skillDamage;

  const parts = {
    attack, critical, allSkill: 1 + pct('allSkill'), dot: 1 + pct('dot'), polarization: 1 + Math.min(0.6, pct('polarization')),
    boss, skillDamage, hp, hpLinked, environment: 1 - Math.max(debuff - adapt, 0), final: finalTotal, rate,
  };
  return { index: product(Object.values(parts)), parts, denominator: set.denominator ?? 1 };
}

/** 各職業的基準配裝；場地與強烈／超越占比跟著玩家。 */
function reference(input) {
  const job = choose(CLASS_DATA, input.job, '職業');
  const cartridge = { cartridge: '', cartridgeLevel: 0 };
  return {
    job: input.job, classSkill: '체인지', field: input.field, strongShare: input.strongShare,
    ...Object.fromEntries(REF_FIELDS.map((key, i) => [key, job.ref[i]])),
    adapt: 60, superAdapt: 18, critDmg: 191.5, polarization: 60, hpHigh: 45, hpFull: 48.5, tene: 0,
    strong: 103, transcend: 133, strongCooldown: 32, transcendCooldown: 32, allSkill: 118, reset: 0,
    partyCrit: 10, partySkill: 0, partyAttack: 0, petAuto: true, petGrowth: true, petCooldown: 0.3,
    engravings: [job.magical ? '마법 공격력 (%)' : '물리 공격력 (%)', '스킬 데미지', '크리티컬 데미지'].map(option => ({ option, value: 5 })),
    title: 'Dogma', switchTitle: '압도', faceTop: '침식된 가시뿔', faceBottom: '정예 글리터의 안면갑', ring: '거울 세계의 조각',
    earring: '글리터의 훈장', artifact: '황색', armorSet: '엑사&네블론 - 연산', atma: '유수', atmaGrade: '유니크',
    town: '엘 하우스(강화)', elixir: '천상의 디저트파티', darkGate: '사용', potion: '투지의 물약',
    supportGear: '적용2-녹엑사 (팟모스뎀, 팟물마 10)', event: '미적용', mark: '아리엘의 스페셜 기프트 마크',
    weaponType: '사룡무', weaponEnhancement: 12,
    armor: [12, 11, 12, 11].map((enhancement, i) =>
      ({ type: '네블론', enhancement, ...(i === 0 ? { cartridge: '하이퍼 [오버플로우]', cartridgeLevel: 6 } : cartridge) })),
  };
}

/** 轉換工具的韓文儲存格 → 公式的輸入。 */
export function readCells(cells) {
  const main = Object.fromEntries(cells.filter(cell => cell.sheet === MAIN).map(({ cell, value }) => [cell, value]));
  const advanced = Object.fromEntries(cells.filter(cell => cell.sheet === ADVANCED).map(({ cell, value }) => [cell, value]));
  const numbers = Object.fromEntries(Object.entries({
    attack: 'C11', max: 'C12', adapt: 'C14', superAdapt: 'C15', crit: 'C17', critDmg: 'C18', maximize: 'C19', polarization: 'C20',
    boss: 'C21', dot: 'C22', hpHigh: 'C24', hpLow: 'C25', hpFull: 'C26', tene: 'C27', strong: 'C29', transcend: 'C30',
    strongCooldown: 'C31', transcendCooldown: 'C32', allSkill: 'C33', reset: 'C34', partyCrit: 'H11', partySkill: 'H12', partyAttack: 'H13',
    weaponEnhancement: 'L26',
  }).map(([key, cell]) => {
    if (!Number.isFinite(main[cell])) throw new Error(`KR_Calc：${cell} 不是數字`);
    return [key, main[cell]];
  }));
  if (main.L15 !== '미사용') choose(FORCE, main.L15, '原力');   // 原力只影響攻擊力的拆解，同一份配裝的結果不變
  return {
    ...numbers, job: main.C6, classSkill: main.L11, field: main.I8, weapon: restoreWeapon(main.C13, main.L26),
    petAuto: main.H15 === '사용', petGrowth: main.H16 === '이상',
    petCooldown: ['17', '18'].reduce((total, row) => total + (main[`F${row}`] === '격려 재사용 시간 감소' ? main[`H${row}`] / 100 : 0), 0),
    engravings: [20, 21, 22].map(row => ({ option: main[`D${row}`] ?? '', value: main[`H${row}`] })),
    title: main.G24, switchTitle: main.G25, faceTop: main.G27, faceBottom: main.G28, ring: main.G29, earring: main.G30,
    artifact: main.G32, armorSet: main.G33, atma: main.G34, atmaGrade: main.H34,
    town: main.J17, elixir: main.J18, darkGate: main.J19, potion: main.J20, supportGear: main.J21, event: main.J22, mark: main.J23,
    weaponType: main.J26,
    armor: [0, 1, 2, 3].map(i => ({ type: main[`J${27 + i}`], enhancement: main[`L${27 + i}`], cartridge: main[`J${31 + i}`], cartridgeLevel: main[`L${31 + i}`] })),
    strongShare: advanced.B6 / (advanced.B6 + advanced.B7),
  };
}

export function scoreInput(input) {
  const own = damageIndex(input);
  const base = damageIndex(reference(input));
  const score = own.index / (base.index * own.denominator) * SCORE_SCALE;
  if (!Number.isFinite(score) || score <= 0) throw new Error('KR_Calc：算不出分數');
  return { score, own, base };
}

/** @param source calculator.mjs 的 sheetSource() 結果 */
export const krScore = source => Math.round(scoreInput(readCells(convertToSheet(source, 'ko').cells)).score);
