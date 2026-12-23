import '../../../shared/arcadeReplayBoot';   // 最初に読み込む: 操作の記録・再生の差し替え(ゲームのコードより先に)
import { watchResultAutoReturn } from '../../../shared/arcadeAutoAction';
import { setupResultMenu, applyResultMenuFocus, type ResultMenuItem } from '../../../shared/arcadeResultMenu';
import * as THREE from 'three';
import { GameInputState, GameScore, GameState, LANE_COORDINATES, LaneIndex, OBSTACLE_DEATH_LABELS, ObstacleType } from './types';
import { InputManager } from './input/InputManager';
import { SoundSystem } from './audio/SoundSystem';
import { ParticleSystem } from './graphics/ParticleSystem';
import { FirstPersonArms } from './graphics/FirstPersonArms';
import { Corridor } from './world/Corridor';
import { Obstacle, ObstacleManager } from './world/ObstacleManager';
import { Player } from './entities/Player';
import { Coin } from './entities/Coin';
import { WordCard } from './entities/WordCard';
import { DictionaryBomb } from './entities/DictionaryBomb';
import { TeacherProjectile } from './entities/TeacherProjectile';
import { PowerUp } from './entities/PowerUp';
import { UIManager } from './ui/UIManager';
import { createSchoolGateNameplateTexture } from './graphics/Textures';
import { installHomeReturn, returnToHub } from '../../../shared/homeReturn';
import { ArcadePause } from '../../../shared/arcadePause';
import { mountArcadeGuide } from '../../../shared/arcadeGuide';
import { ArcadeTitleScreen } from '../../../shared/arcadeTitleScreen';
import { startArcadeTutorial, type ArcadeTutorialHandle } from '../../../shared/arcadeTutorial';
import { saveLeaderboardScore } from '../../../shared/arcadeLeaderboard';
import { reportDeathPoint, reportDeepAnalytics, reportRoundStart } from '../../../shared/arcadeAnalytics';
import { runHighScoreEntryFlow, NAME_ENTRY_AFTER_RESULT_MS } from '../../../shared/arcadeNameEntryModal';
import { benchDone, benchParam, benchReady, declareBenchTargets } from '../../../shared/arcadeBenchTargets';
import { finishPrograms, uploadTextures, waitFramesSettled } from '../../../shared/shaderCompile';

// 戻る操作は Backspace(アケコンは SELECT)に統一。Escape は無効
installHomeReturn();
watchResultAutoReturn(['btn-result-title']);

const mountPlayGuide = () => mountArcadeGuide({
  moveLabel: '移動',
  keyMoveKeys: 'A / D',
  buttons: [
    { indices: [12], label: 'ジャンプ', keyLabel: 'W' },
    { indices: [13], label: 'スライディング', keyLabel: 'S' },
    { indices: [0, 1, 2, 3], label: '攻撃', keyLabel: 'Space / Enter' },
  ],
  showHomeHint: true,
  backLabel: 'ポーズ',
});
mountArcadeGuide({ buttons: [{ indices: [0, 1, 2, 3, 9], label: 'スタート' }], showHomeHint: true, backLabel: 'ホームへ戻る' });

class Game {
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private clock!: THREE.Clock;

  private inputManager!: InputManager;
  private soundSystem!: SoundSystem;
  private particleSystem!: ParticleSystem;
  private uiManager!: UIManager;
  private fpArms!: FirstPersonArms;

  private isFallingDeath: boolean = false;
  private deathFallTimer: number = 0;
  private isNameEntryOpen: boolean = false;
  private resultFocus: number = 0;
  private resultArmTime: number = 0;

  private corridor!: Corridor;
  private obstacleManager!: ObstacleManager;
  private player!: Player;

  private wordCards: WordCard[] = [];
  private dictionaryBombs: DictionaryBomb[] = [];
  private teacherProjectiles: TeacherProjectile[] = [];

  private powerUps: PowerUp[] = [];
  private readonly POWERUP_SPAWN_TIMES: readonly number[] = [28.0, 58.0]; // 出現タイミング（経過秒）
  private powerUpSpawnIndex: number = 0;
  private powerUpClock: number = 0;
  private invincibleLight: THREE.PointLight | null = null;
  private wasInvincible: boolean = false;
  // ベンチの scene=clear で最後まで走りきるための無限無敵モード
  private godMode: boolean = false;

  private state: GameState = GameState.TITLE;
  private readonly pause = new ArcadePause({
    accent: '#ffd23f',
    isPlaying: () => this.state === GameState.PLAYING,
    onOpen: () => this.tutorialHandle?.pause(),
    onClose: () => this.tutorialHandle?.resume(),
    onRestart: () => {
      this.cancelPreGameSequence();
      this.startWithCountdown();
    },
  });
  private lastDeathCause = '';
  private arcadeTitleScreen!: ArcadeTitleScreen;
  private scoreData: GameScore = {
    score: 0,
    combo: 0,
    maxCombo: 0,
    distance: 0,
    destroyedCount: 0,
    dodgedSignsCount: 0,
    timeRemaining: 90.0,
    grade: 'C',
  };

  private readonly START_SPEED: number = 25.0; // m/s（約 90 km/h）
  private readonly MAX_SPEED: number = 55.6;   // m/s（約 200 km/h）
  private currentSpeed: number = 25.0;

  private speedMilestone150: boolean = false;
  private speedMilestone200: boolean = false;

  private bombStock: number = 3;
  private bombReloadTimer: number = 0;
  private readonly BOMB_RELOAD_INTERVAL = 3.0;

  private shakeIntensity: number = 0;
  private shakeDuration: number = 0;

  private timeScale: number = 1.0;
  // 無敵アイテム未使用のパーフェクトクリア判定用
  private usedInvincibleItem: boolean = false;

  private inTutorial: boolean = false;
  private tutorialLastStep: number = -1;
  private tutorialActionDone: boolean = false;
  private tutorialActionDelay: number = 0;
  private tutorialStepSpawned: number = -1;
  private tutorialTargetObs: Obstacle | null = null;
  private tutorialHandle: ArcadeTutorialHandle | null = null;
  private isCountingDown: boolean = false;
  private countdownTimer: number = 0;
  private countdownStep: number = 0;

  private isPreChase: boolean = false;
  private preChaseTimer: number = 0;
  private chaseTeacherAnim: number = 0;
  private chaseTeacher: { group: THREE.Group; leftLeg: THREE.Mesh; rightLeg: THREE.Mesh; crossArm: THREE.Mesh } | null = null;
  private readonly PRECHASE_DURATION = 2.0;
  private readonly PRECHASE_START_Z = -62;
  private readonly PRECHASE_END_Z = -4.5;
  // 廊下ジオメトリは z=0 より手前（+Z）に存在しないため、視界端に外側が見切れない安全範囲に留める
  private readonly PRECHASE_CAM_START_Z = 1.6;
  private readonly PRECHASE_FOV_START = 82;

  private isClearOutro: boolean = false;
  private clearOutroTimer: number = 0;
  private clearGate: THREE.Group | null = null;
  private clearGatePassed: boolean = false;
  private clearExit: THREE.Group | null = null;
  private readonly CLEAR_OUTRO_DURATION = 4.2;
  private readonly CLEAR_EXIT_DISTANCE = 32;
  private readonly CLEAR_GATE_DISTANCE = 75;

  private demoAttackTimer: number = 0;

  // デモは死亡・時間切れが無いため、放置時の Z 座標ドリフトや状態蓄積を防ぐ上限時間
  private readonly DEMO_DURATION = 60.0;
  private demoElapsedTime: number = 0;

  constructor() {
    this.initEngine();
    this.setupEvents();
    this.obstacleManager.initTitleObstacles();
    this.arcadeTitleScreen = new ArcadeTitleScreen({
      slug: 'school-corridor-runner',
      accentColor: '#ffb100',
      tagline: '先生から逃げて校門を突破せよ！',
      startButtonLabel: 'スタート',
      promptLabel: 'PRESS START / ENTER / 画面クリック',
      onStart: () => {
        this.startWithCountdown();
      },
    });
    this.uiManager.setGameState(GameState.TITLE);
    this.arcadeTitleScreen.show();
    this.warmupShaders();
    if (import.meta.env.DEV) Object.assign(window, { __scene: this.scene, __renderer: this.renderer }); // 開発時の光源・シェーダ数確認用
    this.loop();

    declareBenchTargets([
      { id: 'title', label: 'タイトル', kind: 'title', params: { scene: 'title' }, input: 'idle', seconds: 20 },
      { id: 'demo', label: 'デモ走行(自動操縦)', kind: 'run', params: { scene: 'demo' }, input: 'self', seconds: 60 },
      { id: 'play', label: 'プレイ(ランダム入力・やられたら再挑戦)', kind: 'run', params: { scene: 'play' }, input: 'random', seconds: 90 },
      { id: 'clear', label: '90秒を走りきってクリア(無敵・ランダム入力)', kind: 'run', params: { scene: 'clear' }, input: 'random', seconds: 130 },
    ]);
    const benchScene = benchParam('scene');
    // 起動直後の 0.2 秒は 33〜83ms の重いフレームが混ざるため、安定後にベンチ計測開始を通知する
    if (benchScene === 'demo') {
      this.arcadeTitleScreen.hide();
      this.startGame(true);
      void waitFramesSettled().then(() => benchReady('demo-start'));
    } else if (benchScene === 'play' || benchScene === 'clear') {
      if (benchScene === 'clear') this.godMode = true;
      this.startWithCountdown();
    } else if (benchScene === 'title') {
      void waitFramesSettled().then(() => benchReady('title'));
    }
  }

  /**
   * 障害物・飛び道具・パーティクル・校門の全シェーダを画面用とガラス反射用の両方で事前コンパイルする。
   * 実行中の初登場時に 60〜400ms 画面が止まるのを防ぐため、視界外（y=-300）に一時配置して温める。
   */
  private warmupShaders(): void {
    const holder = new THREE.Group();
    holder.position.set(0, -300, 0);
    this.scene.add(holder);
    const far = new THREE.Vector3(0, -300, -8);
    const attempt = (fn: () => void): void => { try { fn(); } catch (e) { console.warn('warmup', e); } };
    attempt(() => holder.add(...this.obstacleManager.createWarmupObjects()));
    attempt(() => holder.add(new Coin(0, 0, -5, 1).mesh));
    attempt(() => holder.add(new PowerUp(0, 0, -6, 1).mesh));
    attempt(() => holder.add(new WordCard(far, 10).mesh));
    attempt(() => holder.add(new DictionaryBomb(far, 10).mesh));
    attempt(() => holder.add(new TeacherProjectile(far).mesh));
    // パーティクル演出はその場で生成されるマテリアルも含めて実際に発生させて温める
    const ps = this.particleSystem;
    attempt(() => ps.spawnBombTrail(far));
    attempt(() => ps.spawnBombExplosion(far, new THREE.Vector3(0, -300, 0)));
    attempt(() => ps.spawnDeskBreak(far));
    attempt(() => ps.spawnLockerBreak(far));
    attempt(() => ps.spawnSlideParticles(far));
    attempt(() => ps.spawnShurikenTrail(far));
    attempt(() => ps.spawnCoinBlurEffect(far));
    attempt(() => ps.spawnPowerUpBurst(far));
    attempt(() => ps.spawnInvincibleTrail(far));
    attempt(() => { const g = new THREE.Group(); g.position.copy(far); g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial())); this.scene.add(g); ps.spawnObstacleCrumble(g); ps.spawnObstacleCrumble(g, true); this.scene.remove(g); });
    attempt(() => ps.spawnPlayerShatter(far));
    // クリア演出開始時に生成する校庭・校門のシェーダも事前に温めておく
    attempt(() => holder.add(this.createClearExit(), this.createSchoolGate()));
    attempt(() => {
      this.balancePointLights();
      this.renderer.compile(this.scene, this.camera);
      this.corridor.compileGlassReflection(this.renderer, this.scene, this.camera);
      // キャンバス製テクスチャの初回 GPU 転送による引っかかりを防ぐ
      uploadTextures(this.renderer, this.scene);
      // リンク済みシェーダの初回利用時セットアップまで先に済ませておく
      finishPrograms(this.renderer);
    });
    ps.clearAll();
    // 実物と素材・ジオメトリを共有しているため dispose しない（解放すると再コンパイルが発生する）
    this.scene.remove(holder);
  }

  private initEngine(): void {
    const container = document.getElementById('canvas-container')!;
    this.clock = new THREE.Clock();

    this.scene = new THREE.Scene();

    const aspect = window.innerWidth / window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(78, aspect, 0.05, 300);
    this.camera.position.set(0, 1.55, 0);
    this.scene.add(this.camera);

    this.fpArms = new FirstPersonArms();
    this.fpArms.group.visible = false;
    this.camera.add(this.fpArms.group);

    // 高解像度(Retina等)では描画解像度自体が高くギザギザが目立たないため、MSAA(antialias)は等倍の画面だけで使う。
    // 2倍解像度でのMSAAはGPU負荷が大きい割に見た目の差がほとんど無い
    this.renderer = new THREE.WebGLRenderer({ antialias: window.devicePixelRatio < 1.5, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // リンク結果の同期取得(getProgramInfoLog等)で数百msメインスレッドが止まるのを避ける。
    // 無効化するとThree.jsはKHR_parallel_shader_compileで非同期に完了を待つ
    this.renderer.debug.checkShaderErrors = false;
    this.renderer.localClippingEnabled = true; // クリア演出で廊下を出口で切り落とすため
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    container.appendChild(this.renderer.domElement);

    this.inputManager = new InputManager();
    this.soundSystem = new SoundSystem();
    this.particleSystem = new ParticleSystem(this.scene, this.camera);
    this.uiManager = new UIManager();

    this.corridor = new Corridor(this.scene);
    this.obstacleManager = new ObstacleManager(this.scene);
    this.obstacleManager.onTeacherAttack = (pos: THREE.Vector3) => {
      this.spawnTeacherProjectile(pos);
    };
    this.obstacleManager.onPlaySound = (sound: 'cartRush' | 'lockerFall' | 'ballBounce' | 'polisherHum') => {
      switch (sound) {
        case 'cartRush':
          this.soundSystem.playCartRush();
          break;
        case 'lockerFall':
          this.soundSystem.playLockerFall();
          this.triggerScreenShake(0.8, 0.35);
          break;
        case 'ballBounce':
          this.soundSystem.playBallBounce();
          break;
        case 'polisherHum':
          this.soundSystem.playPolisherHum();
          break;
      }
    };

    this.player = new Player();
    this.scene.add(this.player.group);
  }

  private setupEvents(): void {
    window.addEventListener('resize', this.onResize);

    const btnStart = document.getElementById('btn-start');
    if (btnStart) {
      btnStart.addEventListener('click', () => {
        this.startWithCountdown();
      });
    }

    const btnRetry = document.getElementById('btn-retry');
    if (btnRetry) {
      btnRetry.addEventListener('click', (e) => {
        if (this.isNameEntryOpen || performance.now() < this.resultArmTime) {
          e.preventDefault();
          return;
        }
        this.startWithCountdown();
      });
      btnRetry.addEventListener('mouseenter', () => {
        this.resultFocus = 0;
        this.updateResultFocus();
      });
      btnRetry.addEventListener('focus', () => btnRetry.blur());
    }

    const btnTitle = document.getElementById('btn-result-title');
    if (btnTitle) {
      btnTitle.addEventListener('click', (e) => {
        if (this.isNameEntryOpen || performance.now() < this.resultArmTime) {
          e.preventDefault();
          return;
        }
        this.showTitle();
      });
      btnTitle.addEventListener('mouseenter', () => {
        this.resultFocus = 1;
        this.updateResultFocus();
      });
      btnTitle.addEventListener('focus', () => btnTitle.blur());
    }

    const btnExit = document.getElementById('btn-result-exit');
    if (btnExit) {
      btnExit.addEventListener('click', (e) => {
        if (this.isNameEntryOpen || performance.now() < this.resultArmTime) {
          e.preventDefault();
          return;
        }
        returnToHub();
      });
      btnExit.addEventListener('mouseenter', () => {
        this.resultFocus = 2;
        this.updateResultFocus();
      });
      btnExit.addEventListener('focus', () => btnExit.blur());
    }
  }

  private cancelPreGameSequence(): void {
    this.tutorialHandle?.cancel();
    this.tutorialHandle = null;
    this.inTutorial = false;
    this.isPreChase = false;
    this.isCountingDown = false;
    if (this.chaseTeacher) {
      this.scene.remove(this.chaseTeacher.group);
      this.chaseTeacher = null;
    }
  }

  private showTitle(): void {
    this.cancelPreGameSequence();
    this.state = GameState.TITLE;
    this.uiManager.setGameState(GameState.TITLE);
    this.arcadeTitleScreen?.show();
    this.fpArms.group.visible = false;
    // 長く遊んだあとは廊下の区画が遠くまで動いていて、そのままだとタイトルの背景が崩れるので、
    // プレイヤー・廊下・障害物・飛び道具・クリア演出の校庭をすべて初期状態に作り直す
    this.clearProjectiles();
    this.particleSystem.clearAll();
    this.player.reset();
    this.obstacleManager.reset();
    this.obstacleManager.initTitleObstacles();
    this.corridor.reset();
    this.camera.fov = 78;
    this.camera.updateProjectionMatrix();
    this.titleScrollZ = this.TITLE_START_Z;
    this.corridor.update(this.titleScrollZ, 0);
    mountArcadeGuide({ buttons: [{ indices: [0, 1, 2, 3, 9], label: 'スタート' }], showHomeHint: true, backLabel: 'ホームへ戻る' });
  }

  private updateResultFocus(): void {
    const items: ResultMenuItem[] = [
      { button: document.getElementById('btn-retry'), color: '#ffb100' },
      { button: document.getElementById('btn-result-title'), color: '#39ff88' },
      { button: document.getElementById('btn-result-exit'), color: '#00f0ff' },
    ];
    setupResultMenu(document.getElementById('result-menu'), items);
    applyResultMenuFocus(items, this.resultFocus);
  }

  /** シーンの点光源の合計を、常にこの数にそろえる(下の balancePointLights) */
  private static readonly POINT_LIGHT_TOTAL = 8;
  private readonly lightPad: THREE.PointLight[] = [];
  private readonly lightPadSet = new Set<THREE.Object3D>();
  private readonly realLights: THREE.PointLight[] = [];
  private readonly camPos = new THREE.Vector3();

  /**
   * three.js は、シーンの点光源の数が変わるたびに、光を受ける全素材のシェーダを作り直す(数が違えば別のシェーダ)。
   * この廊下では、火災の障害物・パワーアップ・無敵の光・校門のランプが出入りして数が 1〜8 の間で変わり、
   * 変わった瞬間に 17 個のシェーダが一度に作られ(60〜400ms 画面が止まる)、元のシェーダは手放される。
   * そこで、強さ 0 のダミーの光で、合計がいつも同じ数(POINT_LIGHT_TOTAL)になるよう足し引きする。ダミーは見た目に影響しない。
   * 実際の光がそれを超えるときは、カメラから遠いものを、その間だけ非表示にする(どれも届く距離は 7〜10m なので、遠い光は見えていない)。
   */
  private balancePointLights(): void {
    const total = Game.POINT_LIGHT_TOTAL;
    // 前のフレームで非表示にした光を戻してから、数え直す
    for (const l of this.realLights) if (l.userData.cappedOff) { l.visible = true; l.userData.cappedOff = false; }
    this.realLights.length = 0;
    // three.js は、見えていない親の下にある光を数えない(projectObject が、そこで戻る)。同じ数え方にする
    const collect = (o: THREE.Object3D): void => {
      if (!o.visible) return;
      if ((o as THREE.PointLight).isPointLight && !this.lightPadSet.has(o)) this.realLights.push(o as THREE.PointLight);
      for (const c of o.children) collect(c);
    };
    collect(this.scene);
    if (this.realLights.length > total) {
      this.camera.getWorldPosition(this.camPos);
      const d = new Map<THREE.PointLight, number>();
      const wp = new THREE.Vector3();
      for (const l of this.realLights) d.set(l, l.getWorldPosition(wp).distanceToSquared(this.camPos));
      this.realLights.sort((a, b) => d.get(a)! - d.get(b)!);
      for (let i = total; i < this.realLights.length; i++) { this.realLights[i].visible = false; this.realLights[i].userData.cappedOff = true; }
    }
    const want = Math.max(0, total - this.realLights.length);
    while (this.lightPad.length < want) {
      const l = new THREE.PointLight(0xffffff, 0, 1);
      l.position.set(0, -1000, 0);
      this.lightPad.push(l);
      this.lightPadSet.add(l);
    }
    for (let i = 0; i < this.lightPad.length; i++) {
      const l = this.lightPad[i];
      if (i < want) { if (l.parent !== this.scene) this.scene.add(l); } else if (l.parent) l.parent.remove(l);
    }
  }

  private renderFrame(): void {
    this.balancePointLights();
    this.corridor.renderGlassReflection(this.renderer, this.scene, this.camera);
    this.renderer.render(this.scene, this.camera);
  }

  private onResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private startWithCountdown(): void {
    if (this.isCountingDown || this.isPreChase || this.inTutorial) return;
    this.arcadeTitleScreen?.hide();
    this.soundSystem.unlock();

    this.state = GameState.PLAYING;
    reportRoundStart();
    mountPlayGuide();
    this.isFallingDeath = false;
    this.usedInvincibleItem = false;
    this.deathFallTimer = 0;
    this.timeScale = 1.0;
    this.shakeIntensity = 0;
    this.shakeDuration = 0;

    // 導入演出で先生が廊下を走るため、障害物貫通を防ぐ目的で事前スポーンはカウントダウン開始時まで遅らせる
    this.clearProjectiles();
    this.particleSystem.clearAll();
    this.corridor.reset();
    this.corridor.update(0, 0);
    this.obstacleManager.reset();
    this.player.reset();

    this.fpArms.group.visible = false;

    this.uiManager.triggerTitleShatter();

    this.scoreData = {
      score: 0,
      combo: 0,
      maxCombo: 0,
      distance: 0,
      destroyedCount: 0,
      dodgedSignsCount: 0,
      timeRemaining: 90.0,
      grade: 'C',
    };

    this.currentSpeed = this.START_SPEED;
    this.speedMilestone150 = false;
    this.speedMilestone200 = false;
    this.bombStock = 3;
    this.bombReloadTimer = 0;

    this.uiManager.setGameState(GameState.PLAYING);
    this.soundSystem.stopBgm();

    this.beginTutorial();
  }

  private beginTutorial(): void {
    this.uiManager.setHUDVisible(false);
    this.inTutorial = true;
    this.tutorialLastStep = -1;
    this.tutorialActionDone = false;
    this.tutorialActionDelay = 0;
    this.tutorialStepSpawned = -1;
    this.tutorialTargetObs = null;
    this.tutorialHandle?.cancel();

    this.camera.position.set(0, 1.55, 0);
    this.camera.rotation.set(0, 0, 0);
    this.camera.lookAt(0, 1.51, -25);
    this.camera.fov = 78;
    this.camera.updateProjectionMatrix();

    this.fpArms.reset();
    this.fpArms.group.visible = true;
    this.fpArms.update(0, 0, 0, false, false, this.bombStock);

    const handle = startArcadeTutorial({
      accentColor: '#ffb100',
      steps: [
        { indices: [15], keyLabel: 'D', label: '右のレーンへ移動' },
        { indices: [14], keyLabel: 'A', label: '左のレーンへ移動' },
        { indices: [12], keyLabel: 'W', label: 'ジャンプで飛び越える' },
        { indices: [13], keyLabel: 'S', label: 'スライディングでくぐる' },
        { indices: [0], keyLabel: 'Space', label: '攻撃で障害物を壊す' },
        { indices: [14, 15], keyLabel: 'A / D', label: '無敵アイテムで先生を飛ばす' },
      ],
      onComplete: () => {
        this.inTutorial = false;
        this.tutorialHandle = null;
        this.tutorialLastStep = -1;
        this.tutorialActionDone = false;
        this.tutorialActionDelay = 0;
        this.tutorialStepSpawned = -1;
        this.tutorialTargetObs = null;
        this.clearProjectiles();
        this.clearPowerUps();
        this.particleSystem.clearAll();
        this.obstacleManager.reset();
        this.corridor.reset();
        this.corridor.update(0, 0);
        this.player.reset();
        this.uiManager.triggerInvincibleEnd();
        this.usedInvincibleItem = false;
        this.scoreData.score = 0;
        this.scoreData.combo = 0;
        this.scoreData.maxCombo = 0;
        this.scoreData.distance = 0;
        this.scoreData.destroyedCount = 0;
        this.scoreData.dodgedSignsCount = 0;
        this.fpArms.group.visible = false;
        this.bombStock = 3;
        this.bombReloadTimer = 0;
        this.uiManager.updateHUD(
          0,
          0,
          this.scoreData.timeRemaining,
          Math.round(this.START_SPEED * 3.6),
          this.bombStock,
          1.0
        );
        this.uiManager.setHUDVisible(true);
        this.beginPreChase();
      },
    });
    if (this.inTutorial) {
      this.tutorialHandle = handle;
    }
  }

  private spawnTutorialStepTarget(stepIdx: number): void {
    this.obstacleManager.reset();
    this.clearPowerUps();
    this.clearProjectiles();
    this.tutorialTargetObs = null;
    const pz = this.player.group.position.z;
    const lane = this.player.lane;

    if (stepIdx === 2) {
      this.tutorialTargetObs = this.obstacleManager.spawnTutorialObstacle(ObstacleType.GIMMICK_JUMP, 1, pz - 14);
    } else if (stepIdx === 3) {
      this.tutorialTargetObs = this.obstacleManager.spawnTutorialObstacle(ObstacleType.GIMMICK_SLIDE, 1, pz - 14);
    } else if (stepIdx === 4) {
      this.tutorialTargetObs = this.obstacleManager.spawnTutorialObstacle(ObstacleType.GIMMICK_BOMB, 1, pz - 16);
    } else if (stepIdx === 5) {
      const puLane = lane === 1 ? 2 : 1;
      const pu = new PowerUp(LANE_COORDINATES[puLane], 1.15, pz - 10, puLane);
      this.powerUps.push(pu);
      this.scene.add(pu.mesh);
      this.tutorialTargetObs = this.obstacleManager.spawnTutorialObstacle(ObstacleType.TEACHER, puLane, pz - 22);
    }
  }

  private updateTutorial(dt: number, input: GameInputState): void {
    const started = this.tutorialHandle?.isStarted() ?? false;
    const stepIdx = this.tutorialHandle?.currentStepIndex() ?? -1;
    const stepReady = this.tutorialHandle?.isStepReady() ?? false;
    if (stepIdx !== this.tutorialLastStep) {
      this.tutorialLastStep = stepIdx;
      this.tutorialActionDone = false;
      this.tutorialActionDelay = 0;
    }
    const allowStepAction = started && stepReady && !this.tutorialActionDone;
    const activeInput: GameInputState = started
      ? {
          ...input,
          laneLeft: stepIdx === 1 || stepIdx === 5 ? (allowStepAction ? input.laneLeft : false) : input.laneLeft,
          laneRight: stepIdx === 0 || stepIdx === 5 ? (allowStepAction ? input.laneRight : false) : input.laneRight,
          jump: stepIdx === 2 ? (allowStepAction ? input.jump : false) : input.jump,
          slide: stepIdx === 3 ? (allowStepAction ? input.slide : false) : input.slide,
          attack: stepIdx === 4 ? (allowStepAction ? input.attack : false) : input.attack,
          shootShuriken: stepIdx === 4 ? (allowStepAction ? input.shootShuriken : false) : input.shootShuriken,
          throwBomb: stepIdx === 4 ? (allowStepAction ? input.throwBomb : false) : input.throwBomb,
        }
      : {
          ...input,
          laneLeft: false,
          laneRight: false,
          jump: false,
          slide: false,
          attack: false,
          shootShuriken: false,
          throwBomb: false,
        };

    if (started && stepIdx !== this.tutorialStepSpawned) {
      this.tutorialStepSpawned = stepIdx;
      this.spawnTutorialStepTarget(stepIdx);
    }

    let movedLeft = false;
    let movedRight = false;
    if (activeInput.laneLeft) {
      if (this.player.moveLeft()) {
        movedLeft = true;
        this.soundSystem.playStep();
      } else if (stepIdx === 1) {
        movedLeft = true;
        this.soundSystem.playStep();
      }
    }
    if (activeInput.laneRight) {
      if (this.player.moveRight()) {
        movedRight = true;
        this.soundSystem.playStep();
      } else if (stepIdx === 0) {
        movedRight = true;
        this.soundSystem.playStep();
      }
    }

    if (activeInput.jump) {
      if (this.player.jump()) {
        this.soundSystem.playJump();
        if (stepIdx === 2 && this.tutorialTargetObs && this.player.group.position.z - this.tutorialTargetObs.z > 6.2) {
          this.tutorialTargetObs.z = this.player.group.position.z - 5.5;
          this.tutorialTargetObs.group.position.z = this.tutorialTargetObs.z;
          this.tutorialTargetObs.boundingBox.min.z = this.tutorialTargetObs.z - 0.5;
          this.tutorialTargetObs.boundingBox.max.z = this.tutorialTargetObs.z + 0.5;
        }
      }
    }

    if (activeInput.slide && !this.player.isSliding && !this.player.isJumping) {
      this.soundSystem.playSlide();
      if (stepIdx === 3 && this.tutorialTargetObs && this.player.group.position.z - this.tutorialTargetObs.z > 6.2) {
        this.tutorialTargetObs.z = this.player.group.position.z - 5.0;
        this.tutorialTargetObs.group.position.z = this.tutorialTargetObs.z;
        this.tutorialTargetObs.boundingBox.min.z = this.tutorialTargetObs.z - 0.5;
        this.tutorialTargetObs.boundingBox.max.z = this.tutorialTargetObs.z + 0.5;
      }
    }

    if (activeInput.attack || activeInput.shootShuriken || activeInput.throwBomb) {
      this.performRandomAttack();
    }

    // 各ギミックの直前で停止して入力待ちできるようにする
    let moveSpeed = started && stepIdx >= 2 ? 15.0 : 0;
    if (stepIdx === 2 && this.tutorialTargetObs && !this.tutorialActionDone && !this.player.isJumping) {
      if (this.player.group.position.z - this.tutorialTargetObs.z <= 5.8) {
        moveSpeed = 0;
      }
    } else if (stepIdx === 3 && this.tutorialTargetObs && !this.tutorialActionDone && !this.player.isSliding) {
      if (this.player.group.position.z - this.tutorialTargetObs.z <= 5.5) {
        moveSpeed = 0;
      }
    } else if (stepIdx === 4 && this.tutorialTargetObs && !this.tutorialTargetObs.isDestroyed) {
      if (this.player.group.position.z - this.tutorialTargetObs.z <= 8.5) {
        moveSpeed = 0;
      }
    } else if (stepIdx === 5 && !this.player.isInvincible) {
      const pu = this.powerUps[0];
      if (pu && !pu.isCollected && this.player.group.position.z - pu.mesh.position.z <= 3.5 && this.player.lane !== pu.lane) {
        moveSpeed = 0;
      }
    }
    this.player.group.position.z -= moveSpeed * dt;

    this.player.update(dt, 15, activeInput.slide || (stepIdx === 3 && this.tutorialActionDone));
    if (this.player.isSliding) {
      this.particleSystem.spawnSlideParticles(this.player.group.position);
    }

    const pz = this.player.group.position.z;
    this.corridor.update(pz, dt);

    this.powerUpClock += dt;
    const playerBox = this.player.getBoundingBox();
    for (const p of this.powerUps) {
      p.update(dt, this.powerUpClock);
      if (!p.isCollected && playerBox.intersectsBox(p.boundingBox)) {
        p.isCollected = true;
        this.player.triggerInvincible(10.0);
        this.soundSystem.playPowerUpCollect();
        this.particleSystem.spawnPowerUpBurst(p.mesh.position);
        this.triggerScreenShake(0.6, 0.35);
      }
    }
    this.updateInvincibleEffects();

    this.updateProjectiles(dt);
    const target = this.tutorialTargetObs;
    if (target && !target.isDestroyed) {
      // ステップ5で先生が別レーンにいる場合もプレイヤーのレーンに合わせて正面でぶつかれるようにする
      if (stepIdx === 5 && target.type === ObstacleType.TEACHER) {
        const targetX = LANE_COORDINATES[this.player.lane];
        target.group.position.x += (targetX - target.group.position.x) * Math.min(1, dt * 10);
        const curX = target.group.position.x;
        target.boundingBox.min.set(curX - 0.75, 0, target.z - 0.6);
        target.boundingBox.max.set(curX + 0.75, 2.8, target.z + 0.6);
      }
      for (const card of this.wordCards) {
        if (
          !card.isDead &&
          (card.boundingBox.intersectsBox(target.boundingBox) ||
            (target.type === ObstacleType.GIMMICK_BOMB && card.mesh.position.z <= target.z + 0.8))
        ) {
          card.isDead = true;
          if (target.type === ObstacleType.GIMMICK_BOMB) {
            this.destroyObstacle(target, false);
          } else {
            this.particleSystem.spawnDeskBreak(card.mesh.position);
          }
        }
      }
      for (let i = this.dictionaryBombs.length - 1; i >= 0; i--) {
        const bomb = this.dictionaryBombs[i];
        if (
          !bomb.isExploded &&
          (bomb.boundingBox.intersectsBox(target.boundingBox) ||
            (target.type === ObstacleType.GIMMICK_BOMB && bomb.mesh.position.z <= target.z + 0.8))
        ) {
          bomb.mesh.position.z = target.z;
          bomb.isExploded = true;
          this.triggerBombExplosion(bomb.mesh.position, bomb.blastRadius);
          this.scene.remove(bomb.mesh);
          this.dictionaryBombs.splice(i, 1);
        }
      }
    }

    this.particleSystem.update(dt, pz, 0.6);
    this.fpArms.update(
      dt,
      this.player.runCycle,
      15,
      this.player.isSliding,
      this.player.isJumping,
      this.bombStock
    );
    this.updateCamera(dt);

    if (!stepReady) return;

    // 現在のステップだけを順番に判定し、アクションのアニメーションが見えてから次へ進める
    if (stepIdx === 0) {
      if (movedRight) this.tutorialActionDone = true;
      if (this.tutorialActionDone) {
        this.tutorialActionDelay += dt;
        if (this.tutorialActionDelay >= 0.28) this.tutorialHandle?.advance(0);
      }
    } else if (stepIdx === 1) {
      if (movedLeft) this.tutorialActionDone = true;
      if (this.tutorialActionDone) {
        this.tutorialActionDelay += dt;
        if (this.tutorialActionDelay >= 0.28) this.tutorialHandle?.advance(1);
      }
    } else if (stepIdx === 2 && target) {
      if (!this.tutorialActionDone && pz < target.z) {
        if (this.player.posY >= 0.45 || this.player.isJumping) {
          this.soundSystem.playSignDodge();
          this.tutorialActionDone = true;
        } else {
          this.spawnTutorialStepTarget(2);
        }
      }
      if (this.tutorialActionDone) {
        this.tutorialActionDelay += dt;
        if (this.tutorialActionDelay >= 0.30) this.tutorialHandle?.advance(2);
      }
    } else if (stepIdx === 3 && target) {
      if (!this.tutorialActionDone && pz < target.z) {
        if (this.player.isSliding) {
          this.soundSystem.playSignDodge();
          this.tutorialActionDone = true;
        } else {
          this.spawnTutorialStepTarget(3);
        }
      }
      if (this.tutorialActionDone) {
        this.tutorialActionDelay += dt;
        if (this.tutorialActionDelay >= 0.30) this.tutorialHandle?.advance(3);
      }
    } else if (stepIdx === 4 && target) {
      if (target.isDestroyed) this.tutorialActionDone = true;
      if (this.tutorialActionDone) {
        this.tutorialActionDelay += dt;
        if (this.tutorialActionDelay >= 0.40) this.tutorialHandle?.advance(4);
      }
    } else if (stepIdx === 5 && target) {
      if (!this.tutorialActionDone) {
        if (playerBox.intersectsBox(target.boundingBox)) {
          if (this.player.isInvincible) {
            this.destroyObstacle(target, false, true);
            this.tutorialActionDone = true;
          } else {
            this.spawnTutorialStepTarget(5);
          }
        } else if (pz < target.z - 2) {
          this.spawnTutorialStepTarget(5);
        }
      }
      if (this.tutorialActionDone) {
        this.tutorialActionDelay += dt;
        if (this.tutorialActionDelay >= 0.45) this.tutorialHandle?.advance(5);
      }
    }
  }

  private beginPreChase(): void {
    this.isPreChase = true;
    this.preChaseTimer = 0;
    this.chaseTeacherAnim = 0;

    this.camera.position.set(0, 1.55, this.PRECHASE_CAM_START_Z);
    this.camera.rotation.set(0, 0, 0);
    this.camera.lookAt(0, 1.51, this.PRECHASE_CAM_START_Z - 25);
    this.camera.fov = this.PRECHASE_FOV_START;
    this.camera.updateProjectionMatrix();

    const teacher = this.obstacleManager.createChaseTeacherPreview();
    teacher.group.position.set(0, 0, this.PRECHASE_START_Z);
    this.scene.add(teacher.group);
    this.chaseTeacher = teacher;

    this.uiManager.triggerChaseWarning();
    this.soundSystem.playCaughtAlarm();
    this.triggerScreenShake(0.4, 0.25);
  }

  private updatePreChase(dt: number): void {
    this.preChaseTimer += dt;
    const t = Math.min(1.0, this.preChaseTimer / this.PRECHASE_DURATION);
    const ease = t * t;

    if (this.chaseTeacher) {
      this.chaseTeacherAnim += dt * 12;
      this.chaseTeacher.leftLeg.rotation.x = Math.sin(this.chaseTeacherAnim) * 0.6;
      this.chaseTeacher.rightLeg.rotation.x = -Math.sin(this.chaseTeacherAnim) * 0.6;

      this.chaseTeacher.crossArm.rotation.x = -Math.abs(Math.sin(this.chaseTeacherAnim * 0.5)) * 0.9;

      this.chaseTeacher.group.position.z =
        this.PRECHASE_START_Z + ease * (this.PRECHASE_END_Z - this.PRECHASE_START_Z);

      if (Math.floor(this.chaseTeacherAnim / Math.PI) % 2 === 0) {
        this.triggerScreenShake(0.1 + t * 0.3, 0.12);
      }
    }

    this.corridor.update(this.player.group.position.z, dt);
    this.particleSystem.update(dt, this.player.group.position.z, 0);

    const camZ = this.PRECHASE_CAM_START_Z + ease * (0 - this.PRECHASE_CAM_START_Z);
    const fov = this.PRECHASE_FOV_START + ease * (78 - this.PRECHASE_FOV_START);

    this.camera.position.set(0, 1.55, camZ);
    this.camera.rotation.set(0, 0, 0);
    this.camera.lookAt(0, 1.51, camZ - 25);
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();

    if (this.shakeDuration > 0) {
      this.shakeDuration -= dt;
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.z += (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity *= Math.pow(0.05, dt);
    }

    if (this.preChaseTimer >= this.PRECHASE_DURATION) {
      this.endPreChase();
    }
  }

  private endPreChase(): void {
    this.isPreChase = false;

    if (this.chaseTeacher) {
      this.scene.remove(this.chaseTeacher.group);
      this.chaseTeacher = null;
    }

    this.uiManager.hideChaseWarning();
    this.uiManager.triggerWhiteFlash();
    this.triggerScreenShake(1.0, 0.3);
    this.soundSystem.playEscapeDash();

    this.beginCountdownSequence();
  }

  private beginCountdownSequence(): void {
    this.isCountingDown = true;
    this.countdownTimer = 0;
    this.countdownStep = 0;

    // 導入演出の先生が去った直後に前方障害物を事前配置し、カウントダウン中の視界を整える
    this.obstacleManager.update(0, this.START_SPEED, 0, true);

    this.camera.position.set(0, 1.55, 0);
    this.camera.rotation.set(0, 0, 0);
    this.camera.lookAt(0, 1.51, -25);
    this.camera.fov = 78;
    this.camera.updateProjectionMatrix();

    this.fpArms.reset();
    this.fpArms.group.visible = true;
    this.fpArms.update(0, 0, 0, false, false, this.bombStock);

    // 光源数を描画時と揃えてから非同期コンパイルし、ループ中の初回コンパイル落ちを防ぐ
    this.balancePointLights();
    this.renderer.compileAsync(this.scene, this.camera).catch(() => {});

    this.renderFrame();
  }

  private updateCountdown(dt: number): void {
    this.countdownTimer += dt;
    this.corridor.update(0, dt);
    this.player.update(dt, 15, false);
    this.particleSystem.update(dt, 0, 0);
    this.fpArms.update(dt, 0, 0, false, false, this.bombStock);
    this.updateCamera(dt);

    this.obstacleManager.update(0, this.START_SPEED, dt, true);

    if (this.countdownStep === 0 && this.countdownTimer >= 0.45) {
      this.countdownStep = 1;
      this.uiManager.showCountdown('3');
      this.soundSystem.playCountdownBeep(false);
    } else if (this.countdownStep === 1 && this.countdownTimer >= 0.95) {
      this.countdownStep = 2;
      this.uiManager.showCountdown('2');
      this.soundSystem.playCountdownBeep(false);
    } else if (this.countdownStep === 2 && this.countdownTimer >= 1.45) {
      this.countdownStep = 3;
      this.uiManager.showCountdown('1');
      this.soundSystem.playCountdownBeep(false);
    } else if (this.countdownStep === 3 && this.countdownTimer >= 1.95) {
      this.countdownStep = 4;
      this.uiManager.showCountdown('GO');
      this.soundSystem.playCountdownBeep(true);
      this.uiManager.triggerWhiteFlash();
      this.triggerScreenShake(0.8, 0.4);
      this.soundSystem.startBgm();
      this.soundSystem.setSpeedFactor(1.0);
    } else if (this.countdownStep === 4 && this.countdownTimer >= 2.4) {
      this.isCountingDown = false;
      this.uiManager.hideCountdown();
      this.state = GameState.PLAYING;
      if (benchParam('scene') === 'play' || benchParam('scene') === 'clear') benchReady('play-start');
    }
  }

  private startGame(isDemo: boolean): void {
    this.state = isDemo ? GameState.DEMO : GameState.PLAYING;
    if (!isDemo) { mountPlayGuide(); reportRoundStart(); }
    this.scoreData = {
      score: 0,
      combo: 0,
      maxCombo: 0,
      distance: 0,
      destroyedCount: 0,
      dodgedSignsCount: 0,
      timeRemaining: 90.0,
      grade: 'C',
    };

    this.currentSpeed = this.START_SPEED;
    this.speedMilestone150 = false;
    this.speedMilestone200 = false;
    this.bombStock = 3;
    this.bombReloadTimer = 0;
    this.shakeIntensity = 0;
    this.timeScale = 1.0;
    this.isFallingDeath = false;
    this.usedInvincibleItem = false;
    this.deathFallTimer = 0;
    this.demoElapsedTime = 0;
    this.demoAttackTimer = 0;

    this.clearProjectiles();
    this.particleSystem.clearAll();
    this.corridor.reset();
    this.corridor.update(0, 0);
    this.obstacleManager.reset();
    this.player.reset();
    this.obstacleManager.update(0, this.START_SPEED, 0, true);

    this.camera.position.set(0, 1.55, 0);
    this.camera.rotation.set(0, 0, 0);
    this.camera.lookAt(0, 1.51, -25);
    this.camera.fov = 78;
    this.camera.updateProjectionMatrix();

    this.fpArms.reset();
    this.fpArms.group.visible = true;
    this.fpArms.update(0, 0, 0, false, false, 3);

    this.uiManager.setGameState(this.state);

    if (!isDemo) {
      this.soundSystem.startBgm();
      this.soundSystem.setSpeedFactor(1.0);
    } else {
      this.soundSystem.stopBgm();
    }
  }

  private clearProjectiles(): void {
    for (const card of this.wordCards) {
      this.scene.remove(card.mesh);
    }
    this.wordCards = [];

    for (const bomb of this.dictionaryBombs) {
      this.scene.remove(bomb.mesh);
    }
    this.dictionaryBombs = [];

    for (const proj of this.teacherProjectiles) {
      this.scene.remove(proj.mesh);
    }
    this.teacherProjectiles = [];

    this.clearPowerUps();
    this.powerUpSpawnIndex = 0;
    this.powerUpClock = 0;
    if (this.invincibleLight) {
      this.scene.remove(this.invincibleLight);
      this.invincibleLight = null;
    }
    this.wasInvincible = false;

    this.isClearOutro = false;
    this.clearOutroTimer = 0;
    this.clearGatePassed = false;
    this.removeClearOutroProps();
  }

  private removeClearOutroProps(): void {
    if (this.clearGate) {
      this.scene.remove(this.clearGate);
      this.clearGate = null;
    }
    if (this.clearExit) {
      this.scene.remove(this.clearExit);
      this.clearExit = null;
    }
    this.corridor.setExitClip(null);
  }

  private clearPowerUps(): void {
    for (const p of this.powerUps) {
      p.dispose(this.scene);
    }
    this.powerUps = [];
  }

  private isPowerUpSpotClear(lane: LaneIndex, z: number): boolean {
    const clearance = 4.0;
    const laneX = LANE_COORDINATES[lane];

    for (const obs of this.obstacleManager.getObstacles()) {
      if (obs.isDestroyed) continue;
      if (Math.abs(obs.z - z) >= clearance) continue;

      // 全レーン封鎖ギミックとはレーンを問わず重複させない
      if (
        obs.type === ObstacleType.GIMMICK_JUMP ||
        obs.type === ObstacleType.GIMMICK_SLIDE ||
        obs.type === ObstacleType.GIMMICK_BOMB
      ) {
        return false;
      }

      const obsX = obs.group.position.x;
      if (Math.abs(obsX - laneX) < 1.6) {
        return false;
      }
    }

    for (const coin of this.obstacleManager.getCoins()) {
      if (coin.isCollected) continue;
      if (coin.lane === lane && Math.abs(coin.mesh.position.z - z) < clearance) {
        return false;
      }
    }

    return true;
  }

  private spawnPowerUp(): void {
    const baseZ = this.player.group.position.z - 85;

    let chosenLane: LaneIndex = 1;
    let chosenZ = baseZ;
    let found = false;

    for (let attempt = 0; attempt < 6 && !found; attempt++) {
      const z = baseZ - attempt * 6;
      const laneOrder = ([0, 1, 2] as LaneIndex[]).sort(() => Math.random() - 0.5);
      for (const lane of laneOrder) {
        if (this.isPowerUpSpotClear(lane, z)) {
          chosenLane = lane;
          chosenZ = z;
          found = true;
          break;
        }
      }
    }

    if (!found) {
      chosenLane = 1;
      chosenZ = baseZ - 40;
    }

    const powerUp = new PowerUp(LANE_COORDINATES[chosenLane], 1.3, chosenZ, chosenLane);
    this.scene.add(powerUp.mesh);
    this.powerUps.push(powerUp);
  }

  private loop = (): void => {
    requestAnimationFrame(this.loop);

    const rawDelta = Math.min(this.clock.getDelta(), 0.08);
    const dt = rawDelta * this.timeScale;

    const input = this.inputManager.update(rawDelta);

    // ポーズ中は進行を止め、描画だけ維持する
    if (this.pause.isOpen) {
      this.renderFrame();
      return;
    }

    this.checkAttractMode(input);

    if (this.inTutorial) {
      this.updateTutorial(rawDelta, input);
      this.renderFrame();
      return;
    }

    if (this.isPreChase) {
      this.updatePreChase(rawDelta);
      this.renderFrame();
      return;
    }

    if (this.isCountingDown) {
      this.updateCountdown(rawDelta);
      this.renderFrame();
      return;
    }

    switch (this.state) {
      case GameState.TITLE:
        this.updateTitle(rawDelta, input);
        break;

      case GameState.DEMO:
        this.updateDemo(dt, input);
        break;

      case GameState.PLAYING:
        this.updatePlaying(dt, input);
        break;

      case GameState.GAMEOVER:
      case GameState.CLEARED:
        this.updateResult(rawDelta, input);
        break;
    }

    this.updateCamera(rawDelta);
    this.renderFrame();
  };

  private checkAttractMode(_input: GameInputState): void {
    // ユーザー指定により無操作デモ遷移は撤廃。タイトル画面を常時維持する。
  }

  // タイトルのカメラは titleScrollZ+4 にいるので、最初の区画(z<=0)の手前に床の無い隙間ができないよう-4から始める
  private readonly TITLE_START_Z = -4;
  private titleScrollZ: number = this.TITLE_START_Z;

  private updateTitle(_dt: number, input: GameInputState): void {
    this.fpArms.group.visible = false;
    this.titleScrollZ -= 8 * _dt;
    this.corridor.update(this.titleScrollZ, _dt);
    this.obstacleManager.update(this.titleScrollZ, 8, _dt, true);
    this.camera.position.set(0, 1.8, this.titleScrollZ + 4.0);
    this.camera.rotation.set(0, 0, 0);
    this.camera.lookAt(0, 1.4, this.titleScrollZ - 20);

    if (input.startOrRetry || input.attack || input.shootShuriken || input.throwBomb || input.jump) {
      this.startWithCountdown();
    }
  }

  private updateResult(dt: number, input: GameInputState): void {
    this.fpArms.group.visible = false;
    this.particleSystem.update(dt, this.player.group.position.z, 0);
    this.corridor.update(this.player.group.position.z, dt);

    if (this.isNameEntryOpen) return;

    // 移動は受付待ちの間も効かせ、確定のみ誤爆防止で待機する
    for (const dir of input.menuNav) {
      this.resultFocus = (this.resultFocus + dir + 3) % 3;
      this.updateResultFocus();
      this.soundSystem.playCoin();
    }
    if (performance.now() < this.resultArmTime) return;

    if (input.startOrRetry) {
      if (this.resultFocus === 0) {
        this.startWithCountdown();
      } else if (this.resultFocus === 1) {
        this.showTitle();
      } else {
        returnToHub();
      }
    } else if (input.cancel) {
      this.showTitle();
    }
  }

  private updatePlaying(dt: number, input: GameInputState): void {
    if (this.isClearOutro) {
      this.updateClearOutro(dt);
      return;
    }

    // ベンチマーク用無敵モードでは無敵時間を補充し続ける
    if (this.godMode) {
      if (!this.player.isInvincible) this.uiManager.triggerInvincibleStart();
      if (this.player.getInvincibleRemaining() < 5.0 || !this.player.isInvincible) this.player.triggerInvincible(10.0);
    }

    if (this.isFallingDeath) {
      this.deathFallTimer += dt;
      this.currentSpeed = Math.max(0, this.currentSpeed - 60 * dt);
      const moveZ = -this.currentSpeed * dt;
      this.player.group.position.z += moveZ;

      this.corridor.update(this.player.group.position.z, dt);
      this.obstacleManager.update(this.player.group.position.z, this.currentSpeed, dt, false, this.scoreData.timeRemaining > 3.0);
      this.updateClearYard();
      this.updateProjectiles(dt);
      this.particleSystem.update(dt, this.player.group.position.z, 0.2);
      this.fpArms.update(dt, 0, 0, false, false, 0);

      if (this.deathFallTimer >= 0.75) {
        this.isFallingDeath = false;
        this.finishGame(GameState.GAMEOVER);
      }
      return;
    }

    this.scoreData.timeRemaining -= dt;
    const elapsedTime = 90.0 - this.scoreData.timeRemaining;

    if (
      this.powerUpSpawnIndex < this.POWERUP_SPAWN_TIMES.length &&
      elapsedTime >= this.POWERUP_SPAWN_TIMES[this.powerUpSpawnIndex]
    ) {
      this.spawnPowerUp();
      this.powerUpSpawnIndex++;
    }

    const t = Math.min(1.0, Math.max(0.0, elapsedTime / 90.0));
    const speedCurve = 0.55 * t + 0.45 * (t * t);
    this.currentSpeed = this.START_SPEED + (this.MAX_SPEED - this.START_SPEED) * speedCurve;

    const speedKmh = this.currentSpeed * 3.6;
    if (!this.speedMilestone150 && speedKmh >= 150) {
      this.speedMilestone150 = true;
      this.soundSystem.playSpeedUp();
      this.triggerScreenShake(0.6, 0.35);
    }
    if (!this.speedMilestone200 && speedKmh >= 200) {
      this.speedMilestone200 = true;
      this.soundSystem.playSpeedUp();
      this.triggerScreenShake(0.8, 0.45);
    }

    this.soundSystem.setSpeedFactor(this.currentSpeed / this.START_SPEED);

    if (this.scoreData.timeRemaining <= 0) {
      this.scoreData.timeRemaining = 0;
      this.beginClearOutro();
      return;
    }

    // 残り 3 秒で新規障害物を止め、時間切れ前に出口と校門を視界の奥へ事前配置する
    if (this.scoreData.timeRemaining <= 3.0 && !this.clearExit) {
      const zeroTimeZ = this.player.group.position.z - this.currentSpeed * this.scoreData.timeRemaining;
      this.spawnClearYardAt(zeroTimeZ);
    }

    if (input.laneLeft) {
      if (this.player.moveLeft()) {
        this.soundSystem.playStep();
      }
    }
    if (input.laneRight) {
      if (this.player.moveRight()) {
        this.soundSystem.playStep();
      }
    }

    if (input.jump) {
      if (this.player.jump()) {
        this.soundSystem.playJump();
      }
    }

    if (input.slide && !this.player.isSliding && !this.player.isJumping) {
      this.soundSystem.playSlide();
    }

    if (input.attack || input.shootShuriken || input.throwBomb) {
      this.performRandomAttack();
    }

    const moveZ = -this.currentSpeed * dt;
    this.player.group.position.z += moveZ;
    this.scoreData.distance += Math.abs(moveZ);

    const comboMultiplier = 1.0 + Math.min(5.0, this.scoreData.combo * 0.1);
    this.scoreData.score += this.currentSpeed * 4 * comboMultiplier * dt;

    this.player.update(dt, this.currentSpeed, input.slide);

    if (this.player.isSliding) {
      this.particleSystem.spawnSlideParticles(this.player.group.position);
    }

    this.corridor.update(this.player.group.position.z, dt);
    this.obstacleManager.update(this.player.group.position.z, this.currentSpeed, dt, false, this.scoreData.timeRemaining > 3.0);
    this.updateClearYard();

    this.powerUpClock += dt;
    for (let i = this.powerUps.length - 1; i >= 0; i--) {
      const p = this.powerUps[i];
      p.update(dt, this.powerUpClock);
      if (p.mesh.position.z > this.player.group.position.z + 15 || p.isGone()) {
        p.dispose(this.scene);
        this.powerUps.splice(i, 1);
      }
    }

    this.updateProjectiles(dt);
    this.checkCollisions();

    this.updateInvincibleEffects();

    const speedRatio = this.currentSpeed / this.START_SPEED;
    this.particleSystem.update(dt, this.player.group.position.z, speedRatio);

    this.fpArms.update(
      dt,
      this.player.runCycle,
      this.currentSpeed,
      this.player.isSliding,
      this.player.isJumping,
      this.bombStock
    );

    const reloadProgress = this.bombStock < 3 ? this.bombReloadTimer / this.BOMB_RELOAD_INTERVAL : 1.0;
    this.uiManager.updateHUD(
      this.scoreData.score,
      this.scoreData.combo,
      this.scoreData.timeRemaining,
      speedKmh,
      this.bombStock,
      reloadProgress
    );
  }

  private updateDemo(dt: number, input: GameInputState): void {
    // デモ走行中の入力は直接ゲーム開始せずタイトル画面へ戻す
    if (input.anyKey || input.startOrRetry || input.attack || input.shootShuriken || input.throwBomb || input.jump) {
      this.showTitle();
      return;
    }

    this.demoElapsedTime += dt;
    if (this.demoElapsedTime >= this.DEMO_DURATION) {
      this.startGame(true);
      return;
    }

    this.demoAttackTimer -= dt;

    const playerZ = this.player.group.position.z;
    const playerX = this.player.currentX;
    const currentLane = this.player.lane;

    const upcoming = this.obstacleManager.getObstacles()
      .filter(o => !o.isDestroyed && o.z < playerZ && o.z > playerZ - 48)
      .sort((a, b) => b.z - a.z);

    let aiSlide = false;
    let needAttack = false;

    const laneScores = [0, 0, 0]; // 低い値ほど優先レーン

    for (const obs of upcoming) {
      const dist = playerZ - obs.z;
      if (dist <= 0 || dist > 42) continue;

      const weight = Math.max(1, (42 - dist) / 5);

      if (obs.type === ObstacleType.TEACHER) {
        const tX = obs.group.position.x;
        for (let l = 0; l < 3; l++) {
          const lX = (l - 1) * 3;
          const distToTeacher = Math.abs(lX - tX);
          if (distToTeacher < 2.0) {
            laneScores[l] += 600 * weight;
          } else if (distToTeacher < 3.5) {
            laneScores[l] += 200 * weight;
          }
        }
      } else if (obs.type === ObstacleType.FIRE) {
        laneScores[obs.lane] += 550 * weight;
      } else if (
        obs.type === ObstacleType.GIMMICK_JUMP ||
        obs.type === ObstacleType.GIMMICK_SLIDE ||
        obs.type === ObstacleType.GIMMICK_BOMB
      ) {
      } else {
        const obsLane = obs.lane;
        if (obsLane >= 0 && obsLane < 3) {
          laneScores[obsLane] += 40 * weight;
        }
      }
    }

    const upcomingCoins = this.obstacleManager.getCoins()
      .filter(c => !c.isCollected && c.mesh.position.z < playerZ && c.mesh.position.z > playerZ - 38);

    for (const coin of upcomingCoins) {
      const dist = playerZ - coin.mesh.position.z;
      const coinWeight = Math.max(1, (38 - dist) / 4);
      laneScores[coin.lane] -= 90 * coinWeight;
    }

    let bestLane = currentLane;
    let lowestScore = laneScores[currentLane];

    for (let l = 0; l < 3; l++) {
      // チャタリング防止のため 25pt 以上の差がある場合のみレーン変更する
      if (laneScores[l] < lowestScore - 25) {
        lowestScore = laneScores[l];
        bestLane = l as LaneIndex;
      }
    }

    const nearTeacher = upcoming.find(o => o.type === ObstacleType.TEACHER && (playerZ - o.z) < 32);
    if (nearTeacher) {
      const tX = nearTeacher.group.position.x;
      if (Math.abs(tX - playerX) < 2.2) {
        if (bestLane === currentLane) {
          bestLane = (currentLane === 1 ? (tX > 0 ? 0 : 2) : 1) as LaneIndex;
        }
      }
    }

    const nearFire = upcoming.find(o => o.type === ObstacleType.FIRE && o.lane === currentLane && (playerZ - o.z) < 28);
    if (nearFire) {
      const safeLanes = ([0, 1, 2] as LaneIndex[]).filter(l => l !== currentLane);
      bestLane = safeLanes.sort((a, b) => laneScores[a] - laneScores[b])[0];
    }

    if (bestLane < currentLane) {
      this.player.moveLeft();
    } else if (bestLane > currentLane) {
      this.player.moveRight();
    }

    for (const proj of this.teacherProjectiles) {
      if (proj.isDead) continue;
      const distZ = playerZ - proj.mesh.position.z;
      if (distZ > 0 && distZ < 30) {
        const diffX = Math.abs(proj.mesh.position.x - playerX);
        if (diffX < 2.0) {
          needAttack = true;
          if (distZ < 12) {
            if (currentLane === 1) {
              if (laneScores[0] <= laneScores[2]) this.player.moveLeft();
              else this.player.moveRight();
            } else if (currentLane === 0) {
              this.player.moveRight();
            } else {
              this.player.moveLeft();
            }
          }
        }
      }
    }

    for (const obs of upcoming) {
      const dist = playerZ - obs.z;
      if (dist <= 0) continue;

      const isSameLane = obs.lane === currentLane || Math.abs(obs.group.position.x - playerX) < 1.8;

      if (obs.type === ObstacleType.HANGING_SIGN && isSameLane) {
        if (dist < 22 && dist > -1.5) {
          aiSlide = true;
        }
      }

      if (obs.type === ObstacleType.GIMMICK_SLIDE) {
        if (dist < 24 && dist > -1.5) {
          aiSlide = true;
        }
      }

      if (obs.type === ObstacleType.GIMMICK_JUMP) {
        if (dist < 15 && dist > 3.0 && !this.player.isJumping) {
          this.player.jump();
        }
      }

      if (obs.type === ObstacleType.GIMMICK_BOMB) {
        if (dist < 32 && dist > 1.0) {
          needAttack = true;
        }
      }

      if (obs.type === ObstacleType.CHARGING_CART) {
        if (isSameLane) {
          if (dist < 35) {
            needAttack = true;
            if (dist < 20) {
              if (currentLane === 1) {
                if (laneScores[0] <= laneScores[2]) this.player.moveLeft();
                else this.player.moveRight();
              } else if (currentLane === 0) {
                this.player.moveRight();
              } else {
                this.player.moveLeft();
              }
            }
          }
        }
      }

      if (obs.type === ObstacleType.FALLING_LOCKER && isSameLane) {
        if (dist < 28) {
          needAttack = true;
          if (dist < 16 && !this.player.isJumping) {
            this.player.jump();
          }
        }
      }

      if (
        (obs.type === ObstacleType.BOUNCING_BALL || obs.type === ObstacleType.SWEEPING_POLISHER) &&
        dist < 32
      ) {
        if (Math.abs(obs.group.position.x - playerX) < 2.4) {
          needAttack = true;
        }
      }

      if (
        (obs.type === ObstacleType.DESK_CHAIR || obs.type === ObstacleType.LOCKER_VAULT) &&
        isSameLane &&
        dist < 30
      ) {
        if (obs.type === ObstacleType.DESK_CHAIR && dist < 14 && dist > 3.0 && !this.player.isJumping) {
          if (Math.random() < 0.5) {
            this.player.jump();
          } else {
            needAttack = true;
          }
        } else {
          needAttack = true;
        }
      }
    }

    if (needAttack && this.demoAttackTimer <= 0) {
      this.performRandomAttack();
      this.demoAttackTimer = 0.14;
    }

    this.currentSpeed = 32.0;
    const moveZ = -this.currentSpeed * dt;
    this.player.group.position.z += moveZ;
    this.player.update(dt, this.currentSpeed, aiSlide);

    if (aiSlide) {
      this.particleSystem.spawnSlideParticles(this.player.group.position);
    }

    this.corridor.update(this.player.group.position.z, dt);
    this.obstacleManager.update(this.player.group.position.z, this.currentSpeed, dt);
    this.updateProjectiles(dt);
    this.checkCollisions();
    this.particleSystem.update(dt, this.player.group.position.z, 1.0);

    this.fpArms.update(
      dt,
      this.player.runCycle,
      this.currentSpeed,
      aiSlide,
      this.player.isJumping,
      this.bombStock
    );

    if (this.bombStock < 3) {
      this.bombReloadTimer += dt;
      if (this.bombReloadTimer >= this.BOMB_RELOAD_INTERVAL) {
        this.bombStock++;
        this.bombReloadTimer = 0;
      }
    }

    this.uiManager.updateHUD(
      this.scoreData.score,
      this.scoreData.combo,
      90.0,
      this.currentSpeed * 3.6,
      this.bombStock,
      1.0
    );
  }

  private performRandomAttack(): void {
    if (Math.random() < 0.5) {
      this.spawnShuriken();
    } else {
      this.spawnBomb();
    }
  }

  private spawnShuriken(): void {
    const spawnPos = new THREE.Vector3(
      this.camera.position.x + 0.28,
      this.camera.position.y - 0.18,
      this.camera.position.z - 0.65
    );
    const card = new WordCard(spawnPos, this.currentSpeed);
    this.scene.add(card.mesh);
    this.wordCards.push(card);
    this.soundSystem.playShuriken();
    this.fpArms.triggerShuriken();
  }

  private spawnBomb(): void {
    const spawnPos = new THREE.Vector3(
      this.camera.position.x + 0.15,
      this.camera.position.y - 0.05,
      this.camera.position.z - 0.85
    );
    const bomb = new DictionaryBomb(spawnPos, this.currentSpeed);
    this.scene.add(bomb.mesh);
    this.dictionaryBombs.push(bomb);
    this.soundSystem.playBombThrow();
    this.fpArms.triggerBombThrow(1);
  }

  private spawnTeacherProjectile(pos: THREE.Vector3): void {
    const proj = new TeacherProjectile(pos);
    this.scene.add(proj.mesh);
    this.teacherProjectiles.push(proj);
    this.soundSystem.playTeacherAttack();
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.wordCards.length - 1; i >= 0; i--) {
      const card = this.wordCards[i];
      card.update(dt);
      this.particleSystem.spawnShurikenTrail(card.mesh.position);

      if (card.isDead) {
        this.scene.remove(card.mesh);
        this.wordCards.splice(i, 1);
      }
    }

    for (let i = this.dictionaryBombs.length - 1; i >= 0; i--) {
      const bomb = this.dictionaryBombs[i];
      const exploded = bomb.update(dt);
      this.particleSystem.spawnBombTrail(bomb.mesh.position);

      if (exploded || bomb.isExploded) {
        this.triggerBombExplosion(bomb.mesh.position, bomb.blastRadius);
        this.scene.remove(bomb.mesh);
        this.dictionaryBombs.splice(i, 1);
      }
    }

    const playerZ = this.player.group.position.z;
    for (let i = this.teacherProjectiles.length - 1; i >= 0; i--) {
      const proj = this.teacherProjectiles[i];
      proj.update(dt, playerZ);

      if (proj.isDead) {
        this.scene.remove(proj.mesh);
        this.teacherProjectiles.splice(i, 1);
      }
    }
  }

  private triggerBombExplosion(blastCenter: THREE.Vector3, radius: number): void {
    this.triggerScreenShake(1.25, 0.55);
    this.soundSystem.playHugeExplosion();
    this.particleSystem.spawnBombExplosion(blastCenter, this.camera.position);

    const obstacles = this.obstacleManager.getObstacles();
    let hitAny = false;

    for (const obs of obstacles) {
      if (obs.isDestroyed) continue;

      const obsPos = obs.group.position;
      const dist = obsPos.distanceTo(blastCenter);

      if (dist <= radius || (obs.type === ObstacleType.GIMMICK_BOMB && Math.abs(obs.z - blastCenter.z) < 5.0)) {
        if (
          obs.type === ObstacleType.TEACHER ||
          obs.type === ObstacleType.FIRE ||
          obs.type === ObstacleType.GIMMICK_SLIDE ||
          obs.type === ObstacleType.GIMMICK_JUMP ||
          obs.type === ObstacleType.HANGING_SIGN
        ) {
          continue;
        }

        this.destroyObstacle(obs, true);
        hitAny = true;
      }
    }

    for (let i = this.teacherProjectiles.length - 1; i >= 0; i--) {
      const proj = this.teacherProjectiles[i];
      if (proj.mesh.position.distanceTo(blastCenter) <= radius) {
        proj.isDead = true;
        this.particleSystem.spawnDeskBreak(proj.mesh.position);
        this.scene.remove(proj.mesh);
        this.teacherProjectiles.splice(i, 1);
        hitAny = true;
      }
    }

    if (hitAny) {
      this.addCombo();
    }
  }

  private destroyObstacle(obs: Obstacle, isBomb: boolean, forced: boolean = false): void {
    if (obs.isDestroyed) return;

    // 通常破壊不可の障害物も無敵突撃（forced=true）時のみ破壊を許可する
    if (
      !forced &&
      (
        obs.type === ObstacleType.TEACHER ||
        obs.type === ObstacleType.GIMMICK_SLIDE ||
        obs.type === ObstacleType.GIMMICK_JUMP ||
        obs.type === ObstacleType.HANGING_SIGN
      )
    ) {
      return;
    }

    this.particleSystem.spawnObstacleCrumble(obs.group, isBomb || forced);

    if (forced && obs.type === ObstacleType.TEACHER) {
      this.soundSystem.playLockerBreak();
      this.particleSystem.spawnLockerBreak(obs.group.position);
      this.scoreData.score += 1500 * (1 + Math.min(5.0, this.scoreData.combo * 0.1));
      this.scoreData.destroyedCount++;
    } else if (forced && obs.type === ObstacleType.FIRE) {
      this.soundSystem.playLockerBreak();
      this.particleSystem.spawnBombExplosion(obs.group.position, this.camera.position);
      this.scoreData.score += 400 * (1 + Math.min(5.0, this.scoreData.combo * 0.1));
      this.scoreData.destroyedCount++;
    } else if (forced && obs.type === ObstacleType.HANGING_SIGN) {
      this.soundSystem.playDeskBreak();
      this.particleSystem.spawnDeskBreak(obs.group.position);
      this.scoreData.score += 500 * (1 + Math.min(5.0, this.scoreData.combo * 0.1));
      this.scoreData.destroyedCount++;
    } else if (forced && (obs.type === ObstacleType.GIMMICK_JUMP || obs.type === ObstacleType.GIMMICK_SLIDE)) {
      this.soundSystem.playLockerBreak();
      this.particleSystem.spawnLockerBreak(obs.group.position);
      this.scoreData.score += 700 * (1 + Math.min(5.0, this.scoreData.combo * 0.1));
      this.scoreData.destroyedCount++;
    } else if (obs.type === ObstacleType.DESK_CHAIR) {
      this.soundSystem.playDeskBreak();
      this.particleSystem.spawnDeskBreak(obs.group.position);
      this.scoreData.score += 250 * (1 + Math.min(5.0, this.scoreData.combo * 0.1));
      this.scoreData.destroyedCount++;
    } else if (obs.type === ObstacleType.LOCKER_VAULT || obs.type === ObstacleType.GIMMICK_BOMB) {
      this.soundSystem.playLockerBreak();
      this.particleSystem.spawnLockerBreak(obs.group.position);
      this.scoreData.score += 800 * (1 + Math.min(5.0, this.scoreData.combo * 0.1));
      this.scoreData.destroyedCount++;
    } else if (obs.type === ObstacleType.CHARGING_CART) {
      this.soundSystem.playLockerBreak();
      this.particleSystem.spawnBombExplosion(obs.group.position, this.camera.position);
      this.scoreData.score += 1200 * (1 + Math.min(5.0, this.scoreData.combo * 0.1));
      this.scoreData.destroyedCount++;
    } else if (obs.type === ObstacleType.FALLING_LOCKER) {
      this.soundSystem.playLockerBreak();
      this.particleSystem.spawnLockerBreak(obs.group.position);
      this.scoreData.score += 800 * (1 + Math.min(5.0, this.scoreData.combo * 0.1));
      this.scoreData.destroyedCount++;
    } else if (obs.type === ObstacleType.BOUNCING_BALL) {
      this.soundSystem.playDeskBreak();
      this.particleSystem.spawnDeskBreak(obs.group.position);
      this.scoreData.score += 400 * (1 + Math.min(5.0, this.scoreData.combo * 0.1));
      this.scoreData.destroyedCount++;
    } else if (obs.type === ObstacleType.SWEEPING_POLISHER) {
      this.soundSystem.playLockerBreak();
      this.particleSystem.spawnDeskBreak(obs.group.position);
      this.scoreData.score += 500 * (1 + Math.min(5.0, this.scoreData.combo * 0.1));
      this.scoreData.destroyedCount++;
    }

    this.obstacleManager.removeObstacle(obs);
  }

  private checkCollisions(): void {
    const playerBox = this.player.getBoundingBox();

    const coins = this.obstacleManager.getCoins();
    for (const coin of coins) {
      if (coin.isCollected) continue;
      if (playerBox.intersectsBox(coin.boundingBox)) {
        this.obstacleManager.removeCoin(coin);
        this.addCombo();
        const baseCoinScore = 1000;
        const totalCoinScore = Math.floor(baseCoinScore * (1 + Math.min(5.0, this.scoreData.combo * 0.15)));
        this.scoreData.score += totalCoinScore;
        this.soundSystem.playCoin(this.scoreData.combo);
        this.uiManager.triggerScorePop();
        this.particleSystem.spawnCoinBlurEffect(coin.mesh.position);
      }
    }

    const obstacles = this.obstacleManager.getObstacles();

    for (const obs of obstacles) {
      if (obs.isDestroyed) continue;

      const obsBox = obs.boundingBox;

      for (const card of this.wordCards) {
        if (card.isDead) continue;
        if (card.boundingBox.intersectsBox(obsBox)) {
          card.isDead = true;

          if (
            obs.type === ObstacleType.DESK_CHAIR ||
            obs.type === ObstacleType.LOCKER_VAULT ||
            obs.type === ObstacleType.CHARGING_CART ||
            obs.type === ObstacleType.GIMMICK_BOMB ||
            obs.type === ObstacleType.FALLING_LOCKER ||
            obs.type === ObstacleType.BOUNCING_BALL ||
            obs.type === ObstacleType.SWEEPING_POLISHER
          ) {
            this.destroyObstacle(obs, false);
            this.addCombo();
          } else {
            this.particleSystem.spawnDeskBreak(card.mesh.position);
          }
          break;
        }
      }

      for (const bomb of this.dictionaryBombs) {
        if (bomb.isExploded) continue;
        if (bomb.boundingBox.intersectsBox(obsBox)) {
          bomb.isExploded = true;
          break;
        }
      }

      if (obs.type === ObstacleType.HANGING_SIGN && !obs.hasDodged) {
        if (this.player.group.position.z < obs.z && this.player.lane === obs.lane) {
          if (this.player.isSliding) {
            obs.hasDodged = true;
            this.scoreData.score += 500 * (1 + Math.min(5.0, this.scoreData.combo * 0.1));
            this.scoreData.dodgedSignsCount++;
            this.soundSystem.playSignDodge();
            this.addCombo();
          }
        }
      }

      if (obs.type === ObstacleType.GIMMICK_JUMP && !obs.hasDodged) {
        if (this.player.group.position.z < obs.z) {
          if (this.player.posY >= 0.95) {
            obs.hasDodged = true;
            this.scoreData.score += 600 * (1 + Math.min(5.0, this.scoreData.combo * 0.1));
            this.soundSystem.playSignDodge();
            this.addCombo();
          }
        }
      }

      if (obs.type === ObstacleType.GIMMICK_SLIDE && !obs.hasDodged) {
        if (this.player.group.position.z < obs.z) {
          if (this.player.isSliding) {
            obs.hasDodged = true;
            this.scoreData.score += 600 * (1 + Math.min(5.0, this.scoreData.combo * 0.1));
            this.soundSystem.playSignDodge();
            this.addCombo();
          }
        }
      }

      if (obs.type === ObstacleType.GIMMICK_JUMP && this.player.posY >= 0.95) {
        continue;
      }
      if (obs.type === ObstacleType.GIMMICK_SLIDE && this.player.isSliding) {
        continue;
      }
      if (obs.type === ObstacleType.HANGING_SIGN && this.player.isSliding) {
        continue;
      }
      if (obs.type === ObstacleType.FALLING_LOCKER && (obs.isFallen || (obs.fallAngle ?? 0) >= Math.PI / 2)) {
        if (this.player.posY >= 0.75) {
          if (!obs.hasDodged && this.player.group.position.z < obs.z) {
            obs.hasDodged = true;
            this.scoreData.score += 500 * (1 + Math.min(5.0, this.scoreData.combo * 0.1));
            this.soundSystem.playSignDodge();
            this.addCombo();
          }
          continue;
        }
      }
      if (obs.type === ObstacleType.BOUNCING_BALL && (obs.ballY ?? 0) >= 1.2 && this.player.isSliding) {
        if (!obs.hasDodged && this.player.group.position.z < obs.z) {
          obs.hasDodged = true;
          this.scoreData.score += 400 * (1 + Math.min(5.0, this.scoreData.combo * 0.1));
          this.soundSystem.playSignDodge();
          this.addCombo();
        }
        continue;
      }

      if (playerBox.intersectsBox(obsBox)) {
        if (this.player.isInvincible) {
          this.destroyObstacle(obs, false, true);
          this.addCombo();
          continue;
        }
        this.triggerFatalDeath(obs);
        break;
      }
    }

    for (const card of this.wordCards) {
      if (card.isDead) continue;
      for (const proj of this.teacherProjectiles) {
        if (proj.isDead) continue;
        if (card.boundingBox.intersectsBox(proj.boundingBox)) {
          card.isDead = true;
          proj.isDead = true;
          this.soundSystem.playDeskBreak();
          this.particleSystem.spawnDeskBreak(proj.mesh.position);
          this.scoreData.score += 300 * (1 + Math.min(5.0, this.scoreData.combo * 0.1));
          this.addCombo();
          break;
        }
      }
    }

    for (const proj of this.teacherProjectiles) {
      if (proj.isDead) continue;
      if (playerBox.intersectsBox(proj.boundingBox)) {
        proj.isDead = true;
        this.scene.remove(proj.mesh);

        if (this.player.isInvincible) {
          this.addCombo();
          this.soundSystem.playDeskBreak();
          this.particleSystem.spawnDeskBreak(proj.mesh.position);
          continue;
        }

        this.triggerFatalDeath();
        return;
      }
    }

    for (const p of this.powerUps) {
      if (p.isCollected) continue;
      if (playerBox.intersectsBox(p.boundingBox)) {
        p.isCollected = true;
        this.usedInvincibleItem = true;
        this.player.triggerInvincible(10.0);
        this.soundSystem.playPowerUpCollect();
        this.uiManager.triggerInvincibleStart();
        this.particleSystem.spawnPowerUpBurst(p.mesh.position);
        this.triggerScreenShake(0.6, 0.35);
      }
    }
  }

  private triggerFatalDeath(obs?: Obstacle): void {
    if (this.state === GameState.DEMO) {
      this.player.triggerInvincible(1.2);
      return;
    }

    if (this.state !== GameState.PLAYING || this.isFallingDeath) return;
    this.lastDeathCause = obs ? (OBSTACLE_DEATH_LABELS[obs.type] ?? '障害物に激突') : '出席簿(先生の攻撃)';
    reportDeathPoint('corridor', this.scoreData.distance, this.player.currentX, this.lastDeathCause);

    this.timeScale = 0.25;
    this.isFallingDeath = true;
    this.deathFallTimer = 0;

    this.soundSystem.playFatalCrash();

    this.triggerScreenShake(2.5, 0.9);
    this.uiManager.triggerRedFlash();

    this.fpArms.triggerCrash();

    this.particleSystem.spawnPlayerShatter(this.camera.position, this.player.group);
    this.player.setVisible(false);

    if (
      obs &&
      obs.type !== ObstacleType.TEACHER &&
      obs.type !== ObstacleType.FIRE &&
      obs.type !== ObstacleType.GIMMICK_SLIDE &&
      obs.type !== ObstacleType.GIMMICK_JUMP &&
      obs.type !== ObstacleType.HANGING_SIGN
    ) {
      this.destroyObstacle(obs, false);
    }
  }

  private updateInvincibleEffects(): void {
    const isInvincible = this.player.isInvincible;

    if (isInvincible) {
      if (!this.invincibleLight) {
        this.invincibleLight = new THREE.PointLight(0x2979ff, 4, 13, 2);
        this.scene.add(this.invincibleLight);
      }
      this.invincibleLight.position.set(
        this.player.group.position.x,
        1.4 + this.player.posY,
        this.player.group.position.z
      );
      this.invincibleLight.intensity = 4.0 + Math.sin(this.powerUpClock * 10) * 1.2;

      this.particleSystem.spawnInvincibleTrail(this.player.group.position);
      if (!this.inTutorial) {
        this.uiManager.updateInvincibleTimer(this.player.getInvincibleRemaining());
      }
    } else if (this.wasInvincible) {
      if (this.invincibleLight) {
        this.scene.remove(this.invincibleLight);
        this.invincibleLight = null;
      }
      if (!this.inTutorial) {
        this.uiManager.triggerInvincibleEnd();
        this.soundSystem.playInvincibleEnd();
      }
    }

    this.wasInvincible = isInvincible;
  }

  private addCombo(): void {
    this.scoreData.combo++;
    if (this.scoreData.combo > this.scoreData.maxCombo) {
      this.scoreData.maxCombo = this.scoreData.combo;
    }
    this.soundSystem.playCombo(this.scoreData.combo);
    this.uiManager.triggerScorePop();
  }

  private triggerScreenShake(intensity: number, duration: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeDuration = Math.max(this.shakeDuration, duration);
  }

  private updateCamera(dt: number): void {
    if (this.isFallingDeath) {
      this.deathFallTimer += dt;
      const p = Math.min(1.0, this.deathFallTimer / 0.7);
      const fallEase = 1 - Math.pow(1 - p, 3);

      const targetX = this.player.group.position.x;
      const targetZ = this.player.group.position.z;
      this.camera.position.x = targetX;
      this.camera.position.z = targetZ;
      this.camera.position.y = THREE.MathUtils.lerp(1.55, 0.22, fallEase);

      const fallPitch = THREE.MathUtils.lerp(-0.04, 0.42, fallEase);
      const fallRoll = THREE.MathUtils.lerp(0, 1.15, fallEase);
      const fallYaw = THREE.MathUtils.lerp(0, 0.35, fallEase);

      this.camera.rotation.set(fallPitch, fallYaw, fallRoll, 'YXZ');
      return;
    }

    if (this.state === GameState.TITLE && !this.isCountingDown) {
      return;
    }

    if (this.state === GameState.GAMEOVER && !this.isCountingDown) {
      return;
    }

    const pPos = this.player.group.position;

    let targetY = 1.55;
    if (this.player.isSliding) {
      targetY = 0.65;
    } else if (this.player.isJumping) {
      targetY = 1.55 + this.player.posY * 0.58;
    } else {
      const bobIntensity = Math.min(1.0, this.currentSpeed / 35.0);
      const headBobY = Math.sin(this.player.runCycle * 2) * 0.03 * bobIntensity;
      targetY = 1.55 + headBobY;
    }

    const targetX = pPos.x;
    const targetZ = pPos.z;

    const prevCamX = this.camera.position.x;
    this.camera.position.x += (targetX - this.camera.position.x) * Math.min(1.0, dt * 24);
    this.camera.position.y += (targetY - this.camera.position.y) * Math.min(1.0, dt * 18);
    this.camera.position.z = targetZ;

    const speedRatio = Math.max(0, (this.currentSpeed - this.START_SPEED) / (this.MAX_SPEED - this.START_SPEED));
    const targetFov = 78 + speedRatio * 6.0;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1.0, dt * 6);
    this.camera.updateProjectionMatrix();

    const velX = (this.camera.position.x - prevCamX) / Math.max(0.001, dt);
    const bankRoll = -THREE.MathUtils.clamp(velX * 0.012, -0.1, 0.1);

    const lookTargetY = this.camera.position.y - 0.04;
    this.camera.lookAt(this.camera.position.x * 0.85, lookTargetY, this.camera.position.z - 25);
    this.camera.rotation.z += bankRoll;

    if (this.shakeDuration > 0) {
      this.shakeDuration -= dt;
      const offsetX = (Math.random() - 0.5) * this.shakeIntensity;
      const offsetY = (Math.random() - 0.5) * this.shakeIntensity;
      const offsetZ = (Math.random() - 0.5) * this.shakeIntensity;

      this.camera.position.x += offsetX;
      this.camera.position.y += offsetY;
      this.camera.position.z += offsetZ;

      this.shakeIntensity *= Math.pow(0.05, dt);
    }
  }

  private createSchoolGate(): THREE.Group {
    const group = new THREE.Group();

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6d6f6b, roughness: 0.85 });
    const capMat = new THREE.MeshStandardMaterial({ color: 0x4a4c49, roughness: 0.8 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, metalness: 0.7, roughness: 0.4 });
    const lampGlassMat = new THREE.MeshStandardMaterial({
      color: 0xfff3c4,
      emissive: 0xffdd88,
      emissiveIntensity: 1.4,
    });
    const nameplateTex = createSchoolGateNameplateTexture();
    const nameplateMat = new THREE.MeshStandardMaterial({ map: nameplateTex, roughness: 0.6 });

    const pillarPositions = [-4.6, 4.6];
    for (const px of pillarPositions) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 3.6, 0.9), stoneMat);
      pillar.position.set(px, 1.8, 0);
      group.add(pillar);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.25, 1.1), capMat);
      cap.position.set(px, 3.72, 0);
      group.add(cap);

      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.5), nameplateMat);
      plate.position.set(px, 1.9, 0.46);
      group.add(plate);

      const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.15, 8), capMat);
      lampBase.position.set(px, 3.95, 0);
      group.add(lampBase);
      const lampGlass = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), lampGlassMat);
      lampGlass.position.set(px, 4.18, 0);
      group.add(lampGlass);
      const lampLight = new THREE.PointLight(0xffdd88, 2.0, 10);
      lampLight.position.set(px, 4.18, 0);
      group.add(lampLight);
    }

    const gateLeafGeo = new THREE.BoxGeometry(1.7, 3.0, 0.06);
    const leftLeaf = new THREE.Mesh(gateLeafGeo, ironMat);
    leftLeaf.position.set(-4.15, 1.6, -1.65);
    leftLeaf.rotation.y = Math.PI / 2.1;
    group.add(leftLeaf);

    const rightLeaf = new THREE.Mesh(gateLeafGeo, ironMat);
    rightLeaf.position.set(4.15, 1.6, -1.65);
    rightLeaf.rotation.y = -Math.PI / 2.1;
    group.add(rightLeaf);

    return group;
  }

  private createClearExit(): THREE.Group {
    const group = new THREE.Group();
    const lambert = (color: number) => new THREE.MeshLambertMaterial({ color });

    // クリップで切り落とした廊下断面を隠す玄関フレーム
    const wallMat = lambert(0xcfc3a8);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(10.4, 3.6, 0.5), wallMat);
    lintel.position.set(0, 5.7, 0);
    group.add(lintel);
    for (const x of [-5.1, 5.1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7.5, 0.5), wallMat);
      post.position.set(x, 3.75, 0);
      group.add(post);
    }

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 260), lambert(0xd9bd8a));
    const grassMeshes: THREE.Mesh[] = [];
    const trees: THREE.Object3D[] = [];
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -0.01, -130);
    group.add(ground);
    const grassMat = lambert(0x6fae4a);
    for (const side of [-1, 1]) {
      const grass = new THREE.Mesh(new THREE.PlaneGeometry(40, 260), grassMat);
      grass.rotation.x = -Math.PI / 2;
      grass.position.set(side * 50, -0.02, -130);
      group.add(grass);
      grassMeshes.push(grass);
    }

    const trunkMat = lambert(0x6b4a2e);
    const leafMat = lambert(0x4f9a3a);
    for (let i = 0; i < 12; i++) {
      for (const side of [-1, 1]) {
        const tree = new THREE.Group();
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 2.6, 8), trunkMat);
        trunk.position.y = 1.3;
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(1.9, 10, 8), leafMat);
        leaf.position.y = 3.8;
        tree.add(trunk, leaf);
        tree.position.set(side * (9 + (i % 3) * 1.5), 0, -14 - i * 18);
        group.add(tree);
        trees.push(tree);
      }
    }
    group.userData = { ground, grass: grassMeshes, trees, treeSpan: 12 * 18 };
    return group;
  }

  private spawnClearYardAt(baseZ: number): void {
    const exitZ = baseZ - this.CLEAR_EXIT_DISTANCE;
    this.clearExit = this.createClearExit();
    this.clearExit.position.set(0, 0, exitZ);
    this.scene.add(this.clearExit);
    this.corridor.setExitClip(exitZ);

    const gateZ = baseZ - this.CLEAR_GATE_DISTANCE;
    this.clearGate = this.createSchoolGate();
    this.clearGate.position.set(0, 0, gateZ);
    this.scene.add(this.clearGate);
  }

  private beginClearOutro(): void {
    // 残り 3 秒時点で事前生成済みの出口・校門があれば、位置ジャンプが起きないようそのまま引き継ぐ
    const preSpawnedExit = this.clearExit;
    const preSpawnedGate = this.clearGate;
    this.clearExit = null;
    this.clearGate = null;

    // clearProjectiles() が isClearOutro をリセットするため、フラグ設定より先に呼ぶ
    this.obstacleManager.reset();
    this.clearProjectiles();

    this.isClearOutro = true;
    this.clearOutroTimer = 0;
    this.clearGatePassed = false;

    if (preSpawnedExit && preSpawnedGate) {
      this.clearExit = preSpawnedExit;
      this.clearGate = preSpawnedGate;
      this.corridor.setExitClip(preSpawnedExit.position.z);
    } else {
      this.spawnClearYardAt(this.player.group.position.z);
    }

    this.soundSystem.playClearFanfare();
  }

  /** 校庭が途切れないよう地面を追従させ、後方へ抜けた木を前方へ再利用する。 */
  private updateClearYard(): void {
    if (!this.clearExit) return;
    const { ground, grass, trees, treeSpan } = this.clearExit.userData as {
      ground: THREE.Mesh; grass: THREE.Mesh[]; trees: THREE.Object3D[]; treeSpan: number;
    };
    const localZ = this.player.group.position.z - this.clearExit.position.z;
    const centerZ = Math.min(-130, localZ - 130);
    ground.position.z = centerZ;
    for (const g of grass) g.position.z = centerZ;
    for (const t of trees) {
      if (t.position.z > localZ + 30) t.position.z -= treeSpan;
    }
  }

  private updateClearOutro(dt: number): void {
    this.clearOutroTimer += dt;

    this.currentSpeed = Math.min(this.MAX_SPEED * 1.15, this.currentSpeed + 30 * dt);
    const moveZ = -this.currentSpeed * dt;
    this.player.group.position.z += moveZ;
    this.scoreData.distance += Math.abs(moveZ);

    this.player.update(dt, this.currentSpeed, false);
    this.corridor.update(this.player.group.position.z, dt);
    this.updateClearYard();
    this.particleSystem.update(dt, this.player.group.position.z, this.currentSpeed / this.START_SPEED);
    this.fpArms.update(dt, this.player.runCycle, this.currentSpeed, false, false, this.bombStock);

    if (this.clearExit && !this.clearGatePassed && this.player.group.position.z < this.clearExit.position.z) {
      this.clearGatePassed = true;
      this.uiManager.triggerWhiteFlash();
      this.triggerScreenShake(0.7, 0.45);
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.setHex(0xfff3d6);
        this.scene.fog.density = 0.007;
      }
    }

    this.uiManager.updateHUD(
      this.scoreData.score,
      this.scoreData.combo,
      0,
      this.currentSpeed * 3.6,
      this.bombStock,
      1.0
    );

    if (this.clearOutroTimer >= this.CLEAR_OUTRO_DURATION) {
      // リザルト背景で廊下へ戻らないよう校庭と校門は残し、再挑戦・タイトル遷移時に片付ける
      this.isClearOutro = false;
      this.finishGame(GameState.CLEARED);
    }
  }

  private finishGame(state: GameState): void {
    if (benchParam('scene') === 'clear') benchDone(state === GameState.CLEARED ? 'clear' : 'game-over');
    this.state = state;
    this.soundSystem.stopBgm();
    this.fpArms.group.visible = false;

    const score = Math.floor(this.scoreData.score);
    let grade = 'C';
    if (score >= 900000) {
      grade = 'SSS';
    } else if (score >= 650000) {
      grade = 'SS';
    } else if (score >= 450000) {
      grade = 'S';
    } else if (score >= 280000) {
      grade = 'A';
    } else if (score >= 150000) {
      grade = 'B';
    }
    this.scoreData.grade = grade;

    reportDeepAnalytics('progression_update', {
      result: state === GameState.CLEARED ? 'clear' : 'gameover',
      ...(state === GameState.CLEARED ? {} : { deathReason: this.lastDeathCause || '障害物に激突' }),
      score: Math.floor(score),
      maxCombo: this.scoreData.maxCombo,
      enemiesDefeated: this.scoreData.destroyedCount,
      extraStats: {
        grade,
        distanceM: Math.round(this.scoreData.distance),
        dodgedSigns: this.scoreData.dodgedSignsCount,
        timeLeftSec: Math.round(this.scoreData.timeRemaining),
      },
    });

    this.uiManager.setGameState(state, this.scoreData);
    this.resultFocus = 0;
    this.resultArmTime = performance.now() + 600;
    this.updateResultFocus();

    mountArcadeGuide({
      moveLabel: '選択',
      buttons: [
        { indices: [0], label: '決定' },
        { indices: [1], label: 'タイトルへ' },
      ],
      showHomeHint: true,
      backLabel: 'タイトルへ',
    });

    const cleared = state === GameState.CLEARED;
    const perfect = cleared && !this.usedInvincibleItem;
    runHighScoreEntryFlow({
      slug: 'school-corridor-runner',
      score,
      modal: { title: '脱出記録', scoreDisplay: `${Math.floor(score).toLocaleString()} pts`, themeClass: 'theme-corridor', delayMs: NAME_ENTRY_AFTER_RESULT_MS },
      setBlocked: (blocked) => { this.isNameEntryOpen = blocked; },
      onName: (name) => saveLeaderboardScore('school-corridor-runner', score, name, undefined, undefined, { cleared, perfect }),
      onClosed: () => { this.resultArmTime = performance.now() + 800; },
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new Game();
});
