import { MenuNav } from '../../../shared/arcadeMenuNav';
import { KeyboardTracker, SCROLL_KEYS } from '../../../shared/keyboardTracker';
import { readGamepads } from '../../../shared/gamepadFrame';

export class InputManager {
  private keyboard = new KeyboardTracker({
    preventDefaultKeys: SCROLL_KEYS,
    onKeyDown: (e) => this.menuNav.pushKey(e),
    onBlur: () => this.menuNav.clear(),
  });

  private btn0 = false;
  private prevBtn0 = false;
  private btn1 = false;
  private prevBtn1 = false;
  private confirm = false;
  private prevConfirm = false;
  private cancel = false;
  private prevCancel = false;

  private leverY = 0; // -1(上)〜1(下)
  private smoothTiltY = 0; // キーボード入力の擬似アナログ傾き (0〜1)

  private gamepadConnected = false;

  private menuNav = new MenuNav();
  private frameNav: number[] = [];

  constructor() {
    window.addEventListener('gamepadconnected', () => {
      this.gamepadConnected = true;
    });

    window.addEventListener('gamepaddisconnected', () => {
      this.gamepadConnected = false;
    });
  }

  update(dt: number) {
    this.prevBtn0 = this.btn0;
    this.prevBtn1 = this.btn1;
    this.prevConfirm = this.confirm;
    this.prevCancel = this.cancel;

    let kbUp = this.keyboard.isDown('KeyW') || this.keyboard.isDown('ArrowUp') || false;
    let kbDown = this.keyboard.isDown('KeyS') || this.keyboard.isDown('ArrowDown') || false;
    let kbBtn0 = this.keyboard.isDown('Enter') || false;
    let kbBtn1 = this.keyboard.isDown('KeyX') || this.keyboard.isDown('KeyK') || false;
    let kbConfirm = this.keyboard.isDown('Enter') || false;
    let kbCancel = this.keyboard.isDown('Backspace') || false;

    if (kbUp || kbBtn0) {
      this.smoothTiltY = Math.min(1.0, this.smoothTiltY + dt * 2.5);
    } else {
      this.smoothTiltY = Math.max(0.0, this.smoothTiltY - dt * 3.5);
    }

    let gpBtn0 = false;
    let gpBtn1 = false;
    let gpConfirm = false;
    let gpCancel = false;
    let gpAxisX = 0;
    let gpAxisY = 0;

    const gamepads = readGamepads();
    for (let i = 0; i < gamepads.length; i++) {
      const gp = gamepads[i];
      if (!gp || !gp.connected) continue;

      this.gamepadConnected = true;

      if (gp.buttons[0]?.pressed) gpBtn0 = true;
      if (gp.buttons[1]?.pressed || gp.buttons[3]?.pressed) gpBtn1 = true;

      if (gp.buttons[0]?.pressed) gpConfirm = true;
      if (gp.buttons[1]?.pressed) gpCancel = true;

      // 十字キー (12:上, 13:下, 14:左, 15:右)
      if (gp.buttons[12]?.pressed) gpAxisY = -1;
      if (gp.buttons[13]?.pressed) gpAxisY = 1;
      if (gp.buttons[14]?.pressed) gpAxisX = -1;
      if (gp.buttons[15]?.pressed) gpAxisX = 1;

      if (Math.abs(gp.axes[0]) > 0.15) gpAxisX = gp.axes[0];
      if (Math.abs(gp.axes[1]) > 0.15) gpAxisY = gp.axes[1];
    }

    this.btn0 = gpBtn0 || kbBtn0;
    this.btn1 = gpBtn1 || kbBtn1;
    this.confirm = gpConfirm || kbConfirm;
    this.cancel = gpCancel || kbCancel;

    this.menuNav.updatePad(gpAxisX, gpAxisY);
    this.frameNav = this.menuNav.take();

    if (Math.abs(gpAxisY) > 0.15) {
      this.leverY = gpAxisY;
    } else {
      this.leverY = kbDown ? 1 : kbUp ? -1 : 0;
    }
  }

  isButton0(): boolean {
    return this.btn0;
  }

  wasButton0Pressed(): boolean {
    return this.btn0 && !this.prevBtn0;
  }

  wasButton0Released(): boolean {
    return !this.btn0 && this.prevBtn0;
  }

  isButton1(): boolean {
    return this.btn1;
  }

  wasButton1Pressed(): boolean {
    return this.btn1 && !this.prevBtn1;
  }

  isLeverUp(): boolean {
    return this.leverY < -0.3;
  }

  wasLeverUpPressed(): boolean {
    return this.leverY < -0.4;
  }

  isLeverDown(): boolean {
    return this.leverY > 0.3;
  }

  wasLeverDownPressed(): boolean {
    return this.leverY > 0.5;
  }

  isConfirmJustPressed(): boolean {
    return this.confirm && !this.prevConfirm;
  }

  isCancelJustPressed(): boolean {
    return this.cancel && !this.prevCancel;
  }

  // タイトル・デモ復帰は確定ボタンのみに限定する
  anyPressed(): boolean {
    return this.isConfirmJustPressed();
  }

  /** このフレームで起きたメニュー移動(上・左 = -1 / 下・右 = +1)。 */
  takeMenuNav(): number[] {
    return this.frameNav;
  }

  isGamepadConnected(): boolean {
    return this.gamepadConnected;
  }
}
