// 明細面板的方格依角色上色。色號來自使用者的 CharacterGradientColors.txt（2026-12-30）：[漸層起點, 漸層終點]。
// 新職業加進對應角色即可；不在表上的職業（目前是 Kylim 的 EX）沿用預設配色。
const CHARACTERS = [
  ['Elsword', '#db2f2f', '#ff7171', 'KE RM IM GE'],
  ['Aisha', '#9400d3', '#f19af7', 'AS OZ MM LA'],
  ['Rena', '#41d941', '#90ee90', 'AN DaB TW PR'],
  ['Raven', '#333333', '#b2b2b2', 'FB RH NI RE'],
  ['Eve', '#ff93ae', '#ffb2c5', 'CU CE CS CA'],
  ['Chung', '#99ccff', '#b1d9ff', 'CC FP CeT DiA'],
  ['Ara', '#ef8d2d', '#f7b653', 'VI BR SH SU'],
  ['Elesis', '#9b111e', '#e78888', 'ES FL BQ AD'],
  ['Add', '#9f81f7', '#bca9f5', 'DB DN MP OM'],
  ['Luciel', '#1953b4', '#90b1e6', 'CT IN DA DE'],
  ['Rose', '#e9c92c', '#f2e46f', 'TB BMa MN PO'],
  ['Ain', '#19d2a8', '#50eeb9', 'RI BL HE BI'],
  ['Laby', '#db4183', '#ff99d6', 'EW RS NL TP'],
  ['Noah', '#414482', '#9ca2c5', 'LI CEL NP MO'],
  ['Lithia', '#315f4f', '#61ce88', 'GB AV AC MI'],
];
const BY_CLASS = new Map(CHARACTERS.flatMap(([, from, to, classes]) => classes.split(' ').map(id => [id, { from, to }])));

/** 職業代碼 → { from, to }；沒有指定配色時回傳 null。 */
export const classColors = job => BY_CLASS.get(job) ?? null;
