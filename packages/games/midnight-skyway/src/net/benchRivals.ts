// ベンチマーク(?bench=1&rivals=N)用の擬似オンライン対戦。SkywayNet の代わりに BenchRivalNet を渡し、
// 描画・補間・演出・当たり判定を本番と同じ経路で計測する（全相手を視界内に保ち高負荷条件を作る）。
import type { CarState, ClientMsg, RacerInfo, ServerMsg } from '../../../../shared/netProtocol.ts';
import { STATE_HZ } from '../../../../shared/netProtocol.ts';
import { CAR_PALETTES, CAR_TYPES, type CarType } from '../../../../shared/carPalette.ts';

export interface RoutePoint { x: number; y: number; z: number }

/** 相手の並び: 自車から走行ルートに沿って何m前か(ahead)と、横のずれ(m)。前後の位置は phase をずらしてゆっくり揺らし、抜きつ抜かれつを作る。 */
const SLOTS = [
  { ahead: 12, lateral: 1.8, phase: 0 },
  { ahead: 22, lateral: -1.8, phase: 2.1 },
  { ahead: 34, lateral: 1.8, phase: 4.2 },
];
/** 前後の揺れの幅(m)と周期(秒)。いちばん近い相手でも、自車と重ならない(12 - 5 = 7m > 車長) */
const SWAY_M = 5;
const SWAY_PERIOD_S = 9;
const JITTER_MS = 40;
const SEARCH_WINDOW = 40;

export function benchSelfPlayer(type: CarType): RacerInfo {
  const preset = CAR_PALETTES[type][0];
  return { id: 1, name: 'YOU', car: { type, body: preset.bodyColor, roof: preset.roofColor } };
}

export function benchRivalPlayers(count: number): RacerInfo[] {
  return SLOTS.slice(0, count).map((_, i) => {
    const type = CAR_TYPES[(i + 1) % CAR_TYPES.length];
    const preset = CAR_PALETTES[type][i % CAR_PALETTES[type].length];
    return { id: i + 2, name: `RIVAL ${i + 1}`, car: { type, body: preset.bodyColor, roof: preset.roofColor } };
  });
}

/** three.js 非依存でベンチ用の相手姿勢を算出する */
export class BenchRivalPlan {
  readonly count: number;
  private readonly route: RoutePoint[];
  private readonly carLift: number;
  private readonly dist: number[] = [];
  private readonly length: number;
  private readonly closed: boolean;
  private cursor = -1;

  constructor(route: RoutePoint[], carLift: number, count: number) {
    this.route = route;
    this.carLift = carLift;
    this.count = Math.min(count, SLOTS.length);
    let d = 0;
    for (let i = 0; i < route.length; i++) {
      if (i > 0) d += Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
      this.dist.push(d);
    }
    const first = route[0], last = route[route.length - 1];
    this.closed = route.length > 2 && Math.hypot(first.x - last.x, first.z - last.z) < 30;
    this.length = d + (this.closed ? Math.hypot(first.x - last.x, first.z - last.z) : 0);
  }

  private locate(x: number, z: number): number {
    const n = this.route.length;
    const from = this.cursor < 0 ? 0 : this.cursor - SEARCH_WINDOW;
    const to = this.cursor < 0 ? n - 1 : this.cursor + SEARCH_WINDOW;
    let best = Math.max(0, this.cursor), bestD = Infinity;
    for (let k = from; k <= to; k++) {
      const i = this.closed ? ((k % n) + n) % n : Math.min(n - 1, Math.max(0, k));
      const p = this.route[i];
      const dd = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (dd < bestD) { bestD = dd; best = i; }
    }
    this.cursor = best;
    return best;
  }

  private at(d: number): { x: number; y: number; z: number; yaw: number } {
    const r = this.route, n = r.length;
    if (this.closed) d = ((d % this.length) + this.length) % this.length;
    else d = Math.min(this.dist[n - 1], Math.max(0, d));
    let lo = n - 1, hi = 0;                                   // 周回コースの、終点から始点へ戻る区間
    if (!this.closed || d <= this.dist[n - 1]) {
      lo = 0; hi = n - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (this.dist[mid] <= d) lo = mid; else hi = mid; }
    }
    const a = r[lo], b = r[hi];
    const span = (hi === 0 ? this.length : this.dist[hi]) - this.dist[lo];
    const u = span > 0 ? Math.min(1, Math.max(0, (d - this.dist[lo]) / span)) : 0;
    return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u + this.carLift, z: a.z + (b.z - a.z) * u, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
  }

  /** 自車の姿勢から相手姿勢を生成する（演出負荷を本番に合わせるためステア・ドリフト等は自車値を流用） */
  public states(own: CarState, tSec: number): CarState[] {
    const base = this.dist[this.locate(own[0], own[2])];
    const out: CarState[] = [];
    for (let i = 0; i < this.count; i++) {
      const slot = SLOTS[i];
      const ahead = slot.ahead + Math.sin((tSec / SWAY_PERIOD_S) * 2 * Math.PI + slot.phase) * SWAY_M;
      const p = this.at(base + ahead);
      const x = p.x + Math.cos(p.yaw) * slot.lateral, z = p.z - Math.sin(p.yaw) * slot.lateral;
      const p9 = own[9] + ahead / this.length;
      const progress = this.closed ? p9 % 1 : Math.min(1, p9);
      out.push([x, p.y, z, p.yaw, own[4], own[5], own[6], own[7], own[8], progress, own[10] ?? 0]);
    }
    return out;
  }
}

type Handler = (msg: ServerMsg) => void;

/** 本番と同等の JSON 往復・ジッタ負荷で相手状態を配信するダミー通信 */
export class BenchRivalNet {
  private readonly handlers = new Map<string, Set<Handler>>();
  private own: CarState | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private seed = 1;
  private readonly plan: BenchRivalPlan;
  private readonly ids: number[];

  constructor(plan: BenchRivalPlan, players: RacerInfo[]) {
    this.plan = plan;
    this.ids = players.map((p) => p.id);
  }

  public on<T extends ServerMsg['t']>(t: T, fn: (msg: Extract<ServerMsg, { t: T }>) => void): () => void {
    let set = this.handlers.get(t);
    if (!set) this.handlers.set(t, (set = new Set()));
    set.add(fn as Handler);
    return () => set!.delete(fn as Handler);
  }

  public send(msg: ClientMsg): void {
    if (msg.t === 'state') this.own = msg.s;
  }

  public serverNow(): number {
    return Date.now();
  }

  public start(): void {
    this.stop();
    this.timer = setInterval(() => this.tick(), 1000 / STATE_HZ);
  }

  public stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private tick(): void {
    if (!this.own) return;
    const ts = this.serverNow();
    const list = this.plan.states(this.own, ts / 1000);
    const s: Record<number, CarState> = {};
    const sent: Record<number, number> = {};
    list.forEach((st, i) => { s[this.ids[i]] = st; sent[this.ids[i]] = ts; });
    const text = JSON.stringify({ t: 'states', s, ts: sent } satisfies ServerMsg);
    setTimeout(() => this.emit(JSON.parse(text) as ServerMsg), this.jitter());
  }

  // ベンチ再現性のため固定シードでジッタを生成する
  private jitter(): number {
    this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff;
    return (this.seed / 0x7fffffff) * JITTER_MS;
  }

  private emit(msg: ServerMsg): void {
    for (const fn of this.handlers.get(msg.t) ?? []) fn(msg);
  }
}
