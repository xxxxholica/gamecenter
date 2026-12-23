import { IS_FIREFOX, decodeInWorker, decodeWithImageElement, prewarmStripPool, releaseStripTexture, rememberStripTemplate, uploadInStrips, usesStripUpload } from './textureStrips';
import { benchMark } from '../../../../shared/arcadeBenchTargets';
import { reportDeathPoint } from '../../../../shared/arcadeAnalytics';
import { realNow, untrackedFrame, untrackedTimeout } from '../../../../shared/arcadeReplay';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { MapBase } from './MapBase';
import type { CarController } from '../core/CarController';

export interface StreamChunk {
  file: string;
  bbox: { minX: number; maxX: number; minZ: number; maxZ: number };
}
interface StreamManifest {
  chunks: StreamChunk[];
}

/** 本番サーバーのクローラー検知（短時間の大量 .glb 取得による遮断）を避けるためチャンク取得を間引くトークンバケット。全マップ共通で共有する */
class RequestPacer {
  private tokens: number;
  private last = performance.now();
  private queue: { priority: number; cancelled: () => boolean; resolve: () => void }[] = [];
  private timer: number | null = null;

  constructor(private readonly burst: number, private readonly intervalMs: number) {
    this.tokens = burst;
  }

  /** 取得枠が空くまで待機する。cancelled() が true なら枠を消費せず解放する */
  public acquire(priority: number, cancelled: () => boolean): Promise<void> {
    this.refill();
    if (this.tokens >= 1 && this.queue.length === 0) {
      this.tokens -= 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const at = this.queue.findIndex((q) => q.priority > priority);
      this.queue.splice(at < 0 ? this.queue.length : at, 0, { priority, cancelled, resolve });
      this.schedule();
    });
  }

  private refill(): void {
    const now = performance.now();
    this.tokens = Math.min(this.burst, this.tokens + (now - this.last) / this.intervalMs);
    this.last = now;
  }

  private schedule(): void {
    if (this.timer !== null) return;
    const wait = Math.max(50, (1 - this.tokens) * this.intervalMs);
    // (読み込みの裏方なので、操作の記録・再生で追わないタイマーを使う。終わる時刻がネットワーク次第で変わるため)
    this.timer = untrackedTimeout(() => {
      this.timer = null;
      this.refill();
      while (this.queue.length > 0) {
        if (this.queue[0].cancelled()) { this.queue.shift()!.resolve(); continue; }
        if (this.tokens < 1) break;
        this.tokens -= 1;
        this.queue.shift()!.resolve();
      }
      if (this.queue.length > 0) this.schedule();
    }, wait);
  }
}

let sharedPacer: RequestPacer | null = null;

/**
 * 4096×4096 の JPEG アトラス(ImageBitmap)をメインスレッドでそのまま gl.texSubImage2D に渡すと、
 * Chromium の遅延デコードと 64MB の転送でメインスレッドが 1枚あたり約115ms(2枚重なると278ms)止まる。
 * Web Worker 上の GPU バックド OffscreenCanvas に一度描画して transferToImageBitmap() で戻すことで、
 * デコードと GPU SharedImage への転送を別スレッドで完了させ、メインスレッドの initTexture を約0.1ms(GPU間コピー)にする。
 */
let gpuUploadWorker: Worker | null | undefined;
let gpuUploadSeq = 0;
/** チャンクの準備に1フレームで使ってよい時間(ms)。走行中は、描画の余裕に収まる程度。開始前のロード中は、止まっても見えないので大きく。 */
const PREP_BUDGET_RACING_MS = 1.5;
const PREP_BUDGET_LOADING_MS = 12;
/** step() は、チャンクの準備が終われば true、予算を使い切って続きがあれば false を返す。 */
interface PrepJob {
  budgetMs: number;
  step: () => boolean;
}

const gpuUploadWaiters = new Map<number, (bmp: ImageBitmap) => void>();

function getGpuUploadWorker(): Worker | null {
  if (gpuUploadWorker !== undefined) return gpuUploadWorker;
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    gpuUploadWorker = null;
    return null;
  }
  try {
    const code = `
      const canvases = new Map();
      self.onmessage = (e) => {
        const { id, bmp } = e.data;
        try {
          const key = bmp.width + 'x' + bmp.height;
          let entry = canvases.get(key);
          if (!entry) {
            const osc = new OffscreenCanvas(bmp.width, bmp.height);
            const ctx = osc.getContext('2d');
            entry = { osc, ctx };
            canvases.set(key, entry);
          }
          entry.ctx.drawImage(bmp, 0, 0);
          bmp.close();
          const out = entry.osc.transferToImageBitmap();
          self.postMessage({ id, bmp: out }, [out]);
        } catch {
          self.postMessage({ id, bmp }, [bmp]);
        }
      };
    `;
    const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = (e: MessageEvent<{ id: number; bmp: ImageBitmap }>) => {
      const resolve = gpuUploadWaiters.get(e.data.id);
      if (resolve) {
        gpuUploadWaiters.delete(e.data.id);
        resolve(e.data.bmp);
      } else {
        e.data.bmp?.close?.();
      }
    };
    gpuUploadWorker = w;
  } catch {
    gpuUploadWorker = null;
  }
  return gpuUploadWorker;
}

async function prepareGpuTextureImage(tex: THREE.Texture): Promise<void> {
  const worker = getGpuUploadWorker();
  const img = tex.image as ImageBitmap | null;
  if (!worker || !img || typeof img.close !== 'function' || !(img.width >= 1024)) return;
  const id = ++gpuUploadSeq;
  const gpuBmp = await new Promise<ImageBitmap>((resolve) => {
    gpuUploadWaiters.set(id, resolve);
    worker.postMessage({ id, bmp: img }, [img]);
  });
  tex.image = gpuBmp;
}

/**
 * GPUへ転送し終えたテクスチャの元画像(デコード済みの ImageBitmap)を解放する。
 * three.js は転送後も元画像を保持し続けるが、一度転送した画像は再転送されないので(version が変わらない限り)、
 * 4096px のアトラスでは1枚あたり約64MBのメインメモリがそのまま無駄になる。見た目には影響しない。
 */
function releaseUploadedImage(tex: THREE.Texture): void {
  const img = tex.image as { close?: () => void } | null;
  if (img && typeof img.close === 'function') img.close();
}

export abstract class StreamedCityMap extends MapBase {
  /** チャンク格納ディレクトリの URL 接頭辞（末尾スラッシュ必須、manifest.json を含む） */
  protected abstract readonly modelBase: string;
  /** 周回ルートの路面サンプル点列（約2m間隔） */
  protected abstract readonly road: THREE.Vector3[];

  /** 車両周囲のチャンク読込半径（m） */
  protected loadRadius: number = 230;
  /** チャンク解放半径（m）。読込半径との差でヒステリシスを持たせスラッシングを防ぐ */
  protected unloadRadius: number = 290;
  protected readonly maxParallelLoads: number = 3;
  /** RequestPacer の初期バースト数と以降の送信間隔（ms）。開発環境では無効 */
  protected readonly requestBurst: number = 20;
  protected readonly requestIntervalMs: number = 700;
  /** 道路中心線からの走行可能半幅（m） */
  protected corridorHalfWidth: number = 4.8;
  protected carLift: number = 0.19;
  /** 勾配が車両速度・上下動へ与える影響度（0=無効、1=実重力相当） */
  protected gradeEffect: number = 0;
  private heave = 0;
  // 勾配・鉛直曲率の平滑化キャッシュ（gradeEffect > 0 時に初回構築）
  private grade: { slope: Float32Array; kappa: Float32Array } | null = null;
  /** 進行方向のみ通過可能なゴールゲート位置（サンプル番号の小数） */
  protected goalIndex: number | null = null;
  private prevGateD: number | null = null;

  /** 全域に常駐させる低解像度の遠景チャンク（far/）を持つか */
  protected hasFarTier: boolean = false;
  /** 新規読込チャンクのディザフェード時間（ms） */
  protected readonly fadeMs: number = 1200;

  public onProgress: ((loaded: number, total: number) => void) | null = null;

  /** 分岐ルート（始点・終点は本線ループと一致させる） */
  protected branches: THREE.Vector3[][] = [];
  // 全走行パスと各パス上の速度制限付き追跡位置
  private paths: { pts: THREE.Vector3[]; closed: boolean; lastIndex: number; trackU: number | null }[] = [];
  private activePath = 0;
  protected disposed = false;
  private loading: Promise<void> | null = null;
  protected manifest: StreamManifest | null = null;
  private loader: GLTFLoader | null = null;
  private pacer: RequestPacer | null = null;
  protected resident = new Map<string, THREE.Object3D>();
  protected pending = new Set<string>();
  protected lastStreamMs = 0;
  private renderer: THREE.WebGLRenderer | null = null;
  private warmupInstalled = false;
  /**
   * 建物テクスチャの異方性フィルタ。近くのチャンクは4(斜めから見る壁の見え方は十分で、16より GPU のサンプリングが軽い)、
   * 遠景(far tier。縮小テクスチャで、遠くを見るだけ)は1。実機の上限を超えない値にする。
   */
  private chunkAnisotropy = 4;
  /** file → チャンク(updateStreaming が毎回全チャンクを走査しないための索引) */
  private chunkIndex: Map<string, StreamChunk> | null = null;
  // メインスレッド停止を防ぐため1フレームずつ分割実行するチャンク準備キュー
  private prepJobs: PrepJob[] = [];
  private prepPumpScheduled = false;
  private uploadJobs: { textures: THREE.Texture[]; resolve: () => void; gen?: Generator<void, void, void>; fast?: boolean }[] = [];
  private uploadPumpScheduled = false;
  /** テクスチャを帯で送るか(textureStrips.ts の usesStripUpload。attachRenderer で決める) */
  private stripUpload = IS_FIREFOX;
  /** 最後にテクスチャを転送したフレームの時刻(document.timeline.currentTime) */
  private lastUploadFrame: CSSNumberish | null = null;
  private farObjects = new Map<string, THREE.Object3D>();
  // フェードイン完了済みの近景キー（対応する遠景チャンクを非表示にする）
  private nearOpaque = new Set<string>();
  private fades: { obj: THREE.Object3D; mats: THREE.Material[]; t0: number; dur: number; done: () => void }[] = [];

  /** ベイク済み路面高さの折れが高速走行時の段差にならないよう移動平均で平滑化する（形状構築前に呼ぶ） */
  protected smoothRoadHeights(half: number = 6, passes: number = 2): void {
    const n = this.road.length;
    for (let pass = 0; pass < passes; pass++) {
      const ys = this.road.map((r) => r.y);
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let k = -half; k <= half; k++) sum += ys[(i + k + n * 4) % n];
        this.road[i].y = sum / (2 * half + 1);
      }
    }
  }

  /** スタート地点周辺の初期チャンクを読み込みストリーミングを開始する（べき等） */
  public loadOpenData(): Promise<void> {
    if (!this.loading) this.loading = this.initStreaming();
    return this.loading;
  }

  private async initStreaming(): Promise<void> {
    this.manifest = (await (await fetch(this.modelBase + 'manifest.json')).json()) as StreamManifest;
    this.loader = new GLTFLoader();
    this.loader.setMeshoptDecoder(MeshoptDecoder);
    if (IS_FIREFOX) decodeWithImageElement(this.loader);   // Firefox は createImageBitmap(オプション付き)のデコードで rAF が止まる(textureStrips.ts)
    else decodeInWorker(this.loader);                      // Chrome / Safari もメインスレッドでの JPEG 展開による parse-start のスパイクを防ぐため Worker で展開する
    if (!import.meta.env.DEV) this.pacer = sharedPacer ??= new RequestPacer(this.requestBurst, this.requestIntervalMs);

    const initial = this.wanted(this.startPosition.x, this.startPosition.z, this.loadRadius);
    let loaded = 0;
    this.onProgress?.(0, initial.length);
    await Promise.all(initial.map((c) => this.loadChunk(c, true).then(() => this.onProgress?.(++loaded, initial.length))));
    this.onProgress?.(initial.length, initial.length);
    if (this.stripUpload && this.renderer) await this.runPerFrame(prewarmStripPool(this.renderer));   // 走行中に確保すると約 20ms 止まるので、読み込み中に済ませる
    if (this.hasFarTier) void this.loadFarTier();
  }

  /** ジェネレーターを、1フレームに1ステップずつ最後まで進める(読み込み中の、見えない作業用)。 */
  private runPerFrame(gen: Generator<void, void, void>): Promise<void> {
    return new Promise((resolve) => {
      const step = (): void => {
        if (this.disposed) { resolve(); return; }
        let done = true;
        try { done = gen.next().done === true; } catch (e) { console.warn('prewarm failed', e); }
        if (done) resolve(); else untrackedFrame(step);
      };
      untrackedFrame(step);
    });
  }

  public attachRenderer(renderer: THREE.WebGLRenderer): void {
    this.renderer = renderer;
    this.stripUpload = usesStripUpload(renderer);
    this.ensureShaderWarmupMesh();
  }

  /**
   * チャンクのフェード中(alphaHash: true)と通常時(alphaHash: false)の両方のシェーダー(本描画＋影パス)を
   * 初回ウォームアップ時にコンパイルし、Three.js のプログラムキャッシュに常駐させるための極小ダミーメッシュ。
   * これにより、17.87秒や31.87秒でフェードが始まる・終わる瞬間のシェーダー再コンパイル(175ms)を防ぎつつ、
   * フェード完了後のチャンクを alphaHash: false(不透明・Early-Z有効)に保てる。
   */
  private ensureShaderWarmupMesh(): void {
    if (this.warmupInstalled) return;
    this.warmupInstalled = true;

    const dummyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    dummyTex.colorSpace = THREE.SRGBColorSpace;
    dummyTex.needsUpdate = true;

    const pos = new Float32Array([0, 0, 0, 0.001, 0, 0, 0, 0.001, 0]);
    const nor = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]);
    const uv = new Float32Array([0, 0, 1, 0, 0, 1]);

    const geoTex = new THREE.BufferGeometry();
    geoTex.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geoTex.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geoTex.setAttribute('uv', new THREE.BufferAttribute(uv, 2));

    const geoCol = new THREE.BufferGeometry();
    geoCol.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geoCol.setAttribute('normal', new THREE.BufferAttribute(nor, 3));

    const makeStd = (withMap: boolean) =>
      new THREE.MeshStandardMaterial(withMap ? { map: dummyTex } : { color: 0x6b6e73 });

    const configs: { geo: THREE.BufferGeometry; withMap: boolean; fade: boolean }[] = [
      { geo: geoTex, withMap: true, fade: false },
      { geo: geoTex, withMap: true, fade: true },
      { geo: geoCol, withMap: false, fade: false },
      { geo: geoCol, withMap: false, fade: true },
    ];

    const holder = new THREE.Group();
    if (this.startPosition) holder.position.copy(this.startPosition);
    for (const cfg of configs) {
      const std = makeStd(cfg.withMap);
      const mat = this.convertMaterial(std);
      std.dispose();
      if (cfg.fade) {
        mat.alphaHash = true;
        mat.opacity = 0.5;
      }
      const m = new THREE.Mesh(cfg.geo, mat);
      m.castShadow = false;
      m.receiveShadow = true;
      m.frustumCulled = false;
      holder.add(m);
    }
    this.group.add(holder);
  }

  /**
   * チャンクの準備(素材の差し替えと法線の補い)を、1フレームにつき budgetMs だけ進める。
   * instant(開始前のロード中)は止まっても見えないので、大きな予算で一気に進める。
   */
  private schedulePrepareChunk(root: THREE.Object3D, isFar: boolean, instant = false): Promise<void> {
    return new Promise((resolve) => {
      const prep = this.prepareChunkSteps(root, isFar, () => this.prepShouldYield());
      this.prepJobs.push({
        budgetMs: instant ? PREP_BUDGET_LOADING_MS : PREP_BUDGET_RACING_MS,
        step: () => {
          if (this.disposed) { resolve(); return true; }
          const prevAniso = this.chunkAnisotropy;
          if (isFar) this.chunkAnisotropy = 1;
          let done = true;
          try { done = prep.next().done === true; } finally { this.chunkAnisotropy = prevAniso; }
          if (!done) return false;
          resolve();
          return true;
        },
      });
      this.pumpPrep();
    });
  }

  private prepDeadline = 0;
  private prepShouldYield(): boolean {
    return realNow() >= this.prepDeadline;   // (1フレームの中の予算なので本当の時刻で測る)
  }

  /** 1フレームに進めるのは1つのチャンクだけ(終わったら次のフレーム)。 */
  private pumpPrep(): void {
    if (this.prepPumpScheduled || this.prepJobs.length === 0) return;
    this.prepPumpScheduled = true;
    untrackedFrame(() => {
      this.prepPumpScheduled = false;
      const job = this.prepJobs[0];
      if (job) {
        this.prepDeadline = realNow() + job.budgetMs;
        if (job.step()) this.prepJobs.shift();
      }
      if (this.prepJobs.length > 0) this.pumpPrep();
    });
  }

  /** 初回描画時のテクスチャ一括転送（200〜400ms）を避けるため Worker 準備のうえ1フレーム1枚ずつ転送する */
  private async stageUpload(root: THREE.Object3D, instant = false): Promise<void> {
    const set = new Set<THREE.Texture>();
    const users = new Map<THREE.Texture, THREE.MeshStandardMaterial[]>();
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const m = o.material as THREE.MeshStandardMaterial;
      if (!m.map) return;
      set.add(m.map);
      const list = users.get(m.map) ?? [];
      if (!list.includes(m)) list.push(m);
      users.set(m.map, list);
    });
    if (!this.renderer || set.size === 0) return;

    const textures = [...set];
    if (this.stripUpload) {
      // 大きなテクスチャ(2048 以上)は、帯に分けて1フレームに1つずつ送る(textureStrips.ts)。
      // Firefox: 4096² を一度に転送すると rAF が約 40ms 止まる。
      // Chrome(Windows, ANGLE D3D11): 下の Worker の方法だと、GPU プロセスで 1024² 12ms・4096² 193ms 止まる(東京の 150〜183ms の停止、
      //   ヘルシンキの 33ms の連続)。CPU 側の画像のまま送る(小さい画像は 1024² 3.5ms、帯は 1 帯 3ms 前後)。
      // Safari(Mac): 下の Worker の方法でも 4096² 1枚に 50ms かかる(走行中に 60〜95ms 止まる)。帯は 1 帯 5ms。
      for (const tex of textures) rememberStripTemplate(tex);   // 読み込み中に、大きなテクスチャの設定を覚えておく(あとでプールを先に確保する)
      const r = this.renderer;
      if (IS_FIREFOX) await Promise.all(textures.map((tex) => prepareGpuTextureImage(tex)));   // Firefox は、これまでどおり、小さい画像(ImageBitmap)を Worker で GPU 側に載せてから転送する
      if (this.disposed || !this.renderer) {
        for (const tex of textures) releaseUploadedImage(tex);
        return;
      }
      return new Promise((resolve) => {
        const gen = (function* (): Generator<void, void, void> { for (const tex of textures) yield* uploadInStrips(r, tex, users.get(tex) ?? []); })();
        this.uploadJobs.push({ textures: [], resolve, gen, fast: instant });
        this.pumpUploads();
      });
    }
    await Promise.all(textures.map((tex) => prepareGpuTextureImage(tex)));
    if (this.disposed || !this.renderer) {
      for (const tex of textures) releaseUploadedImage(tex);
      return;
    }

    return new Promise((resolve) => {
      this.uploadJobs.push({ textures, resolve });
      this.pumpUploads();
    });
  }

  private pumpUploads(): void {
    if (this.uploadPumpScheduled || this.uploadJobs.length === 0 || !this.renderer) return;
    this.uploadPumpScheduled = true;
    untrackedFrame(() => {
      this.uploadPumpScheduled = false;
      this.tickUploads();
      if (this.uploadJobs.length > 0) {
        this.pumpUploads();
      }
    });
  }

  private tickUploads(): void {
    const r = this.renderer;
    if (!r || this.uploadJobs.length === 0) return;
    // 転送は 1 フレームに 1 回まで。tickUploads は pumpUploads の rAF と constrainCar の両方から呼ばれるので、
    // そのままだと 1 フレームに 2 枚送る。Windows の Chrome では 1024px を 2 枚ずつ(ミップマップ込み)送り続けると、
    // GPU プロセスの処理が追いつかず、3 フレームほどで 33ms のフレームが続いていた(ヘルシンキ: 走行 40 秒で 142 回)
    const frame = document.timeline?.currentTime ?? null;
    if (frame !== null) {
      if (frame === this.lastUploadFrame) return;
      this.lastUploadFrame = frame;
    }
    const job = this.uploadJobs[0];
    if (job.gen) {
      let done = true;
      try {
        // 開始前の読み込み中(fast)は、止まっても見えないので、1フレームに 12ms ぶんまとめて進める。走行中は1ステップ
        // (本当の時刻で区切る。操作の記録中の performance.now() はフレームの中で止まっていて、区切りにならない)
        const until = realNow() + (job.fast ? 12 : 0);
        do { done = job.gen.next().done === true; } while (!done && realNow() < until);
      } catch (e) { console.warn('texture strip upload failed', e); }
      if (done) { this.uploadJobs.shift(); job.resolve(); }
      return;
    }
    const tex = job.textures.shift();
    if (tex) {
      try {
        r.initTexture(tex);
        releaseUploadedImage(tex);
      } catch {
        // 破棄競合時のテクスチャ初期化エラーは無視
      }
    }
    if (job.textures.length === 0) {
      this.uploadJobs.shift();
      job.resolve();
    }
  }

  private keyOf(file: string): string { return file.replace(/\.glb$/, ''); }

  /** 全域の遠景チャンクを近い順にバックグラウンド読込する。対応する近景が完全表示されるまで表示してポップインを防ぐ */
  private async loadFarTier(): Promise<void> {
    let manifest: StreamManifest;
    try {
      const res = await fetch(this.modelBase + 'far/manifest.json');
      if (!res.ok) return;
      manifest = (await res.json()) as StreamManifest;
    } catch { return; }
    if (!this.loader) return;
    const order = manifest.chunks
      .map((c) => ({ c, d: this.boxDistance(c, this.startPosition.x, this.startPosition.z) }))
      .sort((a, b) => a.d - b.d)
      .map((e) => e.c);
    const queue = order.slice();
    const worker = async (): Promise<void> => {
      for (let c = queue.shift(); c && !this.disposed; c = queue.shift()) {
        try {
          await this.pacer?.acquire(1, () => this.disposed);   // 近景チャンク（優先度0）より後回しにする
          if (this.disposed) return;
          const scene = await this.fetchAndPrepare(this.modelBase + 'far/' + c.file, true);
          if (!scene) return;
          const key = this.keyOf(c.file);
          scene.visible = !this.nearOpaque.has(key);
          this.group.add(scene);
          this.farObjects.set(key, scene);
          benchMark('far-added');
          if (scene.visible) this.startFade(scene, this.fadeMs * 1.5, () => {});
          await new Promise<void>((r) => untrackedFrame(() => r()));
        } catch (err) {
          console.warn(`[${this.metadata.id}] far chunk failed`, c.file, err);
        }
      }
    };
    await worker();
  }

  /**
   * 素材の差し替えと法線の補いを、メッシュ1つずつ、shouldYield() が true になったら中断しながら進める。
   * 1チャンクで数十〜百以上のメッシュがあり、まとめて行うと、Firefox では 1 フレームに約 27ms かかる。
   */
  private *prepareChunkSteps(root: THREE.Object3D, _isFar: boolean, shouldYield: () => boolean): Generator<void, void, void> {
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
    for (const o of meshes) {
      const old = o.material as THREE.MeshStandardMaterial;
      o.material = this.convertMaterial(old);
      old.dispose();
      // 都市チャンクは法線属性を持たないため、ライティング用に頂点法線を補完する
      if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
      o.castShadow = false;
      o.receiveShadow = true;
      if (shouldYield()) yield;
    }
  }

  /** alphaHash で不透明パスのままディザフェードインする（ソート不要で半透明の重なり抜けを防ぐ） */
  private startFade(obj: THREE.Object3D, dur: number, done: () => void): void {
    const mats: THREE.Material[] = [];
    obj.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const m = o.material as THREE.Material;
        m.alphaHash = true;
        m.opacity = 0;
        m.needsUpdate = true;
        mats.push(m);
      }
    });
    this.fades.push({ obj, mats, t0: performance.now(), dur, done });
  }

  private tickFades(): void {
    if (this.fades.length === 0) return;
    const now = performance.now();
    for (let i = this.fades.length - 1; i >= 0; i--) {
      const f = this.fades[i];
      const t = Math.min(1, (now - f.t0) / f.dur);
      for (const m of f.mats) m.opacity = t;
      if (t >= 1) {
        for (const m of f.mats) { m.alphaHash = false; m.opacity = 1; m.needsUpdate = true; }
        this.fades.splice(i, 1);
        f.done();
      }
    }
  }

  protected boxDistance(c: StreamChunk, x: number, z: number): number {
    const dx = Math.max(c.bbox.minX - x, 0, x - c.bbox.maxX);
    const dz = Math.max(c.bbox.minZ - z, 0, z - c.bbox.maxZ);
    return Math.hypot(dx, dz);
  }

  protected wanted(x: number, z: number, radius: number): StreamChunk[] {
    if (!this.manifest) return [];
    // 半径内のものだけを集めてから並べる(全チャンク分のオブジェクトを作らない)
    const near: { c: StreamChunk; d: number }[] = [];
    for (const c of this.manifest.chunks) {
      const d = this.boxDistance(c, x, z);
      if (d <= radius) near.push({ c, d });
    }
    near.sort((a, b) => a.d - b.d);
    return near.map((e) => e.c);
  }

  /**
   * 都市メッシュは粗さ・法線マップを持たないため軽量な Lambert で陰影付けする。
   * 遠景チャンクはポリゴン削減済みでスムーズ法線だと角が潰れるため、近景・遠景とも flatShading に統一しクロスフェード時の質感差を防ぐ。
   */
  protected convertMaterial(old: THREE.MeshStandardMaterial): THREE.Material {
    if (old.map) old.map.anisotropy = Math.min(this.chunkAnisotropy, this.renderer?.capabilities.getMaxAnisotropy() ?? this.chunkAnisotropy);
    const mat = new THREE.MeshLambertMaterial({
      ...(old.map ? { map: old.map } : { color: old.color }),
      flatShading: true,
      transparent: old.transparent,
      opacity: old.opacity,
      alphaTest: old.alphaTest,
      side: old.side,
    });
    this.addNightWindows(mat);
    return mat;
  }

  /** 夜間ビルのプロシージャル窓明かり設定（点灯率・階高m・窓幅m）。遠景では柔らかい発光へフェードする */
  protected nightLook = { color: new THREE.Color(1.0, 0.9, 0.68), density: 0.5, floorH: 3.8, winW: 2.6 };

  private addNightWindows(mat: THREE.MeshLambertMaterial): void {
    const look = this.nightLook;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWinCol = { value: look.color };
      shader.uniforms.uWinParams = { value: new THREE.Vector3(look.density, look.floorH, look.winW) };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vNightPos;\nvarying vec3 vNightNor;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvNightPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvNightNor = normalize(mat3(modelMatrix) * objectNormal);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
uniform vec3 uWinCol;
uniform vec3 uWinParams;
varying vec3 vNightPos;
varying vec3 vNightNor;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (abs(vNightNor.y) < 0.4) {
  float along = mix(vNightPos.z, vNightPos.x, abs(vNightNor.z));      // position along the wall
  vec2 cell = vec2(along / uWinParams.z, vNightPos.y / uWinParams.y);
  vec2 id = floor(cell);
  vec2 f = fract(cell);
  float r = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
  float lit = step(1.0 - uWinParams.x, r);
  float pane = step(0.15, f.x) * step(f.x, 0.85) * step(0.2, f.y) * step(f.y, 0.8);
  #ifdef USE_FOG
    float near = 1.0 - smoothstep(180.0, 420.0, vFogDepth);
  #else
    float near = 1.0;
  #endif
  float glow = mix(uWinParams.x * 0.3, lit * pane, near);              // far walls: an even soft glow
  totalEmissiveRadiance += uWinCol * glow * (0.6 + 0.4 * fract(r * 7.0));
}`);
    };
    mat.customProgramCacheKey = () => 'city-night-windows';
  }

  private stageLock: Promise<void> = Promise.resolve();

  /**
   * チャンク1つぶんの GLB を取得して、描画できる状態(パース・素材の準備・テクスチャの GPU 転送)まで進める。
   * ダウンロードは並列のままだが、重い処理は inStage で1チャンクずつにする。複数のチャンクが同時に届いても、
   * パースと転送が同じフレームに重ならず、読み込み中・開始直後のフレーム落ちが出ない(途中で破棄されたら null)。
   */
  private async fetchAndPrepare(url: string, isFar: boolean, instant = false): Promise<THREE.Group | null> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    const buf = await res.arrayBuffer();
    if (this.disposed) return null;
    const prev = this.stageLock;
    let release!: () => void;
    this.stageLock = new Promise<void>((r) => { release = r; });
    await prev;
    try {
      if (this.disposed) return null;
      benchMark('parse-start');
      const gltf = await this.loader!.parseAsync(buf, '');
      benchMark('parse-end');
      gltf.scene.userData.skipWarmup = true;
      await this.schedulePrepareChunk(gltf.scene, isFar, instant);
      benchMark('prep-end');
      if (!this.disposed) await this.stageUpload(gltf.scene, instant);
      benchMark('upload-end');
      if (this.disposed) { this.disposeObject(gltf.scene); return null; }
      return gltf.scene;
    } finally {
      release();
    }
  }

  private async loadChunk(c: StreamChunk, instant = false): Promise<void> {
    if (!this.loader || this.resident.has(c.file) || this.pending.has(c.file)) return;
    this.pending.add(c.file);
    try {
      await this.pacer?.acquire(0, () => this.disposed);
      if (this.disposed) return;
      const scene = await this.fetchAndPrepare(this.modelBase + c.file, false, instant);
      if (!scene) return;
      this.group.add(scene);
      this.resident.set(c.file, scene);
      benchMark('chunk-added');
      const key = this.keyOf(c.file);
      const shown = (): void => {
        this.nearOpaque.add(key);
        const far = this.farObjects.get(key);
        if (far) far.visible = false;
      };
      if (instant || !this.hasFarTier && this.fadeMs <= 0) shown();
      else this.startFade(scene, this.fadeMs, shown);
    } catch (err) {
      console.warn(`[${this.metadata.id}] failed to load`, c.file, err);
    } finally {
      this.pending.delete(c.file);
    }
  }

  private disposeObject(obj: THREE.Object3D): void {
    obj.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      const m = o.material as THREE.MeshBasicMaterial;
      if (m.map && !(this.stripUpload && releaseStripTexture(m.map))) m.map.dispose();   // 帯で転送したテクスチャは、捨てずに次のチャンクへ使い回す
      m.dispose();
    });
  }

  protected updateStreaming(x: number, z: number): void {
    if (!this.manifest) return;
    const now = performance.now();
    if (now - this.lastStreamMs < 400) return;
    this.lastStreamMs = now;

    const index = (this.chunkIndex ??= new Map(this.manifest.chunks.map((k) => [k.file, k])));
    for (const [file, obj] of this.resident) {
      const c = index.get(file);
      if (c && this.boxDistance(c, x, z) > this.unloadRadius) {
        this.group.remove(obj);
        this.disposeObject(obj);
        this.resident.delete(file);
        this.fades = this.fades.filter((f) => f.obj !== obj);
        const key = this.keyOf(file);
        this.nearOpaque.delete(key);
        const far = this.farObjects.get(key);
        if (far) far.visible = true;
      }
    }
    const todo = this.wanted(x, z, this.loadRadius).filter((c) => !this.resident.has(c.file) && !this.pending.has(c.file));
    for (const c of todo.slice(0, Math.max(0, this.maxParallelLoads - this.pending.size))) void this.loadChunk(c);
  }

  public dispose(): void {
    this.disposed = true;
    super.dispose();
  }

  public constrainCar(car: CarController, dt: number = 1 / 60): void {
    const p = car.position;
    this.tickUploads();
    this.tickFades();
    this.updateStreaming(p.x, p.z);
    if (this.paths.length !== 1 + this.branches.length) {
      this.paths = [{ pts: this.road, closed: true, lastIndex: 0, trackU: null }, ...this.branches.map((pts) => ({ pts, closed: false, lastIndex: 0, trackU: null }))];
    }

    // 前回ヒット付近から最寄りパスを追跡する（分岐点では各パスが一致するため高さが連続する）
    const hits = this.paths.map((st) => {
      const n = st.pts.length;
      const search = (from: number, to: number): { idx: number; d2: number } => {
        let best = -1, bestD2 = Infinity;
        for (let k = from; k <= to; k++) {
          const i = st.closed ? ((k % n) + n) % n : k;
          if (i < 0 || i >= n) continue;
          const dx = st.pts[i].x - p.x, dz = st.pts[i].z - p.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2) { bestD2 = d2; best = i; }
        }
        return { idx: best, d2: bestD2 };
      };
      let hit = search(st.lastIndex - 40, st.lastIndex + 40);
      if (hit.idx < 0 || hit.d2 > 30 * 30) hit = search(0, n - 1);
      st.lastIndex = hit.idx;
      return hit;
    });
    let best = 0;
    hits.forEach((h, i) => { if (h.d2 < hits[best].d2) best = i; });
    if (best !== this.activePath && hits[this.activePath].d2 <= hits[best].d2 + 4) best = this.activePath; // 約2mのヒステリシスでパス切替のばたつきを防ぐ
    if (best !== this.activePath) { this.activePath = best; this.paths[best].trackU = null; }
    const st = this.paths[this.activePath], hit = hits[this.activePath];
    const pts = st.pts, n = pts.length, closed = st.closed;
    const at = (i: number): THREE.Vector3 => pts[closed ? ((i % n) + n) % n : Math.min(n - 1, Math.max(0, i))];

    // 点列間隔が不均一なため前後複数セグメントへ投影し、壁判定と路面の段差を防ぐ
    const project = (a: THREE.Vector3, b: THREE.Vector3): { t: number; qx: number; qz: number; d2: number } => {
      const abx = b.x - a.x, abz = b.z - a.z, len2 = abx * abx + abz * abz || 1;
      const t = THREE.MathUtils.clamp(((p.x - a.x) * abx + (p.z - a.z) * abz) / len2, 0, 1);
      const qx = a.x + abx * t, qz = a.z + abz * t;
      return { t, qx, qz, d2: (p.x - qx) ** 2 + (p.z - qz) ** 2 };
    };
    let seg = project(at(hit.idx - 4), at(hit.idx - 3));
    let segK = -4;
    for (let k = -3; k <= 3; k++) {
      const cand = project(at(hit.idx + k), at(hit.idx + k + 1));
      if (cand.d2 < seg.d2) { seg = cand; segK = k; }
    }
    // カーブ内側で別区間へ最寄り点が飛ばないよう、速度に応じた上限で追跡位置を進める
    const wrapU = (u: number): number => (closed ? (u + n) % n : Math.min(n - 1, Math.max(0, u)));
    const uCand = wrapU(hit.idx + segK + seg.t);
    if (st.trackU === null) st.trackU = uCand;
    let du = uCand - st.trackU;
    if (closed) { if (du > n / 2) du -= n; else if (du < -n / 2) du += n; }
    if (Math.abs(du) > 25) st.trackU = uCand; // リスポーン等の大移動時は即座に追従
    else {
      const spacing = 2.0;
      const maxDu = (Math.abs(car.speed) * dt * 1.5 + 0.2) / spacing;
      st.trackU = wrapU(st.trackU + THREE.MathUtils.clamp(du, -maxDu, maxDu));
    }
    // ゴール後の逆走のみ押し戻す一方通行ゲート
    if (this.goalIndex !== null && this.activePath === 0 && closed) {
      const half = n / 2, g = this.goalIndex;
      const d = ((st.trackU - g + half) % n + n) % n - half; // ゲート基準のサンプル差（負=通過前）
      const pd = this.prevGateD;
      if (pd !== null && pd >= 0 && pd < 10 && d < 0 && d > -10) {
        const gi = Math.floor(g), f = new THREE.Vector3().subVectors(at(gi + 1), at(gi)).setY(0).normalize();
        const push = (0.1 - d) * 2.0; // 1サンプル約2mとして通過側へ押し戻す
        p.x += f.x * push;
        p.z += f.z * push;
        st.trackU = wrapU(g + 0.1);
        if (car.speed < 0) car.speed = 0;
        this.prevGateD = 0.1;
      } else {
        this.prevGateD = d;
      }
    }
    const u0 = Math.floor(st.trackU), uf = st.trackU - u0;
    const rA = at(u0), rB = at(u0 + 1);
    const surfaceY = rA.y + (rB.y - rA.y) * uf;
    const dist = Math.sqrt(seg.d2);
    if (dist > this.corridorHalfWidth) {
      const k = this.corridorHalfWidth / dist;
      p.x = seg.qx + (p.x - seg.qx) * k;
      p.z = seg.qz + (p.z - seg.qz) * k;
      car.speed *= Math.pow(0.55, dt); // 接触中は毎秒約45%減速する
      if (!this.touchingWall && car.canDrive && dt > 0 && Math.abs(car.speed) >= 8) {
        const now = realNow();
        if (now - this.lastCrashReport >= 1500) {
          this.lastCrashReport = now;
          reportDeathPoint(`course:${this.metadata.id}`, p.x, p.z, '壁・ガードレール');
        }
      }
      this.touchingWall = true;
    } else if (dist <= this.corridorHalfWidth - 0.15) {
      this.touchingWall = false;
    }

    const a = at(u0 - 3), b = at(u0 + 3);
    const run = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const slope = (b.y - a.y) / run;
    const along = Math.sign((b.x - a.x) * Math.sin(car.rotationY) + (b.z - a.z) * Math.cos(car.rotationY)) || 1;
    let lift = this.carLift, pitchSlope = slope;
    if (this.gradeEffect > 0 && this.activePath === 0) {
      // ベイク高さの細かい揺らぎが速度や車高に出ないよう平滑化済みの勾配・曲率を使う
      const g = (this.grade ??= this.buildGrade());
      const i0 = ((u0 % n) + n) % n, i1 = (i0 + 1) % n;
      const gSlope = g.slope[i0] + (g.slope[i1] - g.slope[i0]) * uf, gKappa = g.kappa[i0] + (g.kappa[i1] - g.kappa[i0]) * uf;
      // ドリフトやヘアピンで横向きになった際の符号反転を防ぐため cos 成分で連続に掛ける
      const alongC = ((b.x - a.x) * Math.sin(car.rotationY) + (b.z - a.z) * Math.cos(car.rotationY)) / run;
      car.speed -= 9.8 * this.gradeEffect * gSlope * alongC * dt;
      const vMax = car.maxSpeed * 1.28; // ドリフトブースト用の速度上限余裕
      if (car.speed > vMax) car.speed = vMax;
      // 窪みで沈み、頂上で浮く車高表現
      const target = THREE.MathUtils.clamp(-car.speed * car.speed * gKappa * 0.1, -0.15, 0.2);
      this.heave += (target - this.heave) * Math.min(1, 4 * dt);
      lift += this.heave;
      pitchSlope = gSlope * Math.abs(alongC);
    }
    p.y = surfaceY + lift;
    car.groundPitch += (-Math.atan(pitchSlope * along) - car.groundPitch) * 0.15;
  }

  private buildGrade(half = 10): { slope: Float32Array; kappa: Float32Array } {
    const r = this.road, n = r.length, W = 2 * half + 1;
    const runOf = (i: number, k: number): number => Math.hypot(r[(i + k) % n].x - r[(i - k + n * 4) % n].x, r[(i + k) % n].z - r[(i - k + n * 4) % n].z) || 1;
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) raw[i] = (r[(i + 4) % n].y - r[(i - 4 + n) % n].y) / runOf(i, 4);
    const avg = (src: Float32Array): Float32Array => {
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) { let sum = 0; for (let k = -half; k <= half; k++) sum += src[(i + k + n * 4) % n]; out[i] = sum / W; }
      return out;
    };
    const slope = avg(raw), kappa = new Float32Array(n);
    for (let i = 0; i < n; i++) kappa[i] = (slope[(i + half) % n] - slope[(i - half + n) % n]) / runOf(i, half);
    return { slope, kappa: avg(kappa) };
  }

  private touchingWall = false;
  private lastCrashReport = -Infinity;

  public override onRespawn(car: CarController): void {
    if (this.disposed) return;
    // 追跡位置は速度制限されるため、リスポーン時はリセットして即座にスタート位置の路面へ接地させる
    for (const st of this.paths) { st.trackU = null; st.lastIndex = 0; }
    this.activePath = 0;
    this.heave = 0;
    this.prevGateD = null;
    this.touchingWall = false;
    car.groundPitch = 0;
    this.constrainCar(car, 0);
    car.syncTransform();
  }

  public override getRoutePoints(): THREE.Vector3[] | null { return this.road; }
  public override getCarLift(): number { return this.carLift; }
  public override getGradeEffect(): number { return this.gradeEffect; }

  public override getSurfaceY(pos: { x: number; z: number }): number {
    if (!this.road || this.road.length === 0) return 0;
    let bestD2 = Infinity;
    let bestY = this.road[0].y;
    const allPaths = [this.road, ...this.branches];
    for (let pIdx = 0; pIdx < allPaths.length; pIdx++) {
      const pts = allPaths[pIdx];
      if (!pts || pts.length === 0) continue;
      for (let i = 0; i < pts.length; i += 2) {
        const pt = pts[i];
        const dx = pt.x - pos.x;
        const dz = pt.z - pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestY = pt.y;
        }
      }
    }
    return bestY;
  }

  public override getProgressFraction(): number {
    const mainPath = this.paths[0];
    if (!mainPath || mainPath.trackU === null || this.road.length === 0) return 0;
    return (mainPath.trackU / this.road.length + 1.0) % 1.0;
  }
}

