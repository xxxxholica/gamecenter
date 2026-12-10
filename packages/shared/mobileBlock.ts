// ============================================================
// モバイル端末（スマホ・タブレット）判定およびリダイレクトモジュール
// PC（キーボード / アケコン）専用ゲームセンターのため、
// プレイ画面(/play/・各ゲーム)へ直接アクセスされた場合は紹介ページ(/)へ誘導する。
// ============================================================

import { isProductionHost } from './devParams';

/** モバイルデバイス（スマートフォン・タブレット・PC版サイト表示要求時も含む）か判定 */
export function isMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;

  // 開発・検証環境のみURLパラメータで上書き可能 (?mobile=1 で強制モバイル扱い、?mobile=0 で強制PC扱い)
  if (window.location.search && !isProductionHost(window.location.hostname)) {
    const mobileParam = new URLSearchParams(window.location.search).get('mobile');
    if (mobileParam === '1') return true;
    if (mobileParam === '0') return false;
  }

  // 1. User Agent / Client Hints 判定
  const ua = navigator.userAgent || '';
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) return true;
  if ((navigator as { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile === true) return true;

  const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

  // 2. iOS / iPadOS の「デスクトップ用Webサイトを表示」(UAがMacintoshに偽装されるがタッチ点数が複数ある)
  if (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua)) return true;

  // 3. Android の「PC版サイト」(UAがX11; Linux x86_64に偽装されるが platform が Linux armv8l / aarch64 等)
  const platform = navigator.platform || '';
  if (hasTouch && /Linux armv|Linux aarch64|Android/i.test(platform)) return true;

  // 4. ポインタ・ホバー判定: 主入力がタッチ(coarse)かつホバー不可(none)の端末はPC版サイト表示でもモバイル/タブレット
  if (typeof window.matchMedia === 'function') {
    if (window.matchMedia('(any-pointer: coarse) and (any-hover: none)').matches) return true;
    if (window.matchMedia('(pointer: coarse) and (hover: none)').matches) return true;
  }

  // 5. タッチデバイスかつ画面幅(または端末本来の画面短辺)がスマホ・タブレットサイズ (<= 840px)
  const screenShortSide =
    typeof window.screen !== 'undefined' && window.screen.width && window.screen.height
      ? Math.min(window.screen.width, window.screen.height)
      : window.innerWidth;
  if (hasTouch && (window.innerWidth <= 840 || screenShortSide <= 840)) return true;

  return false;
}

/**
 * モバイル端末からハブ(/play/)や各ゲームへ直接アクセスされた場合は、紹介ページ(/)へリダイレクトする。
 * リダイレクトを開始した場合は true を返す。
 */
export function redirectMobileToIntroduce(): boolean {
  if (!isMobileDevice() || typeof window === 'undefined') {
    return false;
  }

  const pathname = window.location.pathname;
  if (pathname === '/' || pathname === '/index.html') {
    return false;
  }

  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.style.visibility = 'hidden';
  }

  const mobileParam =
    window.location.search && !isProductionHost(window.location.hostname)
      ? new URLSearchParams(window.location.search).get('mobile')
      : null;
  const target = mobileParam === '1' ? '/?mobile=1' : '/';

  try {
    (window.top ?? window).location.replace(target);
  } catch {
    window.location.replace(target);
  }

  return true;
}
