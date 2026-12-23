// キーは packages/hub/src/games.ts の slug と一致させる
import type { GameModule } from '../engine.ts';
import { SkywayGame } from './skyway.ts';
import { SumoGame } from './sumo.ts';
import { TowerGame } from './tower.ts';

export const GAME_FACTORIES: Record<string, () => GameModule> = {
  'midnight-skyway': () => new SkywayGame(),
  'sumo-smash-3d': () => new SumoGame(),
  'tower-stack': () => new TowerGame(),
};

