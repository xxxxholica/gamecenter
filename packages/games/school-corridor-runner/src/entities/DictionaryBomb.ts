import * as THREE from 'three';
import {
  createDictionaryCoverTexture,
  createBookPagesTexture,
} from '../graphics/Textures';

export class DictionaryBomb {
  public mesh: THREE.Mesh;
  public velocity: THREE.Vector3;
  public isExploded: boolean = false;
  private readonly GRAVITY = -32;
  public blastRadius: number = 4.8;

  public boundingBox: THREE.Box3 = new THREE.Box3();

  private static bombGeo: THREE.BoxGeometry | null = null;
  private static bombMaterials: THREE.Material[] | null = null;

  constructor(startPos: THREE.Vector3, forwardSpeed: number) {
    if (!DictionaryBomb.bombGeo) {
      DictionaryBomb.bombGeo = new THREE.BoxGeometry(1.0, 0.35, 1.2);
    }
    if (!DictionaryBomb.bombMaterials) {
      const coverTex = createDictionaryCoverTexture();
      const pagesTex = createBookPagesTexture();

      const coverMat = new THREE.MeshStandardMaterial({
        map: coverTex,
        roughness: 0.3,
        metalness: 0.35,
      });

      const pagesMat = new THREE.MeshStandardMaterial({
        map: pagesTex,
        roughness: 0.7,
      });

      // BoxGeometry の面順: [右小口, 背表紙, 表紙, 裏表紙, 前小口, 後小口]
      DictionaryBomb.bombMaterials = [
        pagesMat,
        coverMat,
        coverMat,
        coverMat,
        pagesMat,
        pagesMat,
      ];
    }

    this.mesh = new THREE.Mesh(DictionaryBomb.bombGeo, DictionaryBomb.bombMaterials);
    this.mesh.position.copy(startPos);
    if (startPos.y === undefined || isNaN(startPos.y)) {
      this.mesh.position.y = 1.4;
    }

    this.velocity = new THREE.Vector3(
      0,
      10.5,
      -(forwardSpeed + 42)
    );

    this.updateBoundingBox();
  }

  public update(dt: number): boolean {
    if (this.isExploded) return true;

    this.velocity.y += this.GRAVITY * dt;

    this.mesh.position.x += this.velocity.x * dt;
    this.mesh.position.y += this.velocity.y * dt;
    this.mesh.position.z += this.velocity.z * dt;

    this.mesh.rotation.x += 16 * dt;
    this.mesh.rotation.z += 6 * dt;

    this.updateBoundingBox();

    if (this.mesh.position.y <= 0.35) {
      this.mesh.position.y = 0.35;
      this.isExploded = true;
      return true;
    }

    return false;
  }

  private updateBoundingBox(): void {
    const p = this.mesh.position;
    this.boundingBox.min.set(p.x - 0.7, p.y - 0.4, p.z - 0.7);
    this.boundingBox.max.set(p.x + 0.7, p.y + 0.4, p.z + 0.7);
  }
}
