// ライフとクリアボーナスの設定(three.js などに依存しない。テストから読めるように stage.ts から分けてある)。

export const INITIAL_LIVES = 5;

/** タイムボーナス(残り秒×100)とは別に加算。ステージ数変更時は stage.ts の FINAL_STAGE と合わせる */
export const STAGE_CLEAR_BONUS: Readonly<Record<number, number>> = {
  1: 3_000,
  2: 5_000,
  3: 8_000,
  4: 12_000,
  5: 20_000,
};

/** ステージ番号に対するクリアボーナス。表にない番号(想定外)は、いちばん先のステージの値 */
export function stageClearBonus(stage: number): number {
  const last = Math.max(...Object.keys(STAGE_CLEAR_BONUS).map(Number));
  return STAGE_CLEAR_BONUS[stage] ?? STAGE_CLEAR_BONUS[last];
}
