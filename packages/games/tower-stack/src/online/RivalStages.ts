// オンライン対戦用の相手ステージ表示（物理は持たず、約 10Hz の配信状態を補間描画する）。
// 自分のステージを原点とし、相手は参加順の差 × STAGE_SPACING だけ左右に配置する。
import * as THREE from 'three';
import type { TowerState } from '../../../../shared/towerProtocol';
import { PIECES } from '../pieces';
import { PLAYER_COLORS } from './net';
import { BestMarker } from '../bestMarker';

/** ステージどうしの間隔(m)。土台の幅 + すき間 */
export const STAGE_SPACING = 16;
/** 2人の間のスペース(半幅 8m)で最高到達ラベル同士が重ならない X オフセット(m) */
export const BETWEEN_TAG_X = 7;

interface Ghost {
  piece: number;
  obj: THREE.Group;
  x: number;
  y: number;
  a: number;
}

interface Stage {
  id: number;
  name: string;
  index: number;
  offset: number;
  root: THREE.Group;
  ghosts: Ghost[];
  color: string;
  marker: BestMarker;
  state: TowerState;
  out: boolean;
  gone: boolean;
  grey: boolean;
  flash: number;
}

export interface RivalStagesOptions {
  makePlatform: () => THREE.Object3D;
  explode: (x: number, y: number, color: number, power: number) => void;
}

export class RivalStages {
  private stages: Stage[] = [];
  private mine: { name: string; color: string } | null = null;

  constructor(private readonly scene: THREE.Scene, private readonly opts: RivalStagesOptions) {}

  /** players は参加順（配列添字で色を決定）。自身は原点、相手は添字差 × STAGE_SPACING に配置する */
  public setup(players: { id: number; name: string }[], myId: number): void {
    this.clear();
    const myIndex = Math.max(0, players.findIndex((p) => p.id === myId));
    players.forEach((p, index) => {
      const color = PLAYER_COLORS[index % PLAYER_COLORS.length];
      if (p.id === myId) {
        this.mine = { name: p.name, color };
        return;
      }
      const offset = (index - myIndex) * STAGE_SPACING;
      const root = new THREE.Group();
      root.position.x = offset;
      const platform = this.opts.makePlatform();
      root.add(platform);
      this.scene.add(root);
      const marker = new BestMarker({ color, width: 300, tagX: offset > 0 ? -BETWEEN_TAG_X : BETWEEN_TAG_X, stripe: color });
      root.add(marker.group);
      this.stages.push({
        id: p.id, name: p.name, index, offset, root, ghosts: [], color, marker,
        state: { h: 0, b: 0, d: 0, lv: 1, k: [], it: [], n: [], f: 0 }, out: false, gone: false, grey: false, flash: 0,
      });
    });
  }

  /** 全ステージ配置の中心 X(m) とステージ総数を返す */
  public layout(): { center: number; count: number } | null {
    if (!this.mine) return null;
    const offsets = [0, ...this.stages.map((s) => s.offset)];
    return { center: (Math.min(...offsets) + Math.max(...offsets)) / 2, count: offsets.length };
  }

  public update(p: Record<number, TowerState & { out: boolean }>, gone: number[], camBottom: number): void {
    for (const s of this.stages) {
      if (gone.includes(s.id) && !s.gone) {
        s.gone = true;
        this.greyOut(s);
      }
      const st = p[s.id];
      if (!st) continue;
      if (st.d > s.state.d && !st.out) {
        this.opts.explode(s.offset, Math.max(camBottom + 2, -1), 0xffffff, 0.8);
      }
      if (st.out && !s.out) {
        s.out = true;
        this.opts.explode(s.offset, Math.max(camBottom + 2, s.state.h / 2), 0xffffff, 1.6);
        this.greyOut(s);
      }
      s.state = st;
      this.syncGhosts(s);
    }
  }

  public flash(id: number): void {
    const s = this.stages.find((x) => x.id === id);
    if (s) s.flash = 0.8;
  }

  public myInfo(): { name: string; color: string } | null {
    return this.mine;
  }

  public rivals(): { id: number; name: string; color: string; offset: number; drops: number; items: number[]; next: number[]; flags: number; out: boolean; gone: boolean; flash: boolean }[] {
    return this.stages.map((s) => ({
      id: s.id, name: s.name, color: s.color, offset: s.offset, drops: s.state.d, items: s.state.it ?? [], next: s.state.n ?? [], flags: s.state.f ?? 0,
      out: s.out, gone: s.gone, flash: s.flash > 0,
    }));
  }

  public tick(dt: number): void {
    const k = Math.min(1, dt * 14);
    for (const s of this.stages) {
      for (const g of s.ghosts) {
        g.obj.position.x += (g.x - g.obj.position.x) * k;
        g.obj.position.y += (g.y - g.obj.position.y) * k;
        g.obj.rotation.z += (g.a - g.obj.rotation.z) * k;
      }
      s.flash = Math.max(0, s.flash - dt);
      s.marker.update(s.state.b, dt);
    }
  }

  public clear(): void {
    for (const s of this.stages) {
      for (const g of s.ghosts) disposeObject(g.obj);
      this.scene.remove(s.root);
      s.marker.dispose();
    }
    this.stages = [];
    this.mine = null;
  }

  private syncGhosts(s: Stage): void {
    const list = s.state.k;
    for (let i = 0; i < list.length; i++) {
      const [piece, x, y, a] = list[i];
      let g = s.ghosts[i];
      if (g && g.piece !== piece) {
        disposeObject(g.obj);
        s.root.remove(g.obj);
        g = undefined as unknown as Ghost;
      }
      if (!g) {
        const def = PIECES[piece];
        if (!def) continue;
        const obj = def.build(new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.35, metalness: 0.05 }));
        obj.position.set(x, y, 0);
        obj.rotation.z = a;
        s.root.add(obj);
        g = { piece, obj, x, y, a };
        s.ghosts[i] = g;
        if (s.grey) greyObject(obj);
      }
      g.x = x;
      g.y = y;
      g.a = a;
    }
    for (let i = list.length; i < s.ghosts.length; i++) {
      disposeObject(s.ghosts[i].obj);
      s.root.remove(s.ghosts[i].obj);
    }
    s.ghosts.length = Math.min(s.ghosts.length, list.length);
  }

  private greyOut(s: Stage): void {
    s.grey = true;
    for (const g of s.ghosts) greyObject(g.obj);
  }
}

const GREY = new THREE.Color(0x6b7280);
function greyObject(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (m && 'color' in m) {
      m.color.lerp(GREY, 0.75);
      if (m.emissive) m.emissiveIntensity = 0;
    }
  });
}

// 共有フラグ付きのジオメトリは他ピースでも使うため破棄しない
function disposeObject(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const m = mesh.material;
    (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose());
    if (!mesh.geometry.userData.shared) mesh.geometry.dispose();
  });
}
