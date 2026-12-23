import { InputState } from '../types';
import { KeyboardTracker } from '../../../../shared/keyboardTracker';
import { readGamepads } from '../../../../shared/gamepadFrame';

export class InputManager {
  private static instance: InputManager | null = null;

  // ゲーム操作キーによるブラウザのスクロールやショートカットを抑制する
  private keyboard = new KeyboardTracker({
    preventDefaultKeys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'],
  });
  private keysDown: Set<string> = this.keyboard.down;
  private prevKeysDown: Set<string> = new Set();

  private prevGamepadButtons: boolean[] = [];
  private gamepadIndex: number | null = null;
  private gamepadName: string = '';

  // 押下開始フレームのみ true になるエッジトリガー状態
  private confirmTriggered: boolean = false;
  private cancelTriggered: boolean = false;
  private specialTriggered: boolean = false;
  private leftTapTriggered: boolean = false;
  private rightTapTriggered: boolean = false;
  private upTapTriggered: boolean = false;
  private downTapTriggered: boolean = false;

  private prevMoveX: number = 0;
  private prevMoveY: number = 0;

  private constructor() {
    this.setupEventListeners();
  }

  public static getInstance(): InputManager {
    if (!InputManager.instance) {
      InputManager.instance = new InputManager();
    }
    return InputManager.instance;
  }

  private setupEventListeners() {
    window.addEventListener('gamepadconnected', (e: GamepadEvent) => {
      console.log('Gamepad connected:', e.gamepad.id);
      this.gamepadIndex = e.gamepad.index;
      this.gamepadName = e.gamepad.id;
    });

    window.addEventListener('gamepaddisconnected', (e: GamepadEvent) => {
      console.log('Gamepad disconnected:', e.gamepad.id);
      if (this.gamepadIndex === e.gamepad.index) {
        this.gamepadIndex = null;
        this.gamepadName = '';
      }
    });
  }

  public update(): InputState {
    let moveX = 0;
    let moveY = 0;
    let confirm = false;
    let cancel = false;
    let special = false;

    const rawButtons: boolean[] = [];
    const rawAxes: number[] = [];
    let gamepadConnected = false;

    const gamepads = readGamepads();
    let activePad: Gamepad | null = null;

    if (this.gamepadIndex !== null && gamepads[this.gamepadIndex]) {
      activePad = gamepads[this.gamepadIndex];
    } else {
      for (const pad of gamepads) {
        if (pad && pad.connected) {
          activePad = pad;
          this.gamepadIndex = pad.index;
          this.gamepadName = pad.id;
          break;
        }
      }
    }

    if (activePad) {
      gamepadConnected = true;
      for (let i = 0; i < activePad.buttons.length; i++) {
        const btn = activePad.buttons[i];
        rawButtons[i] = typeof btn === 'object' ? btn.pressed : btn > 0.5;
      }
      for (let i = 0; i < activePad.axes.length; i++) {
        rawAxes[i] = activePad.axes[i];
      }

      const deadzone = 0.2;
      let stickX = activePad.axes[0] || 0;
      let stickY = activePad.axes[1] || 0;

      if (Math.abs(stickX) < deadzone) stickX = 0;
      if (Math.abs(stickY) < deadzone) stickY = 0;

      // HORI 製アーケードスティック等は十字入力をボタン 12〜15 に割り当てるため軸と併用する
      let dpadX = 0;
      let dpadY = 0;
      if (rawButtons[14]) dpadX -= 1;
      if (rawButtons[15]) dpadX += 1;
      if (rawButtons[12]) dpadY -= 1;
      if (rawButtons[13]) dpadY += 1;

      moveX = stickX !== 0 ? stickX : dpadX;
      moveY = stickY !== 0 ? stickY : dpadY;

      // 標準ゲームパッド配列: 決定=A(0)/X(2)、キャンセル=B(1)、必殺技=Y(3)/LB(4)/RB(5)/RT(7)
      const btnConfirm = rawButtons[0] || rawButtons[2];
      const btnCancel = rawButtons[1];
      const btnSpecial = rawButtons[3] || rawButtons[5] || rawButtons[7] || rawButtons[4];

      if (btnConfirm) confirm = true;
      if (btnCancel) cancel = true;
      if (btnSpecial) special = true;
    }

    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) moveX -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) moveX += 1;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) moveY -= 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) moveY += 1;

    const mag = Math.hypot(moveX, moveY);
    if (mag > 1) {
      moveX /= mag;
      moveY /= mag;
    }

    if (
      this.keysDown.has('Space') ||
      this.keysDown.has('Enter') ||
      this.keysDown.has('KeyZ')
    ) {
      confirm = true;
    }

    if (this.keysDown.has('Backspace') || this.keysDown.has('KeyX')) {
      cancel = true;
    }

    if (
      this.keysDown.has('KeyK') ||
      this.keysDown.has('KeyJ') ||
      this.keysDown.has('KeyC') ||
      this.keysDown.has('Space')
    ) {
      special = true;
    }

    const prevConfirm = this.isActionPressed('confirm');
    const prevCancel = this.isActionPressed('cancel');
    const prevSpecial = this.isActionPressed('special');

    this.confirmTriggered = confirm && !prevConfirm;
    this.cancelTriggered = cancel && !prevCancel;
    this.specialTriggered = special && !prevSpecial;

    this.leftTapTriggered = moveX < -0.5 && this.prevMoveX >= -0.5;
    this.rightTapTriggered = moveX > 0.5 && this.prevMoveX <= 0.5;
    this.upTapTriggered = moveY < -0.5 && this.prevMoveY >= -0.5;
    this.downTapTriggered = moveY > 0.5 && this.prevMoveY <= 0.5;

    this.prevMoveX = moveX;
    this.prevMoveY = moveY;
    this.prevGamepadButtons = [...rawButtons];
    this.prevKeysDown = new Set(this.keysDown);

    return {
      moveX,
      moveY,
      confirm: this.confirmTriggered,
      cancel: this.cancelTriggered,
      special: this.specialTriggered,
      leftTap: this.leftTapTriggered,
      rightTap: this.rightTapTriggered,
      upTap: this.upTapTriggered,
      downTap: this.downTapTriggered,
      gamepadConnected,
      gamepadId: this.gamepadName || 'HORI Fighting Stick Mini',
      rawButtons,
      rawAxes,
    };
  }

  private isActionPressed(action: 'confirm' | 'cancel' | 'special'): boolean {
    if (action === 'confirm') {
      return (
        this.prevKeysDown.has('Space') ||
        this.prevKeysDown.has('Enter') ||
        this.prevKeysDown.has('KeyZ') ||
        !!this.prevGamepadButtons[0] ||
        !!this.prevGamepadButtons[2]
      );
    }
    if (action === 'cancel') {
      return (
        this.prevKeysDown.has('Backspace') ||
        this.prevKeysDown.has('KeyX') ||
        !!this.prevGamepadButtons[1]
      );
    }
    if (action === 'special') {
      return (
        this.prevKeysDown.has('KeyK') ||
        this.prevKeysDown.has('KeyJ') ||
        this.prevKeysDown.has('KeyC') ||
        this.prevKeysDown.has('Space') ||
        !!this.prevGamepadButtons[3] ||
        !!this.prevGamepadButtons[5] ||
        !!this.prevGamepadButtons[7] ||
        !!this.prevGamepadButtons[4]
      );
    }
    return false;
  }
}
