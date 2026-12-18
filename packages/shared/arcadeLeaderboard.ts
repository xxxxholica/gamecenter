// アーケード共通ランキング管理基盤(ブラウザ側)。
// オンライン有効時はサーバー(/api/leaderboard...)へ保存し、無効(静的)時は開催期間の静的記録+ブラウザ内(localStorage)へ保存する。
// 型・ゲーム定義・順位判定などの純粋ロジックは arcadeLeaderboardCore.ts(サーバーと共有)。
// 通信は同一オリジンの相対パス。登録の成否は status で区別し、失敗してもゲームの進行を止めない。
import {
  DEV_NAME,
  GAME_LEADERBOARD_DEFS,
  LEADERBOARD_MAX_ENTRIES,
  LEADERBOARD_STAR_GAMES,
  getLeaderboardDef,
  insertScore,
  isValidAdminRole,
  isValidAdminRoleName,
  leaderboardBoardKey,
  padEmptyEntries,
  rankForScore,
  scoreInRange,
  sanitizeLeaderboardExtra,
  sanitizeLeaderboardName,
} from './arcadeLeaderboardCore.ts';
import type { GameLeaderboardDef, LeaderboardEntry } from './arcadeLeaderboardCore.ts';
import { onArcadeRoundStart, trackScoreSubmit } from './arcadeAnalytics.ts';
import type { SaveLeaderboardResult } from './arcadeLeaderboardResult.ts';
import { getReplayRef } from './arcadeReplay.ts';
import { isBenchEnabled } from './arcadeBenchCore.ts';
import { LOCAL_PLAYER_NAME, isOnlineFeaturesEnabled } from './onlineMode.ts';
import { STATIC_LEADERBOARDS } from './staticLeaderboards.ts';

export * from './arcadeLeaderboardCore.ts';
export type { SaveLeaderboardResult } from './arcadeLeaderboardResult.ts';

const API = '/api';
const TIMEOUT_MS = 8000;
const LOCAL_LEADERBOARD_STORAGE_KEY = 'gamecenter_local_leaderboard_v1';

type LocalStoredEntry = LeaderboardEntry & { __local?: true };
let memoryLocalStore: Record<string, LeaderboardEntry[]> = Object.create(null);

function todayJst(): string {
  const jst = new Date(Date.now() + 9 * 3600 * 1000);
  return jst.toISOString().split('T')[0].replace(/-/g, '/');
}

function toSafeLocalStore(raw: unknown): Record<string, LeaderboardEntry[]> {
  const out: Record<string, LeaderboardEntry[]> = Object.create(null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (Object.hasOwn(STATIC_LEADERBOARDS, k) || getLeaderboardDef(k.split(':')[0])) {
      if (Array.isArray(v)) out[k] = v as LeaderboardEntry[];
    }
  }
  return out;
}

function readLocalStore(): Record<string, LeaderboardEntry[]> {
  if (typeof window === 'undefined') return memoryLocalStore;
  try {
    const raw = window.localStorage.getItem(LOCAL_LEADERBOARD_STORAGE_KEY);
    // localStorage から削除された場合はメモリ上のキャッシュも空に戻す
    memoryLocalStore = raw ? toSafeLocalStore(JSON.parse(raw)) : Object.create(null);
    return memoryLocalStore;
  } catch { /* プライベートモード等ではメモリ上の保持を使う */ }
  return memoryLocalStore;
}

function writeLocalStore(store: Record<string, LeaderboardEntry[]>): void {
  const safe = toSafeLocalStore(store);
  memoryLocalStore = safe;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_LEADERBOARD_STORAGE_KEY, JSON.stringify(safe));
  } catch { /* 容量超過・プライベートモードではメモリ上のみ保持 */ }
}

function sanitizeLocalEntries(
  def: GameLeaderboardDef,
  slug: string,
  variantId: string | undefined,
  rawList: unknown,
): LocalStoredEntry[] {
  const allowStar = LEADERBOARD_STAR_GAMES.has(slug);
  return normalizeEntries(def, rawList)
    .filter((e) => scoreInRange(def, e.score, variantId))
    .map((e): LocalStoredEntry => {
      const cleared = allowStar && e.cleared === true ? true : undefined;
      const perfect = cleared && e.perfect === true ? true : undefined;
      return {
        rank: e.rank,
        name: LOCAL_PLAYER_NAME,
        score: e.score,
        formattedScore: def.formatScore(e.score),
        date: e.date,
        extra: sanitizeLeaderboardExtra(e.extra),
        cleared,
        perfect,
        __local: true,
      };
    });
}

function readLocalBoardParts(def: GameLeaderboardDef, slug: string, variantId?: string): {
  key: string;
  store: Record<string, LeaderboardEntry[]>;
  base: LocalStoredEntry[];
  prevLocal: LocalStoredEntry[];
} {
  const key = leaderboardBoardKey(slug, variantId);
  const store = readLocalStore();
  const staticRaw = Object.hasOwn(STATIC_LEADERBOARDS, key) ? STATIC_LEADERBOARDS[key] : [];
  const base: LocalStoredEntry[] = normalizeEntries(def, staticRaw);
  const localRaw = Object.hasOwn(store, key) ? store[key] : undefined;
  const prevLocal = sanitizeLocalEntries(def, slug, variantId, localRaw);
  return { key, store, base, prevLocal };
}

function sortAndTrimEntries<T extends { score: number; rank: number }>(def: GameLeaderboardDef, list: readonly T[]): T[] {
  const sorted = [...list];
  sorted.sort((a, b) => (def.scoreOrder === 'asc' ? a.score - b.score : b.score - a.score));
  return sorted.slice(0, LEADERBOARD_MAX_ENTRIES).map((item, idx) => ({ ...item, rank: idx + 1 }));
}

function stripLocalMark(list: readonly LocalStoredEntry[]): LeaderboardEntry[] {
  return list.map(({ __local: _, ...rest }) => rest);
}

/** 開催期間の静的ランキングと、このブラウザで「あなた」が達成したローカル記録を結合して上位5件を返す */
function readLocalMergedBoard(def: GameLeaderboardDef, slug: string, variantId?: string): LeaderboardEntry[] {
  const { base, prevLocal } = readLocalBoardParts(def, slug, variantId);
  if (prevLocal.length === 0) return stripLocalMark(base);
  return stripLocalMark(sortAndTrimEntries(def, [...base, ...prevLocal]));
}

function saveLocalLeaderboardScore(
  def: GameLeaderboardDef,
  slug: string,
  score: number,
  variantId?: string,
  extra?: string,
  options: SaveLeaderboardOptions = {},
): SaveLeaderboardResult {
  const { key, store, base, prevLocal } = readLocalBoardParts(def, slug, variantId);
  const current = stripLocalMark(sortAndTrimEntries(def, [...base, ...prevLocal]));
  const rank = rankForScore(def, current, score, LEADERBOARD_MAX_ENTRIES);
  if (rank <= 0) {
    return { status: 'out_of_rank', rank: -1, list: padEmptyEntries(def, current, 5) };
  }
  const allowStar = LEADERBOARD_STAR_GAMES.has(slug);
  const cleared = allowStar && options.cleared === true ? true : undefined;
  const perfect = cleared && options.perfect === true ? true : undefined;
  const newEntry: LocalStoredEntry = {
    rank,
    name: LOCAL_PLAYER_NAME,
    score,
    formattedScore: def.formatScore(score),
    date: todayJst(),
    extra: sanitizeLeaderboardExtra(extra),
    cleared,
    perfect,
    __local: true,
  };
  const merged = insertScore(def, [...base, ...prevLocal], newEntry, LEADERBOARD_MAX_ENTRIES);
  // 上位5件に残ったローカル記録だけを保存(localStorage の肥大化を防ぐ)
  const nextStore: Record<string, LeaderboardEntry[]> = Object.assign(Object.create(null), store);
  const keptLocal = stripLocalMark(merged.filter((e) => e.__local === true));
  if (keptLocal.length > 0) nextStore[key] = keptLocal;
  else delete nextStore[key];
  writeLocalStore(nextStore);

  return { status: 'saved', rank, list: padEmptyEntries(def, stripLocalMark(merged), 5) };
}

/**
 * 計測・検証の時(?bench=1・?debug・?preview・?noHud)は、ランキングに登録しない。上位に入った扱いにもしない(名前の入力も出ない)。
 * 自動運転・無敵・ステージ飛ばしの記録が載らないようにする(本番のドメインでは、これらのパラメータは devParams.ts が消す)。
 */
function rankingLocked(): boolean {
  if (typeof window === 'undefined' || typeof window.location?.search !== 'string') return false;
  const q = new URLSearchParams(window.location.search);
  return isBenchEnabled() || q.has('debug') || q.has('preview') || q.has('noHud');
}

function safeTimeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  return controller.signal;
}

/** loadAllLeaderboards の結果のキー */
export const getLeaderboardKey = leaderboardBoardKey;

const boardPath = (slug: string, variantId?: string) =>
  `${API}/leaderboard/${encodeURIComponent(slug)}${variantId ? `/${encodeURIComponent(variantId)}` : ''}`;

class LeaderboardRequestError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}

async function request(method: 'GET' | 'POST', path: string, body?: unknown, allowKeepalive = true): Promise<any> {
  const jsonBody = body === undefined ? undefined : JSON.stringify(body);
  // Safari/ブラウザの keepalive クォータ(約64KB)未満なら keepalive を有効化し、ページ遷移・iframe破棄時の切断を防ぐ
  const canKeepalive = allowKeepalive && method === 'POST' && jsonBody !== undefined && jsonBody.length < 60 * 1024;

  const doFetch = (keepalive: boolean) =>
    fetch(path, {
      method,
      headers: jsonBody === undefined ? undefined : { 'content-type': 'application/json' },
      body: jsonBody,
      cache: 'no-store',
      keepalive: keepalive ? true : undefined,
      signal: safeTimeoutSignal(TIMEOUT_MS),
    });

  let res: Response;
  try {
    res = await doFetch(canKeepalive);
  } catch (err) {
    if (canKeepalive) {
      // keepalive クォータ超過等の例外時は通常 fetch で再試行
      res = await doFetch(false);
    } else {
      throw err;
    }
  }

  if (!res.ok) {
    const data = await res.json().catch(() => null);
    const code = typeof data?.error === 'string' ? data.error.slice(0, 64) : res.status === 429 ? 'rate' : 'http_error';
    throw new LeaderboardRequestError(code);
  }
  return res.json();
}

const roundScore = (v: number): number => (Number.isInteger(v) ? v : Math.round(v * 1000) / 1000);

/**
 * サーバーの応答を、型と範囲が正しい形に整える(名前の再検証・件数・日付の長さ)。
 * 文字列は素のまま返す。HTML に入れる側(innerHTML)が、出力するときに escapeHtml する。textContent に入れる側はそのまま使える。
 */
function normalizeEntries(def: GameLeaderboardDef, list: unknown): LeaderboardEntry[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => item && typeof item.score === 'number' && item.score > 0 && item.name !== '記録なし')
    .slice(0, LEADERBOARD_MAX_ENTRIES)
    .map((item, idx) => {
      const rawRole = (item as any)?.role;
      const role = isValidAdminRole(rawRole) ? rawRole : undefined;
      const rawName = (item as any)?.name;
      const dev = (item as any)?.dev === true ? true : undefined;

      // 管理者が印・ロールを付けた記録は、「好きな名前（ロール）」または DEV_NAME をそのまま使う
      const isAdminNamed =
        (role && typeof rawName === 'string' && isValidAdminRoleName(rawName, role)) ||
        (dev === true && rawName === DEV_NAME);

      const cleanScore = roundScore(item.score);
      return {
        id: typeof item.id === 'string' ? item.id : undefined,
        hasGhost: item.hasGhost === true ? true : undefined,
        rank: idx + 1,
        name: isAdminNamed ? rawName : sanitizeLeaderboardName(rawName),
        score: cleanScore,
        formattedScore: typeof item.formattedScore === 'string' ? item.formattedScore.slice(0, 40) : def.formatScore(cleanScore),
        date: typeof item.date === 'string' ? item.date.slice(0, 10) : '',
        extra: typeof item.extra === 'string' ? Array.from(item.extra).slice(0, 30).join('') : undefined,   // 素のまま(HTMLに入れる側が escapeHtml する)
        cleared: item.cleared === true ? true : undefined,
        perfect: item.cleared === true && item.perfect === true ? true : undefined,
        dev: dev ?? (role === '開発者' ? true : undefined),
        role,
      };
    });
}

/** 保存済みの実スコアリスト(「記録なし」の枠は含まない)。通信に失敗したら例外 */
async function fetchRawScores(def: GameLeaderboardDef, slug: string, variantId?: string): Promise<LeaderboardEntry[]> {
  if (!isOnlineFeaturesEnabled()) return readLocalMergedBoard(def, slug, variantId);
  const data = await request('GET', boardPath(slug, variantId));
  return normalizeEntries(def, data.entries);
}

/** 保存済みの実スコアリストのみを取得する(「記録なし」の枠は含まない)。失敗時は空 */
export async function loadRawScores(slug: string, variantId?: string): Promise<LeaderboardEntry[]> {
  const def = GAME_LEADERBOARD_DEFS[slug];
  if (!def || !def.hasScore) return [];
  try {
    return await fetchRawScores(def, slug, variantId);
  } catch (e) {
    console.warn('Failed to load leaderboard', e);
    return [];
  }
}

/** 表示用ランキングを取得する(実記録が minCount 未満なら「記録なし」の枠で埋める) */
export async function loadLeaderboard(slug: string, variantId?: string, minCount = 5): Promise<LeaderboardEntry[]> {
  const def = GAME_LEADERBOARD_DEFS[slug];
  const raw = await loadRawScores(slug, variantId);
  return padEmptyEntries(def, raw, minCount);
}

/** 全ゲーム・全バリアントのランキングを1回で取得する(ハブ用)。キーは getLeaderboardKey(slug, variantId)。失敗時は空 */
export async function loadAllLeaderboards(): Promise<Record<string, LeaderboardEntry[]>> {
  if (!isOnlineFeaturesEnabled()) {
    const out: Record<string, LeaderboardEntry[]> = {};
    for (const [slug, def] of Object.entries(GAME_LEADERBOARD_DEFS)) {
      if (!def.hasScore) continue;
      if (def.variants && def.variants.length > 0) {
        for (const v of def.variants) {
          out[leaderboardBoardKey(slug, v.id)] = readLocalMergedBoard(def, slug, v.id);
        }
      } else {
        out[leaderboardBoardKey(slug)] = readLocalMergedBoard(def, slug);
      }
    }
    return out;
  }
  try {
    const data = await request('GET', `${API}/leaderboards`);
    const out: Record<string, LeaderboardEntry[]> = {};
    for (const [key, list] of Object.entries<unknown>(data.boards ?? {})) {
      const def = GAME_LEADERBOARD_DEFS[key.split(':')[0]];
      if (def) out[key] = normalizeEntries(def, list);
    }
    return out;
  } catch (e) {
    console.warn('Failed to load leaderboards', e);
    return {};
  }
}

/**
 * 表示用ランキングと、今回のスコアが上位に入るかを1回の取得でまとめて返す(結果画面でランキング表も出すとき用)。
 * 通信に失敗したら「記録なし」の枠だけで、入らない扱い(サーバーに届かないなら、名前を入れさせても登録できない)。
 */
export async function loadLeaderboardAndCheck(
  slug: string,
  score: number,
  variantId?: string,
  minCount = 5,
  maxEntries = LEADERBOARD_MAX_ENTRIES,
): Promise<{ list: LeaderboardEntry[]; isRankIn: boolean; rank: number }> {
  const def = GAME_LEADERBOARD_DEFS[slug];
  if (!def || !def.hasScore) return { list: padEmptyEntries(def, [], minCount), isRankIn: false, rank: -1 };
  try {
    const raw = await fetchRawScores(def, slug, variantId);
    score = roundScore(score);
    if (rankingLocked() || !scoreInRange(def, score, variantId)) return { list: padEmptyEntries(def, raw, minCount), isRankIn: false, rank: -1 };
    const rank = rankForScore(def, raw, score, maxEntries);
    return { list: padEmptyEntries(def, raw, minCount), isRankIn: rank > 0, rank };
  } catch (e) {
    console.warn('Failed to load leaderboard', e);
    return { list: padEmptyEntries(def, [], minCount), isRankIn: false, rank: -1 };
  }
}

/** 今回のスコアが上位に入るか(名前入力を出すかの判定)。通信に失敗したら入らない扱い */
export async function checkHighScore(
  slug: string,
  score: number,
  variantId?: string,
  maxEntries = LEADERBOARD_MAX_ENTRIES,
): Promise<{ isRankIn: boolean; rank: number }> {
  if (score <= 0) return { isRankIn: false, rank: -1 };
  const { isRankIn, rank } = await loadLeaderboardAndCheck(slug, score, variantId, 0, maxEntries);
  return { isRankIn, rank };
}

// ===== プレイチケット =====
// スコアの申告には、サーバーが発行した使い切りの札(チケット)が要る。サーバーは発行からの経過時間を自分の時計で測り、
// 「起動してすぐ高得点」のような申告を断る。札はラウンド開始時に取り、スコアを送ると使い切る(結果画面の時間を次の計測に含めない)。
// atLoad: ページを開いた時の札。タイトル画面の時間を経過時間に含めないよう、最初のラウンド開始で取り直す。
type RunTicket = { slug: string; startedAt: number; failed: boolean; atLoad: boolean; promise: Promise<string | null> };
let runTicket: RunTicket | null = null;
// サーバーの24時間の期限に届く前に、次のラウンド開始時に更新する。
const TICKET_REFRESH_MS = 23 * 60 * 60 * 1000;

async function fetchTicket(slug: string): Promise<string | null> {
  try {
    const data = await request('POST', `${API}/ticket/${encodeURIComponent(slug)}`, {});
    return typeof data?.ticket === 'string' && data.ticket.length > 0 ? data.ticket : null;
  } catch {
    return null;
  }
}

/** このゲームのプレイ開始として、チケットを取っておく(ゲームのページが開いた時に自動で呼ばれる) */
export function beginLeaderboardRun(slug: string, atLoad = false): Promise<void> {
  if (!isOnlineFeaturesEnabled()) return Promise.resolve();
  const def = getLeaderboardDef(slug);
  if (!def || !def.hasScore || rankingLocked()) return Promise.resolve();
  const state: RunTicket = { slug, startedAt: Date.now(), failed: false, atLoad, promise: Promise.resolve(null) };
  runTicket = state;
  state.promise = (async () => {
    // 一時的な取得失敗は、プレイの早い段階で1回再試行する。
    const ticket = (await fetchTicket(slug)) ?? (await fetchTicket(slug));
    state.failed = !ticket;
    return ticket;
  })();
  return state.promise.then(() => {});
}

/** 有効な札は保つ(連戦の途中で計測をリセットしない)。開始時に取得失敗・期限切れだけ回復する。 */
export function prepareLeaderboardRun(slug: string): Promise<void> {
  if (!runTicket || runTicket.slug !== slug || runTicket.failed || runTicket.atLoad || Date.now() - runTicket.startedAt >= TICKET_REFRESH_MS) {
    return beginLeaderboardRun(slug);
  }
  return runTicket.promise.then(() => {});
}

/** チュートリアル完了時など、実プレイ開始の瞬間にチケットの計測開始時刻を取り直す */
export function refreshLeaderboardRunTicket(): void {
  if (!runTicket) return;
  if (!runTicket.atLoad && !runTicket.failed && Date.now() - runTicket.startedAt < 1000) return;
  void beginLeaderboardRun(runTicket.slug);
}

// ゲームのページ(/games/<slug>/)として開かれた時だけ、自動でチケットを取る(ハブ・テストでは何もしない)。
if (typeof window !== 'undefined' && typeof window.location?.pathname === 'string') {
  const m = /\/games\/([\w-]+)\/?/.exec(window.location.pathname);
  if (m) {
    void beginLeaderboardRun(m[1], true);
    onArcadeRoundStart(() => { void prepareLeaderboardRun(m[1]); });
  }
}

// ===== 匿名名の予約 =====
// 登録ウィンドウを出したときに、サーバーで匿名名(匿名A…)を1つ予約する。使われなければ破棄する。
// 予約の札は、そのあとの saveLeaderboardScore が自動で添える(各ゲームの呼び出しは変えなくてよい)。
let anonToken: string | null = null;

/** 匿名名を予約する。失敗(通信エラー・予約の上限)は null(名前なしで登録すればサーバーが採番する) */
export async function reserveAnonName(): Promise<{ token: string; name: string } | null> {
  if (!isOnlineFeaturesEnabled()) return null;
  try {
    const data = await request('POST', `${API}/anon-name/reserve`, {});
    if (typeof data?.token !== 'string' || typeof data?.name !== 'string') return null;
    anonToken = data.token;
    return { token: data.token, name: data.name };
  } catch {
    return null;
  }
}

/** 使われなかった予約を破棄する(ページを離れるときにも送れるよう keepalive) */
export function releaseAnonName(token: string): void {
  if (!isOnlineFeaturesEnabled()) return;
  if (anonToken === token) anonToken = null;
  try {
    void fetch(`${API}/anon-name/release`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
      keepalive: true,
    }).catch(() => {});
  } catch { /* 通信できなくても、サーバー側で期限が来れば破棄される */ }
}

export interface SaveLeaderboardOptions {
  /** ステージを最後までクリアした記録なら true。ホームのランキングで、名前の右に ★ が付く */
  cleared?: boolean;
  /** 全ステージをノーデス＋無敵アイテム未使用でクリアした記録なら true。ホームのランキングで、名前の右にピンクダイアモンドスターが付く */
  perfect?: boolean;
  /** midnight-skyway: 走行の軌跡(ゴースト)。上位に入ったときだけサーバーに保存される */
  ghost?: unknown;
}

/** 記録を登録する。圏外と失敗は status で区別。rank は登録後の順位、list は更新後の表示用ランキング。 */
export async function saveLeaderboardScore(
  slug: string,
  score: number,
  name: string,
  variantId?: string,
  extra?: string,
  options: SaveLeaderboardOptions = {},
): Promise<SaveLeaderboardResult> {
  const def = getLeaderboardDef(slug);
  score = roundScore(score);
  const failure = (error: string): SaveLeaderboardResult => ({ status: 'error', error, rank: -1, list: [] });
  const invalid = !def || !def.hasScore ? 'unknown_board' : rankingLocked() ? 'ranking_disabled' : !scoreInRange(def, score, variantId) ? 'bad_score' : null;
  if (invalid || !def) {
    if (anonToken) releaseAnonName(anonToken);
    return failure(invalid ?? 'unknown_board');
  }
  if (!isOnlineFeaturesEnabled()) {
    return saveLocalLeaderboardScore(def, slug, score, variantId, extra, options);
  }
  // 札は1回きり。登録時に新しく発行してもプレイ時間の証明にはならないので代用しない。
  const pending = runTicket?.slug === slug ? runTicket : null;
  if (pending) runTicket = null;
  const token = anonToken;   // 予約した匿名名の札は、この登録で使い切る(サーバーが使う・破棄するのどちらでも)
  anonToken = null;
  try {
    const ticket = pending ? await pending.promise : null;
    if (!ticket) {
      if (token) releaseAnonName(token);
      return failure('ticket_unavailable');
    }
    const data = await request('POST', boardPath(slug, variantId), {
      name: sanitizeLeaderboardName(name),
      score,
      extra: sanitizeLeaderboardExtra(extra),
      cleared: options.cleared === true ? true : undefined,
      perfect: options.perfect === true ? true : undefined,
      ghost: options.ghost,
      ticket,
      anonToken: token ?? undefined,
      replay: getReplayRef(),   // ランキングに載ったら、このプレイのリプレイを残す(載らなければサーバーが消す)
    }, false); // 操作ロック中の通常fetch。keepaliveの容量制限を避け、使い切りの札で自動再送もしない。
    if (!data || !Array.isArray(data.entries) || !Number.isInteger(data.rank) || (data.rank !== -1 && (data.rank < 1 || data.rank > LEADERBOARD_MAX_ENTRIES))) {
      return failure('invalid_response');
    }
    const list = padEmptyEntries(def, normalizeEntries(def, data.entries), 5);
    const rank = data.rank > 0 ? data.rank : -1;
    trackScoreSubmit(slug, {
      score,
      formattedScore: typeof def.formatScore === 'function' ? def.formatScore(score) : String(score),
      cleared: options.cleared === true,
      perfect: options.perfect === true ? true : undefined,
      rank,
    });
    return { status: rank > 0 ? 'saved' : 'out_of_rank', rank, list };
  } catch (e) {
    console.warn('Failed to save leaderboard', e);
    if (token) releaseAnonName(token);
    return failure(e instanceof LeaderboardRequestError ? e.code : 'network_error');
  }
}

/** エントリidを指定してゴースト(走行の軌跡)を取得する。失敗は null */
export async function fetchGhost<T = unknown>(slug: string, variantId: string, id: string): Promise<T | null> {
  if (!isOnlineFeaturesEnabled()) return null;
  try {
    const data = await request('GET', `${API}/ghost/${encodeURIComponent(slug)}/${encodeURIComponent(variantId)}/${encodeURIComponent(id)}`);
    return (data.ghost ?? null) as T | null;
  } catch (e) {
    console.warn('Failed to load ghost', e);
    return null;
  }
}
