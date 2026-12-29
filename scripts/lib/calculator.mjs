// 對配裝模擬器（damage-calculator）內部模組的依賴全部集中在這裡：解碼匯出檔、計算數值。
// build-index（產生排行資料）與 check-with-calculator（PR 檢查）共用，兩邊的判定才會一致。
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { equipmentPanel, loadoutDetail } from './loadout-detail.mjs';

/** 載入已建置的計算機（需先在該目錄執行 pnpm install && pnpm run build）。 */
export async function loadCalculator(calculator) {
  const calculatorModule = path => import(pathToFileURL(resolve(calculator, 'dist', path)).href);
  const gameData = JSON.parse(await readFile(resolve(calculator, 'dist/data/game-data.json'), 'utf8'));
  const { parseLoadoutJson, serializeLoadout, exportWorkingLoadout } = await calculatorModule('frontend/loadout-transfer.js');
  const { evaluateLoadout } = await calculatorModule('frontend/projection.js');
  const { criticalTierRate, extremizationTierRate } = await calculatorModule('calculation/probability.js');
  // 計算機 v5.02.05 起裝備選項在狀態裡是固定代號，顯示前要換回名稱；更舊的版本本來就是名稱，沒有這個模組。
  const { catalogLabel } = await calculatorModule('frontend/catalog-identity.js').catch(error => {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    return {};
  });
  // 冷卻減少的合計只用在試算表轉換；計算機 v6.01.06 起才有。
  const { rightIceCooldown } = await calculatorModule('frontend/right-ice-cooldown.js').catch(error => {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    return {};
  });

  // 裝備細節用的規則；計算機搬動模組時只會少顯示幾列，不影響排行。
  const optional = async (path, pick) => {
    try { return pick(await calculatorModule(path)); } catch (error) { console.warn(`  裝備細節缺少 ${path}：${error.message}`); return {}; }
  };
  /** 規則函式遇到不合法的組合會丟例外；細節只是顯示，當成沒有套效。 */
  const lenient = run => (...values) => { try { return run(...values); } catch { return []; } };
  const detailRules = {
    ...await optional('frontend/equipment-stat-summary.js', module => {
      const summary = module.createEquipmentStatSummary([...gameData.attributes.attributes, { key: 'cooldownReductionPct', name: '冷卻減少%', unit: 'percent' }]
        .map(item => ({ ...item, unit: item.key.endsWith('Pct') ? 'percent' : item.unit })));
      return { statSummary: stats => summary(stats) };
    }),
    ...await optional('calculation/weapon-engravings.js', module => ({ engravingEffects: module.weaponEngravingEffects })),
    ...await optional('calculation/beast-armor-skill.js', module => ({ beastSkills: module.beastSkills, beastArmorSkillValue: module.effectiveBeastArmorSkillValue })),
    ...await optional('calculation/equipment-effects.js', module => ({
      raidSets: lenient((items, weapon) => module.resolveRaidSetEffects(gameData.raidSets, items, weapon)),
      atmaSets: lenient((pieces, element, color) => module.resolveAtmaSetEffects(gameData.atma, pieces, element, color)),
      rightIceSets: lenient((series, selected) => module.resolveRightIceSetEffects(gameData.rightIceSets, series, selected)),
    })),
  };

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
    // 沒有存武器類型就是原本的武器；深淵武器的成長存在另一個欄位。
    const abyss = values['Weapon.Type'] === 'weapon-abyss';
    const weaponName = gameData.growth.weapons?.find(item => item.id === (abyss ? 'weapon-abyss' : 'weapon-dragon'))?.name;
    const weapon = [['武器', weaponName], ['強化', values['Weapon.ENHC']], ['成長', values[abyss ? 'Weapon.AbyssGrowth' : 'Weapon.Growth']], ['亞特瑪', values['Atma.Element']]]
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
  const ENGRAVING_ENABLED_FIELDS = [1, 2, 3].map(line => `Weapon.Engraving.${line}.Enabled`);
  function standardize(state) {
    const values = { ...state.values, 'Stage.BossDEF': STANDARD_BOSS_DEFENSE };
    // 聖獸技能（盔甲、兩個戒指）一律不參與計算。
    for (const field of BEAST_SKILL_ENABLED_FIELDS) values[field] = 0;
    // 武器刻印石一律不計入（2026-12-20 使用者決定）；效果與數值保留，試算表轉換仍會讀取。
    for (const field of ENGRAVING_ENABLED_FIELDS) values[field] = 0;
    // 努特的庇護（特殊靈藥）一律不套用。
    return { ...state, values, nutProtectionPotionEnabled: false };
  }

  /** 解碼、套用排行基準並實算；排行與試算表轉換共用，兩邊才會是同一份數字。 */
  function evaluate(entry) {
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
    return { result, damage, evaluation };
  }

  /** 整理失敗只少顯示這幾格，不能讓投稿上不了榜。 */
  function equipmentOf(state) {
    try {
      return equipmentPanel(loadoutDetail(gameData, state, label, detailRules));
    } catch (error) {
      console.warn(`  裝備欄位整理失敗：${String(error?.message ?? error).slice(0, 200)}`);
      return null;
    }
  }

  function summarize(entry) {
    const { result, damage } = evaluate(entry);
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
      equipment: equipmentOf(result.state),
      // 匯入時被計算機清掉的欄位數（通常代表檔案比目前的遊戲資料舊）。
      clearedFields: result.clearedFields.length,
    };
  }

  /** 明細面板的裝備細節。顯示檔案本身的設定，不套用排行基準。 */
  function detail(entry) {
    const { bossHealthCondition, ...loadout } = entry.loadout;
    return loadoutDetail(gameData, decode(loadout).state, label, detailRules);
  }

  /** 「匯出命名配置」的檔案（damage-calculator-profile）換回一般配裝匯出檔；其他檔案原樣傳回。只給本機的轉換工具用。 */
  function unwrapProfile(file) {
    if (file?.format !== 'damage-calculator-profile') return file;
    return JSON.parse(exportWorkingLoadout(parseLoadoutJson(JSON.stringify(file), blankState(), gameData).state));
  }

  /** 轉成「實戰戰力」試算表所需的原始資料；對應規則在 sheet-convert.mjs。 */
  function sheetSource(entry) {
    const { result: { state }, damage, evaluation } = evaluate(entry);
    const show = field => label(field, state.values[field]);
    const stats = {};
    for (const [key, stat] of Object.entries(damage.attributes.stats)) {
      // 兩件下衣是取平均，來源也要折半，扣除時才對得上合計。
      const half = list => (list ?? []).map(item => ({ sourceId: item.sourceId, valuePct: item.valuePct / 2 }));
      stats[key] = {
        total: stat.totalBeforeCap,
        sources: [...stat.sharedSources, ...half(stat.lowerwearASources), ...half(stat.lowerwearBSources)],
      };
    }
    const magical = damage.attack.attackType === 'magical';
    return {
      job: state.Job,
      attack: {
        type: damage.attack.attackType, power: damage.attack.attackPower, max: damage.attack.upperDamage,
        weapon: magical ? damage.attack.weaponMagicalAttack : damage.attack.weaponPhysicalAttack,
      },
      stats,
      strongerPct: damage.attributes.conditionalDamage?.strongerPct ?? 0,
      heatPct: damage.attributes.conditionalDamage?.heatPct ?? 0,
      criticalTierRate, extremizationTierRate,
      // 和計算機「冷卻減少%」卡片相同：右冰裝備與套效，加上共鳴、聖獸頭飾、賦靈錄。
      cooldownPct: rightIceCooldown
        ? rightIceCooldown(gameData, state.values) + (evaluation.cooldownSources ?? []).reduce((sum, item) => sum + item.valuePct, 0)
        : null,
      engravings: [1, 2, 3].map(line => ({
        effect: state.values[`Weapon.Engraving.${line}.Effect`] ?? null,
        value: state.values[`Weapon.Engraving.${line}.Value`] ?? null,
      })),
      suppressionTitle: state.suppressionTitleEnabled === true,
      stage: { adapt: state.values['Stage.Adapt'], critRatePenalty: state.values['Stage.CritRatePenalty'] },
      nephronRaid: state.nephronRaidEnabled === true,
      transcendenceShare: state.transcendenceSkillDamageSharePct ?? 100,
      classSkills: state.classSkillVersions ?? {},
      beastStoneColor: state.masterBeastSpiritStoneColor,
      values: {
        peak: show('Peak.Option'), environment: show('Effect.Environment'), consumable: show('Effect.Consumable'),
        emblem: show('Effect.Emblem'), title: show('Effect.Title'),
        faceTop: show('Accessory.FaceTop'), faceBottom: show('Accessory.FaceBottom'),
        ring: show('Accessory.Ring1'), earring: show('Accessory.Earring'),
        armorSet: show('Left.Armor.SetColor'), atmaElement: show('Atma.Element'), atmaColor: show('Atma.Color'),
        weaponType: state.values['Weapon.Type'], weaponEnhancement: show('Weapon.ENHC'),
      },
      // 順序就是試算表的列順序：上衣、下衣、手套、鞋子。
      armor: [['Upper', 'Upper', '上衣'], ['Lowerwear', 'Bottom', '下衣'], ['Gloves', 'Gloves', '手套'], ['Shoes', 'Shoes', '鞋子']]
        .map(([id, enhancement, name]) => ({
          name, type: show(`Innerwear.${id}.Type`), enhancement: show(`Left.Armor.${enhancement}.ENHC`),
          magazine: show(`Innerwear.${id}.Magazine.Type`), magazineLevel: show(`Innerwear.${id}.Magazine.Level`),
        })),
    };
  }

  return { gameData, classes, summarize, detail, sheetSource, unwrapProfile };
}
