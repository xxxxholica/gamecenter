import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface AudienceConfig {
  dohyoRadius: number;
  innerRadius: number;
  outerRadius: number;
  numRows: number;
}

export class Audience {
  public mesh: THREE.Group;

  private zabutonInstanced!: THREE.InstancedMesh;
  private legsInstanced!: THREE.InstancedMesh;
  private torsoInstanced!: THREE.InstancedMesh;
  private headInstanced!: THREE.InstancedMesh;
  private hairInstanced!: THREE.InstancedMesh;

  private totalCount: number = 0;

  private spectatorData: Array<{
    basePosition: THREE.Vector3;
    baseRotation: THREE.Euler;
    baseScale: THREE.Vector3;
    phase: number;
    speed: number;
    role: 'spectator' | 'judge' | 'rikishi';
    row: number;
    angle: number;
    /** 1列後ろの最も近い席のインデックス（後ろから前へ詰める補充用。最奥列や通路前は -1） */
    behindIndex: number;
  }> = [];

  private animTimer: number = 0;
  private tempObject: THREE.Object3D = new THREE.Object3D();

  private flyers: Array<{
    index: number;
    part: 'person' | 'cushion' | 'tile';
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    quat: THREE.Quaternion;
    angVel: THREE.Vector3;
    scale: THREE.Vector3;
    t: number;
    maxT: number;
  }> = [];
  private blown: boolean[] = [];
  // 空席経過秒数（一定時間後に後列から前へ詰めて補充する）
  private blowTimer!: Float32Array;
  private refillWaveTimer = 0;
  private scooting = new Map<number, { fromPos: THREE.Vector3; t: number; duration: number }>();

  // 客席の床(マス席)。1マスずつ吹き飛ばせるよう、インスタンスのタイルで組む
  private floorTiles!: THREE.InstancedMesh;
  private tileBase: Array<{ pos: THREE.Vector3; quat: THREE.Quaternion; scale: THREE.Vector3 }> = [];
  private tileBlown: boolean[] = [];
  private tileBlowTimer!: Float32Array;
  private innerRadius: number;
  private outerRadius: number;
  private numRows: number;
  private flyDummy = new THREE.Object3D();
  private flyMatrix = new THREE.Matrix4();
  private zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(config: Partial<AudienceConfig> = {}) {
    this.mesh = new THREE.Group();

    const innerRadius = config.innerRadius ?? 10.6;
    const outerRadius = config.outerRadius ?? 29.5;
    const numRows = config.numRows ?? 13;
    this.innerRadius = innerRadius;
    this.outerRadius = outerRadius;
    this.numRows = numRows;

    this.createStandFloors(innerRadius, outerRadius, numRows);
    this.createTsuriyane();
    this.createSpectators(innerRadius, outerRadius, numRows);
  }

  private createStandFloors(innerR: number, outerR: number, numRows: number) {
    const floorGroup = new THREE.Group();

    const ringMatTatami = new THREE.MeshStandardMaterial({
      color: 0x1f3024,
      roughness: 0.9,
      side: THREE.DoubleSide,
    });
    const riserMatWood = new THREE.MeshStandardMaterial({
      color: 0x191410,
      roughness: 0.85,
      side: THREE.DoubleSide,
    });
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x6e5332,
      roughness: 0.7,
      side: THREE.DoubleSide,
    });

    const stepWidth = (outerR - innerR) / numRows;
    const riserGeos: THREE.BufferGeometry[] = [];
    const railGeos: THREE.BufferGeometry[] = [];

    for (let r = 0; r < numRows; r++) {
      const rInner = innerR + r * stepWidth;
      const rOuter = rInner + stepWidth;
      const progress = r / (numRows - 1);
      // 外側に向かって緩やかに高くなる（最前列 -1.18m 〜 最奥 +0.82m）
      const heightY = -1.18 + Math.pow(progress, 1.2) * 2.0;
      const prevHeightY = r === 0 ? -1.25 : -1.18 + Math.pow((r - 1) / (numRows - 1), 1.2) * 2.0;
      const riserHeight = Math.max(0.06, heightY - prevHeightY);

      // 爆破時に 1 席ずつ飛ばせるよう観客席と同じ数・角度でタイルを分割する
      const midR = (rInner + rOuter) / 2;
      const nTiles = Math.floor((2 * Math.PI * midR) / 0.88);
      const tileThickness = 0.14;
      const arcOuter = (2 * Math.PI * rOuter) / nTiles; // 外側の弧に合わせて、すき間を作らない
      for (let t = 0; t < nTiles; t++) {
        const a = (t / nTiles) * Math.PI * 2;
        this.tileBase.push({
          pos: new THREE.Vector3(Math.cos(a) * midR, heightY - tileThickness / 2, Math.sin(a) * midR),
          quat: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a),
          scale: new THREE.Vector3(stepWidth + 0.01, tileThickness, arcOuter * 1.003),
        });
      }

      // 中心を空洞に保つため上下フタなしの円筒壁のみ生成する
      if (r > 0) {
        const riserGeo = new THREE.CylinderGeometry(
          rInner,
          rInner,
          riserHeight,
          64,
          1,
          true
        );
        riserGeo.translate(0, heightY - riserHeight * 0.5, 0);
        riserGeos.push(riserGeo);
      }

      if (r > 0 && r % 2 === 0) {
        const railGeo = new THREE.RingGeometry(rInner + stepWidth * 0.48, rInner + stepWidth * 0.52, 64);
        railGeo.rotateX(-Math.PI / 2);
        railGeo.translate(0, heightY + 0.005, 0);
        railGeos.push(railGeo);
      }
    }

    if (riserGeos.length > 0) {
      const mergedRiser = new THREE.Mesh(mergeGeometries(riserGeos), riserMatWood);
      mergedRiser.receiveShadow = true;
      floorGroup.add(mergedRiser);
      riserGeos.forEach((g) => g.dispose());
    }
    if (railGeos.length > 0) {
      const mergedRail = new THREE.Mesh(mergeGeometries(railGeos), railMat);
      floorGroup.add(mergedRail);
      railGeos.forEach((g) => g.dispose());
    }

    this.floorTiles = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), ringMatTatami, this.tileBase.length);
    this.floorTiles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.floorTiles.receiveShadow = true;
    const m = new THREE.Matrix4();
    this.tileBase.forEach((tb, i) => {
      m.compose(tb.pos, tb.quat, tb.scale);
      this.floorTiles.setMatrixAt(i, m);
    });
    this.floorTiles.instanceMatrix.needsUpdate = true;
    this.tileBlown = new Array(this.tileBase.length).fill(false);
    this.tileBlowTimer = new Float32Array(this.tileBase.length);
    floorGroup.add(this.floorTiles);

    this.mesh.add(floorGroup);
  }

  // カメラのプレイ視界を遮らない高さ（Y = 28m）に吊り屋根を配置する
  private createTsuriyane() {
    const yaneGroup = new THREE.Group();
    yaneGroup.position.set(0, 28.0, 0);

    const roofWidth = 14.5;
    const roofLength = 17.5;
    const roofHeight = 4.2;

    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x3d3022,
      roughness: 0.85,
    });
    const woodMat = new THREE.MeshStandardMaterial({
      color: 0x9b6b3e,
      roughness: 0.7,
    });

    const roofGeo = new THREE.ConeGeometry(roofWidth * 0.75, roofHeight, 4);
    roofGeo.rotateY(Math.PI / 4);
    roofGeo.scale(1.0, 1.0, 1.25);
    const roofMesh = new THREE.Mesh(roofGeo, roofMat);
    roofMesh.position.y = roofHeight * 0.5;
    yaneGroup.add(roofMesh);

    const woodGeos: THREE.BufferGeometry[] = [];
    for (const zSide of [-roofLength * 0.46, roofLength * 0.46]) {
      const chigi1 = new THREE.BoxGeometry(0.35, 3.2, 0.35);
      chigi1.rotateZ(0.55);
      chigi1.translate(-0.6, roofHeight + 0.6, zSide);
      woodGeos.push(chigi1);

      const chigi2 = new THREE.BoxGeometry(0.35, 3.2, 0.35);
      chigi2.rotateZ(-0.55);
      chigi2.translate(0.6, roofHeight + 0.6, zSide);
      woodGeos.push(chigi2);
    }

    for (let k = -2; k <= 2; k++) {
      const katsuogi = new THREE.CylinderGeometry(0.38, 0.38, 3.2, 12);
      katsuogi.rotateZ(Math.PI / 2);
      katsuogi.translate(0, roofHeight + 0.8, k * 2.8);
      woodGeos.push(katsuogi);
    }
    yaneGroup.add(new THREE.Mesh(mergeGeometries(woodGeos), woodMat));
    woodGeos.forEach((g) => g.dispose());

    const makuTexture = this.createMakuTexture();
    const makuMat = new THREE.MeshStandardMaterial({
      map: makuTexture,
      roughness: 0.85,
    });
    const makuHeight = 1.8;
    const makuGeo = new THREE.BoxGeometry(roofWidth * 0.92, makuHeight, roofLength * 0.92);
    const makuMesh = new THREE.Mesh(makuGeo, makuMat);
    makuMesh.position.y = -makuHeight * 0.45;
    yaneGroup.add(makuMesh);

    const borderMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    const borderGeo = new THREE.BoxGeometry(roofWidth * 0.93, 0.1, roofLength * 0.93);
    const borderMesh = new THREE.Mesh(borderGeo, borderMat);
    borderMesh.position.y = -makuHeight * 0.95;
    yaneGroup.add(borderMesh);

    const fusaRadius = 0.45;
    const fusaHeight = 3.6;
    const fusaGeo = new THREE.CylinderGeometry(0.12, fusaRadius, fusaHeight, 8);

    const fusaConfigs = [
      { x: roofWidth * 0.44, z: roofLength * 0.44, color: 0x2266aa },
      { x: -roofWidth * 0.44, z: -roofLength * 0.44, color: 0xffffff },
      { x: roofWidth * 0.44, z: -roofLength * 0.44, color: 0xcc2222 },
      { x: -roofWidth * 0.44, z: roofLength * 0.44, color: 0x222222 },
    ];

    fusaConfigs.forEach((fusa) => {
      const fusaMat = new THREE.MeshStandardMaterial({ color: fusa.color, roughness: 0.7 });
      const fMesh = new THREE.Mesh(fusaGeo, fusaMat);
      fMesh.position.set(fusa.x, -makuHeight - fusaHeight * 0.45, fusa.z);
      yaneGroup.add(fMesh);
    });

    this.mesh.add(yaneGroup);
  }

  private createMakuTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#180f24';
    ctx.fillRect(0, 0, 1024, 256);

    for (let i = 0; i < 4; i++) {
      const cx = 128 + i * 256;
      const cy = 110;

      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#e6b800';
      ctx.lineWidth = 3;
      for (let p = 0; p < 5; p++) {
        const ang = (p / 5) * Math.PI * 2 - Math.PI / 2;
        const px = cx + Math.cos(ang) * 28;
        const py = cy + Math.sin(ang) * 28;
        ctx.beginPath();
        ctx.arc(px, py, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(cx, cy, 15, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd700';
      ctx.fill();
      ctx.stroke();
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 222, 1024, 20);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  private createSpectators(
    innerR: number,
    outerR: number,
    numRows: number
  ) {
    const seatList: Array<{
      pos: THREE.Vector3;
      facingAngle: number;
      role: 'spectator' | 'judge' | 'rikishi';
      row: number;
      angle: number;
    }> = [];

    const stepWidth = (outerR - innerR) / numRows;

    for (let r = 0; r < numRows; r++) {
      const radius = innerR + r * stepWidth + stepWidth * 0.5;
      const progress = r / (numRows - 1);
      // 各段差の高さ（踏み面高さ + 座布団の半厚 0.04m）
      const heightY = -1.18 + Math.pow(progress, 1.2) * 2.0 + 0.04;

      const circum = 2 * Math.PI * radius;
      const numSeats = Math.floor(circum / 0.88);

      for (let s = 0; s < numSeats; s++) {
        const angle = (s / numSeats) * Math.PI * 2;

        // 東西の花道（力士入場通路）の領域には席を置かない
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);

        if (Math.abs(sinA * radius) < 1.4 && radius > innerR + 2.0 && Math.abs(cosA) > 0.8) {
          continue;
        }

        const px = cosA * radius;
        const pz = sinA * radius;

        const facingAngle = Math.atan2(-px, -pz);

        let role: 'spectator' | 'judge' | 'rikishi' = 'spectator';

        // 最前列の四方中央に勝負審判、東西に控え力士を配置する
        if (r === 0) {
          const modAngle = Math.abs(Math.sin(angle * 2));
          if (modAngle < 0.09) {
            role = 'judge';
          } else if (Math.abs(cosA) > 0.92 && Math.abs(sinA) < 0.15) {
            role = 'rikishi';
          }
        }

        seatList.push({
          pos: new THREE.Vector3(px, heightY, pz),
          facingAngle,
          role,
          row: r,
          angle,
        });
      }
    }

    this.totalCount = seatList.length;
    this.blown = new Array(this.totalCount).fill(false);
    this.blowTimer = new Float32Array(this.totalCount);

    const zabutonGeo = new THREE.BoxGeometry(0.55, 0.08, 0.55);
    const legsGeo = new THREE.BoxGeometry(0.46, 0.22, 0.42);
    legsGeo.translate(0, 0.11, 0.08);
    const torsoGeo = new THREE.BoxGeometry(0.44, 0.52, 0.32);
    torsoGeo.translate(0, 0.42, -0.02);
    const headGeo = new THREE.SphereGeometry(0.16, 8, 6);
    headGeo.translate(0, 0.78, 0.02);
    const hairGeo = new THREE.SphereGeometry(0.165, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55);
    hairGeo.translate(0, 0.79, 0.02);

    const zabutonMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.05 });
    const legsMat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.05 });
    const torsoMat = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.05 });
    const headMat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.02 });
    const hairMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.1 });

    this.zabutonInstanced = new THREE.InstancedMesh(zabutonGeo, zabutonMat, this.totalCount);
    this.legsInstanced = new THREE.InstancedMesh(legsGeo, legsMat, this.totalCount);
    this.torsoInstanced = new THREE.InstancedMesh(torsoGeo, torsoMat, this.totalCount);
    this.headInstanced = new THREE.InstancedMesh(headGeo, headMat, this.totalCount);
    this.hairInstanced = new THREE.InstancedMesh(hairGeo, hairMat, this.totalCount);
    for (const im of [this.zabutonInstanced, this.legsInstanced, this.torsoInstanced, this.headInstanced, this.hairInstanced]) {
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }

    const shirtColors = [
      new THREE.Color(0xfcfcfc),
      new THREE.Color(0xf0ede5),
      new THREE.Color(0x222226),
      new THREE.Color(0x353740),
      new THREE.Color(0x1a365d),
      new THREE.Color(0x2b6cb0),
      new THREE.Color(0x63b3ed),
      new THREE.Color(0x9b2c2c),
      new THREE.Color(0xc53030),
      new THREE.Color(0xdd6b20),
      new THREE.Color(0xd69e2e),
      new THREE.Color(0x2f855a),
      new THREE.Color(0x38a169),
      new THREE.Color(0x553c9a),
      new THREE.Color(0x805ad5),
      new THREE.Color(0xb7791f),
      new THREE.Color(0x744210),
      new THREE.Color(0xd53f8c),
    ];

    const pantsColors = [
      new THREE.Color(0x1a202c),
      new THREE.Color(0x2d3748),
      new THREE.Color(0x2b4365),
      new THREE.Color(0x4a5568),
      new THREE.Color(0xa0aec0),
      new THREE.Color(0x744210),
    ];

    const skinColors = [
      new THREE.Color(0xf6d5b8),
      new THREE.Color(0xefc49b),
      new THREE.Color(0xebb485),
      new THREE.Color(0xf1caa0),
    ];

    const hairColors = [
      new THREE.Color(0x111111),
      new THREE.Color(0x241c18),
      new THREE.Color(0x3d2b1f),
      new THREE.Color(0xcccccc),
      new THREE.Color(0x777777),
    ];

    const zabutonColors = [
      new THREE.Color(0x1e4620),
      new THREE.Color(0x1a365d),
      new THREE.Color(0x7b1113),
      new THREE.Color(0x4a2c5a),
    ];

    const dummy = new THREE.Object3D();

    for (let i = 0; i < this.totalCount; i++) {
      const seat = seatList[i];

      const jitterRotY = (Math.random() - 0.5) * 0.25;
      const jitterLeanX = (Math.random() - 0.5) * 0.12;
      const jitterLeanZ = (Math.random() - 0.5) * 0.08;

      dummy.position.copy(seat.pos);
      dummy.rotation.set(jitterLeanX, seat.facingAngle + jitterRotY, jitterLeanZ);

      let scale = 1.0;
      if (seat.role === 'rikishi') {
        scale = 1.35;
      } else if (seat.role === 'judge') {
        scale = 1.1;
      } else {
        scale = 0.92 + Math.random() * 0.16;
      }
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();

      this.zabutonInstanced.setMatrixAt(i, dummy.matrix);
      this.legsInstanced.setMatrixAt(i, dummy.matrix);
      this.torsoInstanced.setMatrixAt(i, dummy.matrix);
      this.headInstanced.setMatrixAt(i, dummy.matrix);
      this.hairInstanced.setMatrixAt(i, dummy.matrix);

      if (seat.role === 'judge') {
        this.zabutonInstanced.setColorAt(i, new THREE.Color(0x1b4d3e));
        this.legsInstanced.setColorAt(i, new THREE.Color(0x111113));
        this.torsoInstanced.setColorAt(i, new THREE.Color(0x0e0e10));
        this.headInstanced.setColorAt(i, skinColors[Math.floor(Math.random() * skinColors.length)]);
        this.hairInstanced.setColorAt(i, new THREE.Color(0x151515));
      } else if (seat.role === 'rikishi') {
        const isEast = seat.pos.x < 0;
        const mawashiCol = isEast ? new THREE.Color(0x1b4965) : new THREE.Color(0x8b1e0f);
        const rikishiSkin = new THREE.Color(0xefc49b);

        this.zabutonInstanced.setColorAt(i, new THREE.Color(0x1b4d3e));
        this.legsInstanced.setColorAt(i, mawashiCol);
        this.torsoInstanced.setColorAt(i, rikishiSkin);
        this.headInstanced.setColorAt(i, rikishiSkin);
        this.hairInstanced.setColorAt(i, new THREE.Color(0x111111));
      } else {
        const zCol = seat.row === 0 ? new THREE.Color(0x1e4620) : zabutonColors[Math.floor(Math.random() * zabutonColors.length)];
        const shirtCol = shirtColors[Math.floor(Math.random() * shirtColors.length)];
        const pantsCol = pantsColors[Math.floor(Math.random() * pantsColors.length)];
        const skinCol = skinColors[Math.floor(Math.random() * skinColors.length)];
        const hairCol = hairColors[Math.floor(Math.random() * hairColors.length)];

        this.zabutonInstanced.setColorAt(i, zCol);
        this.legsInstanced.setColorAt(i, pantsCol);
        this.torsoInstanced.setColorAt(i, shirtCol);
        this.headInstanced.setColorAt(i, skinCol);
        this.hairInstanced.setColorAt(i, hairCol);
      }

      this.spectatorData.push({
        basePosition: seat.pos.clone(),
        baseRotation: dummy.rotation.clone(),
        baseScale: new THREE.Vector3(scale, scale, scale),
        phase: Math.random() * Math.PI * 2,
        speed: 1.8 + Math.random() * 1.5,
        role: seat.role,
        row: seat.row,
        angle: seat.angle,
        behindIndex: -1,
      });
    }

    // 空席補充で後列から前へ詰めるため、1列後ろの最寄り席を記録する
    const rowBuckets: number[][] = Array.from({ length: numRows }, () => []);
    for (let i = 0; i < this.totalCount; i++) {
      rowBuckets[this.spectatorData[i].row].push(i);
    }
    for (let i = 0; i < this.totalCount; i++) {
      const d = this.spectatorData[i];
      if (d.row >= numRows - 1) continue;
      let bestIdx = -1;
      let bestAngleDiff = 0.14; // 通路をまたがない範囲
      for (const candIdx of rowBuckets[d.row + 1]) {
        const cand = this.spectatorData[candIdx];
        let diff = Math.abs(cand.angle - d.angle);
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        if (diff < bestAngleDiff) {
          bestAngleDiff = diff;
          bestIdx = candIdx;
        }
      }
      d.behindIndex = bestIdx;
    }

    this.zabutonInstanced.instanceMatrix.needsUpdate = true;
    this.legsInstanced.instanceMatrix.needsUpdate = true;
    this.torsoInstanced.instanceMatrix.needsUpdate = true;
    this.headInstanced.instanceMatrix.needsUpdate = true;
    this.hairInstanced.instanceMatrix.needsUpdate = true;

    if (this.zabutonInstanced.instanceColor) this.zabutonInstanced.instanceColor.needsUpdate = true;
    if (this.legsInstanced.instanceColor) this.legsInstanced.instanceColor.needsUpdate = true;
    if (this.torsoInstanced.instanceColor) this.torsoInstanced.instanceColor.needsUpdate = true;
    if (this.headInstanced.instanceColor) this.headInstanced.instanceColor.needsUpdate = true;
    if (this.hairInstanced.instanceColor) this.hairInstanced.instanceColor.needsUpdate = true;

    this.mesh.add(this.zabutonInstanced);
    this.mesh.add(this.legsInstanced);
    this.mesh.add(this.torsoInstanced);
    this.mesh.add(this.headInstanced);
    this.mesh.add(this.hairInstanced);
  }

  private static readonly UPDATE_SLICES = 3;
  private updateSlice = 0;

  public update(dt: number, isRoundActive: boolean, shakeIntensity: number = 0) {
    this.animTimer += dt;

    const isExcited = shakeIntensity > 0.1 || !isRoundActive;
    const excitementMultiplier = isExcited ? 2.5 : 1.0;

    // 揺れは animTimer の関数なので、観客を3区画に分けて1フレームに1区画だけ更新しても動きは途切れない。
    // 行列の計算と転送(instanceMatrix のアップロード)が毎フレームの約1/3で済む。
    const slices = Audience.UPDATE_SLICES;
    const size = Math.ceil(this.totalCount / slices);
    const start = this.updateSlice * size;
    const end = Math.min(this.totalCount, start + size);
    this.updateSlice = (this.updateSlice + 1) % slices;

    const torsoArr = this.torsoInstanced.instanceMatrix.array as Float32Array;
    const headArr = this.headInstanced.instanceMatrix.array as Float32Array;
    const hairArr = this.hairInstanced.instanceMatrix.array as Float32Array;
    let updated = false;

    for (let i = start; i < end; i++) {
      const data = this.spectatorData[i];
      if (this.blown[i] || this.scooting.has(i)) continue; // 爆破飛散中・前詰め移動中は別処理
      if (data.role === 'judge') continue; // 審判親方は微動だにせず威厳を保つ

      const wave = Math.sin(this.animTimer * data.speed + data.phase);
      const nodLean = wave * 0.04 * excitementMultiplier;

      const leanForward = isExcited ? 0.08 + Math.abs(wave) * 0.06 : 0;

      this.tempObject.position.copy(data.basePosition);
      this.tempObject.rotation.copy(data.baseRotation);
      this.tempObject.rotateX(nodLean + leanForward);
      this.tempObject.scale.copy(data.baseScale);

      // 上半身（胴体・頭・髪）のみ前傾して動かす。3つとも同じ行列なので、1回の計算結果を書き込む
      this.tempObject.updateMatrix();
      const o = i * 16;
      this.tempObject.matrix.toArray(torsoArr, o);
      for (let k = 0; k < 16; k++) {
        headArr[o + k] = torsoArr[o + k];
        hairArr[o + k] = torsoArr[o + k];
      }
      updated = true;
    }

    if (updated) {
      for (const mesh of [this.torsoInstanced, this.headInstanced, this.hairInstanced]) {
        const attr = mesh.instanceMatrix;
        attr.clearUpdateRanges();
        attr.needsUpdate = true;
      }
    }

    this.updateFlyers(dt);
    this.updateRefillAndScoot(dt);
  }

  private updateRefillAndScoot(dt: number) {
    let tileRestored = false;
    const tm = this.flyMatrix;
    for (let i = 0; i < this.tileBase.length; i++) {
      if (!this.tileBlown[i]) continue;
      this.tileBlowTimer[i] += dt;
      if (this.tileBlowTimer[i] >= 3.4) {
        this.tileBlown[i] = false;
        this.tileBlowTimer[i] = 0;
        const tb = this.tileBase[i];
        tm.compose(tb.pos, tb.quat, tb.scale);
        this.floorTiles.setMatrixAt(i, tm);
        tileRestored = true;
      }
    }
    if (tileRestored) {
      this.floorTiles.instanceMatrix.clearUpdateRanges();
      this.floorTiles.instanceMatrix.needsUpdate = true;
    }

    let hasBlownReady = false;
    for (let i = 0; i < this.totalCount; i++) {
      if (!this.blown[i]) continue;
      this.blowTimer[i] += dt;
      if (this.blowTimer[i] >= 3.6) hasBlownReady = true;
    }

    this.refillWaveTimer += dt;
    if (hasBlownReady && this.refillWaveTimer >= 0.65) {
      this.refillWaveTimer = 0;
      const allMeshes = [this.zabutonInstanced, this.legsInstanced, this.torsoInstanced, this.headInstanced, this.hairInstanced];
      let anyHidden = false;
      // 前列(row=0)から後列(row=numRows-1)の順に走査し、1ステップにつき1列分だけ前に詰める
      for (let i = 0; i < this.totalCount; i++) {
        if (!this.blown[i] || this.blowTimer[i] < 3.6) continue;
        const d = this.spectatorData[i];
        const b = d.behindIndex;
        if (b >= 0) {
          if (!this.blown[b] && !this.scooting.has(b)) {
            this.blown[i] = false;
            this.blowTimer[i] = 0;
            this.scooting.set(i, {
              fromPos: this.spectatorData[b].basePosition.clone(),
              t: 0,
              duration: 0.42,
            });
            // 後ろの席は次のウェーブで即座に詰められるよう経過済み扱いにする
            this.blown[b] = true;
            this.blowTimer[b] = 3.6;
            for (const m of allMeshes) {
              m.setMatrixAt(b, this.zeroMatrix);
            }
            anyHidden = true;
          }
        } else {
          // 最奥列(または通路前): 外周から新しい観客が座り直す
          this.blown[i] = false;
          this.blowTimer[i] = 0;
          const rad = Math.hypot(d.basePosition.x, d.basePosition.z) || 1;
          const fromPos = new THREE.Vector3(
            d.basePosition.x + (d.basePosition.x / rad) * 1.35,
            d.basePosition.y + 0.14,
            d.basePosition.z + (d.basePosition.z / rad) * 1.35
          );
          this.scooting.set(i, { fromPos, t: 0, duration: 0.42 });
        }
      }
      if (anyHidden) {
        for (const m of allMeshes) {
          m.instanceMatrix.clearUpdateRanges();
          m.instanceMatrix.needsUpdate = true;
        }
      }
    }

    if (this.scooting.size > 0) {
      const allMeshes = [this.zabutonInstanced, this.legsInstanced, this.torsoInstanced, this.headInstanced, this.hairInstanced];
      for (const [idx, scoot] of this.scooting.entries()) {
        if (this.blown[idx]) {
          this.scooting.delete(idx);
          continue;
        }
        scoot.t += dt;
        const p = Math.min(1, scoot.t / scoot.duration);
        const ease = p * p * (3 - 2 * p);
        const hopY = Math.sin(p * Math.PI) * 0.16;
        const d = this.spectatorData[idx];

        this.tempObject.position.lerpVectors(scoot.fromPos, d.basePosition, ease);
        this.tempObject.position.y += hopY;
        this.tempObject.rotation.copy(d.baseRotation);
        this.tempObject.scale.copy(d.baseScale);
        this.tempObject.updateMatrix();

        for (const m of allMeshes) {
          m.setMatrixAt(idx, this.tempObject.matrix);
        }

        if (p >= 1) {
          this.scooting.delete(idx);
        }
      }
      for (const m of allMeshes) {
        m.instanceMatrix.clearUpdateRanges();
        m.instanceMatrix.needsUpdate = true;
      }
    }
  }

  public floorHeightAt(radius: number): number {
    const stepWidth = (this.outerRadius - this.innerRadius) / this.numRows;
    const row = Math.max(0, Math.min(this.numRows - 1, Math.floor((radius - this.innerRadius) / stepWidth)));
    const progress = row / (this.numRows - 1);
    return -1.18 + Math.pow(progress, 1.2) * 2.0;
  }

  public explodeAt(center: THREE.Vector3, radius: number): number {
    let count = 0;
    for (let i = 0; i < this.totalCount; i++) {
      if (this.blown[i]) continue;
      const data = this.spectatorData[i];
      const dx = data.basePosition.x - center.x;
      const dz = data.basePosition.z - center.z;
      const dy = data.basePosition.y - center.y;
      const dist = Math.hypot(dx, dz, dy * 0.6);
      if (dist > radius) continue;

      this.blown[i] = true;
      this.blowTimer[i] = 0;
      this.scooting.delete(i);
      count++;
      const falloff = 1 - dist / radius;
      const len = Math.hypot(dx, dz) || 1;
      const out = new THREE.Vector3(dx / len, 0, dz / len);
      const spread = new THREE.Vector3((Math.random() - 0.5) * 0.9, 0, (Math.random() - 0.5) * 0.9);
      const dir = out.add(spread).normalize();
      const sp = 7 + falloff * 13 + Math.random() * 4;

      this.flyers.push({
        index: i,
        part: 'person',
        pos: data.basePosition.clone(),
        vel: new THREE.Vector3(dir.x * sp, 8 + falloff * 10 + Math.random() * 4, dir.z * sp),
        quat: new THREE.Quaternion().setFromEuler(data.baseRotation),
        angVel: new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 7, (Math.random() - 0.5) * 9),
        scale: data.baseScale.clone(),
        t: 0,
        maxT: 2.6 + Math.random() * 0.8,
      });
      const cdir = dir.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 0, (Math.random() - 0.5) * 1.2)).normalize();
      this.flyers.push({
        index: i,
        part: 'cushion',
        pos: data.basePosition.clone(),
        vel: new THREE.Vector3(cdir.x * (sp * 0.9), 6 + falloff * 8 + Math.random() * 5, cdir.z * (sp * 0.9)),
        quat: new THREE.Quaternion().setFromEuler(data.baseRotation),
        angVel: new THREE.Vector3((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 16),
        scale: data.baseScale.clone(),
        t: 0,
        maxT: 2.2 + Math.random() * 0.8,
      });
    }

    const tileRadius = radius * 0.9;
    for (let i = 0; i < this.tileBase.length; i++) {
      if (this.tileBlown[i]) continue;
      const tb = this.tileBase[i];
      const dx = tb.pos.x - center.x;
      const dz = tb.pos.z - center.z;
      const dist = Math.hypot(dx, dz);
      if (dist > tileRadius) continue;

      this.tileBlown[i] = true;
      this.tileBlowTimer[i] = 0;
      const falloff = 1 - dist / tileRadius;
      const len = dist || 1;
      const dir = new THREE.Vector3(dx / len, 0, dz / len).add(
        new THREE.Vector3((Math.random() - 0.5) * 0.7, 0, (Math.random() - 0.5) * 0.7)
      ).normalize();
      const sp = 4 + falloff * 10 + Math.random() * 3;
      this.flyers.push({
        index: i,
        part: 'tile',
        pos: tb.pos.clone(),
        vel: new THREE.Vector3(dir.x * sp, 5 + falloff * 9 + Math.random() * 3, dir.z * sp),
        quat: tb.quat.clone(),
        angVel: new THREE.Vector3((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 7),
        scale: tb.scale.clone(),
        t: 0,
        maxT: 2.2 + Math.random() * 0.9,
      });
    }

    return count;
  }

  public restoreAll() {
    this.flyers.length = 0;
    this.scooting.clear();
    this.refillWaveTimer = 0;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < this.totalCount; i++) {
      this.blowTimer[i] = 0;
      if (!this.blown[i]) continue;
      this.blown[i] = false;
      const data = this.spectatorData[i];
      dummy.position.copy(data.basePosition);
      dummy.rotation.copy(data.baseRotation);
      dummy.scale.copy(data.baseScale);
      dummy.updateMatrix();
      for (const m of [this.zabutonInstanced, this.legsInstanced, this.torsoInstanced, this.headInstanced, this.hairInstanced]) {
        m.setMatrixAt(i, dummy.matrix);
        m.instanceMatrix.clearUpdateRanges();
        m.instanceMatrix.needsUpdate = true;
      }
    }
    const tm = new THREE.Matrix4();
    for (let i = 0; i < this.tileBase.length; i++) {
      this.tileBlowTimer[i] = 0;
      if (!this.tileBlown[i]) continue;
      this.tileBlown[i] = false;
      const tb = this.tileBase[i];
      tm.compose(tb.pos, tb.quat, tb.scale);
      this.floorTiles.setMatrixAt(i, tm);
    }
    this.floorTiles.instanceMatrix.clearUpdateRanges();
    this.floorTiles.instanceMatrix.needsUpdate = true;
  }

  private updateFlyers(dt: number) {
    if (this.flyers.length === 0) return;

    const personMeshes = [this.legsInstanced, this.torsoInstanced, this.headInstanced, this.hairInstanced];
    const dirtyMeshes = new Set<THREE.InstancedMesh>();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();

    for (let k = this.flyers.length - 1; k >= 0; k--) {
      const f = this.flyers[k];
      f.t += dt;
      f.vel.y -= 24 * dt;
      f.pos.addScaledVector(f.vel, dt);
      e.set(f.angVel.x * dt, f.angVel.y * dt, f.angVel.z * dt);
      q.setFromEuler(e);
      f.quat.premultiply(q);

      const done = f.t >= f.maxT || f.pos.y < -4;
      if (done) {
        const targets =
          f.part === 'person' ? personMeshes : f.part === 'tile' ? [this.floorTiles] : [this.zabutonInstanced];
        for (const m of targets) {
          m.setMatrixAt(f.index, this.zeroMatrix);
          dirtyMeshes.add(m);
        }
        this.flyers.splice(k, 1);
        continue;
      }

      this.flyDummy.position.copy(f.pos);
      this.flyDummy.quaternion.copy(f.quat);
      this.flyDummy.scale.copy(f.scale);
      this.flyDummy.updateMatrix();
      this.flyMatrix.copy(this.flyDummy.matrix);

      const targets =
        f.part === 'person' ? personMeshes : f.part === 'tile' ? [this.floorTiles] : [this.zabutonInstanced];
      for (const m of targets) {
        m.setMatrixAt(f.index, this.flyMatrix);
        dirtyMeshes.add(m);
      }
    }
    for (const m of dirtyMeshes) {
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.needsUpdate = true;
    }
  }
}
