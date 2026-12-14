// 對配裝模擬器（damage-calculator）內部模組的依賴全部集中在這裡：解碼匯出檔、計算數值。
// build-index（產生排行資料）與 check-with-calculator（PR 檢查）共用，兩邊的判定才會一致。
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadoutDetail } from './loadout-detail.mjs';

/** 載入已建置的計算機（需先在該目錄執行 pnpm install && pnpm run build）。 */
export async function loadCalculator(calculator) {
  const calculatorModule = path => import(pathToFileURL(resolve(calculator, 'dist', path)).href);
  const gameData = JSON.parse(await readFile(resolve(calculator, 'dist/data/game-data.json'), 'utf8'));
  const { parseLoadoutJson, serializeLoadout } = await calculatorModule('frontend/loadout-transfer.js');
  const { evaluateLoadout } = await calculatorModule('frontend/projection.js');
  // 計算機 v5.02.05 起裝備選項在狀態裡是固定代號，顯示前要換回名稱；更舊的版本本來就是名稱，沒有這個模組。
  const { catalogLabel } = await calculatorModule('frontend/catalog-identity.js').catch(error => {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    return {};
  });

  const classes = new Map(gameData.classes.classes.map(item => [item.id, item]));
  const firstClass = gameData.classes.classes.find(item => item.active);
  const blankState = () => ({
    schemaVersion: 4, Job: firstClass.id, values: {}, lowerwearAlternativeEnabled: false,
    masterBeastSpiritStoneColor: gameData.masterBeast.spiritStoneColorSelector.defaultColor,
    petSkillAttackEnabled: true, nutProtectionPotionEnabled: false, nephronRaidEnabled: false,
    transcendenceSkillDamageSharePct: 100,
  });

  const round = (value, digits = 2) => Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
  const text = value => (value === undefined || value === null || value === '' ? null : String(value));

  /** 欄位值的顯示名稱；沒有對應目錄的欄位（強化值、屬性等）照原值。 */
  const label = (field, value) => text(value) && (text(catalogLabel?.(gameData, field, value)) ?? String(value));

  /** 依計算機的裝備版面整理成「群組 → 部位：裝備」；共用同一個選項的部位（左冰套裝）只列一次。 */
  function gearOf(values) {
    const groups = [];
    for (const group of gameData.layout.groups) {
      const seen = new Set();
      const items = [];
      for (const slot of gameData.layout.slots.filter(item => item.group === group.id && item.selectionField)) {
        const item = label(slot.selectionField, values[slot.selectionField]);
        if (!item || seen.has(slot.selectionField)) continue;
        seen.add(slot.selectionField);
        items.push({ slot: slot.sharedSelection ? '套裝' : slot.label, item });
      }
      if (items.length) groups.push({ id: group.id, name: group.name, items });
    }
    const weapon = [['強化', values['Weapon.ENHC']], ['成長', values['Weapon.Growth']], ['亞特瑪', values['Atma.Element']]]
      .filter(([, value]) => text(value)).map(([slot, value]) => ({ slot, item: String(value) }));
    if (weapon.length) groups.push({ id: 'weapon', name: '武器', items: weapon });
    // 右冰套效：玩家在計算機選的套裝效果（最多 3 組），不是依部位數量推算。
    const sets = gameData.rightIceSets.selectionFields.map(field => label(field, values[field])).filter(Boolean)
      .map(item => ({ slot: '', item }));
    if (sets.length) groups.push({ id: 'rightIceSets', name: '右冰套效', items: sets });
    return groups;
  }

  /**
   * 解碼匯出檔。v4、v5 在計算機裡是「原樣還原」，不會逐欄核對裝備選項與數值；
   * 所以先還原再轉回 v3，走 v3 的完整檢查，各版本的判定才一致，玩家也無法藉 v4／v5 灌數字。
   */
  function decode(loadout) {
    const first = parseLoadoutJson(JSON.stringify(loadout), blankState(), gameData);
    if (loadout.formatVersion !== 4 && loadout.formatVersion !== 5) return first;
    const { json, omittedFields } = serializeLoadout(first.state, gameData);
    const result = parseLoadoutJson(json, blankState(), gameData);
    const dropped = omittedFields.filter(key => first.state.values[key] !== '' && first.state.values[key] !== undefined);
    return { ...result, clearedFields: [...new Set([...dropped, ...result.clearedFields])] };
  }

  /**
   * 排行的統一基準（2026-12-06 使用者決定）：不管匯出檔怎麼設，以下項目一律套用同一個值，
   * 玩家上傳後不需額外操作；上傳的檔案本身不改，只在計算時套用。
   */
  const STANDARD_BOSS_DEFENSE = '83.94';
  const BEAST_SKILL_ENABLED_FIELDS = ['Armor', 'Ring1', 'Ring2'].map(part => `MasterBeast.${part}.Skill.Enabled`);
  function standardize(state) {
    const values = { ...state.values, 'Stage.BossDEF': STANDARD_BOSS_DEFENSE };
    // 聖獸技能（盔甲、兩個戒指）一律不參與計算。
    for (const field of BEAST_SKILL_ENABLED_FIELDS) values[field] = 0;
    // 努特的庇護（特殊靈藥）一律不套用。
    return { ...state, values, nutProtectionPotionEnabled: false };
  }

  function summarize(entry) {
    // Boss 體力條件（只算 > 50% 或 ≤ 50%）一律不採用，所有人都以完整場比較（2026-12-06 使用者決定）。
    // 否則同一份裝備只要切換這個設定，總增幅就會變，強者或排熱也會被算成 0。
    const { bossHealthCondition, ...loadout } = entry.loadout;
    const decoded = decode(loadout);
    const result = { ...decoded, state: standardize(decoded.state) };
    // 職業代碼對不上時計算機會退回預設職業；這種檔案直接視為無效，不能掛錯職業上榜。
    if (result.state.Job !== entry.loadout.Job) throw new Error(`無法辨識職業：${entry.loadout.Job}`);
    const evaluation = evaluateLoadout(gameData, result.state, false, false, 0, 0);
    const damage = evaluation.damage?.result;
    if (!damage) throw new Error(evaluation.damageError?.message ?? '這份配裝無法計算。');
    const stats = {};
    for (const [key, stat] of Object.entries(damage.attributes.stats)) stats[key] = round(stat.finalTotal);
    // 強者（Boss 體力 > 50%）與排熱（≤ 50%）是條件傷害，計算機只在 conditionalDamage 給值，stats 裡固定是 0。
    const conditional = damage.attributes.conditionalDamage ?? {};
    for (const key of ['strongerPct', 'heatPct']) if (Number.isFinite(conditional[key])) stats[key] = round(conditional[key]);
    const values = result.state.values;
    // 致命一擊與極大化有遞減：raw 是計算機的「角色屬性合計」（黃字總和，不含職業被動的遞減來源），actual 是套用遞減、關卡懲罰與上限後副本內的實際機率。
    const rate = item => item ? { actual: round(item.finalRate * 100), raw: round(item.baseRawStatPct) } : null;
    const spiritRecord = [1, 2, 3, 4, 5, 6].map(n => text(values[`SpiritRecord.Class.${n}`])).filter(Boolean);
    return {
      job: result.state.Job,
      attackType: damage.attack.attackType,
      damage: Math.round(damage.finalDamage.finalDamage),
      attackPower: Math.round(damage.attack.attackPower),
      stats,
      stage: { adapt: values['Stage.Adapt'] ?? null, critRatePenalty: values['Stage.CritRatePenalty'] ?? null, bossDefense: values['Stage.BossDEF'] ?? null },
      rates: { critRatePct: rate(damage.combatRates?.critRate), extremizationPct: rate(damage.combatRates?.extremization) },
      spiritRecord,
      beastStoneColor: result.state.masterBeastSpiritStoneColor || null,
      title: label('Effect.Title', values['Effect.Title']),
      gear: gearOf(values),
      // 匯入時被計算機清掉的欄位數（通常代表檔案比目前的遊戲資料舊）。
      clearedFields: result.clearedFields.length,
    };
  }

  /** 個人頁的裝備細節。顯示檔案本身的設定，不套用排行基準。 */
  function detail(entry) {
    const { bossHealthCondition, ...loadout } = entry.loadout;
    return loadoutDetail(gameData, decode(loadout).state, label);
  }

  return { gameData, classes, summarize, detail };
}
