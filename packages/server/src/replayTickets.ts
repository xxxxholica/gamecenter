// 別オリジン(REPLAY_ORIGIN)で動くリプレイ再生画面用の署名つき時限チケット。
// 管理画面の Cookie を渡さずに /api/replay/view から対象1件のみ読めるようにする。
import crypto from 'node:crypto';

/** 再生開始時の読み込み用有効期間(再読込時は管理画面が再発行する) */
const TTL_MS = 10 * 60 * 1000;

export class ReplayTickets {
  private readonly secret = crypto.randomBytes(32);   // プロセスごと(再起動すると、発行済みの札は使えなくなる)
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  private sign(payload: string): string {
    return crypto.createHmac('sha256', this.secret).update(payload).digest('base64url');
  }

  /** 記録 id にだけ効く札。形は <期限>.<署名> */
  issue(id: string): string {
    const exp = String(this.now() + TTL_MS);
    return `${exp}.${this.sign(`${id}.${exp}`)}`;
  }

  verify(id: string, ticket: unknown): boolean {
    if (typeof ticket !== 'string' || ticket.length > 120) return false;
    const i = ticket.indexOf('.');
    if (i < 0) return false;
    const exp = ticket.slice(0, i);
    if (!/^\d{1,16}$/.test(exp) || Number(exp) < this.now()) return false;
    const given = Buffer.from(ticket.slice(i + 1));
    const expected = Buffer.from(this.sign(`${id}.${exp}`));
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  }
}
