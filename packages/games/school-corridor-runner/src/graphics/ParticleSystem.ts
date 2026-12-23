import * as THREE from 'three';
import {
  createExplosionFireballTexture,
  createExplosionShockwaveTexture,
  createExplosionSmokeTexture,
  createExplosionScorchTexture,
} from './Textures';

interface PaperDebris {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  rotSpeed: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface CrumblePiece {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  rotSpeed: THREE.Vector3;
  groundY: number;
  bounces: number;
  life: number;
  maxLife: number;
}

interface SparkParticle {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  color: THREE.Color;
  size: number;
  life: number;
  maxLife: number;
}

interface BlurRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
}

interface ExplosionFireball {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  startOpacity: number;
}

interface ExplosionShockwave {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  startOpacity: number;
}

interface ExplosionSmokePuff {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  rotSpeed: number;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
}

interface ExplosionScorchMark {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

interface ExplosionFlash {
  life: number;
  maxLife: number;
  startIntensity: number;
}

export class ParticleSystem {
  private scene: THREE.Scene;
  private camera?: THREE.Camera;

  private paperDebrisList: PaperDebris[] = [];
  private paperGeometry: THREE.BoxGeometry;
  private paperMaterials: THREE.MeshLambertMaterial[];

  private crumblePieces: CrumblePiece[] = [];
  private rubbleGeometries: THREE.BoxGeometry[] = [];
  private rubbleMaterials: THREE.MeshStandardMaterial[] = [];

  private sparkParticles: SparkParticle[] = [];
  private sparkPoints: THREE.Points;
  private sparkGeometry: THREE.BufferGeometry;
  private sparkPositions: Float32Array;
  private sparkColors: Float32Array;
  private sparkSizes: Float32Array;
  private readonly MAX_SPARKS = 800;

  private speedLines: THREE.LineSegments;
  private speedLineGeometry: THREE.BufferGeometry;
  private speedLinePositions: Float32Array;
  private readonly SPEED_LINE_COUNT = 80;

  private blurRings: BlurRing[] = [];
  private ringGeometry: THREE.RingGeometry;
  private ringMaterial: THREE.MeshBasicMaterial;

  private explosionFireballs: ExplosionFireball[] = [];
  private explosionShockwaves: ExplosionShockwave[] = [];
  private explosionSmokePuffs: ExplosionSmokePuff[] = [];
  private explosionScorchMarks: ExplosionScorchMark[] = [];
  // 爆発のたびに PointLight を増減するとシェーダー再コンパイルで一瞬固まるため、常駐 1 灯を強度 0 で使い回す
  private flashLight: THREE.PointLight;
  private flash: ExplosionFlash | null = null;

  private fireballGeometry: THREE.SphereGeometry;
  private fireballCoreMaterial: THREE.MeshBasicMaterial;
  private fireballOuterMaterial: THREE.MeshBasicMaterial;
  private shockwaveGeometry: THREE.PlaneGeometry;
  private shockwaveMaterial: THREE.MeshBasicMaterial;
  private smokeGeometry: THREE.PlaneGeometry;
  private smokeMaterial: THREE.MeshBasicMaterial;
  private scorchGeometry: THREE.PlaneGeometry;
  private scorchMaterial: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene, camera?: THREE.Camera) {
    this.scene = scene;
    this.flashLight = new THREE.PointLight(0xffffff, 0, 24);
    this.scene.add(this.flashLight);
    this.camera = camera;

    this.paperGeometry = new THREE.BoxGeometry(0.35, 0.02, 0.45);
    this.paperMaterials = [
      new THREE.MeshLambertMaterial({ color: 0xffffff }),
      new THREE.MeshLambertMaterial({ color: 0xfffae0 }),
      new THREE.MeshLambertMaterial({ color: 0xffe082 }),
      new THREE.MeshLambertMaterial({ color: 0x90caf9 }),
    ];

    this.rubbleGeometries = [
      new THREE.BoxGeometry(0.35, 0.25, 0.35),
      new THREE.BoxGeometry(0.55, 0.12, 0.3),
      new THREE.BoxGeometry(0.2, 0.45, 0.2),
    ];
    this.rubbleMaterials = [
      new THREE.MeshStandardMaterial({ color: 0x8d6e63, roughness: 0.8 }),
      new THREE.MeshStandardMaterial({ color: 0x546e7a, metalness: 0.6, roughness: 0.4 }),
      new THREE.MeshStandardMaterial({ color: 0xc59b6d, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0xfbc02d, roughness: 0.5 }),
      new THREE.MeshStandardMaterial({ color: 0xd0d8dc, metalness: 0.8, roughness: 0.3 }),
    ];

    this.sparkGeometry = new THREE.BufferGeometry();
    this.sparkPositions = new Float32Array(this.MAX_SPARKS * 3);
    this.sparkColors = new Float32Array(this.MAX_SPARKS * 3);
    this.sparkSizes = new Float32Array(this.MAX_SPARKS);

    this.sparkGeometry.setAttribute('position', new THREE.BufferAttribute(this.sparkPositions, 3));
    this.sparkGeometry.setAttribute('color', new THREE.BufferAttribute(this.sparkColors, 3));
    this.sparkGeometry.setAttribute('size', new THREE.BufferAttribute(this.sparkSizes, 1));

    const pCanvas = document.createElement('canvas');
    pCanvas.width = 64;
    pCanvas.height = 64;
    const pCtx = pCanvas.getContext('2d')!;
    const pGrad = pCtx.createRadialGradient(32, 32, 0, 32, 32, 32);
    pGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    pGrad.addColorStop(0.3, 'rgba(255, 200, 100, 0.8)');
    pGrad.addColorStop(0.7, 'rgba(255, 80, 0, 0.3)');
    pGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    pCtx.fillStyle = pGrad;
    pCtx.fillRect(0, 0, 64, 64);
    const particleTex = new THREE.CanvasTexture(pCanvas);

    const sparkMat = new THREE.PointsMaterial({
      size: 0.8,
      vertexColors: true,
      map: particleTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkPoints = new THREE.Points(this.sparkGeometry, sparkMat);
    this.scene.add(this.sparkPoints);

    this.speedLinePositions = new Float32Array(this.SPEED_LINE_COUNT * 2 * 3);
    this.speedLineGeometry = new THREE.BufferGeometry();
    this.speedLineGeometry.setAttribute('position', new THREE.BufferAttribute(this.speedLinePositions, 3));
    const speedLineMat = new THREE.LineBasicMaterial({
      color: 0xffd54f,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
    });
    this.speedLines = new THREE.LineSegments(this.speedLineGeometry, speedLineMat);
    this.scene.add(this.speedLines);
    this.resetSpeedLines(0);

    this.ringGeometry = new THREE.RingGeometry(0.35, 0.75, 32);
    this.ringMaterial = new THREE.MeshBasicMaterial({
      color: 0xffea00,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.fireballGeometry = new THREE.SphereGeometry(1.0, 16, 12);
    const fireballTex = createExplosionFireballTexture();
    this.fireballCoreMaterial = new THREE.MeshBasicMaterial({
      map: fireballTex,
      color: 0xffffff,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.fireballOuterMaterial = new THREE.MeshBasicMaterial({
      map: fireballTex,
      color: 0xff7711,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.shockwaveGeometry = new THREE.PlaneGeometry(1.0, 1.0);
    const shockwaveTex = createExplosionShockwaveTexture();
    this.shockwaveMaterial = new THREE.MeshBasicMaterial({
      map: shockwaveTex,
      color: 0xffb74d,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.smokeGeometry = new THREE.PlaneGeometry(1.0, 1.0);
    const smokeTex = createExplosionSmokeTexture();
    this.smokeMaterial = new THREE.MeshBasicMaterial({
      map: smokeTex,
      color: 0x3e322a,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.scorchGeometry = new THREE.PlaneGeometry(4.2, 4.2);
    const scorchTex = createExplosionScorchTexture();
    this.scorchMaterial = new THREE.MeshBasicMaterial({
      map: scorchTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
  }

  public spawnBombTrail(pos: THREE.Vector3): void {
    if (this.sparkParticles.length >= this.MAX_SPARKS) return;

    for (let i = 0; i < 3; i++) {
      const pPos = pos.clone().add(new THREE.Vector3(
        (Math.random() - 0.5) * 0.4,
        (Math.random() - 0.5) * 0.3,
        (Math.random() - 0.5) * 0.4
      ));
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 1.5,
        Math.random() * 1.5 + 0.5,
        Math.random() * 1.5
      );
      this.sparkParticles.push({
        position: pPos,
        velocity: vel,
        color: new THREE.Color(0xffa726),
        size: 0.9 + Math.random() * 0.6,
        life: 0,
        maxLife: 0.25 + Math.random() * 0.15,
      });
    }
  }

  public spawnBombExplosion(pos: THREE.Vector3, cameraPos: THREE.Vector3): void {
    this.triggerFlash(0xff9e1b, 24, pos.x, Math.max(0.6, pos.y), pos.z, 16, 0.36);

    const coreMesh = new THREE.Mesh(this.fireballGeometry, this.fireballCoreMaterial.clone());
    coreMesh.position.copy(pos);
    this.scene.add(coreMesh);
    this.explosionFireballs.push({
      mesh: coreMesh,
      life: 0,
      maxLife: 0.22,
      startScale: 0.6,
      endScale: 4.0,
      startOpacity: 1.0,
    });

    const outerMesh = new THREE.Mesh(this.fireballGeometry, this.fireballOuterMaterial.clone());
    outerMesh.position.copy(pos);
    outerMesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
    this.scene.add(outerMesh);
    this.explosionFireballs.push({
      mesh: outerMesh,
      life: 0,
      maxLife: 0.38,
      startScale: 1.0,
      endScale: 5.8,
      startOpacity: 0.95,
    });

    const floorWaveMesh = new THREE.Mesh(this.shockwaveGeometry, this.shockwaveMaterial.clone());
    floorWaveMesh.position.set(pos.x, Math.max(0.04, Math.min(pos.y, 0.4)), pos.z);
    floorWaveMesh.rotation.x = -Math.PI / 2;
    this.scene.add(floorWaveMesh);
    this.explosionShockwaves.push({
      mesh: floorWaveMesh,
      life: 0,
      maxLife: 0.38,
      startScale: 1.0,
      endScale: 8.5,
      startOpacity: 1.0,
    });

    const airWaveMesh = new THREE.Mesh(this.shockwaveGeometry, this.shockwaveMaterial.clone());
    airWaveMesh.position.copy(pos);
    airWaveMesh.rotation.set(Math.PI / 4, (Math.random() - 0.5) * 0.8, 0);
    this.scene.add(airWaveMesh);
    this.explosionShockwaves.push({
      mesh: airWaveMesh,
      life: 0,
      maxLife: 0.32,
      startScale: 0.8,
      endScale: 6.8,
      startOpacity: 0.85,
    });

    const numSmokes = 14;
    for (let s = 0; s < numSmokes; s++) {
      const sMesh = new THREE.Mesh(this.smokeGeometry, this.smokeMaterial.clone());
      const offset = new THREE.Vector3(
        (Math.random() - 0.5) * 0.9,
        (Math.random() - 0.5) * 0.5,
        (Math.random() - 0.5) * 0.9
      );
      sMesh.position.copy(pos).add(offset);
      sMesh.rotation.z = Math.random() * Math.PI * 2;
      this.scene.add(sMesh);

      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 4.8,
        2.4 + Math.random() * 3.6,
        (Math.random() - 0.5) * 4.8
      );

      this.explosionSmokePuffs.push({
        mesh: sMesh,
        velocity: vel,
        rotSpeed: (Math.random() - 0.5) * 2.5,
        life: 0,
        maxLife: 0.75 + Math.random() * 0.4,
        startScale: 0.9 + Math.random() * 0.5,
        endScale: 3.6 + Math.random() * 1.5,
      });
    }

    if (pos.y < 2.5) {
      const scorchMesh = new THREE.Mesh(this.scorchGeometry, this.scorchMaterial.clone());
      scorchMesh.position.set(pos.x, 0.02, pos.z);
      scorchMesh.rotation.x = -Math.PI / 2;
      scorchMesh.rotation.z = Math.random() * Math.PI * 2;
      this.scene.add(scorchMesh);
      this.explosionScorchMarks.push({
        mesh: scorchMesh,
        life: 0,
        maxLife: 4.5,
      });
    }

    const numPapers = 70;
    for (let i = 0; i < numPapers; i++) {
      const mat = this.paperMaterials[Math.floor(Math.random() * this.paperMaterials.length)];
      const mesh = new THREE.Mesh(this.paperGeometry, mat);
      mesh.position.copy(pos);
      mesh.rotation.set(
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2
      );

      const toCamera = new THREE.Vector3().subVectors(cameraPos, pos).normalize();
      const randomDir = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        Math.random() * 1.5 + 0.5,
        (Math.random() - 0.5) * 2
      ).normalize();

      const velocity = randomDir.multiplyScalar(15 + Math.random() * 20).add(
        toCamera.multiplyScalar(8 + Math.random() * 15)
      );

      const rotSpeed = new THREE.Vector3(
        (Math.random() - 0.5) * 15,
        (Math.random() - 0.5) * 15,
        (Math.random() - 0.5) * 15
      );

      this.scene.add(mesh);
      this.paperDebrisList.push({
        mesh,
        velocity,
        rotSpeed,
        life: 0,
        maxLife: 1.5 + Math.random() * 1.0,
      });
    }

    for (let i = 0; i < 220; i++) {
      if (this.sparkParticles.length >= this.MAX_SPARKS) break;

      const dir = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 1.8 + 0.8,
        (Math.random() - 0.5) * 2
      ).normalize();
      const speed = 14 + Math.random() * 28;

      const color = new THREE.Color().setHSL(0.08 + Math.random() * 0.08, 1, 0.6 + Math.random() * 0.4);

      this.sparkParticles.push({
        position: pos.clone().add(new THREE.Vector3(
          (Math.random() - 0.5) * 1.2,
          (Math.random() - 0.5) * 1.2,
          (Math.random() - 0.5) * 1.2
        )),
        velocity: dir.multiplyScalar(speed),
        color,
        size: 1.3 + Math.random() * 1.6,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.65,
      });
    }
  }

  public spawnObstacleCrumble(group: THREE.Group, isBomb: boolean = false): void {
    group.updateMatrixWorld(true);

    const centerPos = new THREE.Vector3();
    group.getWorldPosition(centerPos);

    group.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry) {
        // 予告デカール等の透過平面は崩壊パーツから除外する
        if (mesh.geometry.type === 'PlaneGeometry' && (mesh.material as THREE.Material)?.transparent) {
          return;
        }

        const worldPos = new THREE.Vector3();
        const worldQuat = new THREE.Quaternion();
        const worldScale = new THREE.Vector3();
        mesh.getWorldPosition(worldPos);
        mesh.getWorldQuaternion(worldQuat);
        mesh.getWorldScale(worldScale);

        const piece = new THREE.Mesh(mesh.geometry.clone(), mesh.material);
        piece.position.copy(worldPos);
        piece.quaternion.copy(worldQuat);
        piece.scale.copy(worldScale);

        const outward = new THREE.Vector3().subVectors(worldPos, centerPos).normalize();
        if (outward.lengthSq() < 0.01) {
          outward.set((Math.random() - 0.5) * 2, 1.0, (Math.random() - 0.5) * 2).normalize();
        }

        const hForce = isBomb ? (6 + Math.random() * 8) : (2.5 + Math.random() * 4);
        const vForce = isBomb ? (7 + Math.random() * 9) : (4 + Math.random() * 5);

        const velocity = new THREE.Vector3(
          outward.x * hForce + (Math.random() - 0.5) * 3,
          vForce,
          outward.z * hForce + (isBomb ? (Math.random() - 0.5) * 4 : -Math.random() * 4 - 2)
        );

        const rotSpeed = new THREE.Vector3(
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 16
        );

        this.scene.add(piece);
        this.crumblePieces.push({
          mesh: piece,
          velocity,
          rotSpeed,
          groundY: Math.random() * 0.15 + 0.05,
          bounces: 0,
          life: 0,
          maxLife: 1.3 + Math.random() * 0.4,
        });
      }
    });

    const extraRubbleCount = isBomb ? 10 : 6;
    for (let i = 0; i < extraRubbleCount; i++) {
      const geo = this.rubbleGeometries[Math.floor(Math.random() * this.rubbleGeometries.length)];
      const mat = this.rubbleMaterials[Math.floor(Math.random() * this.rubbleMaterials.length)];
      const piece = new THREE.Mesh(geo, mat);

      const spawnPos = centerPos.clone().add(new THREE.Vector3(
        (Math.random() - 0.5) * 1.5,
        Math.random() * 1.5 + 0.2,
        (Math.random() - 0.5) * 1.5
      ));
      piece.position.copy(spawnPos);
      piece.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);

      const speedH = isBomb ? (8 + Math.random() * 10) : (4 + Math.random() * 5);
      const speedV = isBomb ? (6 + Math.random() * 8) : (3 + Math.random() * 4);

      const velocity = new THREE.Vector3(
        (Math.random() - 0.5) * speedH,
        speedV,
        (Math.random() - 0.5) * speedH
      );

      this.scene.add(piece);
      this.crumblePieces.push({
        mesh: piece,
        velocity,
        rotSpeed: new THREE.Vector3(
          (Math.random() - 0.5) * 20,
          (Math.random() - 0.5) * 20,
          (Math.random() - 0.5) * 20
        ),
        groundY: 0.1,
        bounces: 0,
        life: 0,
        maxLife: 1.2 + Math.random() * 0.4,
      });
    }
  }

  public spawnPlayerShatter(playerPos: THREE.Vector3, playerGroup?: THREE.Group): void {
    const centerPos = playerPos.clone();
    centerPos.y += 1.0;

    if (playerGroup) {
      playerGroup.updateMatrixWorld(true);
      playerGroup.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh && mesh.geometry) {
          const worldPos = new THREE.Vector3();
          const worldQuat = new THREE.Quaternion();
          const worldScale = new THREE.Vector3();
          mesh.getWorldPosition(worldPos);
          mesh.getWorldQuaternion(worldQuat);
          mesh.getWorldScale(worldScale);

          const piece = new THREE.Mesh(mesh.geometry.clone(), mesh.material);
          piece.position.copy(worldPos);
          piece.quaternion.copy(worldQuat);
          piece.scale.copy(worldScale);

          const outward = new THREE.Vector3().subVectors(worldPos, centerPos);
          if (outward.lengthSq() < 0.01) {
            outward.set((Math.random() - 0.5) * 2, 1.0, (Math.random() - 0.5) * 2);
          }
          outward.normalize();

          const velocity = new THREE.Vector3(
            outward.x * (6 + Math.random() * 8) + (Math.random() - 0.5) * 4,
            8 + Math.random() * 8,
            Math.abs(outward.z) * 5 + 4 + Math.random() * 6
          );

          const rotSpeed = new THREE.Vector3(
            (Math.random() - 0.5) * 22,
            (Math.random() - 0.5) * 22,
            (Math.random() - 0.5) * 22
          );

          this.scene.add(piece);
          this.crumblePieces.push({
            mesh: piece,
            velocity,
            rotSpeed,
            groundY: Math.random() * 0.12 + 0.05,
            bounces: 0,
            life: 0,
            maxLife: 2.2 + Math.random() * 0.5,
          });
        }
      });
    }

    const bookColors = [0xd32f2f, 0x1976d2, 0x388e3c, 0xf57c00, 0x7b1fa2, 0xffd600];
    const bookGeo = new THREE.BoxGeometry(0.42, 0.06, 0.55);
    for (let i = 0; i < 7; i++) {
      const bMat = new THREE.MeshLambertMaterial({ color: bookColors[i % bookColors.length] });
      const bookMesh = new THREE.Mesh(bookGeo, bMat);
      bookMesh.position.copy(centerPos).add(new THREE.Vector3(
        (Math.random() - 0.5) * 0.8,
        (Math.random() - 0.5) * 0.8,
        (Math.random() - 0.5) * 0.8
      ));
      bookMesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);

      const bVelocity = new THREE.Vector3(
        (Math.random() - 0.5) * 12,
        9 + Math.random() * 7,
        3 + Math.random() * 9
      );

      this.scene.add(bookMesh);
      this.crumblePieces.push({
        mesh: bookMesh,
        velocity: bVelocity,
        rotSpeed: new THREE.Vector3(
          (Math.random() - 0.5) * 18,
          (Math.random() - 0.5) * 18,
          (Math.random() - 0.5) * 18
        ),
        groundY: 0.06,
        bounces: 0,
        life: 0,
        maxLife: 2.5,
      });
    }

    const rulerGeo = new THREE.BoxGeometry(0.35, 0.02, 0.35);
    const rulerMat = new THREE.MeshLambertMaterial({ color: 0x4fc3f7, transparent: true, opacity: 0.85 });
    for (let i = 0; i < 2; i++) {
      const rulerMesh = new THREE.Mesh(rulerGeo, rulerMat);
      rulerMesh.position.copy(centerPos);
      this.scene.add(rulerMesh);
      this.crumblePieces.push({
        mesh: rulerMesh,
        velocity: new THREE.Vector3(
          (Math.random() - 0.5) * 10,
          7 + Math.random() * 6,
          4 + Math.random() * 7
        ),
        rotSpeed: new THREE.Vector3(
          (Math.random() - 0.5) * 20,
          (Math.random() - 0.5) * 20,
          (Math.random() - 0.5) * 20
        ),
        groundY: 0.04,
        bounces: 0,
        life: 0,
        maxLife: 2.2,
      });
    }

    const eraserGeo = new THREE.BoxGeometry(0.18, 0.12, 0.14);
    const eraserMat = new THREE.MeshLambertMaterial({ color: 0xf5f5f5 });
    for (let i = 0; i < 2; i++) {
      const eraserMesh = new THREE.Mesh(eraserGeo, eraserMat);
      eraserMesh.position.copy(centerPos);
      this.scene.add(eraserMesh);
      this.crumblePieces.push({
        mesh: eraserMesh,
        velocity: new THREE.Vector3(
          (Math.random() - 0.5) * 8,
          6 + Math.random() * 5,
          3 + Math.random() * 6
        ),
        rotSpeed: new THREE.Vector3(
          (Math.random() - 0.5) * 25,
          (Math.random() - 0.5) * 25,
          (Math.random() - 0.5) * 25
        ),
        groundY: 0.05,
        bounces: 0,
        life: 0,
        maxLife: 2.0,
      });
    }

    const penColors = [0x212121, 0xd50000, 0x2979ff, 0xffd600];
    const penGeo = new THREE.BoxGeometry(0.04, 0.36, 0.04);
    for (let i = 0; i < 6; i++) {
      const pMat = new THREE.MeshLambertMaterial({ color: penColors[i % penColors.length] });
      const penMesh = new THREE.Mesh(penGeo, pMat);
      penMesh.position.copy(centerPos);
      this.scene.add(penMesh);
      this.crumblePieces.push({
        mesh: penMesh,
        velocity: new THREE.Vector3(
          (Math.random() - 0.5) * 9,
          7 + Math.random() * 6,
          4 + Math.random() * 8
        ),
        rotSpeed: new THREE.Vector3(
          (Math.random() - 0.5) * 30,
          (Math.random() - 0.5) * 30,
          (Math.random() - 0.5) * 30
        ),
        groundY: 0.04,
        bounces: 0,
        life: 0,
        maxLife: 2.0,
      });
    }

    const paperCount = 28;
    for (let i = 0; i < paperCount; i++) {
      const mat = this.paperMaterials[Math.floor(Math.random() * this.paperMaterials.length)];
      const pMesh = new THREE.Mesh(this.paperGeometry, mat);
      pMesh.position.copy(centerPos).add(new THREE.Vector3(
        (Math.random() - 0.5) * 1.0,
        (Math.random() - 0.5) * 1.0,
        (Math.random() - 0.5) * 1.0
      ));
      pMesh.rotation.set(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2);

      const pVelocity = new THREE.Vector3(
        (Math.random() - 0.5) * 10,
        7 + Math.random() * 8,
        3 + Math.random() * 9
      );

      this.scene.add(pMesh);
      this.paperDebrisList.push({
        mesh: pMesh,
        velocity: pVelocity,
        rotSpeed: new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14
        ),
        life: 0,
        maxLife: 2.2 + Math.random() * 0.8,
      });
    }

    for (let i = 0; i < 100; i++) {
      if (this.sparkParticles.length >= this.MAX_SPARKS) break;

      const dir = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        Math.random() * 1.8 + 0.4,
        Math.random() * 1.5 + 0.5
      ).normalize();

      const speed = 10 + Math.random() * 22;
      const color = new THREE.Color().setHSL(0.07 + Math.random() * 0.08, 1.0, 0.6 + Math.random() * 0.4);

      this.sparkParticles.push({
        position: centerPos.clone().add(new THREE.Vector3(
          (Math.random() - 0.5) * 0.8,
          (Math.random() - 0.5) * 0.8,
          (Math.random() - 0.5) * 0.8
        )),
        velocity: dir.multiplyScalar(speed),
        color,
        size: 1.2 + Math.random() * 1.4,
        life: 0,
        maxLife: 0.6 + Math.random() * 0.5,
      });
    }
  }

  public spawnDeskBreak(pos: THREE.Vector3): void {
    for (let i = 0; i < 40; i++) {
      if (this.sparkParticles.length >= this.MAX_SPARKS) break;

      const dir = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        Math.random() * 1.6 + 0.4,
        (Math.random() - 0.5) * 2
      ).normalize();

      const color = Math.random() > 0.3
        ? new THREE.Color(0xd7a15c)
        : new THREE.Color(0x90a4ae);

      this.sparkParticles.push({
        position: pos.clone(),
        velocity: dir.multiplyScalar(8 + Math.random() * 14),
        color,
        size: 0.7 + Math.random() * 0.9,
        life: 0,
        maxLife: 0.5 + Math.random() * 0.4,
      });
    }
  }

  public spawnLockerBreak(pos: THREE.Vector3): void {
    for (let i = 0; i < 60; i++) {
      if (this.sparkParticles.length >= this.MAX_SPARKS) break;

      const dir = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        Math.random() * 2.0 + 0.3,
        (Math.random() - 0.5) * 2
      ).normalize();

      const color = Math.random() > 0.5
        ? new THREE.Color(0xffea00)
        : new THREE.Color(0xb0bec5);

      this.sparkParticles.push({
        position: pos.clone(),
        velocity: dir.multiplyScalar(10 + Math.random() * 18),
        color,
        size: 0.9 + Math.random() * 1.0,
        life: 0,
        maxLife: 0.6 + Math.random() * 0.5,
      });
    }
  }

  public spawnSlideParticles(playerPos: THREE.Vector3): void {
    if (this.sparkParticles.length >= this.MAX_SPARKS - 10) return;

    for (let i = 0; i < 3; i++) {
      const pPos = playerPos.clone().add(new THREE.Vector3(
        (Math.random() - 0.5) * 0.6,
        0.05,
        0.8 + Math.random() * 0.4
      ));

      const velocity = new THREE.Vector3(
        (Math.random() - 0.5) * 2.5,
        Math.random() * 1.5 + 0.3,
        Math.random() * 4 + 2
      );

      const color = Math.random() > 0.4
        ? new THREE.Color(0xffaa33)
        : new THREE.Color(0xdddddd);

      this.sparkParticles.push({
        position: pPos,
        velocity,
        color,
        size: 0.6 + Math.random() * 0.6,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.25,
      });
    }
  }

  public spawnShurikenTrail(pos: THREE.Vector3): void {
    if (this.sparkParticles.length >= this.MAX_SPARKS - 5) return;

    for (let i = 0; i < 2; i++) {
      const pPos = pos.clone().add(new THREE.Vector3(
        (Math.random() - 0.5) * 0.2,
        (Math.random() - 0.5) * 0.2,
        Math.random() * 0.3
      ));

      this.sparkParticles.push({
        position: pPos,
        velocity: new THREE.Vector3((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, 1.5),
        color: new THREE.Color(0xff4081),
        size: 0.4,
        life: 0,
        maxLife: 0.2,
      });
    }
  }

  public spawnCoinBlurEffect(pos: THREE.Vector3): void {
    for (let r = 0; r < 2; r++) {
      const ringMat = this.ringMaterial.clone();
      const ringMesh = new THREE.Mesh(this.ringGeometry, ringMat);
      ringMesh.position.copy(pos);
      if (r === 0) {
        ringMesh.rotation.x = Math.PI / 2;
      } else {
        ringMesh.rotation.set(Math.PI / 3, (Math.random() - 0.5) * 0.5, 0);
      }
      this.scene.add(ringMesh);

      this.blurRings.push({
        mesh: ringMesh,
        life: 0,
        maxLife: 0.32 + r * 0.08,
        startScale: 0.45,
        endScale: 2.2 + r * 0.7,
      });
    }

    const numSparks = 16;
    for (let i = 0; i < numSparks; i++) {
      if (this.sparkParticles.length >= this.MAX_SPARKS) break;

      const pPos = pos.clone().add(new THREE.Vector3(
        (Math.random() - 0.5) * 0.4,
        (Math.random() - 0.5) * 0.3,
        (Math.random() - 0.5) * 0.4
      ));

      const velY = 3.0 + Math.random() * 4.5;
      const velX = (Math.random() - 0.5) * 1.6;
      const velZ = (Math.random() - 0.5) * 1.6;

      const colors = [0xffffff, 0xfff59d, 0xffd54f, 0xffb300, 0xff9100];
      const colorHex = colors[Math.floor(Math.random() * colors.length)];

      this.sparkParticles.push({
        position: pPos,
        velocity: new THREE.Vector3(velX, velY, velZ),
        color: new THREE.Color(colorHex),
        size: 1.1 + Math.random() * 0.9,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.25,
      });
    }
  }

  public spawnPowerUpBurst(pos: THREE.Vector3): void {
    for (let r = 0; r < 3; r++) {
      const ringMat = this.ringMaterial.clone();
      ringMat.color.setHex(0x40c4ff);
      const ringMesh = new THREE.Mesh(this.ringGeometry, ringMat);
      ringMesh.position.copy(pos);
      if (r === 0) {
        ringMesh.rotation.x = Math.PI / 2;
      } else if (r === 1) {
        ringMesh.rotation.set(Math.PI / 2.6, 0.4, 0);
      } else {
        ringMesh.rotation.set(0.3, (Math.random() - 0.5) * 1.2, 0.6);
      }
      this.scene.add(ringMesh);

      this.blurRings.push({
        mesh: ringMesh,
        life: 0,
        maxLife: 0.4 + r * 0.12,
        startScale: 0.4,
        endScale: 3.2 + r * 1.1,
      });
    }

    this.triggerFlash(0x2979ff, 20, pos.x, pos.y, pos.z, 12, 0.45);

    for (let i = 0; i < 140; i++) {
      if (this.sparkParticles.length >= this.MAX_SPARKS) break;

      const dir = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        Math.random() * 1.6 + 0.3,
        (Math.random() - 0.5) * 2
      ).normalize();
      const speed = 8 + Math.random() * 20;

      const colors = [0xffffff, 0xb3ecff, 0x40c4ff, 0x2979ff, 0x18ffff];
      const colorHex = colors[Math.floor(Math.random() * colors.length)];

      this.sparkParticles.push({
        position: pos.clone().add(new THREE.Vector3(
          (Math.random() - 0.5) * 0.8,
          (Math.random() - 0.5) * 0.8,
          (Math.random() - 0.5) * 0.8
        )),
        velocity: dir.multiplyScalar(speed),
        color: new THREE.Color(colorHex),
        size: 1.0 + Math.random() * 1.5,
        life: 0,
        maxLife: 0.5 + Math.random() * 0.6,
      });
    }

    for (let i = 0; i < 24; i++) {
      if (this.sparkParticles.length >= this.MAX_SPARKS) break;

      const pPos = pos.clone().add(new THREE.Vector3(
        (Math.random() - 0.5) * 0.6,
        (Math.random() - 0.5) * 0.4,
        (Math.random() - 0.5) * 0.6
      ));

      this.sparkParticles.push({
        position: pPos,
        velocity: new THREE.Vector3(
          (Math.random() - 0.5) * 1.4,
          3.5 + Math.random() * 4.0,
          (Math.random() - 0.5) * 1.4
        ),
        color: new THREE.Color(Math.random() > 0.5 ? 0xb3ecff : 0xffffff),
        size: 1.2 + Math.random() * 1.0,
        life: 0,
        maxLife: 0.5 + Math.random() * 0.4,
      });
    }
  }

  public spawnInvincibleTrail(playerPos: THREE.Vector3): void {
    if (this.sparkParticles.length >= this.MAX_SPARKS - 8) return;

    for (let i = 0; i < 3; i++) {
      const pPos = playerPos.clone().add(new THREE.Vector3(
        (Math.random() - 0.5) * 0.9,
        Math.random() * 1.7,
        0.5 + Math.random() * 0.6
      ));

      const velocity = new THREE.Vector3(
        (Math.random() - 0.5) * 1.5,
        1.0 + Math.random() * 1.5,
        Math.random() * 2.0 + 1.0
      );

      const colors = [0x40c4ff, 0x2979ff, 0xb3ecff, 0xffffff];
      const colorHex = colors[Math.floor(Math.random() * colors.length)];

      this.sparkParticles.push({
        position: pPos,
        velocity,
        color: new THREE.Color(colorHex),
        size: 0.6 + Math.random() * 0.7,
        life: 0,
        maxLife: 0.3 + Math.random() * 0.25,
      });
    }
  }

  private resetSpeedLines(playerZ: number): void {
    for (let i = 0; i < this.SPEED_LINE_COUNT; i++) {
      const idx = i * 6;
      const x = (Math.random() - 0.5) * 12;
      const y = Math.random() * 5 + 0.2;
      const z = playerZ - 30 - Math.random() * 50;
      const length = 4 + Math.random() * 8;

      this.speedLinePositions[idx] = x;
      this.speedLinePositions[idx + 1] = y;
      this.speedLinePositions[idx + 2] = z;

      this.speedLinePositions[idx + 3] = x;
      this.speedLinePositions[idx + 4] = y;
      this.speedLinePositions[idx + 5] = z - length;
    }
    this.speedLineGeometry.attributes.position.needsUpdate = true;
  }

  public update(dt: number, playerZ: number, speedRatio: number): void {
    const gravity = -20;
    const airResistance = 0.94;

    for (let i = this.paperDebrisList.length - 1; i >= 0; i--) {
      const debris = this.paperDebrisList[i];
      debris.life += dt;

      if (debris.life >= debris.maxLife) {
        this.scene.remove(debris.mesh);
        debris.mesh.geometry.dispose();
        this.paperDebrisList.splice(i, 1);
        continue;
      }

      debris.velocity.y += gravity * dt;
      debris.velocity.x *= airResistance;
      debris.velocity.z *= airResistance;

      debris.mesh.position.addScaledVector(debris.velocity, dt);

      if (debris.mesh.position.y < 0.05) {
        debris.mesh.position.y = 0.05;
        debris.velocity.y = -debris.velocity.y * 0.2;
        debris.rotSpeed.multiplyScalar(0.7);
      }

      debris.mesh.rotation.x += debris.rotSpeed.x * dt;
      debris.mesh.rotation.y += debris.rotSpeed.y * dt;
      debris.mesh.rotation.z += debris.rotSpeed.z * dt;

      const progress = debris.life / debris.maxLife;
      if (progress > 0.7) {
        const scale = 1 - (progress - 0.7) / 0.3;
        debris.mesh.scale.set(scale, scale, scale);
      }
    }

    let activeSparkCount = 0;
    for (let i = this.sparkParticles.length - 1; i >= 0; i--) {
      const sp = this.sparkParticles[i];
      sp.life += dt;

      if (sp.life >= sp.maxLife) {
        this.sparkParticles.splice(i, 1);
        continue;
      }

      sp.velocity.y -= 15 * dt;
      sp.position.addScaledVector(sp.velocity, dt);

      if (sp.position.y < 0.05) {
        sp.position.y = 0.05;
        sp.velocity.y = -sp.velocity.y * 0.4;
      }

      const pIdx = activeSparkCount * 3;
      this.sparkPositions[pIdx] = sp.position.x;
      this.sparkPositions[pIdx + 1] = sp.position.y;
      this.sparkPositions[pIdx + 2] = sp.position.z;

      const alpha = 1 - (sp.life / sp.maxLife);
      this.sparkColors[pIdx] = sp.color.r * alpha;
      this.sparkColors[pIdx + 1] = sp.color.g * alpha;
      this.sparkColors[pIdx + 2] = sp.color.b * alpha;

      this.sparkSizes[activeSparkCount] = sp.size * (1 - sp.life / sp.maxLife);
      activeSparkCount++;
    }

    // 未使用スロットを画面外へ退避して描画を無効化する
    for (let i = activeSparkCount; i < this.MAX_SPARKS; i++) {
      const pIdx = i * 3;
      this.sparkPositions[pIdx] = 0;
      this.sparkPositions[pIdx + 1] = -9999;
      this.sparkPositions[pIdx + 2] = 0;
      this.sparkSizes[i] = 0;
    }

    this.sparkGeometry.attributes.position.needsUpdate = true;
    this.sparkGeometry.attributes.color.needsUpdate = true;
    this.sparkGeometry.attributes.size.needsUpdate = true;

    const lineMat = this.speedLines.material as THREE.LineBasicMaterial;
    if (speedRatio > 1.2) {
      const lineAlpha = Math.min(0.85, (speedRatio - 1.2) * 1.5);
      lineMat.opacity = lineAlpha;

      for (let i = 0; i < this.SPEED_LINE_COUNT; i++) {
        const idx = i * 6;
        let z1 = this.speedLinePositions[idx + 2];
        let z2 = this.speedLinePositions[idx + 5];

        const moveZ = 60 * dt * speedRatio;
        z1 += moveZ;
        z2 += moveZ;

        if (z2 > playerZ + 5) {
          const newZ = playerZ - 40 - Math.random() * 50;
          const len = 6 + Math.random() * 12;
          z1 = newZ;
          z2 = newZ - len;
          this.speedLinePositions[idx] = (Math.random() - 0.5) * 10;
          this.speedLinePositions[idx + 3] = this.speedLinePositions[idx];
          this.speedLinePositions[idx + 1] = Math.random() * 5 + 0.2;
          this.speedLinePositions[idx + 4] = this.speedLinePositions[idx + 1];
        }

        this.speedLinePositions[idx + 2] = z1;
        this.speedLinePositions[idx + 5] = z2;
      }
      this.speedLineGeometry.attributes.position.needsUpdate = true;
    } else {
      lineMat.opacity = 0;
    }

    for (let i = this.crumblePieces.length - 1; i >= 0; i--) {
      const p = this.crumblePieces[i];
      p.life += dt;

      p.velocity.y -= 26 * dt;

      p.mesh.position.addScaledVector(p.velocity, dt);

      p.mesh.rotation.x += p.rotSpeed.x * dt;
      p.mesh.rotation.y += p.rotSpeed.y * dt;
      p.mesh.rotation.z += p.rotSpeed.z * dt;

      if (p.mesh.position.y <= p.groundY) {
        p.mesh.position.y = p.groundY;
        if (p.velocity.y < -1.8 && p.bounces < 2) {
          p.velocity.y = -p.velocity.y * 0.35;
          p.velocity.x *= 0.65;
          p.velocity.z *= 0.65;
          p.rotSpeed.multiplyScalar(0.5);
          p.bounces++;
        } else {
          p.velocity.set(0, 0, 0);
          p.rotSpeed.set(0, 0, 0);
        }
      }

      if (p.life >= p.maxLife - 0.35) {
        const fade = Math.max(0, (p.maxLife - p.life) / 0.35);
        p.mesh.scale.set(fade, fade, fade);
      }

      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        this.crumblePieces.splice(i, 1);
      }
    }

    for (let i = this.blurRings.length - 1; i >= 0; i--) {
      const ring = this.blurRings[i];
      ring.life += dt;
      const progress = Math.min(1, ring.life / ring.maxLife);

      const currentScale = ring.startScale + (ring.endScale - ring.startScale) * Math.pow(progress, 0.7);
      ring.mesh.scale.set(currentScale, currentScale, currentScale);

      const mat = ring.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, 0.9 * (1 - progress));

      if (ring.life >= ring.maxLife) {
        this.scene.remove(ring.mesh);
        mat.dispose();
        this.blurRings.splice(i, 1);
      }
    }

    if (this.flash) {
      this.flash.life += dt;
      const fade = Math.max(0, 1 - this.flash.life / this.flash.maxLife);
      this.flashLight.intensity = this.flash.startIntensity * fade * fade;
      if (this.flash.life >= this.flash.maxLife) {
        this.flashLight.intensity = 0;
        this.flash = null;
      }
    }

    for (let i = this.explosionFireballs.length - 1; i >= 0; i--) {
      const fb = this.explosionFireballs[i];
      fb.life += dt;
      const progress = Math.min(1, fb.life / fb.maxLife);
      const easeScale = Math.pow(progress, 0.42);
      const currentScale = fb.startScale + (fb.endScale - fb.startScale) * easeScale;
      fb.mesh.scale.set(currentScale, currentScale, currentScale);

      const mat = fb.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = fb.startOpacity * Math.max(0, 1 - Math.pow(progress, 1.3));

      if (fb.life >= fb.maxLife) {
        this.scene.remove(fb.mesh);
        mat.dispose();
        this.explosionFireballs.splice(i, 1);
      }
    }

    for (let i = this.explosionShockwaves.length - 1; i >= 0; i--) {
      const sw = this.explosionShockwaves[i];
      sw.life += dt;
      const progress = Math.min(1, sw.life / sw.maxLife);
      const easeScale = Math.pow(progress, 0.5);
      const currentScale = sw.startScale + (sw.endScale - sw.startScale) * easeScale;
      sw.mesh.scale.set(currentScale, currentScale, currentScale);

      const mat = sw.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = sw.startOpacity * Math.max(0, 1 - progress);

      if (sw.life >= sw.maxLife) {
        this.scene.remove(sw.mesh);
        mat.dispose();
        this.explosionShockwaves.splice(i, 1);
      }
    }

    for (let i = this.explosionSmokePuffs.length - 1; i >= 0; i--) {
      const sp = this.explosionSmokePuffs[i];
      sp.life += dt;
      sp.velocity.x *= 0.94;
      sp.velocity.z *= 0.94;
      sp.velocity.y += 0.8 * dt;
      sp.mesh.position.addScaledVector(sp.velocity, dt);

      if (this.camera) {
        sp.mesh.quaternion.copy(this.camera.quaternion);
      }
      sp.mesh.rotation.z += sp.rotSpeed * dt;

      const progress = Math.min(1, sp.life / sp.maxLife);
      const currentScale = sp.startScale + (sp.endScale - sp.startScale) * progress;
      sp.mesh.scale.set(currentScale, currentScale, currentScale);

      const mat = sp.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, 0.78 * (1 - progress));

      if (sp.life >= sp.maxLife) {
        this.scene.remove(sp.mesh);
        mat.dispose();
        this.explosionSmokePuffs.splice(i, 1);
      }
    }

    for (let i = this.explosionScorchMarks.length - 1; i >= 0; i--) {
      const sc = this.explosionScorchMarks[i];
      sc.life += dt;
      if (sc.life > 3.0) {
        const fadeProgress = (sc.life - 3.0) / (sc.maxLife - 3.0);
        const mat = sc.mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.max(0, 0.85 * (1 - fadeProgress));
      }

      if (sc.life >= sc.maxLife) {
        this.scene.remove(sc.mesh);
        (sc.mesh.material as THREE.Material).dispose();
        this.explosionScorchMarks.splice(i, 1);
      }
    }
  }

  private triggerFlash(color: number, distance: number, x: number, y: number, z: number, intensity: number, maxLife: number): void {
    this.flashLight.color.setHex(color);
    this.flashLight.distance = distance;
    this.flashLight.position.set(x, y, z);
    this.flashLight.intensity = intensity;
    this.flash = { life: 0, maxLife, startIntensity: intensity };
  }

  public clearAll(): void {
    for (const debris of this.paperDebrisList) {
      this.scene.remove(debris.mesh);
      debris.mesh.geometry.dispose();
    }
    this.paperDebrisList = [];
    this.sparkParticles = [];

    for (const p of this.crumblePieces) {
      this.scene.remove(p.mesh);
      p.mesh.geometry.dispose();
    }
    this.crumblePieces = [];

    for (const ring of this.blurRings) {
      this.scene.remove(ring.mesh);
      (ring.mesh.material as THREE.Material).dispose();
    }
    this.blurRings = [];

    this.flashLight.intensity = 0;
    this.flash = null;

    for (const fb of this.explosionFireballs) {
      this.scene.remove(fb.mesh);
      (fb.mesh.material as THREE.Material).dispose();
    }
    this.explosionFireballs = [];

    for (const sw of this.explosionShockwaves) {
      this.scene.remove(sw.mesh);
      (sw.mesh.material as THREE.Material).dispose();
    }
    this.explosionShockwaves = [];

    for (const sp of this.explosionSmokePuffs) {
      this.scene.remove(sp.mesh);
      (sp.mesh.material as THREE.Material).dispose();
    }
    this.explosionSmokePuffs = [];

    for (const sc of this.explosionScorchMarks) {
      this.scene.remove(sc.mesh);
      (sc.mesh.material as THREE.Material).dispose();
    }
    this.explosionScorchMarks = [];
  }
}
