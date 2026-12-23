/** 画面上の左から右の並び順と一致するステージ定義（コース選択・ロード画面・記録で共有） */
export interface StageInfo {
  id: string;
  title: string;
  sub: string;
  length: string;
  stars: string;
  tag: string;
}

export const STAGES: StageInfo[] = [
  { id: 'tsukikage_touge', title: '月影・湯元 峠ダウンヒル', sub: '複合つづら折り・温泉街渓谷', length: '2.7 km', stars: '★★★★★', tag: '側溝走り&連続S字' },
];

export const stageNumber = (id: string): number => STAGES.findIndex((s) => s.id === id) + 1;
