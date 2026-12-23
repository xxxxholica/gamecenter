// PC（キーボード / アケコン）専用のため、モバイル端末からのプレイ画面直接アクセス時は紹介ページ(/)へ誘導する。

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

  const ua = navigator.userAgent || '';
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) return true;
  if ((navigator as { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile === true) return true;

  const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

  // iOS / iPadOS の「デスクトップ用Webサイトを表示」対策（UA が Macintosh に偽装されてもタッチ点が複数ある）
  if (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua)) return true;

  // Android の「PC版サイト」対策（UA が x86_64 に偽装されても platform が arm 系になる）
  const platform = navigator.platform || '';
  if (hasTouch && /Linux armv|Linux aarch64|Android/i.test(platform)) return true;

  // 主入力がタッチ(coarse)かつホバー不可(none)なら PC 版サイト表示でもモバイルとみなす
  if (typeof window.matchMedia === 'function') {
    if (window.matchMedia('(any-pointer: coarse) and (any-hover: none)').matches) return true;
    if (window.matchMedia('(pointer: coarse) and (hover: none)').matches) return true;
  }

  // タッチ端末かつ画面短辺がスマホ・タブレットサイズ(<= 840px)をモバイルとみなす
  const screenShortSide =
    typeof window.screen !== 'undefined' && window.screen.width && window.screen.height
      ? Math.min(window.screen.width, window.screen.height)
      : window.innerWidth;
  if (hasTouch && (window.innerWidth <= 840 || screenShortSide <= 840)) return true;

  return false;
}

/** モバイル端末からの直接アクセスを紹介ページ(/)へリダイレクトし、実行したら true を返す */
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
