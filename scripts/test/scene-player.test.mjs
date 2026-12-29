import assert from 'node:assert/strict';
import test from 'node:test';
import { nextLevel } from '../../site/lib/scene-player.js';

test('背景降畫質：每一階都要真的比較省，最後一階回傳 -1', () => {
  assert.equal(nextLevel(0, 1.25), 1);
  assert.equal(nextLevel(0, 1), 2); // 一倍螢幕的前兩階解析度相同，直接跳過
  assert.equal(nextLevel(2, 1), 3);
  assert.equal(nextLevel(3, 1), -1);
  assert.equal(nextLevel(0, 0.5), 3); // 只剩降幀率有幫助
});
