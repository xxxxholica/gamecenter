import * as THREE from 'three';

export class TeacherProjectile {
  public mesh: THREE.Group;
  public velocity: THREE.Vector3;
  public isDead: boolean = false;
  public boundingBox: THREE.Box3 = new THREE.Box3();

  private static bookGeo: THREE.BoxGeometry | null = null;
  private static bookMat: THREE.MeshStandardMaterial | null = null;
  private static spineMat: THREE.MeshStandardMaterial | null = null;

  constructor(startPos: THREE.Vector3) {
    this.mesh = new THREE.Group();

    if (!TeacherProjectile.bookGeo) {
      TeacherProjectile.bookGeo = new THREE.BoxGeometry(0.8, 0.1, 0.6);
      TeacherProjectile.bookMat = new THREE.MeshStandardMaterial({
        color: 0x1b5e20,
        roughness: 0.5,
      });
      TeacherProjectile.spineMat = new THREE.MeshStandardMaterial({
        color: 0xffd54f,
        metalness: 0.6,
      });
    }

    const book = new THREE.Mesh(TeacherProjectile.bookGeo!, TeacherProjectile.bookMat!);
    this.mesh.add(book);

    const clip = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.12, 0.1), TeacherProjectile.spineMat!);
    clip.position.set(0, 0, -0.26);
    this.mesh.add(clip);

    this.mesh.position.copy(startPos);
    this.mesh.position.y = 1.4; // 先生の胸の高さに合わせて発射高度を固定する

    // プレイヤー（-Z 進行）へ向かう +Z 速度で、相対速度により急接近させる
    this.velocity = new THREE.Vector3(0, 0, 20.0);

    this.updateBoundingBox();
  }

  public update(dt: number, playerZ: number): void {
    if (this.isDead) return;

    this.mesh.position.z += this.velocity.z * dt;

    this.mesh.rotation.x += 18 * dt;
    this.mesh.rotation.y += 6 * dt;

    this.updateBoundingBox();

    if (this.mesh.position.z > playerZ + 15) {
      this.isDead = true;
    }
  }

  private updateBoundingBox(): void {
    const p = this.mesh.position;
    this.boundingBox.min.set(p.x - 0.45, p.y - 0.35, p.z - 0.45);
    this.boundingBox.max.set(p.x + 0.45, p.y + 0.35, p.z + 0.45);
  }
}
