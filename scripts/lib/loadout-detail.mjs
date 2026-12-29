// 明細面板的「裝備細節」：把計算機的狀態欄位整理成「區塊 → 卡片 → [名稱, 內容, 補充] 列」，前端照著排版即可。
// 補充（可省略）是該項目帶來的屬性數值，數字取自計算機的資料，不在這裡另外維護。
// 欄位名稱與單位對照計算機 frontend/main.ts 的裝備面板；計算機改欄位時這裡要跟著改（缺欄位只會少顯示，不影響排行）。
// 聖獸技能與武器刻印石照檔案列出，並註明總增幅不計入（見 calculator.mjs 的 standardize）。

/**
 * 明細面板「裝備」區的重點欄位（2026-12-29 使用者指定），從完整細節挑出來，兩邊的文字才會一致：
 * 防具只列魔法石、電路、芯片，內布隆另有變換；武器列刻印石、變換，魔法石條列，魔力石分開（畫面上預設摺疊）；聖獸只列技能與迷鏡。
 */
export function equipmentPanel(sections) {
  const cardsOf = id => sections.find(item => item.id === id)?.cards ?? [];
  const pick = (id, names) => cardsOf(id)
    .map(card => ({ ...card, rows: card.rows.filter(([name]) => names.some(item => name === item || name.startsWith(`${item} `))) }))
    .filter(card => card.rows.length);
  const weapon = cardsOf('weapon');
  return {
    weapon: weapon.flatMap(card => card.rows).filter(([name]) => /^(刻印石|變換)( \d+)?$/.test(name)),
    // 一種一項，畫面上條列。
    weaponStones: weapon.flatMap(card => card.rows).find(([name]) => name === '魔法石')?.[1].split('、') ?? [],
    powerStones: weapon.find(card => card.title === '魔力石')?.rows ?? [],
    // 部位 → 卡片（upper、lowerwear、lowerwearAlternative、gloves、shoes）；擺放位置由前端決定。
    armor: Object.fromEntries(pick('armor', ['變換', '電路', '芯片', '魔法石']).filter(card => card.slot).map(({ slot, title, rows }) => [slot, { title, rows }])),
    beast: pick('beast', ['聖獸技能', '迷鏡']).map(({ title, rows }) => ({ title, rows })),
  };
}

/** 計算機畫面上把「雙攻」一律寫成「攻擊力」，這裡跟著用。 */
const attackTerm = text => text.replaceAll('雙攻', '攻擊力');
const NOT_FILLED = '玩家未填寫';

/**
 * @param gameData 計算機的 game-data.json
 * @param state    解碼後、套用排行基準「之前」的狀態
 * @param label    (欄位, 值) → 顯示名稱；空值回傳 null
 * @param rules    計算機的規則函式與選項（見 calculator.mjs）；缺少的部分只會少顯示
 */
export function loadoutDetail(gameData, state, label, rules = {}) {
  const values = state.values;
  const filled = value => value !== undefined && value !== null && value !== '';
  const show = field => (field && filled(values[field]) ? label(field, values[field]) : null);
  const num = value => String(Number(Number(value).toFixed(4)));
  /** 狀態裡以小數存的百分比（0.012 → 1.2%）。 */
  const pct = value => (filled(value) && Number.isFinite(Number(value)) ? `${num(Number(value) * 100)}%` : null);
  /** 「兩極化%」→「兩極化」；隨強化成長的標成「× 強化」，和計算機的選單一致。 */
  const shortName = attribute => String(attribute).replace('（依強化等級）', ' × 強化').replace(/%(?= × 強化$|$)/, '');
  const attributeValue = (attribute, value) => {
    if (!filled(attribute)) return null;
    const amount = Number(value) ? pct(value) : null;
    const name = shortName(attribute);
    return amount ? `${name} ${amount}` : name;
  };

  const row = (name, value, note) => (value ? (note ? [name, value, note] : [name, value]) : null);
  /** list 的項目可以是文字，或 [文字, 補充]。 */
  const numbered = (name, list) => list.filter(Boolean).map((item, i) => row(`${name} ${i + 1}`, ...[item].flat())).filter(Boolean);
  const statText = stats => (stats && rules.statSummary ? rules.statSummary(Object.fromEntries(Object.entries(stats).map(([key, value]) => [key, Number(value.toFixed(2))]))) : '');
  const cooldownText = value => (value ? `所有技能冷卻 -${num(value)}%` : '');
  const notes = (...list) => list.filter(Boolean).join(' · ');

  // 欄位 → 裝備目錄的品項；用來查裝備本身的屬性。
  const itemOf = field => {
    const mapping = gameData.mapping.selections.find(item => item.selectionField === field);
    return mapping && gameData.catalogs[mapping.catalogFile]?.items.find(item => item.slotId === mapping.slotId && item.id === values[field]);
  };
  const itemNote = field => {
    const item = itemOf(field);
    return item ? notes(statText(item.stats), cooldownText(item.cooldownReductionPct)) : '';
  };
  const optionNote = (options, field) => statText(options?.find(item => item.id === values[field])?.stats);
  const enhancementLevel = field => Number(String(values[field] ?? '').match(/\d+/)?.[0]) || 0;
  /** 選項名稱只寫屬性、沒寫數值的（如「流血%」），補上數值。 */
  const withValue = (options, field) => {
    const name = show(field);
    const stats = Object.values(options?.find(item => item.id === values[field])?.stats ?? {});
    return name && stats.length && /[^\d]%$/.test(name) ? `${name.slice(0, -1)} +${num(stats[0])}%` : name;
  };
  /** 多顆相同的魔法石併成「名稱 ×N」。 */
  const stones = (name, fields) => {
    const counts = new Map();
    for (const value of fields.map(show).filter(Boolean)) counts.set(value, (counts.get(value) ?? 0) + 1);
    return counts.size ? [name, [...counts].map(([value, n]) => (n > 1 ? `${value} ×${n}` : value)).join('、')] : null;
  };
  const card = (title, rows, note) => {
    const list = rows.filter(Boolean);
    return list.length ? { title, rows: list, ...(note ? { note } : {}) } : null;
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
        chipText = [shortName(show(chip.attributeField)), filled(tuning) ? ` ${tuning}` : null, level ? `（${num(level.value)}%）` : null].filter(Boolean).join('');
      }

      // 電路板可以有多列；沒有列資料時退回單一屬性欄位。
      let circuits = [];
      if (circuit) {
        const stored = values[circuit.attributeField.replace(/\.Attribute$/, '.Rows')];
        try { circuits = JSON.parse(stored).map(item => attributeValue(item.attribute, item.percentageValue)); } catch { /* 沒有列資料 */ }
        if (!circuits.length) circuits = [attributeValue(values[circuit.attributeField], values[circuit.valueField])];
      }

      const transforms = nephron && fields ? fields.transformFields.map(item => {
        const text = attributeValue(values[item.attributeField], values[item.valueField]);
        const rule = gameData.nephronArmor.transformations.find(entry => entry.name === values[item.attributeField]);
        const level = enhancementLevel(slot.enhancementField);
        return text && [text, rule?.multipliesByEnhancementLevel && level && Number(values[item.valueField])
          ? `強化 ${level} 合計 ${pct(Number(values[item.valueField]) * level)}` : ''];
      }) : [];
      const magazine = nephron && fields ? [show(fields.magazineField), show(fields.magazineLevelField)].filter(Boolean).join(' ') : '';
      const magazineItem = nephron && fields ? gameData.nephronArmor.magazines.find(item => item.id === values[fields.magazineField]) : null;
      const magazineStats = { ...magazineItem?.baseStats };
      const magazineValue = magazineItem?.levelValuesPct?.[enhancementLevel(fields.magazineLevelField) - 1];
      for (const key of magazineItem ? [magazineItem.levelStatKey ?? magazineItem.statKey, ...(magazineItem.additionalLevelStatKeys ?? [])] : []) {
        if (key && magazineValue) magazineStats[key] = magazineValue;
      }
      const appraisals = !nephron && appraisal ? appraisal.inputFields.map(show) : [];

      const result = card(`${slot.name}${nephron ? '（內布隆）' : '（百億）'}`, [
        row('強化', [show(slot.enhancementField), filled(values[slot.forgingField]) ? `鍛造 ${values[slot.forgingField]}` : null].filter(Boolean).join('／')),
        ...numbered('鑑定', appraisals),
        ...numbered('變換', transforms),
        row('彈匣', magazine, statText(magazineStats)),
        ...numbered('電路', circuits),
        row('芯片', chipText),
        stones('魔法石', nephron ? stoneFields : stoneFields.slice(0, 4)),
      ]);
      return result && { ...result, slot: slot.id };
    });

  const colorOption = gameData.colorSetEffects.options.find(item => item.name === values[gameData.colorSetEffects.settingKey]);
  armor.push(card('防具套效', [row('顏色', show(gameData.colorSetEffects.settingKey), statText(colorOption?.stats))]));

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
    const amount = value => `${num(value * rule.valueMultiplier)}${rule.valueMultiplier === 1 ? ' 級' : '%'}`;
    const level = enhancementLevel('Weapon.ENHC');
    return [`${rule.label.replace(/%$/, '')} ${amount(Number(raw))}`, rule.scaleByEnhancement && level ? `強化 ${level} 合計 ${amount(Number(raw) * level)}` : ''];
  }) : [];
  // 魔力石沒有逐顆存檔時，計算機會依階級帶入預設石頭；規則與 projection.ts 相同。
  const powerStones = gameData.weaponGrades.colorGroups.map((group, i) => {
    const name = group.name ?? `魔力石 ${i + 1}`;
    if (group.settingKeys.some(field => values[field] !== undefined)) return stones(name, group.settingKeys);
    const preset = group.options.find(item => item.id === group.presetByGrade?.[values[gameData.weaponGrades.settingKey]]);
    return preset ? [name, `${preset.name} ×${group.settingKeys.length}`] : null;
  });
  // 刻印石：數值可能是固定百分比，或「強化 × 0.5%」。
  const engravings = [1, 2, 3].map(line => {
    const effect = rules.engravingEffects?.find(item => item.id === values[`Weapon.Engraving.${line}.Effect`]);
    if (!effect) return null;
    const value = String(values[`Weapon.Engraving.${line}.Value`] ?? '');
    const name = effect.label.replace(/%$/, '');
    if (!value) return effect.statKey ? `${name}（未填數值）` : name;
    if (value !== 'enhancement') return `${name} +${num(value)}%`;
    const level = enhancementLevel('Weapon.ENHC');
    return [`${name} 強化 × 0.5%`, level ? `強化 ${level} 合計 ${num(level * 0.5)}%` : ''];
  });
  const milestones = abyss ? growth.enhancementMilestones.filter(item => enhancementLevel('Weapon.ENHC') >= item.level) : [];
  const weapon = [
    card('基本', [
      row('類型', weaponName),
      row('強化', show('Weapon.ENHC')),
      ...milestones.map(item => row(`強化 +${item.level}`, statText(item.stats))),
      row('成長', show(growth?.settingKey), statText(growth?.levels.find(item => item.name === values[growth.settingKey])?.stats)),
    ]),
    // 沒填也列出來，看的人才分得出「沒有」和「沒顯示」。
    rules.engravingEffects ? card('刻印石', engravings.some(Boolean) ? numbered('刻印石', engravings) : [['刻印石', NOT_FILLED]], '總增幅不計入刻印石') : null,
    card('鑑定', numbered('鑑定', Object.values(gameData.weaponAppraisals.groups).map(group => show(group.settingKey)))),
    card('變換', numbered('變換', transforms)),
    card('魔法石與巨石', [
      stones('魔法石', gameData.layout.slots.find(item => item.weapon)?.stoneFields ?? []),
      stones('巨石', gameData.giantStones.settingKeys),
    ]),
    card('魔力石', [row('階級', show(gameData.weaponGrades.settingKey)), ...powerStones]),
  ];

  // ---------- 飾品 ----------
  // 換過飾品的檔案可能留著舊的鑑定欄位；只列這件飾品實際能鑑定的條數。
  const appraisalFields = (selectionField, group) => {
    const appraisal = itemOf(selectionField)?.appraisal;
    return group && appraisal?.canAppraise ? group.inputFields.slice(0, appraisal.effectCount ?? 0) : [];
  };
  const accessories = gameData.layout.slots.filter(slot => slot.group === 'accessories').map(slot => {
    const group = gameData.accessoryEffects.groups.find(item => item.selectionField === slot.selectionField);
    const item = show(slot.selectionField);
    return item ? card(slot.label, [
      row('裝備', item, notes(itemNote(slot.selectionField), itemOf(slot.selectionField)?.description)),
      ...numbered('鑑定', appraisalFields(slot.selectionField, group).map(field => withValue(group.optionsByEquipmentId?.[values[slot.selectionField]] ?? group.options, field))),
    ]) : null;
  });
  accessories.push(card('亞特瑪', [row('屬性', show('Atma.Element')), row('顏色', show('Atma.Color'))]));

  const accessoryFields = gameData.mapping.selections.filter(item => item.catalogFile.endsWith('accessories.json')).map(item => item.selectionField);
  const raidSets = rules.raidSets?.(accessoryFields.map(field => values[field]), abyss ? 'weapon-abyss' : 'weapon-dragon') ?? [];
  const atmaPieces = accessoryFields.filter(field => itemOf(field)?.atmaPiece).length;
  const atmaSets = rules.atmaSets?.(atmaPieces, values['Atma.Element'], values['Atma.Color']) ?? [];
  accessories.push(card('套裝效果', [
    ...raidSets.map(item => {
      const set = gameData.raidSets.sets.find(entry => item.sourceId.startsWith(`${entry.id}:`));
      return row(set?.name ?? '套裝', `${item.sourceId.split(':')[1].replace('set', '')} 件`, statText(item.stats));
    }),
    ...atmaSets.map(item => row('亞特瑪', `${atmaPieces} 件`, statText(item.stats))),
  ]));

  // ---------- 時裝與冰 ----------
  const rightIceSlots = gameData.layout.slots.filter(slot => slot.group === 'rightIce' && slot.selectionField);
  const rightIceFields = gameData.mapping.selections.filter(item => item.catalogFile.endsWith('right-ice.json')).map(item => item.selectionField);
  const rightIceSets = (rules.rightIceSets?.(rightIceFields.map(field => itemOf(field)?.seriesId), gameData.rightIceSets.selectionFields.map(field => values[field] ?? '')) ?? [])
    .map(item => {
      const effect = gameData.rightIceSets.effects.find(entry => entry.id === item.sourceId);
      const pieces = effect?.requiredPieces;
      return row(gameData.rightIceSets.series.find(entry => entry.id === effect?.seriesId)?.name ?? '套效',
        pieces ? `${pieces.count} 件${pieces.operator === 'atLeast' ? '以上' : ''}` : '啟用', notes(statText(effect?.stats ?? item.stats), cooldownText(effect?.cooldownReductionPct)));
    });
  const costume = [
    card('連身時裝', [row('裝備', show('Costume.OnePiece'), itemNote('Costume.OnePiece')), row('魔法石', show('Costume.MagicStone'))]),
    card('左冰', [
      row('套裝', show('Left.Ice.Set'), itemNote('Left.Ice.Set')),
      ...gameData.layout.slots.filter(slot => slot.group === 'leftIce').map(slot => row(`${slot.label}魔法石`, show(slot.stoneFields?.[0]))),
    ]),
    card('冰武', [row('裝備', show('Ice.Weapon.Set'), itemNote('Ice.Weapon.Set')), stones('魔法石', ['Ice.Weapon.MagicStone.1', 'Ice.Weapon.MagicStone.2'])]),
    card('右冰', rightIceSlots.map(slot => row(slot.label, show(slot.selectionField), itemNote(slot.selectionField)))),
    card('右冰套效', rightIceSets),
  ];

  // ---------- 聖獸 ----------
  const beastSkill = part => rules.beastSkills?.find(item => item.effect === `MasterBeast.${part}.Skill.Effect`);
  /** 不看玩家的「是否參與計算」，只看選了什麼。 */
  const beastChoice = part => ({ effect: values[`MasterBeast.${part}.Skill.Effect`], value: values[`MasterBeast.${part}.Skill.Value`] });
  const beast = [['Head', '頭飾'], ['Armor', '盔甲'], ['Necklace', '項鍊'], ['Ring1', '指環 1'], ['Ring2', '指環 2']].map(([part, name]) => {
    const base = `MasterBeast.${part}`;
    const stoneValue = values[`${base}.CustomValue`];
    const stone = show(`${base}.CustomAttribute`);
    const skill = beastSkill(part)?.effects.find(item => item.id === beastChoice(part).effect);
    const skillValue = Number(beastChoice(part).value);
    // 指環技能會放大盔甲技能；合計用計算機自己的公式。
    const boosted = part === 'Armor' && skillValue ? rules.beastArmorSkillValue?.(beastChoice('Armor'), [beastChoice('Ring1'), beastChoice('Ring2')]) : null;
    return card(name, [
      ...numbered('固定效果', [show(`${base}.Option1`), show(`${base}.Option2`)]),
      row('精靈石', stone && (Number(stoneValue) ? `${shortName(stone)} ${num(stoneValue)}%` : shortName(stone))),
      // 迷鏡（玩家稱磁條）的「無關傷害」顯示成 --，有效的詞條才看得清楚（2026-12-30 使用者指定）。
      ...numbered('迷鏡', [1, 2, 3].map(n => (values[`${base}.Mirror.${n}.Attribute`] === '無關傷害' ? '--'
        : attributeValue(values[`${base}.Mirror.${n}.Attribute`], values[`${base}.Mirror.${n}.Value`])))),
      row('聖獸技能', !skill ? beastSkill(part) && NOT_FILLED : (skillValue ? `${skill.label} +${num(skillValue)}%` : skill.label), boosted && boosted !== skillValue ? `含指環加成 ${num(boosted)}%` : ''),
    ], skill ? '總增幅不計入聖獸技能' : '');
  });
  beast.unshift(card('整體', [row('聖獸潛力', show('MasterBeast.OverallPotential')), row('精靈石顏色', state.masterBeastSpiritStoneColor || null)]));

  // ---------- 其他效果 ----------
  const percent = field => (Number(values[field]) ? `${num(values[field])}%` : null);
  const others = [
    card('稱號與效果', [
      row('稱號', show('Effect.Title'), optionNote(gameData.otherEffects.titles, 'Effect.Title')),
      ...gameData.otherEffects.binaryEffects.map(effect => row(effect.name ?? '效果', show(effect.settingKey), optionNote(effect.options, effect.settingKey))),
      row('消耗品', show('Effect.Consumable'), optionNote(gameData.otherEffects.consumables, 'Effect.Consumable')),
      row('環境', show('Effect.Environment'), optionNote(gameData.otherEffects.environments, 'Effect.Environment')),
      row('巔峰', show('Peak.Option'), optionNote(gameData.otherEffects.peakOptions, 'Peak.Option')),
      row('寵物', show('Pet.Passive')),
      row('立繪覺醒 超越技傷', percent('Effect.PortraitAwakening.TranscendenceSkillDamagePct')),
      row('立繪覺醒 強烈技傷', percent('Effect.PortraitAwakening.StrongSkillDamagePct')),
    ]),
    card('公會噴泉', gameData.otherEffects.guildFountain.map(item => row(`第 ${item.stage} 階段`, show(`GuildFountain.Stage${item.stage}`)))),
    card('共鳴', gameData.resonance.effects.map(effect => row(effect.name, Number(values[effect.settingKey]) ? `${values[effect.settingKey]} 點` : null,
      statText(Object.fromEntries(Object.entries(effect.stats).map(([key, value]) => [key, value * effect.multiplier * Number(values[effect.settingKey] || 0)])))))),
  ];

  return [
    section('weapon', '武器與刻印石', weapon),
    section('armor', '防具', armor),
    section('beast', '聖獸', beast),
    section('accessories', '飾品與亞特瑪', accessories),
    section('costume', '時裝與冰裝', costume),
    section('others', '其他效果', others),
  ].filter(Boolean).map(item => ({ ...item, cards: item.cards.map(entry => ({ ...entry, rows: entry.rows.map(cells => cells.map(attackTerm)) })) }));
}
