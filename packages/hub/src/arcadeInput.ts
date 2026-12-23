import { readGamepads } from '../../shared/gamepadFrame';
// Gamepad API とキーボードエンコーダ経由のアケコン双方に対応させる

// 決定に使うボタン: 攻撃ボタン(0〜7)と START(9)。SELECT(8) は各ゲームの「戻る」(Backspace 相当)専用なので含めない。
const CONFIRM_BUTTONS = [0, 1, 2, 3, 4, 5, 6, 7, 9];
const AXIS_THRESHOLD = 0.5;

export interface ArcadeInputHandlers {
  // アケコンが初めて認識された(ブラウザはボタン/レバー操作があるまでゲームパッドを公開しない)
  onActivate(): void;
  onMove(dx: number, dy: number): void;
  // 決定ボタンを押した瞬間(押下演出用)
  onConfirmDown(): void;
  // 押下中のまま遷移すると遷移先のタイトルを即スキップしてしまうため、決定は離した瞬間に発火する
  onConfirmUp(): void;
}

interface Direction {
  dx: number;
  dy: number;
}

function readDirection(pad: Gamepad): Direction {
  let dx = 0;
  let dy = 0;
  const ax = pad.axes[0] ?? 0;
  const ay = pad.axes[1] ?? 0;
  if (pad.buttons[14]?.pressed || ax < -AXIS_THRESHOLD) dx = -1;
  if (pad.buttons[15]?.pressed || ax > AXIS_THRESHOLD) dx = 1;
  if (pad.buttons[12]?.pressed || ay < -AXIS_THRESHOLD) dy = -1;
  if (pad.buttons[13]?.pressed || ay > AXIS_THRESHOLD) dy = 1;
  // 斜め入力は横を優先する(カルーセルの左右送りが主操作のため)
  if (dx !== 0) dy = 0;
  return { dx, dy };
}

function isConfirmHeld(pad: Gamepad): boolean {
  return CONFIRM_BUTTONS.some((i) => pad.buttons[i]?.pressed);
}

export function createArcadeInput(handlers: ArcadeInputHandlers, isSuspended: () => boolean = () => false): void {
  // 前画面からの押しっぱなしを誤認しないよう、初認識フレームの状態は一度離すまで無視する
  const seenPads = new Set<number>();
  let prevDir: Direction = { dx: 0, dy: 0 };
  let confirmHeld = false;
  let confirmArmed = false;
  let keyConfirmArmed = false;

  // bfcache から戻ったときは前回の押下状態を引き継がない
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    seenPads.clear();
    confirmArmed = false;
    keyConfirmArmed = false;
    prevDir = { dx: 0, dy: 0 };
  });

  // iframe のゲームと同一スレッドのため、背面に隠れている間は低頻度監視へ落とし、復帰時の残留押下もリセットする
  const SUSPENDED_CHECK_MS = 250;
  let wasSuspended = false;

  const poll = () => {
    if (isSuspended()) {
      wasSuspended = true;
      window.setTimeout(() => requestAnimationFrame(poll), SUSPENDED_CHECK_MS);
      return;
    }
    if (wasSuspended) {
      wasSuspended = false;
      seenPads.clear();
      confirmArmed = false;
      confirmHeld = false;
      prevDir = { dx: 0, dy: 0 };
    }
    const pads = readGamepads();
    let dir: Direction = { dx: 0, dy: 0 };
    let held = false;
    let newlySeen = false;

    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      if (!seenPads.has(pad.index)) {
        seenPads.add(pad.index);
        newlySeen = true;
      }
      const d = readDirection(pad);
      if (dir.dx === 0 && dir.dy === 0) dir = d;
      if (isConfirmHeld(pad)) held = true;
    }

    if (newlySeen) {
      handlers.onActivate();
      // 初認識時の入力は前画面からの残留の可能性があるため1フレーム捨てる(押し続けなら次フレームで拾えるよう prevDir は中立のまま)
      confirmHeld = held;
      requestAnimationFrame(poll);
      return;
    }

    // 押しっぱなしでの連続送りを防ぎ、ニュートラルから倒した瞬間だけ1回反応させる
    const neutral = dir.dx === 0 && dir.dy === 0;
    if (!neutral && (dir.dx !== prevDir.dx || dir.dy !== prevDir.dy)) {
      handlers.onMove(dir.dx, dir.dy);
    }
    prevDir = dir;

    if (held && !confirmHeld) {
      confirmArmed = true;
      handlers.onConfirmDown();
    } else if (!held && confirmHeld && confirmArmed) {
      confirmArmed = false;
      handlers.onConfirmUp();
    }
    confirmHeld = held;

    requestAnimationFrame(poll);
  };
  requestAnimationFrame(poll);

  const KEY_DIRECTIONS: Record<string, Direction> = {
    KeyA: { dx: -1, dy: 0 },
    KeyD: { dx: 1, dy: 0 },
    KeyW: { dx: 0, dy: -1 },
    KeyS: { dx: 0, dy: 1 },
  };
  const CONFIRM_KEYS = ['Enter'];

  // リンクやボタンにフォーカスがあるときの Enter はブラウザ標準の動作に任せる
  const isInteractiveTarget = (target: EventTarget | null) =>
    target instanceof HTMLElement && target.closest('a, button') !== null;

  window.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const dir = KEY_DIRECTIONS[e.code];
    if (dir) {
      e.preventDefault();
      handlers.onMove(dir.dx, dir.dy);
      return;
    }
    if (CONFIRM_KEYS.includes(e.code) && !isInteractiveTarget(e.target)) {
      e.preventDefault();
      if (!e.repeat) {
        keyConfirmArmed = true;
        handlers.onConfirmDown();
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    if (CONFIRM_KEYS.includes(e.code) && keyConfirmArmed) {
      keyConfirmArmed = false;
      handlers.onConfirmUp();
    }
  });
}
