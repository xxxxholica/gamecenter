import type { FighterSnap, FxEvent, InputTuple, ServerMsg } from '../../../../shared/sumoProtocol';
import type { SumoNet } from './net';
import { InputSender, SnapBuffer, lerpFighter } from './snapshot';

export type ResultsMsg = Extract<ServerMsg, { t: 'results' }>;

export interface MatchHandlers {
  onResults(res: ResultsMsg): void;
  onDisconnect(): void;
}

export interface MatchView {
  /** ラウンド進行(ROUND_NAMES の添字) */
  rs: number;
  w: number[];
  f: FighterSnap[];
  /** リセット回数（変化時に補間を切るために使う） */
  rc: number;
}

/** サーバー権威の対戦状態を管理し、入力の送信間引き（InputSender）と約 20Hz スナップショットの遅延補間（SnapBuffer）を担う */
export class OnlineMatch {
  /** 自分の力士の番号(start の players の並びでの位置) */
  public readonly slot: number;
  public readonly count: number;
  public disconnected = false;

  private readonly net: SumoNet;
  private readonly offs: (() => void)[] = [];
  private readonly buffer = new SnapBuffer();
  private readonly sender = new InputSender();
  private finished = false;

  constructor(net: SumoNet, slot: number, count: number, handlers: MatchHandlers) {
    this.net = net;
    this.slot = slot;
    this.count = count;
    this.offs.push(
      net.on('snap', (m) => this.buffer.push(m, Date.now())),
      net.on('results', (m) => {
        this.finished = true;
        handlers.onResults(m);
      }),
      net.onClose(() => {
        this.disconnected = true;
        handlers.onDisconnect();
      }),
    );
  }

  /** 毎フレームの操作を渡す。送るべき時だけ送る(moveX/Z はワールド座標)。 */
  public sendInput(nowMs: number, moveX: number, moveZ: number, isMoving: boolean, strikePressed: boolean, strike: boolean, strikeReleased: boolean, grabPressed: boolean): void {
    if (this.disconnected || this.finished) return;
    const i: InputTuple | null = this.sender.update(nowMs, moveX, moveZ, isMoving, strikePressed, strike, strikeReleased, grabPressed);
    if (i) this.net.send({ t: 'input', i });
  }

  public view(nowMs: number): MatchView | null {
    const s = this.buffer.sample(nowMs);
    if (!s) return null;
    const { a, b, t } = s;
    return {
      rs: a.rs,
      w: a.w,
      rc: a.rc,
      f: a.f.map((f, i) => lerpFighter(f, b?.f[i] ?? null, t)),
    };
  }

  public drainEvents(nowMs: number): FxEvent[] {
    return this.buffer.drainEvents(nowMs);
  }

  public dispose(): void {
    this.offs.forEach((f) => f());
    this.offs.length = 0;
    this.buffer.clear();
    this.sender.reset();
  }
}
