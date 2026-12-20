// 把計算機算好的配裝轉成「實戰戰力」試算表（실질전투력 ver.3.0.25）左側輸入區的儲存格。
// 對應規則與理由見 docs/SHEET-CONVERT.md；改規則時兩邊一起改。
// 這裡只做對應，不碰計算機的模組；輸入由 calculator.mjs 的 sheetSource() 提供。

export const MAIN = '<Main>';
export const ADVANCED = '고급사용자모드';

/** 試算表 C4 的語言名稱。選單文字必須跟該語言一致，試算表才認得。 */
const LANGUAGES = { 'zh-TW': '繁體中文（台灣）', ko: '한국어' };

// 選單選項：[韓文原文, 繁體中文顯示]，文字照抄試算表，空白與全形括號都不能改。
const NONE = ['해당사항 없음', '不適用'];
const NOT_USED = ['미사용', '未使用'];
const USED = ['사용', '啟用'];
const NOT_APPLIED = ['미적용', '未應用'];
const NOT_WORN = ['미착용', '未配備'];

/** 職業代碼 → [試算表韓文名, 繁體中文名] */
export const CLASSES = {
  KE: ['나이트 엠퍼러', '帝國騎士'], RM: ['룬 마스터', '符文主宰'], IM: ['임모탈', '不敗劍帝'], GE: ['제네시스', '創世騎士'],
  AS: ['에테르 세이지', '乙太魔導'], OZ: ['오즈 소서러', '奧茲魔導'], MM: ['메타모르피', '星光魔女'], LA: ['로드 아조트', '萬靈賢者'],
  AN: ['아네모스', '疾風之翼'], DaB: ['데이브레이커', '破曉行者'], TW: ['트와일라잇', '暮光行者'], PR: ['프로피티스', '先知行者'],
  FB: ['퓨리어스 블레이드', '狂厄刀鋒'], RH: ['레이지 하츠', '狂怒武者'], NI: ['노바 임퍼레이터', '熾光戰將'], RE: ['레버넌트', '死亡騎士'],
  CU: ['코드:얼티메이트', 'Code: Ultimate'], CE: ['코드:에센시아', 'Code: Esencia'], CS: ['코드:사리엘', 'Code: Sariel'], CA: ['코드:안티테제', 'Code: Antithese'],
  CC: ['코멧 크루세이더', '彗星革命軍'], FP: ['페이탈 팬텀', '烈滅幻影者'], CeT: ['센츄리온', '銀白總帥'], DiA: ['디우스 아에르', '蔚藍聖天使'],
  VI: ['비천', '妃天武皇'], BR: ['범황', '梵天武皇'], SH: ['대라', '羅天武皇'], SU: ['일천', '日天'],
  ES: ['엠파이어 소드', '帝國之劍'], FL: ['플레임 로드', '毀焰尊爵'], BQ: ['블러디 퀸', '紅蓮女王'], AD: ['아드레스티아', '世界聖劍'],
  DB: ['둠 브링어', '毀滅使者'], DN: ['도미네이터', '獨裁司令'], MP: ['매드 패러독스', '反逆之理'], OM: ['오버마인드', '生體主宰'],
  CT: ['카타스트로피', '災禍魔王'], IN: ['이노센트', '釋罪女皇'], DA: ['디앙겔리온', '滅盡魔皇'], DE: ['데메르시오', '深淵魔君'],
  TB: ['템페스트 버스터', '暴風破壞者'], BMa: ['블랙 매서커', '黑色屠殺者'], MN: ['미네르바', '密涅瓦'], PO: ['프라임 오퍼레이터', '軍械首席'],
  RI: ['리히터', '馭法尊者'], BL: ['블루헨', '侍心尊者'], HE: ['헤르셔', '終焉叛神'], BI: ['비고트', '狂信使徒'],
  EW: ['이터니티 위너', '永恆勝者'], RS: ['라디언트 소울', '燦光靈者'], NL: ['니샤 라비린스', '迷喚者'], TP: ['트윈즈 피카로', '搗蛋雙星'],
  LI: ['리버레이터', '解放之刃'], CEL: ['셀레스티아', '宙月天星'], NP: ['닉스 피에타', '淨月聖殤'], MO: ['모르페우스', '逆夢旅者'],
  GB: ['젬블리스', '璀璨之智'], AV: ['애버리스', '愛芙瑞絲'], AC: ['아클리스', '異界女神'], MI: ['미스치프', '惡戲奇術師'],
};

// 只有這兩個職業在試算表有「一般／轉換」可選；FP 對應計算機的「致命神槍是否轉換」，RM 計算機沒有這個設定。
const CLASS_SKILL = { FP: 'FP.FatalShotConverted', RM: null };

/** 場地：[魔界減益 %, 致命一擊抵抗 %, 選項]。95／30 另外依襲擊戰開關決定。 */
const FIELD_BOSS = ['네블론 레이드 : 글리터 보스', '內布隆襲擊戰 · 格雷特首領'];
const FIELD_NORMAL = ['네블론 레이드 : 일반 보스', '內布隆襲擊戰 · 一般首領'];
const FIELD_DEFAULT = ['Default\n(2026-12-13)', '預設 (2026-12-13)'];
const FIELDS = [
  [90, 40, ['도전모드 : 프뤼나움 레이드', '挑戰模式 · 布律那歐襲擊戰']],
  [90, 35, ['도전모드 : 바니미르 레이드 (2던)', '挑戰模式 · 巴尼米爾襲擊戰（副本 2）']],
  [90, 30, ['심연 레이드 (4던)', '深淵襲擊戰（副本 4）']],
  [90, 20, ['심연 레이드 (2, 3던)', '深淵襲擊戰（副本 2、3）']],
  [90, 10, ['심연 레이드 (1던)', '深淵襲擊戰（副本 1）']],
  [0, 0, ['엘리아노드 (=마계 x)', '艾莉阿諾德（無魔界減益）']],
  [95, 0, ['커스텀 : 마계 디버프 95 지역 (=강철성벽)', '自訂：魔界減益 95% （鋼牆）']],
  ...[90, 80, 70, 60, 50, 40, 30, 20, 10].map(n => [n, 0, [`커스텀 : 마계 디버프 ${n} 지역`, `自訂：魔界減益 ${n}%`]]),
];

const ENVIRONMENTS = {
  '小屋/溫泉': ['온천 버프', '丹尼夫斯的祝福'], 強化小屋: ['엘 하우스(강화)', '家具祝福（增強）'],
  集合地: ['수색대원의 결의', '突襲隊的決心'], 共存節: ['공존의 축제 버프', '共存慶典增益'],
};
const CONSUMABLES = {
  天上甜點: ['천상의 디저트파티', '天堂甜點派對'], 適應靈藥: ['적응의 영약', '適應靈藥'],
  巨人靈藥: ['축복받은 거인화 물약 (영약)', '祝福巨靈丹'], 其他: NOT_USED,
};
const EMBLEMS = { 阿利爾的特別禮物標誌: ['아리엘의 스페셜 기프트 마크', '愛麗兒的特別禮物標記'], 挑戰模式標誌: NONE, 沒有: NONE };
const TITLES = { 純淨: ['순리', '純淨'], Dogma: ['Dogma', '教條'] };
const FACE_TOP = {
  麻木皇冠: ['마목의 면류관', '麻木皇冠'], 被侵蝕的荊棘角: ['침식된 가시뿔', '被侵蝕的荊棘角'],
  MAESTRO光環: ['마에스트로 헤일로', '大師光環'], 魂靈皇冠: ['혼의 왕관', '魂靈皇冠'],
};
const FACE_BOTTOM = { 精銳格雷特的面甲: ['정예 글리터의 안면갑', '菁英格雷特的面甲'], 巴力溫毛飾: ['바리욘의 털장식', '巴力溫毛飾'] };
const RINGS = { 鏡之世界的碎片: ['거울 세계의 조각', '鏡世界碎片'], 完整的能量變換裝置: ['온전한 에너지 변환 장치', '完整的能量變換裝置'] };
const EARRINGS = { 格雷特的勳章: ['글리터의 훈장', '格雷特的勳章'], 天線耳環: ['안테나 이어링', '天線耳環'] };
const BEAST_STONES = { 黃: ['황색', '黃色'], 綠: ['녹색', '綠色'] };
const ARMOR_SETS = {
  紅: ['엑사&네블론 - 연산', '埃薩斯科爾／內布隆 — 運算'],
  藍: ['엑사&네블론 - 순환', '埃薩斯科爾／內布隆 — 循環'],
  綠: ['엑사&네블론 - 복원', '埃薩斯科爾／內布隆 — 復原'],
};
const ATMA = { 火焰: ['화염', '火焰'], 草木: ['초목', '草木'], 流水: ['유수', '流水'] };
const ATMA_GRADES = { 米色: ['유니크', '獨特'], 紫色: ['엘리트', '菁英'], 綠色: ['레어', '稀有'], 藍色: ['일반', '一般'] };
const MAGAZINES = {
  '超級彈匣[極度緩慢]': ['하이퍼 [오버플로우]', '超級卡匣［溢出］'],
  '超級彈匣[推進器]': ['하이퍼 카트리지 [뮤테이션]', '超級卡匣［突變］'],
  支援彈匣I: ['서포트 1형', '支援卡匣 I 型'],
  支援彈匣II: ['서포트 2형', '支援卡匣 II 型'],
  '經典彈匣Type - I': ['클래식 카트리지 Type - 1', '經典卡匣 I 型'],
  ...Object.fromEntries(['I', 'II', 'III', 'IV', 'V'].map((roman, i) =>
    [`戰鬥彈匣Type - ${roman}`, [`배틀 카트리지 Type - ${i + 1}`, `戰鬥卡匣 ${roman} 型`]])),
};
// 計算機把這些彈匣固定為 1 級（只計數，不看等級），實際等級不在匯出檔裡，用滿級。
const UNKNOWN_LEVEL = new Set(['支援彈匣I', '支援彈匣II']);
// 計算機沒有這兩種的效果與等級，先不計入（2026-12-20 使用者決定，見 docs/SHEET-CONVERT.md 第 8 節）。
const IGNORED_MAGAZINES = new Set(['超級彈匣I', '超級彈匣II']);
const MAX_MAGAZINE_LEVEL = 6;

// 試算表會依選單或職業自己再加一次的來源；面板數值要先扣掉，否則重複計算。
// DN「原野力量」轉換的 11.5%：試算表的職業被動 71.5% = 60% + 11.5%，已經含在裡面。
const ADDED_BY_SHEET = /^(stage-title:suppression$|weapon-engraving:|environment:|consumable:|hunter-instinct$|color-set:|class-passive:|class-skill-version:DN\.FieldPowerConverted$)/;

// 計算機的刻印石 → 試算表的金色雕石；攻擊力依物理／魔法另外決定，「無視防禦力」試算表沒有。
const ENGRAVINGS = {
  'critical-damage': ['크리티컬 데미지', '致命一擊傷害'], 'all-skill-damage': ['스킬 데미지', '技能傷害'],
  'boss-damage': ['보스 피해', '對頭目傷害'],
};
const ENGRAVING_BY_LEVEL = ['[0.5*강화수치]', '[0.5×強化等級]'];
const COOLDOWN_CAP = 35;

const round = (value, digits = 2) => Number(value.toFixed(digits));
const level = value => Number(/\d+/.exec(String(value ?? ''))?.[0] ?? 0);

/**
 * @param source calculator.mjs 的 sheetSource() 結果
 * @param lang   'zh-TW' 或 'ko'，要跟試算表 C4 的語言一致
 * @returns {{ cells: {sheet: string, cell: string, name: string, value: string|number|boolean, preset?: true}[], notes: string[] }}
 *          preset 表示匯出檔沒有這項資料，用的是固定預設值
 */
export function convertToSheet(source, lang = 'zh-TW') {
  if (!Object.hasOwn(LANGUAGES, lang)) throw new Error(`不支援的語言：${lang}`);
  if (!Object.hasOwn(CLASSES, source.job)) throw new Error(`試算表沒有對應的職業：${source.job}`);
  const { values, stats, attack } = source;
  const cells = [];
  const notes = [];
  const text = option => option[lang === 'ko' ? 0 : 1];
  const put = (cell, name, value, sheet = MAIN) => cells.push({ sheet, cell, name, value: Array.isArray(value) ? text(value) : value });
  const preset = (cell, name, value) => { put(cell, name, value); cells.at(-1).preset = true; };

  /** 依名稱查選單；沒裝備用 empty，名稱不在選單裡也用 empty 並記一筆說明。 */
  const pick = (table, value, empty, name) => {
    if (value === null || value === undefined || value === '') return empty;
    if (Object.hasOwn(table, value)) return table[value];
    notes.push(`${name}「${value}」不在試算表的選單裡，填「${text(empty)}」。`);
    return empty;
  };
  const total = key => stats[key]?.total ?? 0;
  const net = key => total(key) - (stats[key]?.sources ?? [])
    .filter(item => ADDED_BY_SHEET.test(item.sourceId)).reduce((sum, item) => sum + item.valuePct, 0);

  put('C4', '語言', LANGUAGES[lang]);
  put('C6', '轉職名稱', CLASSES[source.job]);

  const adapt = Number(source.stage.adapt);
  const critPenalty = Number(source.stage.critRatePenalty);
  let field = adapt === 95 && critPenalty === 30
    ? (source.nephronRaid ? FIELD_BOSS : FIELD_NORMAL)
    : FIELDS.find(([a, c]) => a === adapt && c === critPenalty)?.[2];
  if (!field) {
    field = FIELD_DEFAULT;
    notes.push(`試算表沒有「魔界減益 ${adapt}%、致命一擊抵抗 ${critPenalty}%」的場地，改用預設（95%／30%）。`);
  }
  put('I8', '戰力評估副本', field);

  // ---------- 面板數值 ----------
  const magical = attack.type === 'magical';
  const kind = magical ? '魔法' : '物理';
  put('C11', `${kind}攻擊`, attack.power);
  put('C12', `最大${kind}攻擊力`, attack.max);
  put('C13', `武器${kind}攻擊`, round(attack.weapon, 4));
  put('C14', '適應力', round(net('adaptabilityPct')));
  put('C15', '超適應力', round(net('superAdaptabilityPct')));
  put('C17', '致命一擊機率', round(source.criticalTierRate(net('critRatePct')) * 100));
  put('C18', '致命一擊傷害', round(net('critDamagePct')));
  put('C19', '極大化', round(source.extremizationTierRate(net('extremizationPct')) * 100));
  put('C20', '兩極化', round(net('polarizationPct')));
  put('C21', '對首領增傷', round(net('bossDamagePct')));
  put('C22', '攻擊時追加持續傷害', round(net('bleedDamagePct')));
  put('C24', '對 HP 超過 50% 的敵人傷害', round(source.strongerPct));
  put('C25', '對 HP 低於或等於 50% 的敵人傷害', round(source.heatPct));
  put('C26', '對 HP 低於或等於 100% 的敵人傷害', round(net('fullHealthKillDamagePct')));
  preset('C27', '泰納布洛斯 · 對 HP ≤ 10n% 的敵人增傷', 0);
  put('C29', '強烈技能傷害', round(net('strongSkillDamagePct')));
  put('C30', '超越技能傷害', round(net('transcendenceSkillDamagePct')));
  if (Number.isFinite(source.cooldownPct)) {
    const cooldown = round(Math.min(source.cooldownPct, COOLDOWN_CAP));
    put('C31', '強烈技能冷卻時間減少', cooldown);
    put('C32', '超越技能冷卻時間減少', cooldown);
    notes.push(`冷卻減少填計算機的合計 ${cooldown}%。計算機沒有收錄的冷卻來源不會算進去，遊戲面板較高時請改填面板數值。`);
  } else {
    preset('C31', '強烈技能冷卻時間減少', 32);
    preset('C32', '超越技能冷卻時間減少', 32);
  }
  put('C33', '所有技能傷害', round(net('allSkillDamagePct')));
  put('C34', '技能冷卻時間重置機率', round(net('cooldownResetPct')));

  // ---------- 隊伍、寵物、金色雕石 ----------
  preset('H11', '隊伍暴擊傷害增加', 10);
  preset('H12', '隊伍所有技能傷害增加', 0);
  preset('H13', '隊伍物理／魔法攻擊力增加', 0);
  preset('H15', '寵物自動消耗升級', USED);
  preset('H16', '寵物成長點數總和', ['이상', '≥ 3,000']);
  for (const row of [17, 18]) {
    preset(`F${row}`, `秘傳原石 ${row - 16}`, ['격려 재사용 시간 감소', '寵物鼓舞冷卻時間減少']);
    preset(`H${row}`, `秘傳原石 ${row - 16} 數值`, 15);
  }
  // 不看計算機的「參與計算」開關：計算機預設不開，試算表則直接以平均觸發率計入（2026-12-20 使用者決定）。
  const noEngravings = !source.engravings.some(item => item.effect);
  const engravings = noEngravings
    ? ['attack', 'critical-damage', 'all-skill-damage'].map(effect => ({ effect, value: '5' })) : source.engravings;
  engravings.forEach(({ effect, value }, i) => {
    const name = `金色雕石 ${i + 1}`;
    const attackOption = magical ? ['마법 공격력 (%)', '魔法攻擊力(%)·雕刻'] : ['물리 공격력 (%)', '物理攻擊（%）·雕刻'];
    const option = value ? (effect === 'attack' ? attackOption : ENGRAVINGS[effect]) : undefined;
    if (effect === 'defense-ignore') notes.push(`刻印石 ${i + 1}「無視防禦力」試算表沒有，填「${text(NONE)}」。`);
    put(`D${20 + i}`, name, option ?? NONE);
    put(`H${20 + i}`, `${name} 數值`, !option ? NONE : value === 'enhancement' ? ENGRAVING_BY_LEVEL : Number(value));
    if (noEngravings) for (const cell of cells.slice(-2)) cell.preset = true;
  });
  if (noEngravings) notes.push('計算機沒有設定刻印石，金色雕石先用預設（攻擊力、致命一擊傷害、技能傷害各 5%）；請在計算機選好效果與數值，不必勾選參與計算。');

  // ---------- 職業專屬增益、原力、消耗品 ----------
  if (Object.hasOwn(CLASS_SKILL, source.job)) {
    put('L11', '職業專屬增益', source.classSkills?.[CLASS_SKILL[source.job]] ? ['체인지', '[轉換]'] : ['일반', '一般']);
    if (!CLASS_SKILL[source.job]) { cells.at(-1).preset = true; notes.push('匯出檔沒有「致命之劍」是否轉換，先填「一般」。'); }
  } else put('L11', '職業專屬增益', '');
  put('L15', '[原力] 肉斬骨斷', values.peak === '嗜肉骨斷' ? ['유니크', '獨特'] : NOT_USED);
  put('J17', '城鎮增益', pick(ENVIRONMENTS, values.environment, NOT_USED, '環境'));
  put('J18', '藥劑增益', pick(CONSUMABLES, values.consumable, NOT_USED, '消耗品'));
  if (values.consumable === '巨人靈藥') notes.push('巨人靈藥：計算機是致命一擊 +30%，試算表的祝福巨靈丹是 +15%，兩邊會有差異。');
  preset('J19', '黑暗之門', USED);
  preset('J20', '藥水增益', ['투지의 물약', '戰士藥水']);
  preset('J21', '輔助裝備增益', ['적용2-녹엑사 (팟모스뎀, 팟물마 10)', '2 · 綠色埃薩斯科爾（隊伍全技能傷害、物魔攻擊力 10）']);
  preset('J22', '活動增益', NOT_APPLIED);
  put('J23', '馬克', pick(EMBLEMS, values.emblem, NONE, '標誌'));

  // ---------- 稱號、飾品、套裝 ----------
  put('G24', '常駐稱號', pick(TITLES, values.title, NOT_WORN, '稱號'));
  // 計算機的「擁有制壓稱號」開啟＝壓倒之勢，沒開＝協奏曲（2026-12-20 使用者決定）。
  put('G25', '短暫換上的稱號', source.suppressionTitle ? ['압도', '壓倒之勢'] : ['콘체르토', '協奏曲']);
  put('G27', '臉上普通飾品', pick(FACE_TOP, values.faceTop, NONE, '臉上飾品'));
  put('G28', '臉下飾品', pick(FACE_BOTTOM, values.faceBottom, NONE, '臉下飾品'));
  put('G29', '標準環', pick(RINGS, values.ring, NONE, '戒指'));
  put('G30', '耳環', pick(EARRINGS, values.earring, NONE, '耳環'));
  put('G32', '神器', pick(BEAST_STONES, source.beastStoneColor, NOT_APPLIED, '聖獸精靈石顏色'));
  put('G33', '裝甲', pick(ARMOR_SETS, values.armorSet, NONE, '套裝顏色'));
  const atma = pick(ATMA, values.atmaElement, NOT_APPLIED, '亞特瑪屬性');
  put('G34', '亞特瑪飾品', atma);
  put('H34', '亞特瑪等級', atma === NOT_APPLIED ? NOT_WORN : pick(ATMA_GRADES, values.atmaColor, NOT_WORN, '亞特瑪顏色'));

  // ---------- 強化與卡匣 ----------
  put('J26', '武器類型', values.weaponType === 'weapon-abyss' ? ['암귀무', '深淵沉澱 - 暗鬼武器'] : ['사룡무', '死龍遺言-滅世武器']);
  put('L26', '武器強化', level(values.weaponEnhancement));
  source.armor.forEach((part, i) => {
    const nephron = part.type === '內布隆';
    put(`J${27 + i}`, `${part.name}類型`, nephron ? ['네블론', '內布隆'] : ['엑사스케일', '埃薩斯科爾']);
    put(`L${27 + i}`, `${part.name}強化`, level(part.enhancement));
    const ignored = nephron && IGNORED_MAGAZINES.has(part.magazine);
    if (ignored) notes.push(`${part.name}的${part.magazine}目前不計入，填「${text(NONE)}」。`);
    const magazine = nephron && !ignored ? pick(MAGAZINES, part.magazine, NONE, `${part.name}彈匣`) : NONE;
    put(`J${31 + i}`, `卡匣 · ${part.name}`, magazine);
    const unknownLevel = UNKNOWN_LEVEL.has(part.magazine);
    put(`L${31 + i}`, `卡匣 · ${part.name}等級`, magazine === NONE ? NONE : unknownLevel ? MAX_MAGAZINE_LEVEL : level(part.magazineLevel));
    if (magazine !== NONE && unknownLevel) {
      cells.at(-1).preset = true;
      notes.push(`${part.name}的${part.magazine}：匯出檔沒有實際等級，先填 ${MAX_MAGAZINE_LEVEL} 級。`);
    }
  });

  // ---------- 強烈：超越（照計算機的「超越占比」） ----------
  put('B4', '強烈／超越占比 · 更改基準', true, ADVANCED);
  put('B5', '輸入基準', ['강초뎀 적용 이전', '強烈／超越技能傷害加成前'], ADVANCED);
  put('B6', '強烈', round(100 - source.transcendenceShare), ADVANCED);
  put('B7', '超越', source.transcendenceShare, ADVANCED);

  return { cells, notes };
}
