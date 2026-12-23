import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Arrow = 'up' | 'upleft' | 'upright';

export interface SignRow {
  main: string;
  sub?: string;
  arrow?: Arrow;
}

export interface SignSpec {
  kind: 'gantry' | 'side' | 'km';
  /** ルート上の配置希望距離（m）。付近の直線区間にスナップされる */
  at: number;
  rows?: SignRow[];
  /** 直線探索範囲（m）。既定は 120（門型・路側）、40（キロポスト） */
  snap?: number;
  badge?: string;
  text?: string;
  /** 重複排除より先に配置確定する優先標識（分岐予告など） */
  priority?: boolean;
}

export interface SignStyle {
  background: string;
  border: string;
  fontFamily: string;
  subFontFamily: string;
}

export const JP_STYLE: SignStyle = {
  background: '#0a6b45', border: '#ffffff',
  fontFamily: '"Hiragino Kaku Gothic StdN","Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic UI","Meiryo",system-ui,sans-serif',
  subFontFamily: '"Hiragino Kaku Gothic StdN","Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic UI","Meiryo",system-ui,sans-serif',
};

const PX_PER_M = 200;
const ROW_H = 1.25;
const BOARD_H = ROW_H + 0.5;
const CORNER = 0.22;
const CLEAR_REAL = 4.7;  // 車線上の建築限界高さ（m）

// 看板などのテクスチャ用のキャンバスは、CPU 側で描く(willReadFrequently: true)。Firefox は、GPU 側のキャンバスをテクスチャへ上げるときに読み戻しが入り、
// 256x104 の看板 1 枚で約 7ms かかっていた(東京スカイウェイ 60 秒で 215 回)。CPU 側なら、読み戻しがなく 1ms 未満。
interface Board { front: THREE.CanvasTexture; back: THREE.CanvasTexture; w: number; h: number }

const measureCtx = document.createElement('canvas').getContext('2d')!;

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.arcTo(x + w, y, x + w, y + r, r);
  g.lineTo(x + w, y + h - r); g.arcTo(x + w, y + h, x + w - r, y + h, r);
  g.lineTo(x + r, y + h); g.arcTo(x, y + h, x, y + h - r, r);
  g.lineTo(x, y + r); g.arcTo(x, y, x + r, y, r); g.closePath();
}

function drawArrow(g: CanvasRenderingContext2D, cx: number, cy: number, size: number, arrow: Arrow): void {
  g.save();
  g.translate(cx, cy);
  g.rotate(arrow === 'up' ? 0 : arrow === 'upleft' ? -Math.PI / 4 : Math.PI / 4);
  g.fillStyle = '#fff';
  const w = size * 0.2;
  g.fillRect(-w / 2, -size * 0.1, w, size * 0.6);
  g.beginPath();
  g.moveTo(0, -size * 0.5); g.lineTo(size * 0.3, -size * 0.05); g.lineTo(-size * 0.3, -size * 0.05); g.closePath();
  g.fill();
  g.restore();
}

function measureBoardWidth(row: SignRow, style: SignStyle, badge?: string): number {
  const mainPx = (row.sub ? ROW_H * 0.5 : ROW_H * 0.55) * PX_PER_M, subPx = ROW_H * 0.27 * PX_PER_M;
  measureCtx.font = `bold ${mainPx}px ${style.fontFamily}`;
  let textW = measureCtx.measureText(row.main).width;
  if (row.sub) { measureCtx.font = `${subPx}px ${style.subFontFamily}`; textW = Math.max(textW, measureCtx.measureText(row.sub).width); }
  const badgeW = badge ? 1.35 : 0, arrowW = row.arrow ? 1.05 : 0.2;
  return Math.max(3.0, 0.45 + badgeW + textW / PX_PER_M + 0.3 + arrowW + 0.2);
}

function makeBoard(row: SignRow, style: SignStyle, badge?: string, fixedW?: number): Board {
  const mainPx = (row.sub ? ROW_H * 0.5 : ROW_H * 0.55) * PX_PER_M, subPx = ROW_H * 0.27 * PX_PER_M;
  const badgeW = badge ? 1.35 : 0, arrowW = row.arrow ? 1.05 : 0.2;
  const w = fixedW ?? measureBoardWidth(row, style, badge), h = BOARD_H;
  const W = Math.round(w * PX_PER_M), H = Math.round(h * PX_PER_M);

  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  roundRect(g, 0, 0, W, H, CORNER * PX_PER_M); g.fillStyle = style.background; g.fill();
  roundRect(g, 0.1 * PX_PER_M, 0.1 * PX_PER_M, W - 0.2 * PX_PER_M, H - 0.2 * PX_PER_M, 0.14 * PX_PER_M);
  g.strokeStyle = style.border; g.lineWidth = 0.055 * PX_PER_M; g.stroke();
  g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = '#fff';
  const cy = H / 2;
  let x0 = 0.45 * PX_PER_M;
  if (badge) {
    const bs = 0.95 * PX_PER_M;
    roundRect(g, x0, cy - bs / 2, bs, bs, 0.12 * PX_PER_M); g.fillStyle = '#fff'; g.fill();
    g.fillStyle = style.background; g.textAlign = 'center'; g.font = `bold ${0.44 * PX_PER_M}px ${style.subFontFamily}`;
    g.fillText(badge, x0 + bs / 2, cy + 0.02 * PX_PER_M);
    g.textAlign = 'left'; g.fillStyle = '#fff';
    x0 = 0.45 * PX_PER_M + badgeW * PX_PER_M;
  }
  const maxTextW = Math.max(60, W - x0 - (0.3 + arrowW + 0.2) * PX_PER_M);
  if (row.sub) {
    g.font = `bold ${mainPx}px ${style.fontFamily}`; g.fillText(row.main, x0, cy - ROW_H * 0.13 * PX_PER_M, maxTextW);
    g.font = `${subPx}px ${style.subFontFamily}`; g.fillText(row.sub, x0, cy + ROW_H * 0.28 * PX_PER_M, maxTextW);
  } else {
    g.font = `bold ${mainPx}px ${style.fontFamily}`; g.fillText(row.main, x0, cy, maxTextW);
  }
  if (row.arrow) drawArrow(g, W - 0.35 * PX_PER_M - 0.5 * PX_PER_M, cy, ROW_H * 0.8 * PX_PER_M, row.arrow);
  const front = new THREE.CanvasTexture(c); front.colorSpace = THREE.SRGBColorSpace; front.anisotropy = 8;

  const bc = document.createElement('canvas'); bc.width = W; bc.height = H;
  const b = bc.getContext('2d', { willReadFrequently: true })!;
  roundRect(b, 0, 0, W, H, CORNER * PX_PER_M); b.fillStyle = '#7b8189'; b.fill();
  b.strokeStyle = '#a4aab1'; b.lineWidth = 0.05 * PX_PER_M;
  roundRect(b, 0.08 * PX_PER_M, 0.08 * PX_PER_M, W - 0.16 * PX_PER_M, H - 0.16 * PX_PER_M, 0.15 * PX_PER_M); b.stroke();
  for (const f of [0.28, 0.72]) { b.beginPath(); b.moveTo(0.1 * PX_PER_M, H * f); b.lineTo(W - 0.1 * PX_PER_M, H * f); b.stroke(); }
  for (let k = 1; k < Math.round(w / 1.1); k++) { b.beginPath(); b.moveTo(W * k / Math.round(w / 1.1), 0.1 * PX_PER_M); b.lineTo(W * k / Math.round(w / 1.1), H - 0.1 * PX_PER_M); b.stroke(); }
  const back = new THREE.CanvasTexture(bc); back.colorSpace = THREE.SRGBColorSpace;
  return { front, back, w, h };
}

function makeKmBoard(text: string, style: SignStyle): Board {
  const S = 256;
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  roundRect(g, 0, 0, S, S, 30); g.fillStyle = style.background; g.fill();
  roundRect(g, 12, 12, S - 24, S - 24, 20); g.strokeStyle = '#fff'; g.lineWidth = 8; g.stroke();
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `bold 96px ${style.subFontFamily}`; g.fillText(text, S / 2, S * 0.42);
  g.font = `bold 56px ${style.subFontFamily}`; g.fillText('km', S / 2, S * 0.75);
  const front = new THREE.CanvasTexture(c); front.colorSpace = THREE.SRGBColorSpace;
  const bc = document.createElement('canvas'); bc.width = S; bc.height = S;
  const b = bc.getContext('2d', { willReadFrequently: true })!; roundRect(b, 0, 0, S, S, 30); b.fillStyle = '#7b8189'; b.fill();
  const back = new THREE.CanvasTexture(bc); back.colorSpace = THREE.SRGBColorSpace;
  return { front, back, w: 0.9, h: 0.9 };
}

/** 周回ルート沿いに高速道路の標識を配置する。road は進行順の路面点列（約2m間隔）、横オフセット正=運転者の右 */
export function buildRoadSigns(
  road: THREE.Vector3[], roadWidth: number, specs: SignSpec[], style: SignStyle, scale = 1,
  /** 他の路面の中心線(分岐・対向車線など)。支柱がこれらの路面の上に立つ場所には標識を置かず、近くの空いた場所へずらす。 */
  avoid: THREE.Vector3[][] = [],
): THREE.Group {
  const n = road.length;
  const half = roadWidth / 2;
  const arc = [0];
  for (let i = 1; i <= n; i++) arc.push(arc[i - 1] + Math.hypot(road[i % n].x - road[i - 1].x, road[i % n].z - road[i - 1].z));
  const total = arc[n];
  const yawAt = (i: number): number => {
    const a = road[(i - 3 + n) % n], b = road[(i + 3) % n];
    return Math.atan2(b.x - a.x, b.z - a.z);
  };
  const indexAt = (s: number): number => {
    const t = ((s % total) + total) % total;
    let lo = 0, hi = n;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (arc[m] <= t) lo = m; else hi = m; }
    return lo;
  };
  const bend = (s: number): number => {
    const a = yawAt(indexAt(s - 25)), b = yawAt(indexAt(s + 25));
    return Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
  };
  const snap = (s: number, range: number): number => {
    let best = s, bestV = Infinity;
    for (let d = -range; d <= range; d += 5) { const v = bend(s + d) + Math.abs(d) * 1e-5; if (v < bestV) { bestV = v; best = s + d; } }
    return ((best % total) + total) % total;
  };
  const postLats = (kind: SignSpec['kind']): number[] =>
    kind === 'gantry' ? [-(half + 0.85) * scale, (half + 0.85) * scale] : kind === 'side' ? [(half + 0.9) * scale] : [(half + 0.25) * scale];
  // 立体交差を除外するため高低差 4m 以内の別路面のみ干渉判定する
  const onOtherDeck = (x: number, y: number, z: number): boolean => {
    for (const pts of avoid) {
      for (let k = 0; k + 1 < pts.length; k++) {
        const a = pts[k], b = pts[k + 1];
        const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
        if (Math.abs(a.y + (b.y - a.y) * t - y) > 4) continue;
        if (Math.hypot(x - (a.x + t * dx), z - (a.z + t * dz)) < half + 0.1) return true;
      }
    }
    return false;
  };
  // 前後12mの範囲でも支柱が別の路面に乗らないこと（分岐の鼻先ぎりぎりに立たないよう余裕を持たせる）
  const postsClear = (kind: SignSpec['kind'], s: number): boolean => {
    if (avoid.length === 0) return true;
    for (const ds of [0, -6, 6, -12, 12]) {
      const i = indexAt(s + ds), r = road[i], yaw = yawAt(i);
      const nx = -Math.cos(yaw), nz = Math.sin(yaw);
      if (postLats(kind).some((lat) => onOtherDeck(r.x + nx * lat, r.y, r.z + nz * lat))) return false;
    }
    return true;
  };
  const clearSpot = (kind: SignSpec['kind'], s: number): number | null => {
    for (let d = 0; d <= 90; d += 10) {
      for (const sign of d === 0 ? [1] : [1, -1]) {
        const cand = ((s + sign * d) % total + total) % total;
        if (postsClear(kind, cand)) return cand;
      }
    }
    return null;
  };
  const arcDist = (a: number, b: number): number => { const d = Math.abs(a - b) % total; return Math.min(d, total - d); };

  // 各標識が独立に最寄り直線へスナップされると同一区間に重なるため、優先標識から順に確定し近接配置を間引く
  const MIN_SIGN_CLEAR = 45;
  const claimed: number[] = [];
  const ordered = [...specs].sort((a, b) => (b.priority ? 1 : 0) - (a.priority ? 1 : 0));
  const resolved: { spec: SignSpec; at: number }[] = [];
  for (const spec of ordered) {
    let at = snap(spec.at, spec.snap ?? (spec.kind === 'km' ? 40 : 120));
    const open = clearSpot(spec.kind, at);
    if (open === null) continue;
    at = open;
    if (spec.kind !== 'km' && claimed.some((c) => arcDist(c, at) < MIN_SIGN_CLEAR)) continue;
    claimed.push(at);
    resolved.push({ spec, at });
  }

  const steelParts: THREE.BufferGeometry[] = [];
  const group = new THREE.Group();
  const UP = new THREE.Vector3(0, 1, 0);

  for (const { spec, at } of resolved) {
    const i = indexAt(at);
    const r = road[i], yaw = yawAt(i);
    const tx = Math.sin(yaw), tz = Math.cos(yaw);
    const nx = -tz, nz = tx;
    const qYaw = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    // 標識ローカル単位を S 倍して配置するため、路肩位置などは呼び出し側で S で割る
    const S = scale;
    const world = (lat: number, y: number, fwd: number): THREE.Vector3 => new THREE.Vector3(r.x + (nx * lat + tx * fwd) * S, r.y + y * S, r.z + (nz * lat + tz * fwd) * S);
    const add = (g: THREE.BufferGeometry, pos: THREE.Vector3, q: THREE.Quaternion = qYaw): void => {
      g.applyMatrix4(new THREE.Matrix4().compose(pos, q, new THREE.Vector3(S, S, S)));
      steelParts.push(g);
    };
    const bar = (w: number, h: number, d: number, lat: number, y: number, fwd: number): void => add(new THREE.BoxGeometry(w, h, d), world(lat, y, fwd));
    const strut = (l0: number, y0: number, l1: number, y1: number, fwd: number, t: number): void => {
      const dl = -(l1 - l0), dy = y1 - y0; // ローカル +X は運転者の左のため符号反転
      const q = qYaw.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan2(dy, dl)));
      add(new THREE.BoxGeometry(Math.hypot(dl, dy), t, t), world((l0 + l1) / 2, (y0 + y1) / 2, fwd), q);
    };
    const pole = (lat: number, fwd: number, y0: number, y1: number, rad: number): void => {
      add(new THREE.CylinderGeometry(rad, rad * 1.05, y1 - y0, 14), world(lat, (y0 + y1) / 2, fwd));
      add(new THREE.BoxGeometry(rad * 4.4, 0.06, rad * 4.4), world(lat, y0 + 0.03, fwd));
      add(new THREE.CylinderGeometry(rad * 1.5, rad * 1.7, 0.3, 14), world(lat, y0 + 0.21, fwd));
    };
    const clamp = (lat: number, y: number, fwd: number, rad: number): void => add(new THREE.CylinderGeometry(rad * 1.45, rad * 1.45, 0.16, 14), world(lat, y, fwd));
    const board = (b: Board, lat: number, y: number): void => {
      const front = new THREE.Mesh(new THREE.PlaneGeometry(b.w, b.h), new THREE.MeshBasicMaterial({ map: b.front, alphaTest: 0.5 }));
      front.position.copy(world(lat, y, -0.07)); front.rotation.y = yaw + Math.PI; front.scale.setScalar(S);
      const back = new THREE.Mesh(new THREE.PlaneGeometry(b.w, b.h), new THREE.MeshBasicMaterial({ map: b.back, alphaTest: 0.5 }));
      back.position.copy(world(lat, y, -0.03)); back.rotation.y = yaw; back.scale.setScalar(S);
      group.add(front, back);
    };

    if (spec.kind === 'gantry') {
      const boards = spec.rows!.map((row) => makeBoard(row, style, spec.badge));
      const span = (half + 0.85) / S, rad = 0.17, bh = BOARD_H, clear = CLEAR_REAL / S;
      const gap = 0.35, totalW = boards.reduce((a, b) => a + b.w, 0) + gap * (boards.length - 1);
      const yBot = clear + bh + 0.45, yTop = yBot + 0.75;
      for (const side of [-1, 1]) pole(side * span, 0, 0, yTop + 0.35, rad);
      // 看板群が路幅を超える場合も覆えるようトラス幅を拡張する
      const truss = Math.max(span * 2 + 0.5, totalW + 1.2);
      bar(truss, 0.14, 0.14, 0, yTop, 0);
      bar(truss, 0.14, 0.14, 0, yBot, 0);
      const panels = Math.max(4, Math.round(truss / 1.1)), pl = truss / panels;
      for (let k = 0; k < panels; k++) {
        const l0 = -truss / 2 + k * pl;
        strut(l0, yBot, l0 + pl / 2, yTop, 0, 0.09);
        strut(l0 + pl / 2, yTop, l0 + pl, yBot, 0, 0.09);
      }
      let l = -totalW / 2;
      for (const b of boards) {
        const lc = l + b.w / 2;
        board(b, lc, clear + bh / 2);
        for (const f of [0.22, 0.78]) bar(0.08, yBot - (clear + bh), 0.1, l + b.w * f, (yBot + clear + bh) / 2, 0);
        l += b.w + gap;
      }
    } else if (spec.kind === 'side') {
      const minW = Math.min(...spec.rows!.map((row) => measureBoardWidth(row, style)));
      const boards = spec.rows!.map((row) => makeBoard(row, style, undefined, minW));
      const rad = 0.15, postLat = (half + 0.9) / S, gapV = 0.18, bh = BOARD_H, clear = CLEAR_REAL / S;
      const stack = boards.length * bh + (boards.length - 1) * gapV;
      pole(postLat, 0, 0, clear + stack + 0.6, rad);
      boards.forEach((b, k) => {
        const yc = clear + bh / 2 + k * (bh + gapV);
        const lc = postLat - 0.45 - b.w / 2, left = postLat - 0.45 - minW + 0.25; // 全看板で支持レール長を揃える
        board(b, lc, yc);
        for (const dy of [-(bh / 2 - 0.32), bh / 2 - 0.32]) {
          bar(postLat - left, 0.09, 0.1, (postLat + left) / 2, yc + dy, 0);
          clamp(postLat, yc + dy, 0, rad);
        }
      });
    } else {
      const lat = (half + 0.25) / S, P = 1.1 / S, b = makeKmBoard(spec.text ?? '', style);
      pole(lat, 0.02, P, P + 1.85, 0.05);
      board(b, lat, P + 1.3);
    }
  }

  if (steelParts.length) {
    const steel = new THREE.Mesh(mergeGeometries(steelParts), new THREE.MeshLambertMaterial({ color: 0x9aa0a6 }));
    steel.receiveShadow = true;
    group.add(steel);
    steelParts.forEach((g) => g.dispose());
  }
  return group;
}
