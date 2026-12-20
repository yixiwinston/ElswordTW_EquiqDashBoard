// 把一份配裝轉成「實戰戰力」試算表左側輸入區要填的內容（規則見 docs/SHEET-CONVERT.md）。
//   node scripts/convert-to-sheet.mjs --calculator <已建置的計算機目錄> <配裝.json> [--lang zh-TW|ko] [--json]
// 配裝檔可以是計算機直接匯出的 JSON（單一配裝或命名配置），也可以是 data/loadouts 裡的 Dash_*.json。
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { loadCalculator } from './lib/calculator.mjs';
import { convertToSheet } from './lib/sheet-convert.mjs';

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: { calculator: { type: 'string' }, lang: { type: 'string', default: 'zh-TW' }, json: { type: 'boolean', default: false } },
});
if (!options.calculator || positionals.length !== 1) {
  console.error('用法：convert-to-sheet.mjs --calculator <目錄> <配裝.json> [--lang zh-TW|ko] [--json]');
  process.exit(2);
}

try {
  const { sheetSource, unwrapProfile } = await loadCalculator(options.calculator);
  const file = unwrapProfile(JSON.parse(await readFile(positionals[0], 'utf8')));
  const result = convertToSheet(sheetSource(file.loadout ? file : { loadout: file }), options.lang);
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else {
    let sheet = null;
    for (const item of result.cells) {
      if (item.sheet !== sheet) console.log(`\n【${sheet = item.sheet}】`);
      console.log([item.cell, item.name, item.value === true ? 'TRUE（勾選）' : item.value === '' ? '（留空）' : item.value, item.preset ? '預設值' : ''].join('\t').trimEnd());
    }
    if (result.notes.length) console.log(`\n注意：\n${result.notes.map(note => `- ${note}`).join('\n')}`);
  }
} catch (error) {
  console.error(`轉換失敗：${error.message}`);
  process.exit(1);
}
