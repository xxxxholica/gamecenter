export type LaneIndex = 0 | 1 | 2;

export const LANE_COORDINATES: readonly [number, number, number] = [-3, 0, 3] as const;

export enum GameState {
  TITLE = 'TITLE',
  DEMO = 'DEMO',
  PLAYING = 'PLAYING',
  GAMEOVER = 'GAMEOVER',
  CLEARED = 'CLEARED',
}

export enum ObstacleType {
  DESK_CHAIR = 'DESK_CHAIR',
  LOCKER_VAULT = 'LOCKER_VAULT',
  TEACHER = 'TEACHER',
  HANGING_SIGN = 'HANGING_SIGN',
  GIMMICK_JUMP = 'GIMMICK_JUMP',
  GIMMICK_SLIDE = 'GIMMICK_SLIDE',
  GIMMICK_BOMB = 'GIMMICK_BOMB',
  CHARGING_CART = 'CHARGING_CART',
  FALLING_LOCKER = 'FALLING_LOCKER',
  BOUNCING_BALL = 'BOUNCING_BALL',
  SWEEPING_POLISHER = 'SWEEPING_POLISHER',
  FIRE = 'FIRE',
}

/** 分析用: 障害物にやられたときの死因の表示名(内部名のまま送ると読めないため) */
export const OBSTACLE_DEATH_LABELS: Record<ObstacleType, string> = {
  [ObstacleType.DESK_CHAIR]: '机と椅子に激突',
  [ObstacleType.LOCKER_VAULT]: 'ロッカー・跳び箱に激突',
  [ObstacleType.TEACHER]: '生活指導の先生に捕まった',
  [ObstacleType.HANGING_SIGN]: '看板に激突',
  [ObstacleType.GIMMICK_JUMP]: '低い障害物に激突',
  [ObstacleType.GIMMICK_SLIDE]: '低いシャッターに激突',
  [ObstacleType.GIMMICK_BOMB]: '段ボール壁に激突',
  [ObstacleType.CHARGING_CART]: '暴走配膳台に激突',
  [ObstacleType.FALLING_LOCKER]: '倒壊ロッカーに潰された',
  [ObstacleType.BOUNCING_BALL]: 'バウンドボールに激突',
  [ObstacleType.SWEEPING_POLISHER]: '清掃ポリッシャーに激突',
  [ObstacleType.FIRE]: '業火に突っ込んだ',
};

export interface GameScore {
  score: number;
  combo: number;
  maxCombo: number;
  distance: number;
  destroyedCount: number;
  dodgedSignsCount: number;
  timeRemaining: number;
  grade: string;
}

export interface GameInputState {
  laneLeft: boolean;      // 押下瞬間のみ true
  laneRight: boolean;     // 押下瞬間のみ true
  jump: boolean;          // 押下瞬間のみ true
  slide: boolean;         // 押下中は継続して true
  attack: boolean;
  shootShuriken: boolean; // 後方互換
  throwBomb: boolean;     // 後方互換
  startOrRetry: boolean;
  menuNav: number[];      // 押下瞬間の上・左 = -1 / 下・右 = +1
  cancel?: boolean;
  anyKey: boolean;
}
