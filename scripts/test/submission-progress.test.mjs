import assert from 'node:assert/strict';
import test from 'node:test';
import { publishedTimes, submissionStage } from '../../site/lib/submission-progress.js';

const live = { status: 'live', live: true };
const pending = { status: 'pending', live: true };

test('新投稿：檢查中 → 網站更新中 → 完成', () => {
  const waiting = { before: null, removing: false };
  assert.equal(submissionStage(waiting, undefined, null), 'checking');
  assert.equal(submissionStage(waiting, { status: 'pending', live: false }, null), 'checking');
  assert.equal(submissionStage(waiting, live, null), 'publishing');
  assert.equal(submissionStage(waiting, live, 't1'), 'done');
});

test('更新既有配裝：網站上還是舊版時不算完成', () => {
  const waiting = { before: 't1', removing: false };
  assert.equal(submissionStage(waiting, pending, 't1'), 'checking');
  assert.equal(submissionStage(waiting, live, 't1'), 'publishing');
  assert.equal(submissionStage(waiting, live, 't2'), 'done');
});

test('刪除：從網站消失才算完成', () => {
  const waiting = { before: 't1', removing: true };
  assert.equal(submissionStage(waiting, pending, 't1'), 'checking');
  assert.equal(submissionStage(waiting, live, 't1'), 'checking');
  assert.equal(submissionStage(waiting, undefined, 't1'), 'publishing');
  assert.equal(submissionStage(waiting, undefined, null), 'done');
});

test('被退回優先於其他判斷', () => {
  assert.equal(submissionStage({ before: 't1', removing: false }, { status: 'rejected', live: true }, 't1'), 'rejected');
});

test('publishedTimes 以配裝 id 對應投稿時間', () => {
  assert.deepEqual([...publishedTimes({ entries: [{ id: 'a/b', submittedAt: 't1' }] })], [['a/b', 't1']]);
});
