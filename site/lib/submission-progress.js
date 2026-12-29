// 送出後的進度判斷：把 Worker 的「我的配裝」與已發布的 index.json 對起來，得知這次送出走到哪一步。
// 純函式，不碰畫面與網路，單元測試在 scripts/test/submission-progress.test.mjs。

/** 送出後第幾次查詢要等幾秒。從送出到上榜約 1～2 分鐘，所以前面密、後面疏，共約 10 分鐘後停止。 */
export const POLL_SECONDS = [15, 15, 15, 20, 20, 30, 30, 60, 60, 60, 120, 120];

/** index.json 的配裝 → Map(id → 投稿時間)，用來判斷網站上的是不是新版。 */
export const publishedTimes = index => new Map(index.entries.map(entry => [entry.id, entry.submittedAt]));

/**
 * 一份等待中的送出目前的階段：
 *   checking＝自動檢查中、publishing＝已通過、網站更新中、done＝網站上已是新結果、rejected＝被退回。
 * waiting：{ before, removing }，before 是送出前網站上那一份的投稿時間（沒有就是 null）。
 * entry：/api/me 裡的那一份（沒有就是 undefined）；publishedAt：網站上目前的投稿時間（沒有就是 null）。
 */
export function submissionStage({ before, removing }, entry, publishedAt) {
  if (entry?.status === 'rejected') return 'rejected';
  if (entry?.status === 'pending') return 'checking';
  if (removing) {
    if (entry?.live) return 'checking';
    return publishedAt === null ? 'done' : 'publishing';
  }
  if (!entry) return 'checking'; // 剛送出，清單還沒跟上
  return publishedAt !== null && publishedAt !== before ? 'done' : 'publishing';
}
