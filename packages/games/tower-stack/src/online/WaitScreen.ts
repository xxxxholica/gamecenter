import type { ClientMsg, ServerMsg } from '../../../../shared/towerProtocol';
import { MAX_PLAYERS } from '../../../../shared/towerProtocol';
import { WaitScreen as SharedWaitScreen } from '../../../../shared/online/WaitScreen';
import { PLAYER_COLORS, type TowerNet } from './net';

export interface WaitDeps {
  /** 退出して戻る(モード選択へ)。 */
  onBack: () => void;
  /** 接続エラー・閉鎖・満員などで入れない時: 案内を出してタイトルへ戻る。 */
  onErrorToTitle: (message: string) => void;
}

/** 参加順をそのまま番号と色（対戦表示・結果画面と統一）に割り当てるオンライン待機画面 */
export class WaitScreen extends SharedWaitScreen<ServerMsg, ClientMsg> {
  constructor(client: TowerNet, deps: WaitDeps) {
    super(client, {
      ...deps,
      maxPlayers: MAX_PLAYERS,
      accent: '#ffd166',
      accentGlow: 'rgba(255, 209, 102, .25)',
      highlight: '#ffd54a',
      highlightGlow: 'rgba(255, 213, 74, .4)',
      playerColor: (i) => PLAYER_COLORS[i % PLAYER_COLORS.length],
    });
  }
}
