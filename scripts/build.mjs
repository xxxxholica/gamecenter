// 非表示ゲーム(hidden: true)は公開サーバーから読めないようビルド・配置対象から除外して dist/ を組み立てる
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { hiddenSlugs } from '../packages/hub/src/games.ts';

const root = path.dirname(fileURLToPath(import.meta.url)) + '/..';
// Windows では npm が npm.cmd なので shell 経由で起動する。
const run = (args) => execFileSync('npm', args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });

run(['run', 'build', '-w', 'packages/hub']);
for (const slug of readdirSync(path.join(root, 'packages/games'))) {
  if (slug.startsWith('.')) continue;
  if (hiddenSlugs.includes(slug)) {
    console.log(`skip hidden game: ${slug}`);
    continue;
  }
  run(['run', 'build', '--if-present', '-w', `packages/games/${slug}`]);
}
execFileSync('node', [path.join(root, 'scripts/assemble.mjs')], { stdio: 'inherit' });
