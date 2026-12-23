// ゲーム非依存の対戦ルーム進行(ホスト不在)。ゲーム固有ルールは GameModule に委譲する。
// 遷移: lobby → 2人以上で自動開始カウントダウン → loading → racing → 結果配信後に空へリセット。
import { log } from './log.ts';

/** 通信メッセージ(JSON)。`t` が種類。ゲームごとの型は shared 側で定義し、ここでは緩く扱う。 */
export type Msg = { t: string; [k: string]: unknown };

export interface Peer {
  id: number;
  send(msg: Msg): void;
  close(code: number): void;
}

export interface Member<D = unknown> {
  peer: Peer;
  name: string;
  loaded: boolean;
  /** ゲーム固有のデータ(GameModule<D> が onJoin で初期化して使う) */
  data: D;
}

/** 管理画面に出すゲーム固有の設定項目(選択肢の中から選ぶ)。 */
export interface ConfigField {
  key: string;
  label: string;
  options: { value: string; label: string }[];
}

export type RoomPhase = 'lobby' | 'loading' | 'racing';

export interface GameModule<D = any> {
  readonly id: string;
  readonly maxPlayers: number;
  /** スナップショットが大きいゲームのみパケット上限を引き上げる(未指定は既定上限) */
  readonly maxPayloadBytes?: number;
  /** 実行(racing)の最大時間。誰も終わらせなくても、この時間で強制終了して空に戻す */
  readonly maxPlayMs: number;
  readonly config: ConfigField[];
  /** 参加者に割り当てる名前の候補リスト(使われていない名前からランダムに選ぶ)。未指定なら PLAYER 1〜4 */
  readonly playerNames?: string[];
  /** 満員になったら、自動開始までの待ちをこの時間(ms)に縮める。未指定なら満員でも通常どおり待つ(1on1 のゲーム向け) */
  readonly startWhenFullMs?: number;
  attach(room: Room<D>): void;
  getConfig(): Record<string, string>;
  /** 主催者の設定を反映する(不正な値は無視する) */
  setConfig(cfg: Record<string, string>): void;
  /** 次のレースの確定値(ランダムを引いた結果など)。管理画面の表示用 */
  resolved(): Record<string, string>;
  onJoin(m: Member<D>): void;
  onLeave(m: Member<D>): void;
  onReset(): void;
  /** 待機表示に出す参加者ごとの情報(名前以外) */
  playerInfo(m: Member<D>): object;
  roomExtra(): object;
  /** 待機中の希望。エラーコード(クライアントへ error として返す)か null */
  onPref(m: Member<D>, msg: Msg): string | null;
  /** 開始の確定(未選択の自動決定など)。全員へ送る start メッセージを返す */
  prepareStart(): Msg;
  /** 全員のロードが揃った(または待ち切れた)。全員へ送る go メッセージを返す */
  onGo(): Msg;
  /** 実行中のメッセージ(state/finish など)。不正な値は黙って捨てる */
  onPlayMessage(m: Member<D>, msg: Msg): void;
  /** 実行が完了した(全員ゴールなど)か。メッセージ処理・退出のたびに確認される */
  isDone(): boolean;
  buildResults(): Msg;
}

/** 自動開始までの時間(テスト用に環境変数で短縮できる)。 */
const AUTO_START_MS = (Number(process.env.ONLINE_AUTO_START_SEC) || 30) * 1000;
/** ロードが終わらない参加者を待つ上限。超えたら待たずに始める。 */
const LOAD_WAIT_MS = 30000;

export class Room<D = any> {
  readonly game: GameModule<D>;
  phase: RoomPhase = 'lobby';
  countdownEnd: number | null = null;
  readonly members = new Map<number, Member<D>>();
  private loadTimer: ReturnType<typeof setTimeout> | null = null;
  private countdownTimer: ReturnType<typeof setTimeout> | null = null;
  private maxPlayTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(game: GameModule<D>) {
    this.game = game;
    game.attach(this);
  }

  get size(): number {
    return this.members.size;
  }

  join(peer: Peer): 'ok' | 'full' | 'racing' {
    if (this.members.has(peer.id)) return 'ok';
    if (this.phase !== 'lobby') return 'racing';
    if (this.members.size >= this.game.maxPlayers) return 'full';
    const taken = new Set([...this.members.values()].map((m) => m.name));
    let name: string | undefined;
    const pool = this.game.playerNames;
    if (pool && pool.length > 0) {
      const free = pool.filter((candidate) => !taken.has(candidate));
      if (free.length > 0) name = free[Math.floor(Math.random() * free.length)];
      if (!name) {
        let n = 1;
        while (taken.has(`${pool[0]} ${n}`)) n++;
        name = `${pool[0]} ${n}`;
      }
    }
    if (!name) {
      let n = 1;
      while (taken.has(`PLAYER ${n}`)) n++;
      name = `PLAYER ${n}`;
    }
    const m: Member<D> = { peer, name, loaded: false, data: undefined as D };   // data は直後の onJoin で初期化される
    this.members.set(peer.id, m);
    this.game.onJoin(m);
    log(`${this.game.id} join id=${peer.id} name=${m.name} players=${this.members.size}`);
    if (this.members.size >= 2 && !this.countdownTimer) {
      this.countdownEnd = Date.now() + AUTO_START_MS;
      this.countdownTimer = setTimeout(() => this.begin(), AUTO_START_MS);
    }
    // 満員時の短縮開始(1on1 等): 残り時間が長い場合のみ縮める
    const fullMs = this.game.startWhenFullMs;
    if (fullMs !== undefined && this.members.size >= this.game.maxPlayers && this.countdownEnd !== null && this.countdownEnd - Date.now() > fullMs) {
      this.stopCountdown();
      this.countdownEnd = Date.now() + fullMs;
      this.countdownTimer = setTimeout(() => this.begin(), fullMs);
    }
    this.broadcastRoom();
    return 'ok';
  }

  leave(id: number): boolean {
    const m = this.members.get(id);
    if (!m) return false;
    this.members.delete(id);
    log(`${this.game.id} leave id=${id} players=${this.members.size}`);
    this.game.onLeave(m);
    if (this.members.size === 0) {
      this.reset();
      return true;
    }
    if (this.phase === 'lobby' && this.members.size < 2) this.stopCountdown();
    if (this.phase === 'loading') this.maybeGo();
    if (this.phase === 'racing' && this.game.isDone()) {
      this.end();
      return true;
    }
    this.broadcastRoom();
    return true;
  }

  kick(id: number): boolean {
    const m = this.members.get(id);
    if (!m) return false;
    log(`${this.game.id} kick id=${id}`);
    m.peer.close(4003);                                      // 即時反映のため接続終了イベントを待たずに退出させる
    this.leave(id);
    return true;
  }

  setLoaded(id: number): void {
    const m = this.members.get(id);
    if (!m || this.phase !== 'loading') return;
    m.loaded = true;
    this.maybeGo();
  }

  handlePref(id: number, msg: Msg): void {
    const m = this.members.get(id);
    if (!m || this.phase !== 'lobby') return;
    const err = this.game.onPref(m, msg);
    if (err) m.peer.send({ t: 'error', code: err });
  }

  handlePlay(id: number, msg: Msg): void {
    const m = this.members.get(id);
    if (!m || this.phase !== 'racing') return;
    this.game.onPlayMessage(m, msg);
    if (this.phase === 'racing' && this.game.isDone()) this.end();
  }

  private stopCountdown(): void {
    if (this.countdownTimer) clearTimeout(this.countdownTimer);
    this.countdownTimer = null;
    this.countdownEnd = null;
  }

  private begin(): void {
    if (this.phase !== 'lobby') return;
    this.stopCountdown();
    const start = this.game.prepareStart();
    this.phase = 'loading';
    for (const m of this.members.values()) m.loaded = false;
    log(`${this.game.id} start players=${this.members.size}`);
    this.broadcast(start);
    this.broadcastRoom();
    this.loadTimer = setTimeout(() => this.go(), LOAD_WAIT_MS);
  }

  private maybeGo(): void {
    if ([...this.members.values()].every((m) => m.loaded)) this.go();
  }

  private go(): void {
    if (this.phase !== 'loading') return;
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.loadTimer = null;
    this.phase = 'racing';
    log(`${this.game.id} go players=${this.members.size}`);
    const go = this.game.onGo();
    this.maxPlayTimer = setTimeout(() => this.end(), this.game.maxPlayMs);
    this.broadcast(go);
    this.broadcastRoom();
  }

  /** 結果を送り、参加者を全員外して空に戻す。ゲームモジュールからも呼べる(時間切れなど)。 */
  end(): void {
    if (this.phase !== 'racing') return;
    log(`${this.game.id} end`);
    this.broadcast(this.game.buildResults());
    this.broadcast({ t: 'left' });
    this.reset();
  }

  broadcastRoom(): void {
    const players = [...this.members].map(([id, m]) => ({ id, name: m.name, ...this.game.playerInfo(m) }));
    const extra = this.game.roomExtra();
    for (const [id, m] of this.members) {
      m.peer.send({ t: 'room', you: id, phase: this.phase, players, countdownEnd: this.countdownEnd, ...extra });
    }
  }

  broadcast(msg: Msg): void {
    for (const m of this.members.values()) m.peer.send(msg);
  }

  reset(): void {
    this.stopCountdown();
    if (this.loadTimer) clearTimeout(this.loadTimer);
    if (this.maxPlayTimer) clearTimeout(this.maxPlayTimer);
    this.loadTimer = this.maxPlayTimer = null;
    this.members.clear();
    this.phase = 'lobby';
    this.game.onReset();
  }
}
