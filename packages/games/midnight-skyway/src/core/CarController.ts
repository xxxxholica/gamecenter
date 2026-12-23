import * as THREE from 'three';
import { CarBase } from '../models/CarBase';
import { readPad } from '../../../../shared/arcadePad';

export interface DriveInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
}

export type CameraMode = 'chase' | 'hood' | 'cockpit' | 'orbit';

export class CarController {
  public car: CarBase;
  public position: THREE.Vector3;
  public rotationY: number = 0;

  public speed: number = 0; // 単位: m/s
  public canDrive: boolean = true; // カウントダウン中などに TimeAttackManager から制御する
  public maxSpeed: number = 38.0; // 約137 km/h（基準車の最高速）
  public maxReverseSpeed: number = 10.0; // 約36 km/h
  public acceleration: number = 14.0; // 単位: m/s^2
  public braking: number = 8.0; // 急停車しすぎないよう弱めに設定 (m/s^2)
  public dragCoeff: number = 0.985;
  public currentSteerAngle: number = 0; // 単位: rad
  public maxSteerAngle: number = 0.55;

  public bodyRoll: number = 0;
  public bodyPitch: number = 0;

  public isDrifting: boolean = false;
  public driftDirection: number = 0; // -1: 右、1: 左
  public driftFactor: number = 0; // 0.0（グリップ）〜 1.0（ドリフト）
  public slipAngle: number = 0; // 車体の向きと進行方向の差 (rad)
  public velocityHeading: number = 0;

  // 競技コースのマップ側で有効化した場合のみ使用する
  public driftBoostEnabled: boolean = false;
  public driftScore: number = 0; // 確定済みのドリフトスコア
  public driftChain: number = 0; // 進行中のドリフトスコア（正常終了時に確定）
  public driftChainTime: number = 0;
  public boostTimer: number = 0;
  public boostMax: number = 1; // メーター表示用の現在ブースト上限時間
  /** ドリフト確定時に獲得ポイントとブースト秒数を通知する。 */
  public onDriftBanked: ((points: number, boostSec: number) => void) | null = null;

  /** 設定時は自動運転に切り替わる（steer は -1..1、+ が +rotationY 方向）。 */
  public autopilot: { steer: number; throttle: boolean; brake: boolean } | null = null;

  // マップ側が設定する路面勾配 (rad)。サスペンション姿勢に加算される
  public groundPitch: number = 0;

  public cameraMode: CameraMode = 'chase';

  /** メニュー操作中は true を返しパッド入力を無効化する（main.ts から設定）。 */
  public padBlocked: () => boolean = () => false;

  private inputs: DriveInputState = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    handbrake: false,
  };

  private keydownHandler: (e: KeyboardEvent) => void;
  private keyupHandler: (e: KeyboardEvent) => void;

  constructor(car: CarBase) {
    this.car = car;
    this.car.initSuspension();
    this.position = new THREE.Vector3(0, 0, 0);
    this.applyCarSpecs();

    this.keydownHandler = this.onKeyDown.bind(this);
    this.keyupHandler = this.onKeyUp.bind(this);
    this.bindInputs();
  }

  public setCar(car: CarBase): void {
    this.car = car;
    this.car.initSuspension();
    this.applyCarSpecs();
  }

  /** 車種クラスと重量に応じて最高速・加速・旋回性能を設定する（Azure: 軽量高速 / Crimson: バランス / Gold: 重量級）。 */
  public applyCarSpecs(): void {
    const name = this.car?.specs?.name?.toUpperCase() || '';
    if (name.includes('AZURE')) {
      this.maxSpeed = 42.0;       // ~151 km/h (最高速 ★★★★★)
      this.acceleration = 16.5;   // m/s^2 (加速力 ★★★★★)
      this.maxSteerAngle = 0.62;  // 旋回力 ★★★★★
      this.braking = 9.5;
    } else if (name.includes('CRIMSON')) {
      this.maxSpeed = 40.0;       // ~144 km/h (最高速 ★★★★☆)
      this.acceleration = 15.0;   // m/s^2
      this.maxSteerAngle = 0.56;  // 旋回力 ★★★★☆
      this.braking = 8.8;
    } else if (name.includes('GOLD')) {
      this.maxSpeed = 36.5;       // ~131 km/h (最高速 ★★★☆☆)
      this.acceleration = 12.5;   // m/s^2 (重量級の立ち上がり)
      this.maxSteerAngle = 0.46;  // 旋回力 ★★☆☆☆
      this.braking = 7.5;
    } else {
      this.maxSpeed = 38.0;
      this.acceleration = 14.0;
      this.maxSteerAngle = 0.55;
      this.braking = 8.0;
    }
  }

  public resetPosition(pos: THREE.Vector3, rotY: number = 0): void {
    this.position.copy(pos);
    this.rotationY = rotY;
    this.velocityHeading = rotY;
    this.speed = 0;
    this.currentSteerAngle = 0;
    this.bodyRoll = 0;
    this.bodyPitch = 0;
    this.isDrifting = false;
    this.driftDirection = 0;
    this.driftFactor = 0;
    this.slipAngle = 0;
    this.driftScore = 0;
    this.driftChain = 0;
    this.driftChainTime = 0;
    this.boostTimer = 0;
    this.autopilot = null;
    this.updateCarTransforms();
  }

  private bindInputs(): void {
    window.addEventListener('keydown', this.keydownHandler);
    window.addEventListener('keyup', this.keyupHandler);
  }

  // キーボード: W = 加速、A / D = ハンドル、Space = ハンドブレーキ(ドリフト)。矢印キーは使わない(減速のキーも無い)
  private onKeyDown(e: KeyboardEvent): void {
    switch (e.code) {
      case 'KeyW':
        this.inputs.forward = true;
        e.preventDefault();
        break;
      case 'KeyA':
        this.inputs.left = true;
        break;
      case 'KeyD':
        this.inputs.right = true;
        break;
      case 'Space':
        this.inputs.handbrake = true;
        e.preventDefault();
        break;
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    switch (e.code) {
      case 'KeyW':
        this.inputs.forward = false;
        break;
      case 'KeyA':
        this.inputs.left = false;
        break;
      case 'KeyD':
        this.inputs.right = false;
        break;
      case 'Space':
        this.inputs.handbrake = false;
        break;
    }
  }

  public update(delta: number): void {
    const dt = Math.min(delta, 0.05); // フレーム落ち時の物理破綻を防ぐため dt を上限クランプ

    // メニュー操作中はパッド入力を無視する（レバー左右: ハンドル、A: 加速、B: ハンドブレーキ）
    const pad = this.padBlocked() ? null : readPad();
    const inp: DriveInputState = {
      forward: this.inputs.forward || !!pad?.buttons[0],
      backward: this.inputs.backward,                      // 減速の操作は無い(オートパイロットだけが使う)
      left: this.inputs.left || !!pad?.left,
      right: this.inputs.right || !!pad?.right,
      handbrake: this.inputs.handbrake || !!pad?.buttons[1],
    };

    if (this.autopilot) {
      inp.forward = this.autopilot.throttle;
      inp.backward = this.autopilot.brake;
      inp.left = inp.right = inp.handbrake = false;
    }

    const isBraking = inp.backward || inp.handbrake;
    const steerIntent = inp.left ? 1 : (inp.right ? -1 : 0);

    if (!this.isDrifting && this.speed > 7.5 && steerIntent !== 0 && isBraking && Math.abs(this.currentSteerAngle) > 0.02) {
      this.isDrifting = true;
      this.driftDirection = steerIntent;
      this.velocityHeading = this.rotationY;
    }

    if (this.isDrifting) {
      if (this.speed < 5.0) {
        this.isDrifting = false;
      } else if (!isBraking) {
        // ブレーキ/ハンドブレーキを離した瞬間にドリフトを終了する仕様
        this.isDrifting = false;
      }
    }

    if (this.driftBoostEnabled) this.updateDriftScore(dt);

    const targetDriftFactor = this.isDrifting ? 1.0 : 0.0;
    this.driftFactor = THREE.MathUtils.lerp(this.driftFactor, targetDriftFactor, Math.min(1, (this.isDrifting ? 16.0 : 9.0) * dt));   // ドリフトに入るのは素早く

    const v = Math.abs(this.speed);
    const normalMaxSteer = Math.min(this.maxSteerAngle, Math.atan((2.45 * 14) / Math.max(v * v, 1)));
    // ドリフト中は、通常より大きく切れる(ただし、切れ角の上限の95%まで)
    const driftMaxSteer = Math.min(this.maxSteerAngle * 0.95, normalMaxSteer * 1.5);
    const effectiveMaxSteer = THREE.MathUtils.lerp(normalMaxSteer, driftMaxSteer, this.driftFactor);

    let targetSteer = 0;
    if (inp.left) targetSteer += effectiveMaxSteer;
    if (inp.right) targetSteer -= effectiveMaxSteer;

    if (this.autopilot) targetSteer = this.autopilot.steer * effectiveMaxSteer;

    const rate = targetSteer === 0 ? 16 : (this.isDrifting ? 11 : 9);
    this.currentSteerAngle = THREE.MathUtils.lerp(this.currentSteerAngle, targetSteer, Math.min(1, rate * dt));

    const vMax = this.boostTimer > 0 ? this.maxSpeed * 1.2 : this.maxSpeed;
    if (this.boostTimer > 0) {
      this.boostTimer = Math.max(0, this.boostTimer - dt);
      if (this.speed > 0 && this.speed < vMax && this.canDrive) this.speed = Math.min(vMax, this.speed + 11.0 * dt); // アクセル入力の有無にかかわらずブースト中は押し上げる
    }
    // 変速: 加速中にギアが上がると、一瞬だけ駆動が抜けて加速が鈍る(惰性で進む)
    const gearBefore = this.gearNum;
    this.syncGear();
    if (this.gearNum > gearBefore && inp.forward && this.speed > 0) this.shiftTimer = CarController.SHIFT_TIME;
    const shiftFactor = this.shiftTimer > 0 ? CarController.SHIFT_POWER : 1;
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    if (inp.forward) {
      if (this.speed < -0.1) {
        this.speed += this.braking * dt;
      } else {
        // 低中速の伸びを優先し、最高速付近で加速を緩める
        const powerFactor = Math.max(0.2, 1.0 - (this.speed / vMax) * 0.8);
        // ドリフト中も最高速でパワースライドできるよう出力をやや上げる
        const driftPowerFactor = this.isDrifting ? 1.05 : 1.0;
        this.speed += this.acceleration * powerFactor * driftPowerFactor * shiftFactor * dt;
        if (this.speed > vMax) this.speed -= (this.speed - vMax) * 0.35 * dt; // ブースト終了後や下り坂での最高速超過は急減速させず自然に戻す
      }
    } else if (inp.backward) {
      if (this.speed > 0.1) {
        // ドリフト中は速度を保ちやすくするため減速を弱くする
        const currentBraking = this.isDrifting ? 1.5 : this.braking;
        this.speed -= currentBraking * dt;
      } else {
        this.speed -= this.acceleration * 0.6 * dt;
        if (this.speed < -this.maxReverseSpeed) this.speed = -this.maxReverseSpeed;
      }
    } else {
      // ドリフト中の惰性減速を抑え、高速スライドを維持する
      const currentDrag = this.isDrifting ? 0.998 : this.dragCoeff;
      this.speed *= Math.pow(currentDrag, dt * 60);
      if (Math.abs(this.speed) < 0.05) this.speed = 0;
    }

    // ドリフト中のハンドブレーキ減速を最小限にし、スライドを持続させる
    if (inp.handbrake) {
      const handbrakeDecel = this.isDrifting ? 0.9995 : 0.97;
      this.speed *= Math.pow(handbrakeDecel, dt * 60);
    }

    // 横滑り角が大きいほど摩擦で減速させる
    if (this.isDrifting && this.speed > 0) this.speed -= 1.2 * Math.min(1, Math.abs(this.slipAngle) / 0.35) * dt;

    if (!this.canDrive) {
      this.speed = 0;
    }

    const wheelbase = 2.45;
    let turnAngularVel = (this.speed / wheelbase) * Math.sin(this.currentSteerAngle);

    if (this.driftFactor > 0.01) {
      // ドリフト中は向きが変わりやすい(オーバーステア)。曲がりやすさを強めにする
      const oversteerMultiplier = 1.0 + 0.7 * this.driftFactor;
      turnAngularVel *= oversteerMultiplier;

      // カウンターステア時に立て直しやすくするため旋回角速度を抑える
      const isCounterSteering = (this.driftDirection === 1 && inp.right) || (this.driftDirection === -1 && inp.left);
      if (isCounterSteering) {
        turnAngularVel *= 0.4;
      }
    }

    // 急スピン防止のため旋回角速度を制限（ドリフト中は小回りできるよう上限を上げる）
    const maxTurn = THREE.MathUtils.lerp(1.25, 1.6, this.driftFactor);
    turnAngularVel = THREE.MathUtils.clamp(turnAngularVel, -maxTurn, maxTurn);

    this.rotationY += turnAngularVel * dt;

    if (this.driftFactor > 0.01) {
      const followRate = inp.forward ? 2.5 : 3.2;
      let diff = this.rotationY - this.velocityHeading;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;

      // 速度維持と滑らかな弧のためスリップ角を約20度(0.35 rad)までに制限
      const maxSlip = 0.35;
      diff = THREE.MathUtils.clamp(diff, -maxSlip, maxSlip);

      this.velocityHeading += diff * Math.min(1, followRate * dt);
      this.slipAngle = this.rotationY - this.velocityHeading;
    } else {
      this.velocityHeading = this.rotationY;
      this.slipAngle = 0;
    }

    // ドリフト中は慣性方向を強く混ぜて外側へ滑らせる
    const actualMoveHeading = THREE.MathUtils.lerp(this.rotationY, this.velocityHeading, this.driftFactor * 0.90);
    const forwardX = Math.sin(actualMoveHeading);
    const forwardZ = Math.cos(actualMoveHeading);

    this.position.x += forwardX * this.speed * dt;
    this.position.z += forwardZ * this.speed * dt;

    const lateralAcc = turnAngularVel * this.speed;
    const maxRoll = this.isDrifting ? 0.10 : 0.07;
    const rollScale = this.isDrifting ? 0.008 : 0.006;
    const targetRoll = THREE.MathUtils.clamp(lateralAcc * rollScale, -maxRoll, maxRoll);
    const targetPitch = (inp.forward ? -0.025 : (inp.backward ? 0.035 : 0));

    this.bodyRoll = THREE.MathUtils.lerp(this.bodyRoll, targetRoll, 7.0 * dt);
    this.bodyPitch = THREE.MathUtils.lerp(this.bodyPitch, targetPitch, 8.0 * dt);

    this.updateCarTransforms();
    this.animateWheels(dt);
  }

  /** 進行中のドリフトを加点し、条件を満たして終了したら確定してブーストを付与する。 */
  private updateDriftScore(dt: number): void {
    if (this.isDrifting) {
      this.driftChainTime += dt;
      const combo = 1 + Math.min(2, this.driftChainTime * 0.5); // 4秒かけて倍率 1倍 → 3倍
      this.driftChain += Math.abs(this.speed) * Math.abs(this.slipAngle) * 20 * combo * dt;
    } else if (this.driftChainTime > 0) {
      if (this.driftChainTime >= 0.35 && this.driftChain >= 15 && this.speed > 8) {   // 短いドリフトでも、早めにポイントとして認める
        const points = Math.round(this.driftChain);
        const boostSec = Math.min(3.0, Math.max(0.9, 0.8 + this.driftChainTime * 0.6));
        this.driftScore += points;
        this.boostTimer = Math.min(4.5, this.boostTimer + boostSec);
        this.boostMax = Math.max(this.boostTimer, 0.6);
        this.onDriftBanked?.(points, boostSec);
      }
      this.driftChain = 0;
      this.driftChainTime = 0;
    }
  }

  /** 4輪の路面接地位置をワールド座標で返す（煙・タイヤ痕用）。 */
  public getTireContactPositions(): { rearLeft: THREE.Vector3; rearRight: THREE.Vector3; frontLeft: THREE.Vector3; frontRight: THREE.Vector3 } {
    const wheels = this.car.wheels;
    const groundY = this.position.y;

    const getPos = (index: number, fallbackOffset: THREE.Vector3): THREE.Vector3 => {
      const v = new THREE.Vector3();
      if (wheels && wheels[index]) {
        wheels[index].getWorldPosition(v);
        v.y = groundY;
      } else {
        v.copy(fallbackOffset).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.rotationY).add(this.position);
      }
      return v;
    };

    return {
      frontLeft: getPos(0, new THREE.Vector3(-0.65, 0, 1.2)),
      frontRight: getPos(1, new THREE.Vector3(0.65, 0, 1.2)),
      rearLeft: getPos(2, new THREE.Vector3(-0.65, 0, -1.2)),
      rearRight: getPos(3, new THREE.Vector3(0.65, 0, -1.2)),
    };
  }

  private updateCarTransforms(): void {
    // 路面勾配は車全体へ適用しタイヤを路面に密着させる
    this.car.group.position.copy(this.position);
    this.car.group.rotation.set(this.groundPitch, this.rotationY, 0, 'YXZ');
    // サスペンションのロール/ピッチは車体ピボットのみに適用しタイヤの沈み込みを防ぐ
    this.car.bodyPivot?.rotation.set(this.bodyPitch, 0, this.bodyRoll);
  }

  /** マップ側が位置を補正（接地スナップ・壁押し戻し）した後に姿勢を再適用する。 */
  public syncTransform(): void {
    this.updateCarTransforms();
  }

  /**
   * 速度に応じてタイヤを回転させる（毎秒約4回転を超えるとストロボ効果で逆回転に見えるため上限を設ける）。
   * 前輪(0,1)のステア角は各ホイールの初期向き(wheelBaseYaw)を基準に加算する。
   */
  private animateWheels(dt: number): void {
    const wheels = this.car.wheels;
    if (!wheels || wheels.length < 4) return;
    const spin = THREE.MathUtils.clamp(this.speed / CarController.WHEEL_RADIUS, -CarController.WHEEL_SPIN_MAX, CarController.WHEEL_SPIN_MAX);
    this.wheelAngle = (this.wheelAngle + spin * dt) % (Math.PI * 2);
    const base = this.car.wheelBaseYaw;
    wheels.forEach((w, i) => {
      // 左側のタイヤは向きが反転して作られている(wheelBaseYaw が π)ので、回転の向きも逆にする
      const flipped = Math.abs(Math.abs(base[i] ?? 0) - Math.PI) < 0.1;
      w.rotation.x = flipped ? -this.wheelAngle : this.wheelAngle;
      w.rotation.y = (base[i] ?? 0) + (i < 2 ? this.currentSteerAngle : 0);
    });
  }

  /** タイヤの半径(m)と、見た目の回転の上限(rad/s。ガレージの WHEEL_SPIN と同じ) */
  private static readonly WHEEL_RADIUS = 0.36;
  private static readonly WHEEL_SPIN_MAX = 26;
  private wheelAngle = 0;

  public get speedKmH(): number {
    return Math.abs(Math.round(this.speed * 3.6));
  }

  /** 6速。各ギアで出せる最高速(最高速に対する割合)。ブースト中の最高速超えは6速のまま */
  private static readonly GEAR_TOP = [0.2, 0.36, 0.52, 0.68, 0.84, 1.0];
  private gearNum = 1;
  private shiftTimer = 0;
  /** 変速で駆動が抜ける時間(秒)と、その間に残る加速の割合 */
  private static readonly SHIFT_TIME = 0.22;
  private static readonly SHIFT_POWER = 0.1;

  /** 速度からギアを決める: 回転が上がりきる手前で上げ、十分落ちたら下げる(境目はずらして、行き来しない) */
  private syncGear(): void {
    const v = Math.abs(this.speed) / this.maxSpeed;
    const top = CarController.GEAR_TOP;
    while (this.gearNum < top.length && v > top[this.gearNum - 1] * 0.93) this.gearNum++;
    while (this.gearNum > 1 && v < top[this.gearNum - 2] * 0.62) this.gearNum--;
  }

  /** HUD表示用のギア（停止 P / 後退 R / 前進 1〜6）。 */
  public get gear(): string {
    if (this.speed < -0.1) return 'R';
    if (Math.abs(this.speed) < 0.1) return 'P';
    this.syncGear();
    return String(this.gearNum);
  }

  /** ゲージ・エンジン音用の擬似RPM（ギアごとに上昇し変速時に低下）。 */
  public get rpm(): number {
    const idle = 850;
    const maxRpm = 6500;
    this.syncGear();
    const gearTop = CarController.GEAR_TOP[this.gearNum - 1] * this.maxSpeed;
    const ratio = Math.min(1.04, Math.abs(this.speed) / gearTop);
    const rpm = idle + (maxRpm - idle) * Math.pow(ratio, 0.85);
    return Math.round(this.shiftTimer > 0 ? rpm * 0.92 : rpm);   // 変速の間は、回転が少し沈む
  }
}
