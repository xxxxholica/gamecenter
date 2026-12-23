import { NetClient } from '../../../../shared/online/NetClient';
import { fetchOnlineStatus } from '../../../../shared/online/onlineStatus';
import type { ClientMsg, ServerMsg } from '../../../../shared/netProtocol';

/** サーバー側のゲームid(ハブの slug と同じ) */
export const GAME_ID = 'midnight-skyway';

export type SkywayNet = NetClient<ServerMsg, ClientMsg>;

export const createNet = (): SkywayNet => new NetClient<ServerMsg, ClientMsg>(GAME_ID);

/** オンライン対戦の開催状態を取得する（START 時に1回呼ぶ） */
export const fetchSkywayStatus = (timeoutMs?: number) => fetchOnlineStatus(GAME_ID, timeoutMs);
