import type { ClientMsg, ServerMsg } from '../../../../shared/sumoProtocol';
import { MAX_PLAYERS } from '../../../../shared/sumoProtocol';
import { FIGHTERS } from '../../../../shared/sumoSim/SimWorld';
import { WaitScreen as SharedWaitScreen } from '../../../../shared/online/WaitScreen';
import type { SumoNet } from './net';

export interface WaitDeps {
  onBack: () => void;
  onErrorToTitle: (message: string) => void;
}

/** 参加順をそのまま力士スロット（1P〜4P）へ対応づけた待機画面 */
export class WaitScreen extends SharedWaitScreen<ServerMsg, ClientMsg> {
  constructor(client: SumoNet, deps: WaitDeps) {
    super(client, {
      ...deps,
      maxPlayers: MAX_PLAYERS,
      accent: '#e63946',
      accentGlow: 'rgba(230, 57, 70, .3)',
      highlight: '#ff6b75',
      highlightGlow: 'rgba(230, 57, 70, .45)',
      playerColor: (i) => FIGHTERS[i].css,
      playerMeta: (i) => `${FIGHTERS[i].side}\n${i + 1}P`,
    });
  }
}
