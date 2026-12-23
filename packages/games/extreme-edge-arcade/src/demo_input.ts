import { InputManager } from './input';

export class DemoInputManager extends InputManager {
  private demoTime = 0;
  private stageId = 1;

  private simBtn0 = false;
  private simPrevBtn0 = false;
  private simBtn1 = false;
  private simPrevBtn1 = false;
  private simLeverY = 0;

  setScenario(stageId: number) {
    this.stageId = stageId;
    this.demoTime = 0;
    this.simBtn0 = false;
    this.simPrevBtn0 = false;
    this.simBtn1 = false;
    this.simPrevBtn1 = false;
    this.simLeverY = 0;
  }

  updateDemo(dt: number) {
    this.demoTime += dt;
    this.simPrevBtn0 = this.simBtn0;
    this.simPrevBtn1 = this.simBtn1;

    // 第1種目(ドリンク): 終盤の 4.0 秒で停止
    if (this.stageId === 1) {
      this.simBtn0 = this.demoTime >= 4.0 && this.demoTime < 4.2;
    }

    // 第2種目(スマホ): 残量 0.015% 付近(約 4.15 秒)でケーブル挿入
    else if (this.stageId === 2) {
      if (this.demoTime >= 4.15 && this.demoTime < 4.35) {
        this.simBtn0 = true;
      } else {
        this.simBtn0 = false;
      }
    }

    // 第3種目(目覚まし時計): 仮想秒 2.0〜2.5 倍速のため約 3.85 秒(仮想 9.2〜9.6 秒)で停止
    else if (this.stageId === 3) {
      if (this.demoTime >= 3.85 && this.demoTime < 4.1) {
        this.simBtn0 = true;
      } else {
        this.simBtn0 = false;
      }
    }

    // 第4種目(風船): ±10% の速度差で 4.5〜5.6 秒で割れるため、最速でも割れない 4.2 秒で停止
    else if (this.stageId === 4) {
      this.simBtn0 = this.demoTime >= 4.2 && this.demoTime < 4.4;
    }
  }

  override isButton0(): boolean {
    return this.simBtn0;
  }

  override wasButton0Pressed(): boolean {
    return this.simBtn0 && !this.simPrevBtn0;
  }

  override wasButton0Released(): boolean {
    return !this.simBtn0 && this.simPrevBtn0;
  }

  override isButton1(): boolean {
    return this.simBtn1;
  }

  override wasButton1Pressed(): boolean {
    return this.simBtn1 && !this.simPrevBtn1;
  }

  override isLeverUp(): boolean {
    return this.simLeverY < -0.3;
  }

  override wasLeverUpPressed(): boolean {
    return this.simLeverY < -0.4;
  }

  override isLeverDown(): boolean {
    return this.simBtn1 || this.simLeverY > 0.3;
  }

  override wasLeverDownPressed(): boolean {
    return (this.simBtn1 && !this.simPrevBtn1) || this.simLeverY > 0.4;
  }

  override anyPressed(): boolean {
    return false; // デモ操作自身でデモを中断させない
  }
}
