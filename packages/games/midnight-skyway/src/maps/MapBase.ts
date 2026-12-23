import * as THREE from 'three';
import type { CarController } from '../core/CarController';

export interface MapMetadata {
  id: string;
  name: string;
  subtitle: string;
  area: string;
  courseLength: string;
  difficulty: '★☆☆☆☆' | '★★☆☆☆' | '★★★☆☆' | '★★★★☆' | '★★★★★';
  description: string;
  keySpots: string[];
  attribution?: string;
  /** HUD に表示するデータ出典の短いバッジ */
  tag?: string;
}

export abstract class MapBase {
  public abstract readonly metadata: MapMetadata;
  public group: THREE.Group;
  public abstract readonly startPosition: THREE.Vector3;
  public abstract readonly startRotationY: number;
  public roadSpline: THREE.CatmullRomCurve3 | null = null;
  public checkpoints: THREE.Vector3[] = [];
  /** ミニマップ用の追加ルート（分岐・対向車線） */
  public overviewRoutes: { points: THREE.Vector2[]; drivable: boolean }[] = [];
  public fogDensity?: number;
  /** カメラの描画距離（既定 2000） */
  public viewDistance?: number;

  /** true でライバル・制限時間ゲート・ドリフトブーストを有効化（false は純粋なタイムアタック） */
  public readonly competitive: boolean = false;

  /** ライバル用の周回ルート点列（約2m間隔）。未対応マップは null */
  public getRoutePoints(): THREE.Vector3[] | null { return null; }

  /** 欄干間の路面幅（m）。路肩演出に使用、不明時は null */
  public getRoadWidth(): number | null { return null; }

  /** 道沿いの反射板・鋲の間隔(走行ルートのサンプル数。1サンプル約2m)。 */
  public readonly roadsideStep: number = 4;

  /** 勾配が車両速度に与える影響度（0=無効）。ライバルも同じ物理で走行する */
  public getGradeEffect(): number { return 0; }

  /** ルート点列に対する車体原点の浮き高さ（m） */
  public getCarLift(): number { return 0; }

  public getSurfaceY(_pos: { x: number; z: number }): number { return 0; }

  /** リスポーン時にルート追跡をリセットし路面へ接地させる */
  public onRespawn(_car: CarController): void {}

  public setGoalVisible(_on: boolean): void {}

  /** ゴール時に旗を砕く（carVel は m/s） */
  public burstGoal(_carVel: THREE.Vector3): void {}

  public resetGoal(): void {}

  /** 走行ルートの点 i の上に屋根(トンネル・洞門)があるか。ゴール後のカメラが上空へ上がってよいかの判断に使う */
  public isRoofed(_i: number): boolean { return false; }

  constructor() {
    this.group = new THREE.Group();
  }

  /** マップ読込時に呼ばれ、テクスチャの複数フレーム分割転送に使う */
  public attachRenderer(_renderer: THREE.WebGLRenderer): void {}

  public abstract buildMap(): void;
  public async loadOpenData?(): Promise<void>;

  public update(_dt: number, _carPosition: THREE.Vector3): void {}

  public constrainCar(_car: CarController, _dt: number = 1 / 60): void {}

  public getProgressFraction(): number {
    return 0;
  }

  public dispose(): void {
    this.group.traverse((child) => {
      if (child instanceof THREE.Mesh || child instanceof THREE.Points) {
        if (child.geometry) child.geometry.dispose();
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m) => {
          if (!m) return;
          (m as THREE.MeshStandardMaterial).map?.dispose();
          m.dispose();
        });
      }
    });
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
  }
}
