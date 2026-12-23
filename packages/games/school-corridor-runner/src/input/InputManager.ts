import { GameInputState } from '../types';
import { MenuNav } from '../../../../shared/arcadeMenuNav';
import { KeyboardTracker } from '../../../../shared/keyboardTracker';
import { readGamepads } from '../../../../shared/gamepadFrame';

export class InputManager {

  private menuNav = new MenuNav();
  private keyboard = new KeyboardTracker({
    trackEdges: true,
    preventDefaultKeys: ['Space', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyS', 'KeyA', 'KeyD'],
    onKeyDown: (e) => {
      this.menuNav.pushKey(e);
    },
    // フォーカス喪失時に押しっぱなし扱いを解除する
    onBlur: () => this.menuNav.clear(),
  });
  private keysDown: Set<string> = this.keyboard.down;
  private keysPressedThisFrame: Set<string> = this.keyboard.pressed;

  private lastAxis0: number = 0;
  private lastAxis1: number = 0;
  private lastButtons: boolean[] = [];

  private attackCooldown: number = 0;
  private readonly ATTACK_INTERVAL: number = 0.16;

  public update(dt: number): GameInputState {
    this.attackCooldown -= dt;

    const input: GameInputState = {
      laneLeft: false,
      laneRight: false,
      jump: false,
      slide: false,
      attack: false,
      shootShuriken: false,
      throwBomb: false,
      startOrRetry: false,
      anyKey: false,
      menuNav: [],
    };

    if (
      this.keysPressedThisFrame.has('KeyA') ||
      this.keysPressedThisFrame.has('ArrowLeft')
    ) {
      input.laneLeft = true;
    }
    if (
      this.keysPressedThisFrame.has('KeyD') ||
      this.keysPressedThisFrame.has('ArrowRight')
    ) {
      input.laneRight = true;
    }

    if (
      this.keysPressedThisFrame.has('KeyW') ||
      this.keysPressedThisFrame.has('ArrowUp')
    ) {
      input.jump = true;
    }

    if (
      this.keysDown.has('KeyS') ||
      this.keysDown.has('ArrowDown')
    ) {
      input.slide = true;
    }

    const isAttackJustPressed =
      this.keysPressedThisFrame.has('Enter') ||
      this.keysPressedThisFrame.has('Space');

    const isAttackHolding =
      this.keysDown.has('Enter') ||
      this.keysDown.has('Space');

    if (isAttackJustPressed || (isAttackHolding && this.attackCooldown <= 0)) {
      input.attack = true;
      input.shootShuriken = true;
      input.throwBomb = true;
      this.attackCooldown = this.ATTACK_INTERVAL;
    }

    if (
      this.keysPressedThisFrame.has('Enter') ||
      this.keysPressedThisFrame.has('Space') ||
      this.keysPressedThisFrame.has('KeyR')
    ) {
      input.startOrRetry = true;
    }

    if (this.keysPressedThisFrame.has('Backspace')) {
      input.cancel = true;
    }

    if (this.keysPressedThisFrame.size > 0) {
      input.anyKey = true;
    }

    const gamepads = readGamepads();
    let activePad: Gamepad | null = null;
    for (let i = 0; i < gamepads.length; i++) {
      if (gamepads[i]) {
        activePad = gamepads[i];
        break;
      }
    }

    let padNavX = 0;
    let padNavY = 0;
    if (activePad) {
      const axes = activePad.axes;
      const buttons = activePad.buttons;

      const threshold = 0.5;
      const axis0 = axes[0] ?? 0;
      const axis1 = axes[1] ?? 0;
      padNavX = axis0;
      padNavY = axis1;

      const dpadUp = buttons[12]?.pressed ?? false;
      const dpadDown = buttons[13]?.pressed ?? false;
      const dpadLeft = buttons[14]?.pressed ?? false;
      const dpadRight = buttons[15]?.pressed ?? false;
      if (dpadUp) padNavY = -1;
      if (dpadDown) padNavY = 1;
      if (dpadLeft) padNavX = -1;
      if (dpadRight) padNavX = 1;

      const justMovedLeft =
        (axis0 < -threshold && this.lastAxis0 >= -threshold) ||
        (dpadLeft && !(this.lastButtons[14] ?? false));
      if (justMovedLeft) {
        input.laneLeft = true;
        input.anyKey = true;
      }

      const justMovedRight =
        (axis0 > threshold && this.lastAxis0 <= threshold) ||
        (dpadRight && !(this.lastButtons[15] ?? false));
      if (justMovedRight) {
        input.laneRight = true;
        input.anyKey = true;
      }

      this.lastAxis0 = axis0;

      const isUp = axis1 < -threshold || dpadUp;
      const wasUp = this.lastAxis1 < -threshold || (this.lastButtons[12] ?? false);
      if (isUp && !wasUp) {
        input.jump = true;
        input.anyKey = true;
      }

      if (axis1 > threshold || dpadDown) {
        input.slide = true;
      }

      this.lastAxis1 = axis1;

      // アケコンのボタン 1〜4 をすべて統合攻撃に割り当てる
      const btn0Pressed = buttons[0]?.pressed ?? false;
      const btn1Pressed = buttons[1]?.pressed ?? false;
      const btn2Pressed = buttons[2]?.pressed ?? false;
      const btn3Pressed = buttons[3]?.pressed ?? false;
      const isAttackPadDown = btn0Pressed || btn1Pressed || btn2Pressed || btn3Pressed;
      const wasAttackPadDown =
        (this.lastButtons[0] ?? false) ||
        (this.lastButtons[1] ?? false) ||
        (this.lastButtons[2] ?? false) ||
        (this.lastButtons[3] ?? false);

      const isAttackPadJustPressed = isAttackPadDown && !wasAttackPadDown;

      if (isAttackPadJustPressed || (isAttackPadDown && this.attackCooldown <= 0)) {
        input.attack = true;
        input.shootShuriken = true;
        input.throwBomb = true;
        input.anyKey = true;
        this.attackCooldown = this.ATTACK_INTERVAL;
      }

      const wasBtn0 = this.lastButtons[0] ?? false;
      if (btn0Pressed && !wasBtn0) {
        input.startOrRetry = true;
        input.anyKey = true;
      }

      const wasBtn1 = this.lastButtons[1] ?? false;
      if (btn1Pressed && !wasBtn1) {
        input.cancel = true;
        input.anyKey = true;
      }

      this.lastButtons = buttons.map(b => b.pressed);
    }

    this.menuNav.updatePad(padNavX, padNavY);
    input.menuNav = this.menuNav.take();

    this.keysPressedThisFrame.clear();

    return input;
  }

  public destroy(): void {
    this.keyboard.dispose();
  }
}
