import * as THREE from 'three';
import type { CarController } from './CarController';

/** ゴール後のウィニングラン用にルートを追従する自動運転（純粋追従、ドリフトなし）。 */
export class AutoPilot {
  private idx = 0;
  private readonly spacing: number;

  constructor(private readonly route: THREE.Vector3[], private readonly car: CarController, private readonly cruise = 20, private readonly minSpeed = 11) {
    let best = Infinity;
    route.forEach((p, i) => {
      const d = (p.x - car.position.x) ** 2 + (p.z - car.position.z) ** 2 + (p.y - car.position.y) ** 2; // 立体交差で上下に道路が重なるため3D距離を使う
      if (d < best) { best = d; this.idx = i; }
    });
    this.spacing = 2.0;
    this.car.autopilot = { steer: 0, throttle: false, brake: false };
  }

  public stop(): void {
    if (this.car.autopilot) this.car.autopilot = null;
  }

  public update(): void {
    const ap = this.car.autopilot;
    if (!ap) return;
    const r = this.route, n = r.length, car = this.car, px = car.position.x, pz = car.position.z;
    let best = Infinity, bi = this.idx;
    for (let k = -30; k <= 30; k++) {
      const i = (this.idx + k + n * 4) % n, d = (r[i].x - px) ** 2 + (r[i].z - pz) ** 2;
      if (d < best) { best = d; bi = i; }
    }
    this.idx = bi;

    const speed = Math.max(0, car.speed);
    const look = THREE.MathUtils.clamp(speed * 0.9, 9, 26);
    const ahead = r[(bi + Math.round(look / this.spacing)) % n];
    let err = Math.atan2(ahead.x - px, ahead.z - pz) - car.rotationY;
    while (err > Math.PI) err -= 2 * Math.PI;
    while (err < -Math.PI) err += 2 * Math.PI;
    ap.steer = THREE.MathUtils.clamp(err * 1.8, -1, 1);

    // 約50m先の方位変化からカーブ前の目標速度を決める
    const h = (i: number): number => { const a = r[i % n], b = r[(i + 3) % n]; return Math.atan2(b.x - a.x, b.z - a.z); };
    let turn = h(bi + 25) - h(bi);
    while (turn > Math.PI) turn -= 2 * Math.PI;
    while (turn < -Math.PI) turn += 2 * Math.PI;
    const target = this.cruise - Math.min(1, Math.abs(turn) / 1.2) * (this.cruise - this.minSpeed);
    ap.throttle = speed < target;
    ap.brake = speed > target + 5; // 明確な速度超過時のみブレーキを使い、通常は惰性減速に任せる
  }
}
