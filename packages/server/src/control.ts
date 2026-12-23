// CLI 用の制御チャネル。所有者に限定したローカル Unix ソケット経由でのみ管理操作を受け付ける
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GameStatus, OpenOptions } from './host.ts';
import type { SetRoleOptions } from './leaderboardStore.ts';
import type { AdminRole } from '../../shared/arcadeLeaderboardCore.ts';
import { RANDOM } from './vote.ts';

export const DEFAULT_SOCKET = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'control.sock');   // data/ はサービスが書き込める唯一の場所

/** 開放時間のランダムは、この中(分)から開放した時に1回だけ選ぶ。 */
export const RANDOM_MINUTES = [60, 120, 180, 360, 720, 1440, 2880];

/** 不正なURL(`GET http://[bad/` など)でも例外にならないURLパース。失敗は null。 */
export function safeUrl(raw: string | undefined): URL | null {
  try {
    return new URL(raw ?? '/', 'http://127.0.0.1');
  } catch {
    return null;
  }
}

export interface ServerStatus {
  games: GameStatus[];
  clients: number;
}

export interface ControlHandlers {
  status(): ServerStatus;
  /** game は id または一意な部分文字列(例: skyway)。見つからなければ false */
  open(game: string, opts: OpenOptions): boolean;
  /** game='all' で全ゲームを閉鎖(緊急停止) */
  close(game: string): boolean;
  kick(game: string, id: number): boolean;
  /** 枠('<slug>' または '<slug>:<variant>')の全記録を削除。存在しない枠は null */
  clearBoard(board: string): number | null;
  /** 管理画面用: 空の枠を含む全ランキング一覧 */
  listBoards(): { board: string; slug: string; variant?: string; variantLabel?: string; entries: object[] }[];
  /** rank 位(1始まり)の開発者印を切替。変更=true / 変化なし=false / 範囲外=null */
  setDev(board: string, rank: number, on: boolean): boolean | null;
  /** rank 位(1始まり)にロールと表示名を設定・解除。変更=true / 変化なし=false / 不正値や範囲外=null */
  setRole(board: string, rank: number, opts: SetRoleOptions): boolean | null;
  /** rank 位(1始まり)を1件削除。削除=true / 該当なし=false / 枠なし=null */
  removeEntry(board: string, rank: number): boolean | null;
  getAnalyticsSummary(): object;
  exportAnalytics(type: string, gameId?: string): object;
  listReplays(game?: string, limit?: number): object;
  getSpatial(game: string): object;
  getReplay(id: string): object | null;
  /** 別オリジン再生用のリプレイチケットと再生先オリジンを返す。記録なしは null */
  replayTicket(id: string): { ticket: string; origin: string } | null;
}

/** /open のクエリを解析する。game/minutes 以外はすべてゲーム固有設定として渡す(不正値はゲーム側で無視) */
export function parseOpenOptions(url: URL, maxMinutes = 48 * 60): { game: string; opts: OpenOptions } {
  const raw = url.searchParams.get('minutes') ?? '0';
  const minutes = raw === RANDOM ? RANDOM_MINUTES[Math.floor(Math.random() * RANDOM_MINUTES.length)] : Number(raw);
  const config: Record<string, string> = {};
  for (const [k, v] of url.searchParams) if (k !== 'game' && k !== 'minutes') config[k] = v;
  return {
    game: url.searchParams.get('game') ?? '',
    opts: { minutes: Number.isFinite(minutes) && minutes > 0 ? Math.min(minutes, maxMinutes) : undefined, config },
  };
}

export function handleAdminRequest(h: ControlHandlers, method: string, url: URL): { code: number; body: object } {
  if (method === 'GET' && url.pathname === '/status') return { code: 200, body: h.status() };
  if (method === 'POST' && url.pathname === '/open') {
    const { game, opts } = parseOpenOptions(url);
    return h.open(game, opts) ? { code: 200, body: h.status() } : { code: 404, body: { error: 'unknown_game' } };
  }
  if (method === 'POST' && url.pathname === '/close') {
    return h.close(url.searchParams.get('game') ?? '') ? { code: 200, body: h.status() } : { code: 404, body: { error: 'unknown_game' } };
  }
  if (method === 'POST' && url.pathname === '/kick') {
    const id = Number(url.searchParams.get('id'));
    if (!Number.isInteger(id)) return { code: 400, body: { error: 'bad_request' } };
    return h.kick(url.searchParams.get('game') ?? '', id) ? { code: 200, body: h.status() } : { code: 404, body: { error: 'not_found' } };
  }
  if (method === 'GET' && url.pathname === '/lb') return { code: 200, body: { boards: h.listBoards() } };
  if (method === 'POST' && url.pathname === '/lb-role') {
    const rank = Number(url.searchParams.get('rank'));
    const on = url.searchParams.get('on');
    if (!Number.isInteger(rank) || (on !== '1' && on !== '0')) return { code: 400, body: { error: 'bad_request' } };
    const board = url.searchParams.get('board') ?? '';
    if (on === '0') {
      const r = h.setRole(board, rank, { on: false });
      return r === null ? { code: 404, body: { error: 'not_found' } } : { code: 200, body: { changed: r } };
    }
    const name = url.searchParams.get('name') ?? '';
    const role = url.searchParams.get('role') as AdminRole;
    if (!name || !role) return { code: 400, body: { error: 'bad_request' } };
    const r = h.setRole(board, rank, { on: true, name, role });
    return r === null ? { code: 400, body: { error: 'invalid_role_or_name' } } : { code: 200, body: { changed: r } };
  }
  if (method === 'POST' && url.pathname === '/lb-dev') {
    const rank = Number(url.searchParams.get('rank'));
    const on = url.searchParams.get('on');
    if (!Number.isInteger(rank) || (on !== '1' && on !== '0')) return { code: 400, body: { error: 'bad_request' } };
    const name = url.searchParams.get('name');
    const role = url.searchParams.get('role') as AdminRole;
    if (on === '1' && name && role) {
      const r = h.setRole(url.searchParams.get('board') ?? '', rank, { on: true, name, role });
      return r === null ? { code: 400, body: { error: 'invalid_role_or_name' } } : { code: 200, body: { changed: r } };
    }
    const r = h.setDev(url.searchParams.get('board') ?? '', rank, on === '1');
    return r === null ? { code: 404, body: { error: 'not_found' } } : { code: 200, body: { changed: r } };
  }
  if (method === 'POST' && url.pathname === '/lb-clear') {
    const n = h.clearBoard(url.searchParams.get('board') ?? '');
    return n === null ? { code: 404, body: { error: 'unknown_board' } } : { code: 200, body: { cleared: n } };
  }
  if (method === 'POST' && url.pathname === '/lb-remove') {
    const rank = Number(url.searchParams.get('rank'));
    if (!Number.isInteger(rank)) return { code: 400, body: { error: 'bad_request' } };
    const r = h.removeEntry(url.searchParams.get('board') ?? '', rank);
    return r === null ? { code: 404, body: { error: 'unknown_board' } } : { code: r ? 200 : 404, body: { removed: r } };
  }
  if (method === 'GET' && url.pathname === '/analytics/summary') return { code: 200, body: h.getAnalyticsSummary() };
  if (method === 'GET' && url.pathname === '/analytics/spatial') return { code: 200, body: h.getSpatial(url.searchParams.get('game') ?? '') };
  if (method === 'GET' && url.pathname === '/replays') {
    return { code: 200, body: h.listReplays(url.searchParams.get('game') || undefined, Number(url.searchParams.get('limit')) || undefined) };
  }
  if (method === 'GET' && url.pathname === '/replay-ticket') {
    const r = h.replayTicket(url.searchParams.get('id') ?? '');
    return r ? { code: 200, body: r } : { code: 404, body: { error: 'not_found' } };
  }
  if (method === 'GET' && url.pathname === '/replay') {
    const r = h.getReplay(url.searchParams.get('id') ?? '');
    return r ? { code: 200, body: r } : { code: 404, body: { error: 'not_found' } };
  }
  if (method === 'GET' && url.pathname === '/analytics/export') {
    const type = url.searchParams.get('type') ?? 'all';
    const game = url.searchParams.get('game') || undefined;
    return { code: 200, body: h.exportAnalytics(type, game) };
  }
  return { code: 404, body: { error: 'not_found' } };
}

export function startControl(socketPath: string, h: ControlHandlers): http.Server {
  fs.mkdirSync(path.dirname(socketPath), { recursive: true, mode: 0o700 });
  try {
    fs.unlinkSync(socketPath);              // 前回の異常終了で残ったソケット
  } catch { /* なければ何もしない */ }
  const server = http.createServer((req, res) => {
    const url = safeUrl(req.url);
    const r = url ? handleAdminRequest(h, req.method ?? 'GET', url) : { code: 400, body: { error: 'bad_request' } };
    res.writeHead(r.code, { 'content-type': 'application/json' }).end(JSON.stringify(r.body));
  });
  // ソケットファイルは作られた瞬間から所有者専用にする(listen 後の chmod だけだと、その間は umask 次第で他ユーザーが繋げる)。
  // umask はプロセス全体に効くので、同期的に listen を始めた直後に元へ戻す(ソケットの作成は listen 呼び出し内で行われる)。
  const prevUmask = process.umask(0o177);
  try {
    server.listen(socketPath, () => {
      fs.chmodSync(socketPath, 0o600);      // 念のため明示する
    });
  } finally {
    process.umask(prevUmask);
  }
  return server;
}
