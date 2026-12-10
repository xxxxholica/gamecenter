import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * dev / preview サーバーで `/play`（末尾スラッシュなし）へ直接アクセスしたとき、
 * リダイレクトを挟まず `play/index.html` をそのまま返すプラグイン。
 */
function playRoutePlugin(): Plugin {
  const rewrite = (req: { url?: string }, _res: unknown, next: () => void) => {
    if (req.url === '/play' || req.url?.startsWith('/play?')) {
      const q = req.url.indexOf('?');
      const query = q >= 0 ? req.url.slice(q) : '';
      req.url = `/play/index.html${query}`;
    }
    next();
  };
  return {
    name: 'play-route-rewrite',
    configureServer(server) {
      server.middlewares.use(rewrite);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite);
    },
  };
}

export default defineConfig({
  base: '/',
  plugins: [playRoutePlugin()],
  build: {
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, 'index.html'),
        play: resolve(import.meta.dirname, 'play/index.html'),
      },
    },
  },
});
