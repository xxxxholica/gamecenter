import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GlassReflection } from './GlassReflection';
import {
  createFloorTexture,
  createWallTexture,
  createWindowWallTexture,
  createPlainWallTexture,
  createOutsideSkyTexture,
  createBuildingWindowsTexture,
  createSunPatchTexture,
} from '../graphics/Textures';

/** クリップ面を、何も切らない位置に置くときの値(z >= -NO_CLIP を描く) */
const NO_CLIP = 1e6;

interface CorridorSegment {
  group: THREE.Group;
  baseZ: number;
}

export class Corridor {
  private scene: THREE.Scene;
  private segments: CorridorSegment[] = [];

  private readonly SEGMENT_LENGTH = 36;
  private readonly NUM_SEGMENTS = 6;
  private readonly CORRIDOR_WIDTH = 10;
  private readonly CORRIDOR_HEIGHT = 7.5; // 天井を高くしてジャンプ時の外側露出を防止

  // 夕暮れフォグのデフォルト値（クリア演出で校門通過時に変化させた後、リセット時に復元する）
  private readonly DEFAULT_FOG_COLOR = 0x381928;
  private readonly DEFAULT_FOG_DENSITY = 0.018;
  private fog: THREE.FogExp2;

  private flickerTimer: number = 0;
  private flickeringLightMesh: THREE.Mesh | null = null;
  private flickeringLightMat: THREE.MeshBasicMaterial | null = null;

  private floorMaterial: THREE.MeshStandardMaterial;
  private rightWallMaterial: THREE.MeshStandardMaterial;
  private leftWallMaterial: THREE.MeshStandardMaterial;
  private leftWallMaterialPlain: THREE.MeshStandardMaterial;
  private ceilingMaterial: THREE.MeshStandardMaterial;
  private lightMaterial: THREE.MeshBasicMaterial;
  private sunPatchMaterial: THREE.MeshBasicMaterial;
  private glassReflection: GlassReflection;

  private leftWallChunkIndex = 0;
  private readonly LEFT_WALL_CHUNK_LEN = 9; // createWindowWallTexture / createPlainWallTexture 1枚ぶんの幅（m）
  private readonly LEFT_WALL_PLAIN_INTERVAL = 4; // 4チャンク（36m）ごとに1回、窓なし壁を挟む

  // 空の円筒はプレイヤー追従、校庭の地形・建物は区画ごとに生成する
  private sky: THREE.Mesh;
  private outsideMaterials: Record<'ground' | 'track' | 'line' | 'fence' | 'trunk' | 'leaf' | 'leaf2' | 'pole' | 'goal', THREE.MeshLambertMaterial>;
  private buildingMaterial: THREE.MeshBasicMaterial;
  private segmentCounter = 0;

  private classroomMaterials: Record<'wall' | 'deskTop' | 'deskLeg' | 'chair' | 'blackboard' | 'blackboardFrame', THREE.MeshBasicMaterial>;
  private classroomCounter = 0;

  /**
   * クリア演出で廊下を出口で切り落とすクリップ面(z < exitZ を描かない)。ふだんは何も切らない位置に置いておく。
   * 演出の始まりで面を付けると、廊下の全素材のシェーダが作り直しになり、画面が 50〜80ms 止まるため、最初から付けておいて位置だけ動かす。
   */
  private readonly exitPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), NO_CLIP);

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    this.fog = new THREE.FogExp2(this.DEFAULT_FOG_COLOR, this.DEFAULT_FOG_DENSITY);
    this.scene.fog = this.fog;

    const floorTex = createFloorTexture();
    const rightWallTex = createWallTexture();
    // 左壁は 9m 幅のチャンク単位で窓あり/窓なしを切り替えるため repeat 1,1 のまま使う
    const windowTex = createWindowWallTexture();
    const plainTex = createPlainWallTexture();

    this.floorMaterial = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.35,
      metalness: 0.15,
    });

    const additive = (map: THREE.Texture, opacity: number) =>
      new THREE.MeshBasicMaterial({
        map,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
    this.sunPatchMaterial = additive(createSunPatchTexture(), 0.3);
    this.glassReflection = new GlassReflection(this.CORRIDOR_WIDTH / 2);

    this.rightWallMaterial = new THREE.MeshStandardMaterial({
      map: rightWallTex,
      roughness: 0.8,
      alphaTest: 0.5, // ドアの窓ガラス部分を透過して奥の教室（addClassroomInterior）を見せる
      side: THREE.DoubleSide,
    });

    this.leftWallMaterial = new THREE.MeshStandardMaterial({
      map: windowTex,
      roughness: 0.7,
      emissive: 0xff7043,
      emissiveIntensity: 0.15,
      alphaTest: 0.5, // ガラス部分を透過して外の景色を見せる
      side: THREE.DoubleSide,
    });

    // 窓側と同じ色味・発光に揃えた窓なし左壁
    this.leftWallMaterialPlain = new THREE.MeshStandardMaterial({
      map: plainTex,
      roughness: 0.7,
      emissive: 0xff7043,
      emissiveIntensity: 0.15,
    });

    // 斜め前方の窓から見ても空が途切れないよう全周円筒にする（継ぎ目は背後）
    this.sky = new THREE.Mesh(
      new THREE.CylinderGeometry(250, 250, 160, 48, 1, true),
      new THREE.MeshBasicMaterial({
        map: createOutsideSkyTexture(),
        side: THREE.BackSide,
        fog: false,
        toneMapped: false,
        depthWrite: false,
      }),
    );
    this.sky.renderOrder = -1;
    this.sky.position.set(0, 48, -20);                          // 地平線(テクスチャの下から20%)が目の高さ付近に来る
    this.scene.add(this.sky);
    this.scene.background = new THREE.Color(0x1d1048);        // 円筒の上端より上は、空のいちばん上の色で埋める
    const lambert = (color: number) => new THREE.MeshLambertMaterial({ color });
    this.outsideMaterials = {
      ground: lambert(0x7a5a45),
      track: lambert(0xa24a32),
      line: lambert(0xe8dccb),
      fence: lambert(0x2f2638),
      trunk: lambert(0x3a2a2a),
      leaf: lambert(0x33452f),
      leaf2: lambert(0x4a3a4a),
      pole: lambert(0x3a3340),
      goal: lambert(0xf2eee6),
    };
    const buildingTex = createBuildingWindowsTexture();
    buildingTex.repeat.set(10, 3);
    this.buildingMaterial = new THREE.MeshBasicMaterial({ map: buildingTex });

    // 廊下の光がほぼ届かずランバートだと真っ黒になるため、照明非依存の MeshBasicMaterial を使う
    this.classroomMaterials = {
      wall: new THREE.MeshBasicMaterial({ color: 0x3d3348 }),
      deskTop: new THREE.MeshBasicMaterial({ color: 0x9a7848 }),
      deskLeg: new THREE.MeshBasicMaterial({ color: 0x5a4530 }),
      chair: new THREE.MeshBasicMaterial({ color: 0x6a6a7a }),
      blackboard: new THREE.MeshBasicMaterial({ color: 0x1f6b48 }),
      blackboardFrame: new THREE.MeshBasicMaterial({ color: 0x7a5530 }),
    };

    this.ceilingMaterial = new THREE.MeshStandardMaterial({
      color: 0xd7ccc8,
      roughness: 0.9,
    });

    this.lightMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
    });

    this.setupLighting();

    for (let i = 0; i < this.NUM_SEGMENTS; i++) {
      const baseZ = -i * this.SEGMENT_LENGTH;
      const group = this.createSegmentGroup(baseZ);
      this.scene.add(group);
      this.segments.push({ group, baseZ });
    }
    const touched = new Set<THREE.Material>();
    for (const seg of this.segments) {
      seg.group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          if (touched.has(m)) continue;
          touched.add(m);
          m.clippingPlanes = [this.exitPlane];
        }
      });
    }
  }

  private setupLighting(): void {
    const ambientLight = new THREE.AmbientLight(0xff9e80, 0.75);
    this.scene.add(ambientLight);

    const sunLight = new THREE.DirectionalLight(0xffa726, 1.8);
    sunLight.position.set(-15, 8, -20);
    this.scene.add(sunLight);

    const floorLight = new THREE.DirectionalLight(0xffd54f, 0.6);
    floorLight.position.set(0, 10, 10);
    this.scene.add(floorLight);
  }

  /** 左窓から奥（-Z）へ斜めに差し込む夕日の光だまり形状を生成する。 */
  private createSunPatchGeometry(hw: number, z0: number, z1: number): THREE.BufferGeometry {
    const reach = 7;
    const shift = -3;
    const y = 0.03;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([
      -hw, y, z0,
      -hw, y, z1,
      -hw + reach, y, z1 + shift,
      -hw + reach, y, z0 + shift,
    ], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geo.setIndex([0, 2, 1, 0, 3, 2]);
    return geo;
  }

  private createSegmentGroup(baseZ: number): THREE.Group {
    const group = new THREE.Group();
    group.position.z = baseZ;

    const hw = this.CORRIDOR_WIDTH / 2;
    const len = this.SEGMENT_LENGTH;

    const floorGeo = new THREE.PlaneGeometry(this.CORRIDOR_WIDTH, len);
    const floor = new THREE.Mesh(floorGeo, this.floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -len / 2);
    floor.receiveShadow = true;
    group.add(floor);

    const ceilingGeo = new THREE.PlaneGeometry(this.CORRIDOR_WIDTH, len);
    const ceiling = new THREE.Mesh(ceilingGeo, this.ceilingMaterial);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, this.CORRIDOR_HEIGHT, -len / 2);
    group.add(ceiling);

    const chunkLen = this.LEFT_WALL_CHUNK_LEN;
    const sunPatches: THREE.BufferGeometry[] = [];
    const chunksPerSegment = len / chunkLen;
    for (let i = 0; i < chunksPerSegment; i++) {
      const isPlain = this.leftWallChunkIndex % this.LEFT_WALL_PLAIN_INTERVAL === 0;
      this.leftWallChunkIndex++;

      const chunkGeo = new THREE.PlaneGeometry(chunkLen, this.CORRIDOR_HEIGHT);
      const chunk = new THREE.Mesh(chunkGeo, isPlain ? this.leftWallMaterialPlain : this.leftWallMaterial);
      chunk.rotation.y = Math.PI / 2;
      chunk.position.set(-hw, this.CORRIDOR_HEIGHT / 2, -(i * chunkLen) - chunkLen / 2);
      group.add(chunk);

      if (!isPlain) {
        // 1 チャンク 3 枚の窓（各幅 3m）に合わせて光だまりを配置する
        const zNear = -(i * chunkLen);
        for (let j = 0; j < 3; j++) {
          const z1 = zNear - j * 3;
          sunPatches.push(this.createSunPatchGeometry(hw, z1, z1 - 3));
        }
      }
    }
    if (sunPatches.length) {
      const merged = mergeGeometries(sunPatches, false);
      sunPatches.forEach((g) => g.dispose());
      if (merged) {
        const patchMesh = new THREE.Mesh(merged, this.sunPatchMaterial);
        patchMesh.renderOrder = 1;
        group.add(patchMesh);
      }
    }

    // 右壁のドアガラス（2枚）の位置は createWallTexture の窓位置に合わせてある
    const glassPanes: Array<[number, number]> = [[-14.9, -10.0], [-8.6, -3.7]];
    const reflections = glassPanes.map(([za, zb]) => {
      const g = new THREE.PlaneGeometry(zb - za, 3.5);
      g.rotateY(-Math.PI / 2);
      g.translate(hw - 0.04, 4.85, (za + zb) / 2);
      return g;
    });
    const reflectionGeo = mergeGeometries(reflections, false);
    reflections.forEach((g) => g.dispose());
    if (reflectionGeo) {
      const reflectionMesh = new THREE.Mesh(reflectionGeo, this.glassReflection.material);
      reflectionMesh.renderOrder = 1;
      this.glassReflection.addGlass(reflectionMesh);
      group.add(reflectionMesh);
    }

    const rightWallGeo = new THREE.PlaneGeometry(len, this.CORRIDOR_HEIGHT);
    const rightWall = new THREE.Mesh(rightWallGeo, this.rightWallMaterial);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(hw, this.CORRIDOR_HEIGHT / 2, -len / 2);
    group.add(rightWall);

    const lightSpacing = 9;
    for (let z = 0; z > -len; z -= lightSpacing) {
      const fixtureGroup = new THREE.Group();
      fixtureGroup.position.set(0, 6.2, z - lightSpacing / 2);

      const rodGeo = new THREE.CylinderGeometry(0.02, 0.02, 1.3, 6);
      const rodMat = new THREE.MeshLambertMaterial({ color: 0x888888 });
      const rod1 = new THREE.Mesh(rodGeo, rodMat);
      rod1.position.set(0, 0.65, -1.0);
      fixtureGroup.add(rod1);

      const rod2 = new THREE.Mesh(rodGeo, rodMat);
      rod2.position.set(0, 0.65, 1.0);
      fixtureGroup.add(rod2);

      const baseGeo = new THREE.BoxGeometry(0.5, 0.1, 3.2);
      const baseMat = new THREE.MeshLambertMaterial({ color: 0x555555 });
      const base = new THREE.Mesh(baseGeo, baseMat);
      fixtureGroup.add(base);

      const tubeGeo = new THREE.CylinderGeometry(0.04, 0.04, 3.0, 8);
      tubeGeo.rotateX(Math.PI / 2);

      const tube1 = new THREE.Mesh(tubeGeo, this.lightMaterial);
      tube1.position.set(-0.12, -0.06, 0);
      fixtureGroup.add(tube1);

      const tube2 = new THREE.Mesh(tubeGeo, this.lightMaterial);
      tube2.position.set(0.12, -0.06, 0);
      fixtureGroup.add(tube2);

      if (!this.flickeringLightMesh && Math.random() < 0.2) {
        this.flickeringLightMesh = tube1;
        this.flickeringLightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
        tube1.material = this.flickeringLightMat;
      }

      group.add(fixtureGroup);
    }

    this.mergeStaticFixtures(group);
    this.addOutsideScenery(group, len, hw);
    this.addClassroomInterior(group, len, hw);
    return group;
  }

  /**
   * 視差を付けるため屋外の校庭・建物も 3D で区画ごとに決定的配置し、
   * ドローコールを抑えるためマテリアルごとに 1 メッシュへ結合する。
   */
  private addOutsideScenery(group: THREE.Group, len: number, hw: number): void {
    const seed = ++this.segmentCounter;
    let state = seed * 7919 + 13;
    const rand = () => ((state = (state * 16807) % 2147483647) / 2147483647);
    const geos = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const add = (mat: THREE.Material, geo: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0) => {
      const g = geo.clone();
      g.rotateY(ry);
      g.translate(x, y, z);
      const list = geos.get(mat) ?? [];
      list.push(g);
      geos.set(mat, list);
    };
    const m = this.outsideMaterials;
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    const zMid = -len / 2;

    const ground = new THREE.PlaneGeometry(90, len).rotateX(-Math.PI / 2);
    add(m.ground, ground, -hw - 45, -0.25, zMid);
    const track = new THREE.PlaneGeometry(9, len).rotateX(-Math.PI / 2);
    add(m.track, track, -hw - 16, -0.15, zMid);
    for (let k = 0; k < 4; k++) add(m.line, new THREE.PlaneGeometry(0.12, len).rotateX(-Math.PI / 2), -hw - 12.5 - k * 2.2, -0.08, zMid);

    add(m.fence, box(0.06, 0.06, len), -hw - 7, 2.2, zMid);
    add(m.fence, box(0.06, 0.06, len), -hw - 7, 0.5, zMid);
    for (let z = -1.5; z > -len; z -= 3) add(m.fence, box(0.12, 2.5, 0.12), -hw - 7, 1.2, z);

    for (let z = -4 - rand() * 4; z > -len; z -= 18) {
      add(m.pole, new THREE.CylinderGeometry(0.14, 0.18, 10, 6), -hw - 9.5, 5, z);
      add(m.pole, box(0.12, 0.12, 2.6), -hw - 9.5, 9.4, z);
      add(m.pole, box(0.12, 0.12, 2.0), -hw - 9.5, 8.4, z);
    }

    const trees = 5 + Math.floor(rand() * 4);
    for (let i = 0; i < trees; i++) {
      const x = -hw - 20 - rand() * 18;
      const z = -rand() * len;
      const h = 3 + rand() * 3;
      const r = 1.6 + rand() * 1.4;
      add(m.trunk, new THREE.CylinderGeometry(0.2, 0.3, h, 6), x, h / 2, z);
      const leaf = rand() < 0.5 ? m.leaf : m.leaf2;
      add(leaf, new THREE.IcosahedronGeometry(r, 0), x, h + r * 0.6, z);
      add(leaf, new THREE.IcosahedronGeometry(r * 0.75, 0), x + r * 0.5, h + r * 1.3, z - r * 0.3);
    }
    for (let z = -2; z > -len; z -= 4 + rand() * 3) {
      add(m.leaf, new THREE.IcosahedronGeometry(0.7 + rand() * 0.5, 0), -hw - 5.2, 0.5, z);
    }

    if (rand() < 0.5) {
      const gx = -hw - 28, gz = -6 - rand() * (len - 12);
      add(m.goal, box(0.12, 2.4, 0.12), gx, 1.2, gz - 3.5);
      add(m.goal, box(0.12, 2.4, 0.12), gx, 1.2, gz + 3.5);
      add(m.goal, box(0.12, 0.12, 7.1), gx, 2.4, gz);
    }

    const bld = new THREE.Group();
    let z = 0;
    while (z > -len) {
      const w = 12 + rand() * 16;
      const h = 9 + rand() * 12;
      const mesh = new THREE.Mesh(box(w, h, 10), this.buildingMaterial);
      mesh.rotation.y = Math.PI / 2;
      mesh.position.set(-hw - 52 - rand() * 8, h / 2, z - w / 2);
      bld.add(mesh);
      z -= w + rand() * 8;
    }
    group.add(bld);

    for (const [mat, list] of geos) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (merged) group.add(new THREE.Mesh(merged, mat));
    }
  }

  /** 右壁の透過ドア越しに見せる教室内を x > hw に生成し、マテリアルごとに 1 メッシュへ結合する。 */
  private addClassroomInterior(group: THREE.Group, len: number, hw: number): void {
    const seed = ++this.classroomCounter;
    let state = seed * 104729 + 31; // 屋外の景色とは別の乗数で独立した乱数列にする
    const rand = () => ((state = (state * 16807) % 2147483647) / 2147483647);
    const geos = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const add = (mat: THREE.Material, geo: THREE.BufferGeometry, x: number, y: number, z: number) => {
      const g = geo.clone();
      g.translate(x, y, z);
      const list = geos.get(mat) ?? [];
      list.push(g);
      geos.set(mat, list);
    };
    const m = this.classroomMaterials;
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    const zMid = -len / 2;

    // どの角度からドアガラスを覗いても外の空が突き抜けないよう上下左右に余裕を持たせて覆う
    add(m.wall, box(0.3, 40, len + 10), hw + 5.0, this.CORRIDOR_HEIGHT / 2, zMid);

    add(m.blackboardFrame, box(0.15, 1.6, len - 1), hw + 4.6, 2.3, zMid);
    add(m.blackboard, box(0.1, 1.4, len - 1.6), hw + 4.55, 2.3, zMid);

    const rowXs = [hw + 2.0, hw + 3.1];
    for (const x of rowXs) {
      for (let z = -1.5 - rand() * 1.5; z > -len; z -= 2.0 + rand() * 0.6) {
        if (rand() < 0.15) continue;
        add(m.deskTop, box(0.7, 0.08, 0.5), x, 1.1, z);
        add(m.deskLeg, box(0.06, 1.05, 0.06), x - 0.28, 0.53, z - 0.18);
        add(m.deskLeg, box(0.06, 1.05, 0.06), x + 0.28, 0.53, z - 0.18);
        add(m.chair, box(0.4, 0.06, 0.4), x, 0.55, z + 0.35);
        add(m.chair, box(0.4, 0.5, 0.06), x, 0.8, z + 0.52);
      }
    }

    for (const [mat, list] of geos) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (merged) group.add(new THREE.Mesh(merged, mat));
    }
  }

  /**
   * 蛍光灯器具の静止部品を区画ごとに同マテリアルで結合してドローコールを削減する。
   * 点滅させる蛍光管（flickeringLightMesh）は色を個別更新するため結合から除外する。
   */
  private mergeStaticFixtures(group: THREE.Group): void {
    group.updateMatrixWorld(true);
    const toGroupSpace = new THREE.Matrix4().copy(group.matrixWorld).invert();
    const buckets = new Map<string, { material: THREE.Material; geometries: THREE.BufferGeometry[] }>();
    const merged: THREE.Mesh[] = [];

    for (const fixture of group.children) {
      if (!(fixture instanceof THREE.Group)) continue;
      fixture.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh || mesh === this.flickeringLightMesh) return;
        const material = mesh.material as THREE.MeshBasicMaterial | THREE.MeshLambertMaterial;
        const key = `${material.type}:${material.color.getHexString()}`;
        const geometry = mesh.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(toGroupSpace, mesh.matrixWorld));
        const bucket = buckets.get(key) ?? { material, geometries: [] };
        bucket.geometries.push(geometry);
        buckets.set(key, bucket);
        merged.push(mesh);
      });
    }

    for (const mesh of merged) {
      mesh.removeFromParent();
    }
    for (const { material, geometries } of buckets.values()) {
      const geometry = mergeGeometries(geometries, false);
      geometries.forEach((g) => g.dispose());
      if (geometry) group.add(new THREE.Mesh(geometry, material));
    }
  }

  public update(playerZ: number, dt: number): void {
    // 遠景の夕日・山並みを保つため空の円筒をプレイヤーに追従させる
    this.sky.position.z = playerZ;
    this.flickerTimer += dt;
    if (this.flickeringLightMat) {
      if (Math.sin(this.flickerTimer * 40) > 0.6 && Math.random() > 0.4) {
        this.flickeringLightMat.color.setHex(0x444444);
      } else {
        this.flickeringLightMat.color.setHex(0xffffff);
      }
    }

    // 区画は [z-長さ, z] を覆うため、後方カメラの足元が切れないよう +12m の余裕を持って前方へ再利用する
    const cutoffDistance = this.SEGMENT_LENGTH + 12;

    for (const seg of this.segments) {
      if (seg.group.position.z > playerZ + cutoffDistance) {
        let minZ = 0;
        for (const s of this.segments) {
          if (s.group.position.z < minZ) {
            minZ = s.group.position.z;
          }
        }
        seg.group.position.z = minZ - this.SEGMENT_LENGTH;
      }
    }
  }

  /**
   * クリア演出用: 廊下をz=exitZで切り落とし、その先(z<exitZ)を描画しない。
   * nullで解除。廊下の区画は使い回されるので、位置ではなくワールド空間のクリップ面で切る。
   */
  public setExitClip(exitZ: number | null): void {
    this.exitPlane.constant = exitZ === null ? NO_CLIP : -exitZ;
  }

  /** 右のドアガラスの反射を描く。本番の描画の直前に毎フレーム呼ぶ */
  public renderGlassReflection(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    this.glassReflection.render(renderer, scene, camera);
  }

  /** 右のドアガラスの反射に映る物のシェーダを先に作っておく(起動時の warmupShaders から) */
  public compileGlassReflection(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    this.glassReflection.compile(renderer, scene, camera);
  }

  public reset(): void {
    this.setExitClip(null);
    for (let i = 0; i < this.segments.length; i++) {
      this.segments[i].group.position.z = -i * this.SEGMENT_LENGTH;
    }
    this.resetFog();
  }

  public resetFog(): void {
    this.fog.color.setHex(this.DEFAULT_FOG_COLOR);
    this.fog.density = this.DEFAULT_FOG_DENSITY;
  }
}
