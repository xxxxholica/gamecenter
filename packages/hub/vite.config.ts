import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

// dev / preview で /play への直アクセス時にリダイレクトせず play/index.html を返す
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
