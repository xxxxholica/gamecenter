// 固定 > 多数決(同数は抽選) > 全体抽選 の共通決定ルール
export const RANDOM = 'random';

export function tally(choices: (string | null | undefined)[]): Record<string, number> {
  const v: Record<string, number> = {};
  for (const c of choices) if (c) v[c] = (v[c] ?? 0) + 1;
  return v;
}

export function decide(fixed: string, ids: string[], votes: Record<string, number>, rand: () => number = Math.random): string {
  if (fixed !== RANDOM) return fixed;
  const max = Math.max(0, ...ids.map((id) => votes[id] ?? 0));
  const pool = max > 0 ? ids.filter((id) => (votes[id] ?? 0) === max) : ids;
  return pool[Math.floor(rand() * pool.length)];
}
