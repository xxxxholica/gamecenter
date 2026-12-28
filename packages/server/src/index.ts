// オンライン対戦・ランキング・アナリティクス兼用の HTTP/WebSocket サーバー(既定は全ゲーム閉鎖)。
// 管理操作はローカル Unix ソケット(npm run ctl)とリバースプロキシ配下の管理画面(admin.ts)の2経路で受ける。
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConnectionManager } from './connections.ts';
import { createControlHandlers } from './controlHandlers.ts';
import { startControl, safeUrl, DEFAULT_SOCKET } from './control.ts';
import { startAdminWeb } from './admin.ts';
import { log } from './log.ts';
import { GameHost } from './host.ts';
import { LeaderboardStore } from './leaderboardStore.ts';
import { handleLeaderboardRequest } from './leaderboardApi.ts';
import { AnalyticsStore } from './analyticsStore.ts';
import { ReplayStore } from './replayStore.ts';
import { ReplayTickets } from './replayTickets.ts';
import { GAME_FACTORIES } from './games/index.ts';

const PORT = Number(process.env.ONLINE_PORT ?? 8787);
const HOST = process.env.ONLINE_HOST ?? '127.0.0.1';
const WS_PATH = process.env.ONLINE_WS_PATH ?? '/online-ws';
const LEADERBOARD_FILE = process.env.LEADERBOARD_FILE ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'leaderboard.json');
const ANALYTICS_FILE = process.env.ANALYTICS_FILE ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'analytics.json');
const CONTROL_SOCKET = process.env.ONLINE_CONTROL_SOCKET ?? DEFAULT_SOCKET;
const ADMIN_PORT = Number(process.env.ONLINE_ADMIN_PORT ?? 8788);
const PROXY_SECRET = process.env.ONLINE_PROXY_SECRET;
const ADMIN_USER = process.env.ONLINE_ADMIN_USER;
const ADMIN_PASS = process.env.ONLINE_ADMIN_PASS;

const hosts = new Map<string, GameHost>();
for (const [id, make] of Object.entries(GAME_FACTORIES)) hosts.set(id, new GameHost(make()));

// 開放状態は永続化せず再起動時は常に閉鎖開始(開発時のみ ONLINE_START_OPEN=1 で開放)
if (process.env.ONLINE_START_OPEN === '1') for (const h of hosts.values()) if (!h.open) h.setOpen(true);

const leaderboard = new LeaderboardStore(LEADERBOARD_FILE);
const analytics = new AnalyticsStore(ANALYTICS_FILE);
// 操作の記録(リプレイ)はファイルが多く大きいので、アナリティクスと同じ data/ の下の専用の場所に置く
const REPLAY_DIR = process.env.REPLAY_DIR ?? path.join(path.dirname(ANALYTICS_FILE), 'replays');
const replays = new ReplayStore(REPLAY_DIR, undefined, undefined, () => leaderboard.referencedReplayIds());
// リプレイは、ランキングに載ったプレイのものだけ残す(遊び終わって30分たっても載っていないものは消す。押し出されたものも)
const sweepReplays = (): void => {
  const n = replays.sweepUnreferenced(leaderboard.referencedReplayIds());
  if (n > 0) log(`[replay] removed ${n} replays not on the leaderboards`);
};
setInterval(sweepReplays, 5 * 60 * 1000).unref();
// リプレイ再生は管理画面の認証 Cookie を隔離するため別オリジン(REPLAY_ORIGIN)で動かす(ローカル開発のみ未設定可)
const REPLAY_ORIGIN = (process.env.REPLAY_ORIGIN ?? '').replace(/\/+$/, '');
if (REPLAY_ORIGIN && !/^https?:\/\/[\w.-]+(:\d+)?$/.test(REPLAY_ORIGIN)) throw new Error(`REPLAY_ORIGIN の形が正しくない: ${REPLAY_ORIGIN}`);
if (PROXY_SECRET && PROXY_SECRET.length >= 16 && !REPLAY_ORIGIN) {
  console.warn('[online] REPLAY_ORIGIN が未設定です。本番ドメインでは管理画面のリプレイ再生は別オリジン必須のためブロックされます。');
}
const replayTickets = new ReplayTickets();
setTimeout(sweepReplays, 60 * 1000).unref();

/** リバースプロキシ(ループバック)経由の時だけ X-Forwarded-For を信用する。 */
function clientIp(req: http.IncomingMessage): string {
  const remote = req.socket.remoteAddress ?? '';
  const fwd = req.headers['x-forwarded-for'];
  if ((remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1') && typeof fwd === 'string') {
    const ip = fwd.split(',')[0].trim();
    if (ip) return ip;
  }
  return remote;
}

/** 許可する Origin。環境変数 ONLINE_ALLOWED_ORIGINS(カンマ区切り。'*' で全許可=開発用)で上書きできる。 */
const DEFAULT_ALLOWED_ORIGINS = PROXY_SECRET && PROXY_SECRET.length >= 16
  ? 'https://game.hinata.works'
  : 'https://game.hinata.works,http://localhost:5173,http://127.0.0.1:5173';
const ALLOWED_ORIGINS = (process.env.ONLINE_ALLOWED_ORIGINS ?? DEFAULT_ALLOWED_ORIGINS)
  .split(',').map((o) => o.trim()).filter(Boolean);
/** 'https://game.hinata.works.' のように FQDN 表記(ホスト名の末尾にドット)で来る Origin も、ドット無しと同じホストとして扱う */
const stripTrailingDot = (origin: string) => origin.replace(/\.(?=(:\d+)?$)/, '');
const originAllowed = (origin: string) => ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(stripTrailingDot(origin));

const connections = createConnectionManager({ hosts, wsPath: WS_PATH, originAllowed, clientIp });

// 公開の読み取り専用ステータス(ゲームが「オンライン対戦」を出すかの判定用)。個人情報は含まない。
const server = http.createServer((req, res) => {
  const ip = clientIp(req);
  if (handleLeaderboardRequest(req, res, ip, leaderboard, originAllowed, analytics, replays, replayTickets, REPLAY_ORIGIN)) return;
  if (req.method === 'GET' && safeUrl(req.url)?.pathname === '/online-status') {
    const games: Record<string, { open: boolean; players: number; max: number; phase: string }> = {};
    for (const h of hosts.values()) games[h.id] = { open: h.open, players: h.room.size, max: h.game.maxPlayers, phase: h.room.phase };
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' }).end(JSON.stringify({ now: Date.now(), games }));
    return;
  }
  res.writeHead(404).end();
});
// 低速接続によるソケット占有を抑える(WebSocket upgrade 済みの接続には影響しない)
server.headersTimeout = 10_000;
server.requestTimeout = 30_000;
server.keepAliveTimeout = 5_000;
server.maxRequestsPerSocket = 100;
server.on('upgrade', (req, socket, head) => connections.handleUpgrade(req, socket, head));

setInterval(() => connections.sweep(), 5000);

const controlHandlers = createControlHandlers(hosts, leaderboard, () => connections.count(), analytics, replays, replayTickets, REPLAY_ORIGIN);
startControl(CONTROL_SOCKET, controlHandlers);
startAdminWeb(ADMIN_PORT, '127.0.0.1', PROXY_SECRET, ADMIN_USER, ADMIN_PASS, controlHandlers);

server.listen(PORT, HOST, () => {
  console.log(`[online] ws://${HOST}:${PORT}${WS_PATH}?game=<id> games=${[...hosts.keys()].join(',')} open=[${[...hosts.values()].filter((h) => h.open).map((h) => h.id).join(',')}]`);
});

// 1つの Promise の失敗でプロセスごと落ちて、開催中の対戦が全部切れないようにログだけ残す。
// (同期の uncaughtException は、状態が壊れたまま動き続けないよう握りつぶさない。落ちたらサービス管理側が再起動する)
process.on('unhandledRejection', (e) => log(`unhandledRejection: ${(e as Error)?.message ?? e}`));

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    leaderboard.flush();
    analytics.flush();
    connections.closeAll(1001);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  });
}
