/// <reference types="vite/client" />

/**
 * サーバー通信を伴うオンライン機能(オンライン対戦・サーバーランキング・アナリティクス・リプレイ記録)を使うか。
 * - 環境変数 VITE_ONLINE_FEATURES が '1'/'true'/'on' なら ON、'0'/'false'/'off' なら OFF
 * - 未指定時は開発サーバー(DEV)のみ ON、本番ビルド(PROD)は既定で OFF(静的サイト運用)
 */
export function isOnlineFeaturesEnabled(): boolean {
  const raw = (import.meta.env?.VITE_ONLINE_FEATURES as string | undefined)?.trim().toLowerCase();
  if (raw === '1' || raw === 'true' || raw === 'on') return true;
  if (raw === '0' || raw === 'false' || raw === 'off') return false;
  return Boolean(import.meta.env?.DEV);
}

/** 静的(オフライン)モード時にブラウザ内のローカルランキングへ自動登録する表示名 */
export const LOCAL_PLAYER_NAME = 'あなた';
