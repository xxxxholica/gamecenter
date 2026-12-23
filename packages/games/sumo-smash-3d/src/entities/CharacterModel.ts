import * as THREE from 'three';

export interface CharacterColors {
  skinColor: number;
  mawashiColor: number;
  hairColor: number;
}

export class CharacterModel {
  public root: THREE.Group;

  private bodyGroup: THREE.Group;
  private torsoMesh: THREE.Mesh;
  private bellyMesh: THREE.Mesh;
  private headMesh: THREE.Mesh;
  private chonmageMesh: THREE.Mesh;
  private mawashiMesh: THREE.Mesh;

  private leftArmGroup: THREE.Group;
  private rightArmGroup: THREE.Group;
  private leftHandMesh: THREE.Mesh;
  private rightHandMesh: THREE.Mesh;

  private leftLegGroup: THREE.Group;
  private rightLegGroup: THREE.Group;

  private skinMat: THREE.MeshStandardMaterial;
  private mawashiMat: THREE.MeshStandardMaterial;
  private hairMat: THREE.MeshStandardMaterial;

  private animTimer: number = 0;

  constructor(colors: CharacterColors) {
    this.root = new THREE.Group();

    const skinMat = new THREE.MeshStandardMaterial({
      color: colors.skinColor,
      roughness: 0.65,
      metalness: 0.05,
    });
    this.skinMat = skinMat;

    const mawashiMat = new THREE.MeshStandardMaterial({
      color: colors.mawashiColor,
      roughness: 0.8,
      metalness: 0.1,
    });
    this.mawashiMat = mawashiMat;

    const hairMat = new THREE.MeshStandardMaterial({
      color: colors.hairColor,
      roughness: 0.4,
    });
    this.hairMat = hairMat;

    this.bodyGroup = new THREE.Group();
    this.bodyGroup.position.y = 0.9;
    this.root.add(this.bodyGroup);

    const torsoGeo = new THREE.CylinderGeometry(0.55, 0.48, 0.7, 16);
    this.torsoMesh = new THREE.Mesh(torsoGeo, skinMat);
    this.torsoMesh.position.y = 0.35;
    this.torsoMesh.castShadow = true;
    this.bodyGroup.add(this.torsoMesh);

    const bellyGeo = new THREE.SphereGeometry(0.58, 16, 16);
    bellyGeo.scale(1.0, 0.8, 1.15);
    this.bellyMesh = new THREE.Mesh(bellyGeo, skinMat);
    this.bellyMesh.position.set(0, 0.15, 0.15);
    this.bellyMesh.castShadow = true;
    this.bodyGroup.add(this.bellyMesh);

    const mawashiGeo = new THREE.CylinderGeometry(0.56, 0.52, 0.36, 16);
    this.mawashiMesh = new THREE.Mesh(mawashiGeo, mawashiMat);
    this.mawashiMesh.position.y = -0.05;
    this.mawashiMesh.castShadow = true;
    this.bodyGroup.add(this.mawashiMesh);

    const tareGeo = new THREE.BoxGeometry(0.3, 0.4, 0.08);
    const tareMesh = new THREE.Mesh(tareGeo, mawashiMat);
    tareMesh.position.set(0, -0.22, 0.54);
    tareMesh.castShadow = true;
    this.bodyGroup.add(tareMesh);

    const headGeo = new THREE.SphereGeometry(0.3, 16, 16);
    this.headMesh = new THREE.Mesh(headGeo, skinMat);
    this.headMesh.position.set(0, 0.82, 0.05);
    this.headMesh.castShadow = true;
    this.bodyGroup.add(this.headMesh);

    const chonmageGeo = new THREE.SphereGeometry(0.18, 12, 12);
    chonmageGeo.scale(0.8, 0.4, 1.4);
    this.chonmageMesh = new THREE.Mesh(chonmageGeo, hairMat);
    this.chonmageMesh.position.set(0, 0.28, -0.08);
    this.chonmageMesh.rotation.x = -0.3;
    this.headMesh.add(this.chonmageMesh);

    this.leftArmGroup = new THREE.Group();
    this.leftArmGroup.position.set(-0.62, 0.55, 0);
    this.bodyGroup.add(this.leftArmGroup);

    const armGeo = new THREE.CylinderGeometry(0.16, 0.14, 0.55, 12);
    const leftArmMesh = new THREE.Mesh(armGeo, skinMat);
    leftArmMesh.position.y = -0.25;
    leftArmMesh.castShadow = true;
    this.leftArmGroup.add(leftArmMesh);

    const handGeo = new THREE.BoxGeometry(0.20, 0.25, 0.09);
    this.leftHandMesh = new THREE.Mesh(handGeo, skinMat);
    this.leftHandMesh.position.set(0, -0.55, 0);
    this.leftHandMesh.castShadow = true;
    this.leftArmGroup.add(this.leftHandMesh);

    this.rightArmGroup = new THREE.Group();
    this.rightArmGroup.position.set(0.62, 0.55, 0);
    this.bodyGroup.add(this.rightArmGroup);

    const rightArmMesh = new THREE.Mesh(armGeo, skinMat);
    rightArmMesh.position.y = -0.25;
    rightArmMesh.castShadow = true;
    this.rightArmGroup.add(rightArmMesh);

    this.rightHandMesh = new THREE.Mesh(handGeo, skinMat);
    this.rightHandMesh.position.set(0, -0.55, 0);
    this.rightHandMesh.castShadow = true;
    this.rightArmGroup.add(this.rightHandMesh);

    const legGeo = new THREE.CylinderGeometry(0.24, 0.18, 0.65, 12);

    this.leftLegGroup = new THREE.Group();
    this.leftLegGroup.position.set(-0.35, -0.2, 0);
    this.bodyGroup.add(this.leftLegGroup);

    const leftLegMesh = new THREE.Mesh(legGeo, skinMat);
    leftLegMesh.position.y = -0.32;
    leftLegMesh.castShadow = true;
    this.leftLegGroup.add(leftLegMesh);

    this.rightLegGroup = new THREE.Group();
    this.rightLegGroup.position.set(0.35, -0.2, 0);
    this.bodyGroup.add(this.rightLegGroup);

    const rightLegMesh = new THREE.Mesh(legGeo, skinMat);
    rightLegMesh.position.y = -0.32;
    rightLegMesh.castShadow = true;
    this.rightLegGroup.add(rightLegMesh);
  }

  public setColors(colors: CharacterColors): void {
    this.skinMat.color.setHex(colors.skinColor);
    this.mawashiMat.color.setHex(colors.mawashiColor);
    this.hairMat.color.setHex(colors.hairColor);
  }

  public updateAnimation(
    dt: number,
    state: 'idle' | 'walk' | 'harite' | 'buchikamashi_charge' | 'buchikamashi_rush' | 'grab_attempt' | 'grab_holding' | 'throw' | 'grabbed' | 'hit',
    stateProgress: number = 0,
    chargeProgress: number = 0,
    hariteArm: 'left' | 'right' = 'right'
  ) {
    this.animTimer += dt;

    this.resetPose();

    switch (state) {
      case 'idle':
        this.animateIdle();
        break;
      case 'walk':
        this.animateWalk();
        break;
      case 'harite':
        this.animateHarite(stateProgress, hariteArm);
        break;
      case 'buchikamashi_charge':
        this.animateBuchikamashiCharge(chargeProgress);
        break;
      case 'buchikamashi_rush':
        this.animateBuchikamashiRush();
        break;
      case 'grab_attempt':
        this.animateGrabAttempt(stateProgress);
        break;
      case 'grab_holding':
        this.animateGrabHolding();
        break;
      case 'throw':
        this.animateThrow(stateProgress);
        break;
      case 'grabbed':
        this.animateGrabbed();
        break;
      case 'hit':
        this.animateHit(stateProgress);
        break;
    }
  }

  private resetPose() {
    this.bodyGroup.position.y = 0.9;
    this.bodyGroup.rotation.set(0, 0, 0);

    this.leftArmGroup.position.set(-0.62, 0.55, 0);
    this.rightArmGroup.position.set(0.62, 0.55, 0);
    this.leftArmGroup.rotation.set(0, 0, 0.2);
    this.rightArmGroup.rotation.set(0, 0, -0.2);

    this.leftHandMesh.rotation.set(0, 0, 0);
    this.rightHandMesh.rotation.set(0, 0, 0);
    this.leftHandMesh.scale.set(1, 1, 1);
    this.rightHandMesh.scale.set(1, 1, 1);

    this.leftLegGroup.rotation.set(0, 0, 0);
    this.rightLegGroup.rotation.set(0, 0, 0);

    this.torsoMesh.rotation.set(0, 0, 0);
    this.headMesh.rotation.set(0, 0, 0);
  }

  private animateIdle() {
    const breath = Math.sin(this.animTimer * 3.0) * 0.04;
    this.bodyGroup.position.y = 0.85 + breath;
    this.leftArmGroup.rotation.x = 0.4;
    this.rightArmGroup.rotation.x = 0.4;
    this.leftArmGroup.rotation.z = 0.3;
    this.rightArmGroup.rotation.z = -0.3;
  }

  private animateWalk() {
    const walkCycle = this.animTimer * 22.0;
    const sway = Math.sin(walkCycle) * 0.14;
    this.bodyGroup.rotation.z = sway;
    this.bodyGroup.position.y = 0.85 + Math.abs(Math.cos(walkCycle)) * 0.08;

    this.leftLegGroup.rotation.x = Math.sin(walkCycle) * 0.55;
    this.rightLegGroup.rotation.x = -Math.sin(walkCycle) * 0.55;

    this.leftArmGroup.rotation.x = -Math.sin(walkCycle) * 0.45 + 0.3;
    this.rightArmGroup.rotation.x = Math.sin(walkCycle) * 0.45 + 0.3;
  }

  private animateHarite(progress: number, armSide: 'left' | 'right' = 'right') {
    // 腰・マワシがぶれないよう bodyGroup.rotation.y は固定し、肩と掌底の突き出しのみで打撃を表現する
    let strike = 0;
    if (progress < 0.35) {
      const p = progress / 0.35;
      strike = Math.sin(p * Math.PI * 0.5);
    } else if (progress < 0.6) {
      const p = (progress - 0.35) / 0.25;
      strike = 1.0 + Math.sin(p * Math.PI) * 0.04;
    } else {
      const p = (progress - 0.6) / 0.4;
      strike = 1.0 - Math.sin(p * Math.PI * 0.5);
    }

    this.bodyGroup.position.y = 0.76;
    this.bodyGroup.rotation.x = 0.26;
    this.bodyGroup.rotation.y = 0;

    const sideSign = armSide === 'right' ? 1 : -1;
    this.torsoMesh.rotation.y = -sideSign * 0.05 * strike;

    if (armSide === 'right') {
      this.rightLegGroup.rotation.x = 0.28;
      this.leftLegGroup.rotation.x = -0.26;
    } else {
      this.leftLegGroup.rotation.x = 0.28;
      this.rightLegGroup.rotation.x = -0.26;
    }

    const strikeArm = armSide === 'right' ? this.rightArmGroup : this.leftArmGroup;
    const strikeHand = armSide === 'right' ? this.rightHandMesh : this.leftHandMesh;

    strikeArm.position.z = strike * 0.48;
    strikeArm.position.x = sideSign * (0.62 - strike * 0.3);
    strikeArm.position.y = 0.55 + strike * 0.08;

    strikeArm.rotation.x = 1.57 * strike;
    strikeArm.rotation.y = -sideSign * 0.15 * strike;
    strikeArm.rotation.z = sideSign * 0.08 * strike;

    strikeHand.rotation.x = (Math.PI * 0.5) * strike;
    const handScale = 1.0 + strike * 0.2;
    strikeHand.scale.set(handScale, handScale, handScale);

    const recoilArm = armSide === 'right' ? this.leftArmGroup : this.rightArmGroup;
    const recoilHand = armSide === 'right' ? this.leftHandMesh : this.rightHandMesh;
    const oppSign = -sideSign;

    recoilArm.position.z = -0.16 * strike;
    recoilArm.position.x = oppSign * (0.62 - strike * 0.12);
    recoilArm.rotation.x = 0.65 + strike * 0.25;
    recoilArm.rotation.y = oppSign * 0.35 * strike;
    recoilArm.rotation.z = oppSign * 0.3;
    recoilHand.rotation.x = 0;
  }

  private animateBuchikamashiCharge(chargeProgress: number) {
    const tremble = (Math.random() - 0.5) * 0.05 * chargeProgress;
    this.bodyGroup.position.y = 0.65 - chargeProgress * 0.15 + tremble;
    this.bodyGroup.rotation.x = 0.55 + chargeProgress * 0.2;
    this.bodyGroup.rotation.z = tremble;

    this.leftArmGroup.rotation.x = -0.6 - chargeProgress * 0.4;
    this.rightArmGroup.rotation.x = -0.6 - chargeProgress * 0.4;
    this.leftLegGroup.rotation.x = -0.4;
    this.rightLegGroup.rotation.x = 0.4;
  }

  private animateBuchikamashiRush() {
    this.bodyGroup.position.y = 0.6;
    this.bodyGroup.rotation.x = 0.95;
    this.leftArmGroup.rotation.x = -0.8;
    this.rightArmGroup.rotation.x = -0.8;
  }

  private animateHit(progress: number) {
    const recoil = Math.sin(progress * Math.PI);
    this.bodyGroup.rotation.x = -0.7 * recoil;
    this.bodyGroup.position.y = 0.9 + recoil * 0.2;
    this.leftArmGroup.rotation.x = -0.8 * recoil;
    this.rightArmGroup.rotation.x = -0.8 * recoil;
  }

  private animateGrabAttempt(progress: number) {
    const reach = Math.sin(progress * Math.PI);
    this.bodyGroup.position.y = 0.74 - reach * 0.05;
    this.bodyGroup.rotation.x = 0.32 + reach * 0.12;

    this.leftArmGroup.position.set(-0.55 + reach * 0.15, 0.55, reach * 0.45);
    this.rightArmGroup.position.set(0.55 - reach * 0.15, 0.55, reach * 0.45);
    this.leftArmGroup.rotation.set(1.45 * reach, -0.35 * reach, 0.35 * reach);
    this.rightArmGroup.rotation.set(1.45 * reach, 0.35 * reach, -0.35 * reach);

    this.leftHandMesh.rotation.x = (Math.PI * 0.4) * reach;
    this.rightHandMesh.rotation.x = (Math.PI * 0.4) * reach;
  }

  private animateGrabHolding() {
    const grappleTremble = Math.sin(this.animTimer * 18.0) * 0.015;
    this.bodyGroup.position.y = 0.76 + grappleTremble;
    this.bodyGroup.rotation.x = 0.22;
    this.bodyGroup.rotation.z = grappleTremble * 0.8;

    this.leftArmGroup.position.set(-0.38, 0.52, 0.48);
    this.rightArmGroup.position.set(0.38, 0.52, 0.48);
    this.leftArmGroup.rotation.set(1.25, 0.4, -0.45);
    this.rightArmGroup.rotation.set(1.25, -0.4, 0.45);

    this.leftLegGroup.rotation.x = 0.25;
    this.rightLegGroup.rotation.x = -0.25;
  }

  private animateThrow(progress: number) {
    if (progress < 0.4) {
      const p = progress / 0.4;
      this.bodyGroup.position.y = 0.72 - p * 0.1;
      this.bodyGroup.rotation.y = -0.75 * p;
      this.bodyGroup.rotation.x = 0.25;
      this.rightArmGroup.position.set(0.4, 0.65, 0.4);
      this.rightArmGroup.rotation.set(1.6 + p * 0.4, -0.5, 0.4);
      this.leftArmGroup.rotation.set(0.8, 0.6, -0.5);
    } else if (progress < 0.7) {
      const p = (progress - 0.4) / 0.3;
      this.bodyGroup.position.y = 0.62 + p * 0.1;
      this.bodyGroup.rotation.y = -0.75 + p * 1.5;
      this.bodyGroup.rotation.x = 0.25 + p * 0.45;
      this.rightArmGroup.position.set(0.2, 0.5, 0.5);
      this.rightArmGroup.rotation.set(2.0 + p * 0.5, 0.2, -0.3);
      this.leftArmGroup.rotation.set(0.5, -0.5, 0.3);
    } else {
      const p = (progress - 0.7) / 0.3;
      this.bodyGroup.position.y = 0.72 + p * 0.15;
      this.bodyGroup.rotation.y = 0.75 * (1 - p);
      this.bodyGroup.rotation.x = 0.7 * (1 - p * 0.7);
    }
  }

  private animateGrabbed() {
    const struggle = Math.sin(this.animTimer * 16.0) * 0.08;
    this.bodyGroup.position.y = 0.96 + Math.abs(struggle) * 0.04;
    this.bodyGroup.rotation.x = -0.18 + struggle * 0.4;
    this.bodyGroup.rotation.z = struggle * 0.8;

    this.leftArmGroup.rotation.set(0.6 + struggle, 0.2, 0.6);
    this.rightArmGroup.rotation.set(0.6 - struggle, -0.2, -0.6);

    this.leftLegGroup.rotation.x = -0.3 + struggle * 1.2;
    this.rightLegGroup.rotation.x = 0.3 - struggle * 1.2;
  }
}
