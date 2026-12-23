import * as THREE from 'three';
import { InputManager } from './input';

export interface StageResult {
  completed: boolean;
  success: boolean;
  scorePercent: number; // 0〜100
  judgmentText: string; // "大惨事" または "成功"
}

/** 種目の始まる前に大きく出す一言 */
export interface StageBriefing {
  headline: string; // 何をする種目かを一言で。例: 溢れる前に止めろ
}

export interface Stage {
  id: number;
  numberText: string;
  title: string;
  mission: string;
  instruction: string;
  limitLabel: string;
  briefing: StageBriefing;
  init(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  start(): void;
  update(dt: number, input: InputManager): StageResult | null;
  cleanup(scene: THREE.Scene): void;
  getLimitValue(): number; // 0〜100
  getRemainingTime(): number;
  getSubInfo?(): string | null;
  /** プレイ中、画面中央に出し続けたい一文(見逃されやすい重要な一言だけに使う) */
  getCenterHint?(): string | null;
  triggerFailureEffects(): void;
}
