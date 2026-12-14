// 個人頁的「裝備細節」：把計算機的狀態欄位整理成「區塊 → 卡片 → [名稱, 內容] 列」，前端照著排版即可。
// 欄位名稱與單位對照計算機 frontend/main.ts 的裝備面板；計算機改欄位時這裡要跟著改（缺欄位只會少顯示，不影響排行）。
// 聖獸技能不列：排行一律不計入（見 calculator.mjs 的 standardize）。

/**
 * @param gameData 計算機的 game-data.json
 * @param state    解碼後、套用排行基準「之前」的狀態
 * @param label    (欄位, 值) → 顯示名稱；空值回傳 null
 */
export function loadoutDetail(gameData, state, label) {
  const values = state.values;
  const filled = value => value !== undefined && value !== null && value !== '';
  const show = field => (field && filled(values[field]) ? label(field, values[field]) : null);
  const num = value => String(Number(Number(value).toFixed(4)));
  /** 狀態裡以小數存的百分比（0.012 → 1.2%）。 */
  const pct = value => (filled(value) && Number.isFinite(Number(value)) ? `${num(Number(value) * 100)}%` : null);
  const attributeValue = (attribute, value) => {
    if (!filled(attribute)) return null;
    const amount = Number(value) ? pct(value) : null;
    return amount ? `${attribute} ${amount}` : String(attribute);
  };

  const row = (name, value) => (value ? [name, value] : null);
  const numbered = (name, list) => list.filter(Boolean).map((value, i) => [`${name} ${i + 1}`, value]);
  /** 多顆相同的魔法石併成「名稱 ×N」。 */
  const stones = (name, fields) => {
    const counts = new Map();
    for (const value of fields.map(show).filter(Boolean)) counts.set(value, (counts.get(value) ?? 0) + 1);
    return counts.size ? [name, [...counts].map(([value, n]) => (n > 1 ? `${value} ×${n}` : value)).join('、')] : null;
  };
  const card = (title, rows) => {
    const list = rows.flat().length ? rows.filter(Boolean) : [];
    return list.length ? { title, rows: list } : null;
  };
  const section = (id, title, cards) => {
    const list = cards.filter(Boolean);
    return list.length ? { id, title, cards: list } : null;
  };

  // ---------- 防具（左裝＋內裝） ----------
  const slotBy = (list, id, key = 'id') => list.find(item => item[key] === id);
  const armor = gameData.innerwear.slots
    .filter(slot => !slot.enabledBy || state.lowerwearAlternativeEnabled)
    .map(slot => {
      const nephron = values[slot.typeField] === '內布隆';
      const chip = slotBy(gameData.chipSlots.slots, slot.id);
      const circuit = slotBy(gameData.circuits.inputs, slot.id, 'slot');
      const appraisal = slotBy(gameData.appraisals.slots, slot.id);
      const fields = slotBy(gameData.nephronArmor.fields, slot.id, 'slotId');
      const stoneFields = gameData.layout.slots.find(item => item.innerwearId === slot.id)?.stoneFields ?? [];

      // 芯片：名稱＋調校等級＋該等級的數值。
      let chipText = null;
      if (chip && show(chip.attributeField)) {
        const tuning = values[chip.tuningField];
        const level = gameData.chips.chips.find(item => item.id === values[chip.attributeField])?.tuningLevels?.find(item => item.level === tuning);
        chipText = [show(chip.attributeField), filled(tuning) ? tuning : null, level ? `（${num(level.value)}%）` : null].filter(Boolean).join(' ');
      }

      // 電路板可以有多列；沒有列資料時退回單一屬性欄位。
      let circuits = [];
      if (circuit) {
        const stored = values[circuit.attributeField.replace(/\.Attribute$/, '.Rows')];
        try { circuits = JSON.parse(stored).map(item => attributeValue(item.attribute, item.percentageValue)); } catch { /* 沒有列資料 */ }
        if (!circuits.length) circuits = [attributeValue(values[circuit.attributeField], values[circuit.valueField])];
      }

      const transforms = nephron && fields ? fields.transformFields.map(item => attributeValue(values[item.attributeField], values[item.valueField])) : [];
      const magazine = nephron && fields ? [show(fields.magazineField), show(fields.magazineLevelField)].filter(Boolean).join(' ') : '';
      const appraisals = !nephron && appraisal ? appraisal.inputFields.map(show) : [];

      return card(`${slot.name}${nephron ? '（內布隆）' : ''}`, [
        row('強化', [show(slot.enhancementField), filled(values[slot.forgingField]) ? `鍛造 ${values[slot.forgingField]}` : null].filter(Boolean).join('／')),
        ...numbered('鑑定', appraisals),
        ...numbered('變換', transforms),
        row('彈匣', magazine),
        ...numbered('電路', circuits),
        row('芯片', chipText),
        stones('魔法石', nephron ? stoneFields : stoneFields.slice(0, 4)),
      ]);
    });

  // ---------- 武器 ----------
  // 對照計算機的 weapon-types.ts：沒有存武器類型就是原本的武器；深淵武器的成長另外一組欄位。
  const abyss = values['Weapon.Type'] === 'weapon-abyss';
  const weaponName = gameData.growth.weapons.find(item => item.id === (abyss ? 'weapon-abyss' : 'weapon-dragon'))?.name ?? null;
  const growth = abyss ? gameData.growth.abyss : gameData.growth;
  const transforms = !abyss ? gameData.transformations.slots.map(slot => {
    const choice = values[slot.choiceField];
    if (!filled(choice)) return null;
    const rule = gameData.transformations.rules.find(item => item.choice === choice);
    const raw = values[slot.valueField];
    if (!rule || !filled(raw)) return String(choice);
    return `${rule.label} ${num(Number(raw) * rule.valueMultiplier)}${rule.valueMultiplier === 1 ? ' 級' : '%'}`;
  }) : [];
  const weapon = [
    card('基本', [
      row('類型', weaponName),
      row('強化', show('Weapon.ENHC')),
      row('成長', show(growth?.settingKey)),
    ]),
    card('鑑定', numbered('鑑定', Object.values(gameData.weaponAppraisals.groups).map(group => show(group.settingKey)))),
    card('變換', numbered('變換', transforms)),
    card('魔法石與巨石', [
      stones('魔法石', gameData.layout.slots.find(item => item.weapon)?.stoneFields ?? []),
      stones('巨石', gameData.giantStones.settingKeys),
      row('刻印石階級', show(gameData.weaponGrades.settingKey)),
      ...gameData.weaponGrades.colorGroups.map((group, i) => stones(group.name ?? group.label ?? `刻印石 ${i + 1}`, group.settingKeys)),
    ]),
  ];

  // ---------- 飾品 ----------
  const accessories = gameData.layout.slots.filter(slot => slot.group === 'accessories').map(slot => {
    const group = gameData.accessoryEffects.groups.find(item => item.selectionField === slot.selectionField);
    const item = show(slot.selectionField);
    return item ? card(slot.label, [row('裝備', item), ...numbered('鑑定', (group?.inputFields ?? []).map(show))]) : null;
  });
  accessories.push(card('亞特瑪', [row('屬性', show('Atma.Element')), row('顏色', show('Atma.Color'))]));

  // ---------- 時裝與冰 ----------
  const costume = [
    card('連身時裝', [row('裝備', show('Costume.OnePiece')), row('魔法石', show('Costume.MagicStone'))]),
    card('左冰', [
      row('套裝', show('Left.Ice.Set')),
      ...gameData.layout.slots.filter(slot => slot.group === 'leftIce').map(slot => row(slot.label, show(slot.stoneFields?.[0]))),
    ]),
    card('冰武', [row('裝備', show('Ice.Weapon.Set')), stones('魔法石', ['Ice.Weapon.MagicStone.1', 'Ice.Weapon.MagicStone.2'])]),
    card('套裝顏色', [row('左裝', show('Left.Armor.SetColor'))]),
  ];

  // ---------- 聖獸 ----------
  const beast = [['Head', '頭飾'], ['Armor', '盔甲'], ['Necklace', '項鍊'], ['Ring1', '指環 1'], ['Ring2', '指環 2']].map(([part, name]) => {
    const base = `MasterBeast.${part}`;
    const stoneValue = values[`${base}.CustomValue`];
    const stone = show(`${base}.CustomAttribute`);
    return card(name, [
      ...numbered('固定效果', [show(`${base}.Option1`), show(`${base}.Option2`)]),
      row('精靈石', stone && (Number(stoneValue) ? `${stone} ${num(stoneValue)}%` : stone)),
      ...numbered('迷鏡', [1, 2, 3].map(n => attributeValue(values[`${base}.Mirror.${n}.Attribute`], values[`${base}.Mirror.${n}.Value`]))),
    ]);
  });
  beast.unshift(card('整體', [row('聖獸潛力', show('MasterBeast.OverallPotential')), row('精靈石顏色', state.masterBeastSpiritStoneColor || null)]));

  // ---------- 其他效果 ----------
  const percent = field => (Number(values[field]) ? `${num(values[field])}%` : null);
  const others = [
    card('稱號與效果', [
      row('稱號', show('Effect.Title')),
      ...gameData.otherEffects.binaryEffects.map(effect => row(effect.name ?? '效果', show(effect.settingKey))),
      row('消耗品', show('Effect.Consumable')),
      row('環境', show('Effect.Environment')),
      row('巔峰', show('Peak.Option')),
      row('寵物', show('Pet.Passive')),
      row('立繪覺醒 超越技傷', percent('Effect.PortraitAwakening.TranscendenceSkillDamagePct')),
      row('立繪覺醒 強烈技傷', percent('Effect.PortraitAwakening.StrongSkillDamagePct')),
    ]),
    card('公會噴泉', gameData.otherEffects.guildFountain.map(item => row(`第 ${item.stage} 階段`, show(`GuildFountain.Stage${item.stage}`)))),
    card('共鳴', gameData.resonance.effects.map(effect => row(effect.name, Number(values[effect.settingKey]) ? `${values[effect.settingKey]} 點` : null))),
  ];

  return [
    section('armor', '防具', armor),
    section('weapon', '武器', weapon),
    section('accessories', '飾品與亞特瑪', accessories),
    section('costume', '時裝與冰裝', costume),
    section('beast', '聖獸', beast),
    section('others', '其他效果', others),
  ].filter(Boolean);
}
