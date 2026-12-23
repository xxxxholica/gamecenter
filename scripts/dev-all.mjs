// hub と全ゲームの Vite dev サーバーを単一ポートで動かし、自前ルーターで /games/<slug> ごとに振り分ける。
// Vite の baseMiddleware に任せると不一致時でも内部の 404 ミドルウェアで確定して他インスタンスへフォールスルーしないため、
// ルーター側でプレフィックスを剥がし、Vite の base は生成 HTML/アセット URL の付与専用に使う。
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createServer as createViteServer } from 'vite';

const root = path.dirname(fileURLToPath(import.meta.url)) + '/..';
const gamesDir = path.join(root, 'packages/games');
const hubDir = path.join(root, 'packages/hub');

const PORT = 5173;

const slugs = readdirSync(gamesDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
  .map((entry) => entry.name)
  .sort();

// 外部パッケージ connect に依存せず、パスプレフィックスの切り出しとフォールスルーを行う最小ルーター
function createPrefixRouter() {
  const stack = [];
  const router = (req, res) => {
    req.originalUrl = req.originalUrl || req.url || '/';
    let idx = 0;
    const next = (err) => {
      if (err) {
        if (!res.headersSent) res.writeHead(500).end('Internal Server Error');
        return;
      }
      while (idx < stack.length) {
        const { prefix, handler } = stack[idx++];
        const reqUrl = req.originalUrl;
        if (prefix === '/') {
          req.url = reqUrl;
          return handler(req, res, next);
        }
        if (reqUrl === prefix || reqUrl.startsWith(prefix + '/') || reqUrl.startsWith(prefix + '?')) {
          const stripped = reqUrl.slice(prefix.length);
          req.url = stripped.startsWith('/') ? stripped : '/' + stripped;
          return handler(req, res, next);
        }
      }
      if (!res.headersSent) res.writeHead(404).end('Not Found');
    };
    next();
  };
  router.use = (prefixOrHandler, maybeHandler) => {
    if (typeof prefixOrHandler === 'function') {
      stack.push({ prefix: '/', handler: prefixOrHandler });
    } else {
      stack.push({ prefix: prefixOrHandler.replace(/\/$/, '') || '/', handler: maybeHandler });
    }
  };
  return router;
}

const app = createPrefixRouter();
const httpServer = http.createServer(app);

// 開発用 /admin プロキシ(既定は admin/admin。DEV_HOST で外部公開する際は環境変数で変更すること)
const DEV_PROXY_SECRET = 'dev-only-proxy-secret-0123456789';
const ONLINE_ADMIN_PORT = 8788;
app.use('/admin', (req, res) => {
  const upstream = http.request(
    { host: '127.0.0.1', port: ONLINE_ADMIN_PORT, method: req.method, path: req.url || '/', headers: { ...req.headers, host: 'localhost', 'x-online-proxy': DEV_PROXY_SECRET } },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on('error', () => res.writeHead(502).end('admin server is not running'));
  req.pipe(upstream);
});

// ルーターがプレフィックスを剥がすため、本番リバースプロキシ相当の /api 中継では req.originalUrl を使う
const ONLINE_PORT = 8787;
app.use('/api', (req, res) => {
  const upstream = http.request(
    { host: '127.0.0.1', port: ONLINE_PORT, method: req.method, path: req.originalUrl || '/api/', headers: { ...req.headers, host: 'localhost' } },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on('error', () => res.writeHead(502).end('online server is not running'));
  req.pipe(upstream);
});

let viteServers = [];

try {
  const gameViteServers = await Promise.all(
    slugs.map((slug) =>
      createViteServer({
        root: path.join(gamesDir, slug),
        base: `/games/${slug}/`,
        appType: 'mpa',                                       // 存在しないパスにページを返さず 404 にする(本番と同じ)
        server: {
          middlewareMode: true,
          ws: { server: httpServer },
        },
      }),
    ),
  );
  slugs.forEach((slug, i) => app.use(`/games/${slug}`, gameViteServers[i].middlewares));

  const hubVite = await createViteServer({
    root: hubDir,
    base: '/',
    appType: 'mpa',                                           // /game のような打ち間違いのパスで、ハブが壊れた表示で出ないよう 404 にする
    server: {
      middlewareMode: true,
      ws: { server: httpServer },
    },
  });
  app.use(hubVite.middlewares);

  viteServers = [...gameViteServers, hubVite];
} catch (err) {
  console.error('\n  devサーバーの起動に失敗しました:\n');
  console.error(err);
  process.exit(1);
}

httpServer.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  Port ${PORT} is already in use.\n`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

httpServer.listen(PORT, process.env.DEV_HOST, () => {
  console.log(`\n  Introduce -> http://localhost:${PORT}/`);
  console.log(`  Hub       -> http://localhost:${PORT}/play/\n`);
});

// 開発用の対戦サーバーを起動時から全ゲーム開放で同時起動する
const onlineServer = spawn(process.execPath, ['--watch', 'src/index.ts'], {
  cwd: path.join(root, 'packages/server'),
  env: {
    ...process.env,
    ONLINE_START_OPEN: '1',
    ONLINE_ALLOWED_ORIGINS: '*',
    // 開発中は、プレイチケット(最短プレイ時間・秒あたりの得点上限)の検証をしない。ランキングの動作確認がすぐできるように
    LEADERBOARD_TICKET_MODE: 'off',
    ONLINE_PROXY_SECRET: DEV_PROXY_SECRET,
    ONLINE_ADMIN_PORT: String(ONLINE_ADMIN_PORT),
    ONLINE_ADMIN_USER: process.env.ONLINE_ADMIN_USER ?? 'admin',
    ONLINE_ADMIN_PASS: process.env.ONLINE_ADMIN_PASS ?? 'admin',
    ONLINE_MAX_CONNS_PER_IP: '50',
    ONLINE_CONNECTS_PER_MIN: '300',
  },
  stdio: 'inherit',
});
onlineServer.on('error', (err) => console.error('[online] サーバーを起動できませんでした:', err.message));

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) {
    // 2回目のシグナルは(close()が詰まっていても)強制終了する。
    process.exit(1);
  }
  shuttingDown = true;
  onlineServer.kill();
  const results = await Promise.allSettled(viteServers.map((vite) => vite.close()));
  for (const result of results) {
    if (result.status === 'rejected') console.error(result.reason);
  }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
