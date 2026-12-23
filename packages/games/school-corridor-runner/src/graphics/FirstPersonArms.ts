import * as THREE from 'three';

/** カメラの子要素として配置する一人称視点の手元アームと投擲モーション。 */
export class FirstPersonArms {
  public group: THREE.Group;

  private leftArmGroup: THREE.Group;
  private leftForearm: THREE.Mesh;
  private leftHand: THREE.Mesh;
  private leftBook: THREE.Group;

  private rightArmGroup: THREE.Group;
  private rightForearm: THREE.Mesh;
  private rightHand: THREE.Mesh;
  private rightShurikenCard: THREE.Mesh;
  private rightThrowBook: THREE.Group;

  private readonly LEFT_BASE_POS = new THREE.Vector3(-0.36, -0.28, -0.56);
  private readonly RIGHT_BASE_POS = new THREE.Vector3(0.36, -0.28, -0.56);

  private shurikenTimer: number = 0;
  private readonly SHURIKEN_DURATION = 0.18;

  private bombTimer: number = 0;
  private readonly BOMB_DURATION = 0.42;

  private reloadTimer: number = 0;
  private readonly RELOAD_DURATION = 0.32;

  private slideProgress: number = 0;
  private jumpProgress: number = 0;
  private crashProgress: number = 0;
  private isCrashed: boolean = false;

  constructor() {
    this.group = new THREE.Group();

    const uniformMat = new THREE.MeshLambertMaterial({ color: 0x12173d });
    const shirtMat = new THREE.MeshLambertMaterial({ color: 0xf5f5f5 });
    const skinMat = new THREE.MeshLambertMaterial({ color: 0xffdfba });
    const bookCoverMat = new THREE.MeshLambertMaterial({ color: 0x9b111e });
    const bookPageMat = new THREE.MeshLambertMaterial({ color: 0xfffde7 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xffd700, metalness: 0.8, roughness: 0.2 });
    const cardMat = new THREE.MeshLambertMaterial({ color: 0xff4081 });

    this.leftArmGroup = new THREE.Group();
    this.leftArmGroup.position.copy(this.LEFT_BASE_POS);

    const sleeveGeo = new THREE.BoxGeometry(0.16, 0.16, 0.48);
    this.leftForearm = new THREE.Mesh(sleeveGeo, uniformMat);
    this.leftForearm.position.set(0, 0, 0.15);
    this.leftForearm.rotation.set(-0.25, 0.35, -0.15);
    this.leftArmGroup.add(this.leftForearm);

    const cuffGeo = new THREE.BoxGeometry(0.15, 0.15, 0.05);
    const leftCuff = new THREE.Mesh(cuffGeo, shirtMat);
    leftCuff.position.set(0, 0, -0.25);
    this.leftForearm.add(leftCuff);

    const handGeo = new THREE.BoxGeometry(0.14, 0.13, 0.16);
    this.leftHand = new THREE.Mesh(handGeo, skinMat);
    this.leftHand.position.set(0, -0.02, -0.34);
    this.leftForearm.add(this.leftHand);

    this.leftBook = new THREE.Group();
    this.leftBook.position.set(0.08, 0.04, -0.36);
    this.leftBook.rotation.set(0.2, -0.4, 0.25);

    const coverTop = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.015, 0.42), bookCoverMat);
    coverTop.position.y = 0.07;
    this.leftBook.add(coverTop);

    const coverBottom = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.015, 0.42), bookCoverMat);
    coverBottom.position.y = -0.07;
    this.leftBook.add(coverBottom);

    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.15, 0.42), bookCoverMat);
    spine.position.x = -0.155;
    this.leftBook.add(spine);

    const pages = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.12, 0.40), bookPageMat);
    pages.position.set(0.005, 0, 0);
    this.leftBook.add(pages);

    const emblem = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.005, 0.16), goldMat);
    emblem.position.set(0, 0.08, 0);
    this.leftBook.add(emblem);

    this.leftForearm.add(this.leftBook);
    this.group.add(this.leftArmGroup);

    this.rightArmGroup = new THREE.Group();
    this.rightArmGroup.position.copy(this.RIGHT_BASE_POS);

    this.rightForearm = new THREE.Mesh(sleeveGeo, uniformMat);
    this.rightForearm.position.set(0, 0, 0.15);
    this.rightForearm.rotation.set(-0.25, -0.35, 0.15);
    this.rightArmGroup.add(this.rightForearm);

    const rightCuff = new THREE.Mesh(cuffGeo, shirtMat);
    rightCuff.position.set(0, 0, -0.25);
    this.rightForearm.add(rightCuff);

    this.rightHand = new THREE.Mesh(handGeo, skinMat);
    this.rightHand.position.set(0, -0.02, -0.34);
    this.rightForearm.add(this.rightHand);

    const cardGeo = new THREE.BoxGeometry(0.14, 0.01, 0.22);
    this.rightShurikenCard = new THREE.Mesh(cardGeo, cardMat);
    this.rightShurikenCard.position.set(0, 0.06, 0);
    this.rightShurikenCard.rotation.set(0.3, 0.2, -0.4);
    this.rightShurikenCard.visible = false;
    this.rightHand.add(this.rightShurikenCard);

    this.rightThrowBook = this.leftBook.clone(true);
    this.rightThrowBook.position.set(0, 0.06, 0);
    this.rightThrowBook.rotation.set(0, 0, 0);
    this.rightThrowBook.visible = false;
    this.rightHand.add(this.rightThrowBook);

    this.group.add(this.rightArmGroup);
  }

  public triggerShuriken(): void {
    this.shurikenTimer = this.SHURIKEN_DURATION;
    this.rightShurikenCard.visible = true;
  }

  public triggerBombThrow(remainingStock: number): void {
    this.bombTimer = this.BOMB_DURATION;
    this.rightThrowBook.visible = true;
    this.leftBook.visible = false;

    if (remainingStock > 0) {
      setTimeout(() => {
        if (!this.isCrashed) {
          this.reloadTimer = this.RELOAD_DURATION;
          this.leftBook.visible = true;
        }
      }, 250);
    }
  }

  public triggerCrash(): void {
    this.isCrashed = true;
    this.crashProgress = 0;
  }

  public reset(): void {
    this.shurikenTimer = 0;
    this.bombTimer = 0;
    this.reloadTimer = 0;
    this.slideProgress = 0;
    this.jumpProgress = 0;
    this.crashProgress = 0;
    this.isCrashed = false;

    this.leftBook.visible = true;
    this.rightThrowBook.visible = false;
    this.rightShurikenCard.visible = false;

    this.leftArmGroup.position.copy(this.LEFT_BASE_POS);
    this.leftArmGroup.rotation.set(0, 0, 0);
    this.rightArmGroup.position.copy(this.RIGHT_BASE_POS);
    this.rightArmGroup.rotation.set(0, 0, 0);
  }

  public update(
    dt: number,
    runCycle: number,
    speed: number,
    isSliding: boolean,
    isJumping: boolean,
    bombStock: number
  ): void {
    if (this.isCrashed) {
      this.crashProgress = Math.min(1.0, this.crashProgress + dt * 4.0);
      this.leftArmGroup.position.y -= dt * 3.5;
      this.leftArmGroup.position.x -= dt * 2.0;
      this.leftArmGroup.rotation.z -= dt * 6.0;

      this.rightArmGroup.position.y -= dt * 4.0;
      this.rightArmGroup.position.x += dt * 2.5;
      this.rightArmGroup.rotation.z += dt * 7.0;
      return;
    }

    if (this.bombTimer <= 0 && this.reloadTimer <= 0) {
      this.leftBook.visible = bombStock > 0;
    }

    const targetSlide = isSliding ? 1.0 : 0.0;
    this.slideProgress += (targetSlide - this.slideProgress) * Math.min(1.0, dt * 16);

    const targetJump = isJumping ? 1.0 : 0.0;
    this.jumpProgress += (targetJump - this.jumpProgress) * Math.min(1.0, dt * 12);

    const bobIntensity = Math.min(1.2, speed / 35);
    const bobY = Math.abs(Math.sin(runCycle * 2)) * 0.024 * bobIntensity;
    const bobX = Math.cos(runCycle) * 0.016 * bobIntensity;

    const leftTarget = this.LEFT_BASE_POS.clone();
    leftTarget.x += bobX * 0.6;
    leftTarget.y += bobY - this.slideProgress * 0.18 + this.jumpProgress * 0.06;
    leftTarget.z += Math.sin(runCycle) * 0.02 * bobIntensity - this.slideProgress * 0.15;

    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      const progress = 1.0 - (this.reloadTimer / this.RELOAD_DURATION);
      leftTarget.y -= (1.0 - progress) * 0.35;
    }

    this.leftArmGroup.position.copy(leftTarget);
    this.leftArmGroup.rotation.x = this.slideProgress * 0.45 - this.jumpProgress * 0.2;
    this.leftArmGroup.rotation.y = this.slideProgress * 0.2;

    const rightTarget = this.RIGHT_BASE_POS.clone();
    rightTarget.x -= bobX * 0.8;
    rightTarget.y += -bobY - this.slideProgress * 0.18 + this.jumpProgress * 0.06;
    rightTarget.z += -Math.sin(runCycle) * 0.06 * bobIntensity - this.slideProgress * 0.15;

    if (this.shurikenTimer > 0) {
      this.shurikenTimer -= dt;
      const p = 1.0 - (this.shurikenTimer / this.SHURIKEN_DURATION);
      const punchZ = Math.sin(p * Math.PI) * 0.32;
      rightTarget.z -= punchZ;
      rightTarget.x -= punchZ * 0.3;
      rightTarget.y += punchZ * 0.15;

      this.rightArmGroup.rotation.x = -punchZ * 1.5;
      this.rightArmGroup.rotation.y = punchZ * 0.8;

      if (this.shurikenTimer <= 0) {
        this.rightShurikenCard.visible = false;
      }
    }
    else if (this.bombTimer > 0) {
      // 0〜0.35: 振りかぶり / 0.35〜0.75: 投擲（0.45 で離す） / 0.75〜1: 復帰
      this.bombTimer -= dt;
      const p = 1.0 - (this.bombTimer / this.BOMB_DURATION);

      if (p < 0.35) {
        const backP = p / 0.35;
        rightTarget.x += backP * 0.12;
        rightTarget.y += backP * 0.22;
        rightTarget.z += backP * 0.18;
        this.rightArmGroup.rotation.x = backP * 0.7;
        this.rightArmGroup.rotation.z = -backP * 0.35;
      } else if (p < 0.75) {
        const throwP = (p - 0.35) / 0.4;
        rightTarget.x -= throwP * 0.25;
        rightTarget.y -= throwP * 0.15;
        rightTarget.z -= throwP * 0.45;
        this.rightArmGroup.rotation.x = -throwP * 1.2;
        this.rightArmGroup.rotation.y = throwP * 0.5;

        if (p > 0.45) {
          this.rightThrowBook.visible = false;
        }
      } else {
        const returnP = (p - 0.75) / 0.25;
        this.rightThrowBook.visible = false;
        rightTarget.lerp(this.RIGHT_BASE_POS, returnP);
        this.rightArmGroup.rotation.set(0, 0, 0);
      }
    } else {
      this.rightArmGroup.rotation.x = this.slideProgress * 0.45 - this.jumpProgress * 0.2;
      this.rightArmGroup.rotation.y = -this.slideProgress * 0.2;
    }

    this.rightArmGroup.position.copy(rightTarget);
  }
}
