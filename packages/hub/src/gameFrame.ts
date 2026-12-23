// ページ遷移による全画面解除を防ぐため、ハブ上の iframe でゲームを開く。
// ゲーム側が ../../play/ へ遷移すると iframe 内のハブ自身が親へ終了を通知する(initFramedHub)。

import { FULLSCREEN_TOGGLE_MESSAGE, toggleFullscreen } from '../../shared/fullscreenKey';
import {
  GAME_ANALYTICS_MESSAGE,
  applyDeepAnalytics,
  attachGameInputSource,
  sendAnalyticsEvent,
  trackGameClose,
  trackGameLaunch,
} from '../../shared/arcadeAnalytics';
import {
  HUB_LOADING_HIDDEN_EVENT,
  hideHubLoading,
  showHubLoading,
  waitNextPaint,
} from '../../shared/hubLoadingOverlay';

const CLOSE_MESSAGE = 'gamecenter:close-game';
/** ゲーム側から phase 通知が届かない場合のフォールバック上限(ms) */
const LOAD_FALLBACK_MS = 10000;

export const isFramedHub = window.self !== window.top;

export function initFramedHub(): void {
  document.documentElement.style.visibility = 'hidden';
  window.parent.postMessage({ type: CLOSE_MESSAGE }, window.location.origin);
}

let frame: HTMLIFrameElement | null = null;
let onClosed: (() => void | Promise<void>) | null = null;
let activeGameId: string | undefined = undefined;
// ゲーム選択までの閲覧秒数(hubBrowseSec)の計測起点
let hubShownAt = Date.now();
let gamesOpened = 0;

let opening = false;
let closing = false;
let revealed = false;
let frameSeq = 0;
let fallbackTimer: number | null = null;

function clearFallbackTimer(): void {
  if (fallbackTimer !== null) {
    window.clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
}

export function isGameFrameOpen(): boolean {
  return frame !== null || opening || closing;
}

/** 全画面状態の維持と復帰時のリロード回避のため、常に iframe 起動を使う */
export function shouldOpenInFrame(): boolean {
  return true;
}

function revealGameFrame(seq: number): void {
  if (seq !== frameSeq || revealed || closing) return;
  revealed = true;
  clearFallbackTimer();
  void waitNextPaint().then(() => {
    if (seq !== frameSeq || closing) return;
    hideHubLoading();
    frame?.contentWindow?.postMessage({ type: HUB_LOADING_HIDDEN_EVENT }, window.location.origin);
    frame?.focus();
    frame?.contentWindow?.focus();
  });
}

export function openGameFrame(url: string, closed: () => void | Promise<void>, gameId?: string): void {
  if (frame || opening || closing) return;
  opening = true;
  revealed = false;
  clearFallbackTimer();
  const seq = ++frameSeq;
  activeGameId = gameId;
  onClosed = closed;

  // 黒い画面を見せないよう、iframe を作る前に「読み込み中」を即座に出して1フレーム描かせる
  showHubLoading();

  if (gameId) {
    gamesOpened++;
    trackGameLaunch(gameId, undefined, undefined, false, { hubBrowseSec: Math.round((Date.now() - hubShownAt) / 100) / 10, nthGame: gamesOpened });
  }

  void waitNextPaint().then(() => {
    if (seq !== frameSeq || closing) return;
    const el = document.createElement('iframe');
    el.src = url;
    el.setAttribute('allow', 'fullscreen; gamepad; autoplay; keyboard-map');
    el.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483000;background:#000';
    // フォーカスはローディング解除後に渡すため、load 時は計測接続とフォールバック計測のみ行う
    el.addEventListener('load', () => {
      if (seq !== frameSeq) return;
      // iframe内のキー・タッチ入力は親windowに届かないので、計測の対象に加える
      attachGameInputSource(el.contentWindow);
      clearFallbackTimer();
      fallbackTimer = window.setTimeout(() => revealGameFrame(seq), LOAD_FALLBACK_MS);
    });
    document.body.appendChild(el);
    frame = el;
    opening = false;
  });
}

export function closeGameFrame(): void {
  if ((!frame && !opening) || closing) return;
  closing = true;
  clearFallbackTimer();
  const seq = ++frameSeq;

  // WebGL の破棄やハブの再描画で画面が止まる前に、「読み込み中」を先に出して1フレーム描かせる
  showHubLoading();

  void (async () => {
    await waitNextPaint();
    trackGameClose(activeGameId);
    activeGameId = undefined;
    frame?.remove();
    frame = null;
    opening = false;
    hubShownAt = Date.now();
    window.focus();
    const cb = onClosed;
    onClosed = null;
    try {
      await cb?.();
    } catch {
      /* 再描画の通信失敗などは無視して画面を戻す */
    }
    await waitNextPaint();
    closing = false;
    if (seq === frameSeq) {
      hideHubLoading();
    }
  })();
}

window.addEventListener('pagehide', () => {
  if (frame) trackGameClose(activeGameId, { unload: true, reason: 'browser_close' });
  else if (!isFramedHub) void sendAnalyticsEvent('hub_leave', { beacon: true, data: { hubSec: Math.round((Date.now() - hubShownAt) / 100) / 10, gamesOpened } });
});

export function listenGameFrameMessages(): void {
  const refocusGameFrame = () => {
    if (!frame || closing) return;
    frame.focus();
    frame.contentWindow?.focus();
  };
  document.addEventListener('fullscreenchange', refocusGameFrame);
  document.addEventListener('webkitfullscreenchange', refocusGameFrame);

  window.addEventListener('message', (e) => {
    if (e.origin !== window.location.origin || !frame || e.source !== frame.contentWindow) return;
    const type = (e.data as { type?: string } | null)?.type;
    if (type === CLOSE_MESSAGE) closeGameFrame();
    else if (type === FULLSCREEN_TOGGLE_MESSAGE) toggleFullscreen();
    else if (type === GAME_ANALYTICS_MESSAGE) {
      const msg = e.data as { subType?: string; data?: Record<string, unknown> };
      if (msg.subType === 'phase') {
        revealGameFrame(frameSeq);
      }
      if (msg.subType) applyDeepAnalytics(msg.subType, msg.data, activeGameId);
    }
  });
}
