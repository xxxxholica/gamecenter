// 開催期間中(2026/10/29〜10/31)のプレイ記録から抽出した静的ランキング(上位5件×全10ゲーム)。
// オンライン機能が無効な本番(静的配信)時の初期ランキングとして表示する。
// プレイヤー名はハブの表示順×上位から重複なしで「来場者A」〜「来場者AX」を割り当てている。
import type { LeaderboardEntry } from './arcadeLeaderboardCore.ts';

export const STATIC_LEADERBOARDS: Readonly<Record<string, readonly LeaderboardEntry[]>> = {
  'tani-runner-124': [
    { rank: 1, name: '来場者A', score: 49352, formattedScore: '49352 単位', date: '2026/10/30' },
    { rank: 2, name: '来場者B', score: 43892, formattedScore: '43892 単位', date: '2026/10/30' },
    { rank: 3, name: '来場者C', score: 41172, formattedScore: '41172 単位', date: '2026/10/30' },
    { rank: 4, name: '来場者D', score: 41060, formattedScore: '41060 単位', date: '2026/10/30' },
    { rank: 5, name: '来場者E', score: 40488, formattedScore: '40488 単位', date: '2026/10/30' },
  ],
  'extreme-edge-arcade': [
    { rank: 1, name: '来場者F', score: 74.5, formattedScore: '74.5 pt', date: '2026/10/30' },
    { rank: 2, name: '来場者G', score: 74.3, formattedScore: '74.3 pt', date: '2026/10/29' },
    { rank: 3, name: '来場者H', score: 74.3, formattedScore: '74.3 pt', date: '2026/10/30' },
    { rank: 4, name: '来場者I', score: 74.3, formattedScore: '74.3 pt', date: '2026/10/31' },
    { rank: 5, name: '来場者J', score: 74.3, formattedScore: '74.3 pt', date: '2026/10/31' },
  ],
  'midnight-skyway:tsukikage_touge': [
    { rank: 1, name: '来場者K', score: 65451, formattedScore: '01:05.451', date: '2026/10/30' },
    { rank: 2, name: '来場者L', score: 66001, formattedScore: '01:06.001', date: '2026/10/30' },
    { rank: 3, name: '来場者M', score: 66483, formattedScore: '01:06.483', date: '2026/10/31' },
    { rank: 4, name: '来場者N', score: 68051, formattedScore: '01:08.051', date: '2026/10/30' },
    { rank: 5, name: '来場者O', score: 68118, formattedScore: '01:08.118', date: '2026/10/29' },
  ],
  'sumo-smash-3d': [
    { rank: 1, name: '来場者P', score: 20, formattedScore: '20 体', date: '2026/10/30' },
    { rank: 2, name: '来場者Q', score: 16, formattedScore: '16 体', date: '2026/10/30' },
    { rank: 3, name: '来場者R', score: 12, formattedScore: '12 体', date: '2026/10/30' },
    { rank: 4, name: '来場者S', score: 12, formattedScore: '12 体', date: '2026/10/31' },
    { rank: 5, name: '来場者T', score: 11, formattedScore: '11 体', date: '2026/10/30' },
  ],
  'tower-stack': [
    { rank: 1, name: '来場者U', score: 5654, formattedScore: '56.5 m', date: '2026/10/30' },
    { rank: 2, name: '来場者V', score: 3715, formattedScore: '37.1 m', date: '2026/10/30' },
    { rank: 3, name: '来場者W', score: 3218, formattedScore: '32.2 m', date: '2026/10/30' },
    { rank: 4, name: '来場者X', score: 2771, formattedScore: '27.7 m', date: '2026/10/30' },
    { rank: 5, name: '来場者Y', score: 2563, formattedScore: '25.6 m', date: '2026/10/30' },
  ],
  'ennichi-shateki': [
    { rank: 1, name: '来場者Z', score: 254640, formattedScore: '254,640 g', date: '2026/10/30' },
    { rank: 2, name: '来場者AA', score: 228960, formattedScore: '228,960 g', date: '2026/10/31' },
    { rank: 3, name: '来場者AB', score: 195410, formattedScore: '195,410 g', date: '2026/10/29' },
    { rank: 4, name: '来場者AC', score: 189690, formattedScore: '189,690 g', date: '2026/10/31' },
    { rank: 5, name: '来場者AD', score: 163910, formattedScore: '163,910 g', date: '2026/10/30' },
  ],
  'survivor-score-battle': [
    { rank: 1, name: '来場者AE', score: 1734670, formattedScore: '1,734,670 pts', date: '2026/10/30' },
    { rank: 2, name: '来場者AF', score: 1077670, formattedScore: '1,077,670 pts', date: '2026/10/31' },
    { rank: 3, name: '来場者AG', score: 765673, formattedScore: '765,673 pts', date: '2026/10/31' },
    { rank: 4, name: '来場者AH', score: 641300, formattedScore: '641,300 pts', date: '2026/10/31' },
    { rank: 5, name: '来場者AI', score: 560203, formattedScore: '560,203 pts', date: '2026/10/29' },
  ],
  'school-corridor-runner': [
    { rank: 1, name: '来場者AJ', score: 2030950, formattedScore: '2,030,950 pts', date: '2026/10/30', cleared: true, perfect: true },
    { rank: 2, name: '来場者AK', score: 1604032, formattedScore: '1,604,032 pts', date: '2026/10/31', cleared: true, perfect: true },
    { rank: 3, name: '来場者AL', score: 1523278, formattedScore: '1,523,278 pts', date: '2026/10/30' },
    { rank: 4, name: '来場者AM', score: 1462452, formattedScore: '1,462,452 pts', date: '2026/10/29' },
    { rank: 5, name: '来場者AN', score: 1344330, formattedScore: '1,344,330 pts', date: '2026/10/30' },
  ],
  'street-b-boy': [
    { rank: 1, name: '来場者AO', score: 81775, formattedScore: '81,775 pts', date: '2026/10/30', cleared: true },
    { rank: 2, name: '来場者AP', score: 41453, formattedScore: '41,453 pts', date: '2026/10/29', cleared: true },
    { rank: 3, name: '来場者AQ', score: 17007, formattedScore: '17,007 pts', date: '2026/10/30' },
    { rank: 4, name: '来場者AR', score: 14448, formattedScore: '14,448 pts', date: '2026/10/30' },
    { rank: 5, name: '来場者AS', score: 14212, formattedScore: '14,212 pts', date: '2026/10/31' },
  ],
  'falldown': [
    { rank: 1, name: '来場者AT', score: 275360, formattedScore: '275,360 pts', date: '2026/10/31', cleared: true },
    { rank: 2, name: '来場者AU', score: 244440, formattedScore: '244,440 pts', date: '2026/10/29', cleared: true },
    { rank: 3, name: '来場者AV', score: 242720, formattedScore: '242,720 pts', date: '2026/10/30', cleared: true },
    { rank: 4, name: '来場者AW', score: 231670, formattedScore: '231,670 pts', date: '2026/10/30', cleared: true },
    { rank: 5, name: '来場者AX', score: 227710, formattedScore: '227,710 pts', date: '2026/10/29', cleared: true },
  ],
};
