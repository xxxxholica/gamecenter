import { saveLeaderboardScore } from '../../../shared/arcadeLeaderboard';

export class RankingStore {
  static add(score: number, name = 'ゲスト') {
    return saveLeaderboardScore('tani-runner-124', score, name);
  }
}
