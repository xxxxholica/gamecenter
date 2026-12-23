// 管理用 CLI (`npm run ctl -w packages/server -- <cmd>`)。ローカル Unix ソケット経由でサーバーを操作する。
// <ゲーム> は完全一致か一意な部分文字列、<枠> は <slug> または <slug>:<variant>。
// open の [分] は省略時180分、0で手動閉鎖まで維持、random で既定候補から抽選する。
import http from 'node:http';
import { DEFAULT_SOCKET, type ServerStatus } from './control.ts';

const DEFAULT_MINUTES = 180;
const socketPath = process.env.ONLINE_CONTROL_SOCKET ?? DEFAULT_SOCKET;
const [cmd, ...rest] = process.argv.slice(2);

function call(method: string, path: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath, method, path }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => (res.statusCode === 200 ? resolve(JSON.parse(body)) : reject(new Error(`HTTP ${res.statusCode}`))));
    });
    req.on('error', reject);
    req.end();
  });
}

function show(s: ServerStatus): void {
  for (const g of s.games) {
    const until = g.open && g.closesAt ? `(${new Date(g.closesAt).toLocaleTimeString('ja-JP')} に自動で閉鎖)` : g.open ? '(手動で閉鎖するまで開放)' : '';
    const cfg = g.schema.map((f) => `${f.key}=${g.config[f.key]}${g.config[f.key] === 'random' && g.resolved[f.key] ? `(次:${g.resolved[f.key]})` : ''}`).join(' ');
    console.log(`${g.id}: ${g.open ? '開放中' : '閉鎖中'} ${until}  ${cfg}  参加者:${g.players}/${g.max}(${g.phase})  接続:${g.clients}`);
    for (const m of g.members) console.log(`    id=${m.id} ${m.name}`);
  }
  console.log(`接続の合計: ${s.clients}`);
}

try {
  if (cmd === 'status') {
    show(await call('GET', '/status'));
  } else if (cmd === 'open' && rest[0]) {
    const q = new URLSearchParams({ game: rest[0], minutes: String(DEFAULT_MINUTES) });
    for (const a of rest.slice(1)) {
      const kv = a.split('=');
      if (kv.length === 2) q.set(kv[0], kv[1]);
      else if (a === 'random' || Number.isFinite(Number(a))) q.set('minutes', a);
      else throw new Error(`引数を解釈できません: ${a}`);
    }
    show(await call('POST', `/open?${q}`));
  } else if (cmd === 'close' && rest[0]) {
    show(await call('POST', `/close?${new URLSearchParams({ game: rest[0] })}`));
  } else if (cmd === 'kick' && rest[0] && rest[1]) {
    show(await call('POST', `/kick?${new URLSearchParams({ game: rest[0], id: rest[1] })}`));
  } else if (cmd === 'clear-board' && rest[0]) {
    const r = await call('POST', `/lb-clear?${new URLSearchParams({ board: rest[0] })}`);
    console.log(`${rest[0]}: ${r.cleared} 件を消しました`);
  } else if (cmd === 'mark-dev' && rest[0] && rest[1]) {
    const off = rest[2] === 'off';
    const r = await call('POST', `/lb-dev?${new URLSearchParams({ board: rest[0], rank: rest[1], on: off ? '0' : '1' })}`);
    console.log(`${rest[0]}: ${rest[1]}位の開発者の印を${off ? '外し' : '付け'}${r.changed ? 'ました' : '(すでにその状態です)'}`);
  } else if (cmd === 'set-role' && rest[0] && rest[1] && rest[2] && rest[3]) {
    const r = await call('POST', `/lb-role?${new URLSearchParams({ board: rest[0], rank: rest[1], on: '1', name: rest[2], role: rest[3] })}`);
    console.log(`${rest[0]}: ${rest[1]}位に「${rest[2]}（${rest[3]}）」を設定${r.changed ? 'しました' : '(すでにその状態です)'}`);
  } else if (cmd === 'clear-role' && rest[0] && rest[1]) {
    const r = await call('POST', `/lb-role?${new URLSearchParams({ board: rest[0], rank: rest[1], on: '0' })}`);
    console.log(`${rest[0]}: ${rest[1]}位のロール設定を解除${r.changed ? 'しました' : '(すでにその状態です)'}`);
  } else if (cmd === 'remove-record' && rest[0] && rest[1]) {
    await call('POST', `/lb-remove?${new URLSearchParams({ board: rest[0], rank: rest[1] })}`);
    console.log(`${rest[0]}: ${rest[1]}位の記録を消しました`);
  } else {
    console.error('使い方: ctl <status | open <ゲーム> [分] [キー=値 ...] | close <ゲーム|all> | kick <ゲーム> <id> | clear-board <枠> | mark-dev <枠> <順位> [off] | set-role <枠> <順位> <名前> <開発者|テスター> | clear-role <枠> <順位> | remove-record <枠> <順位>>');
    process.exit(2);
  }
} catch (e) {
  console.error(`失敗しました(${(e as Error).message})。サーバーが起動しているか、同じユーザーで実行しているか、ゲーム名が合っているか確認してください。`);
  process.exit(1);
}
