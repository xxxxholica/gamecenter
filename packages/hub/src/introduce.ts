import { games, type GameEntry } from './games';
import { isMobileDevice } from '../../shared/mobileBlock';
import { stripDevParamsOnProduction } from '../../shared/devParams';
import { isOnlineFeaturesEnabled } from '../../shared/onlineMode';

stripDevParamsOnProduction();

if (isOnlineFeaturesEnabled()) {
  for (const note of document.querySelectorAll('[data-offline-note]')) {
    note.remove();
  }
}

if (isMobileDevice()) {
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[data-play-cta]')) {
    link.textContent = '非対応の環境';
    link.removeAttribute('href');
    link.setAttribute('role', 'link');
    link.setAttribute('tabindex', '0');
    link.setAttribute('aria-disabled', 'true');
    link.addEventListener('click', (e) => {
      e.preventDefault();
    });
    link.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
      }
    });
  }
}

const DEMO_LABELS = {
  showcase: 'ゲームプレビュー動画',
  kiosk: '筐体待機デモ動画',
} as const;

type DemoName = keyof typeof DEMO_LABELS;

function isDemoName(value: string): value is DemoName {
  return Object.hasOwn(DEMO_LABELS, value);
}

interface DemoController {
  name: DemoName;
  video: HTMLVideoElement;
  toggleBtn: HTMLButtonElement | null;
  userPaused: boolean;
}

const controllers = new Map<DemoName, DemoController>();
for (const video of document.querySelectorAll<HTMLVideoElement>('video[data-demo]')) {
  const rawName = video.dataset.demo ?? '';
  if (!isDemoName(rawName)) continue;
  const toggleBtn = document.querySelector<HTMLButtonElement>(`button[data-playback-toggle="${rawName}"]`);
  controllers.set(rawName, {
    name: rawName,
    video,
    toggleBtn,
    userPaused: false,
  });
}

function syncButtonState(ctrl: DemoController): void {
  if (!ctrl.toggleBtn) return;
  const paused = ctrl.video.paused;
  const actionLabel = paused ? '再生' : '一時停止';
  ctrl.toggleBtn.dataset.state = paused ? 'paused' : 'playing';
  ctrl.toggleBtn.setAttribute('aria-label', `${DEMO_LABELS[ctrl.name]}を${actionLabel}`);
  const textEl = ctrl.toggleBtn.querySelector<HTMLSpanElement>('.demo-playback-text');
  if (textEl) textEl.textContent = actionLabel;
}

function tryPlayVideo(ctrl: DemoController): void {
  void ctrl.video.play().catch(() => {
    syncButtonState(ctrl);
  });
}

const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');

function applyReducedMotion(prefersReducedMotion: boolean, isInitial: boolean): void {
  for (const ctrl of controllers.values()) {
    if (prefersReducedMotion) {
      ctrl.video.removeAttribute('autoplay');
      ctrl.video.pause();
      syncButtonState(ctrl);
    } else if (!ctrl.userPaused && !ctrl.video.querySelector('source[data-src]')) {
      if (!isInitial || !ctrl.video.hasAttribute('loading')) {
        tryPlayVideo(ctrl);
      }
    }
  }
}

function hydrateDeferredVideo(video: HTMLVideoElement): void {
  let hydrated = false;
  if (video.dataset.deferredPoster) {
    video.poster = video.dataset.deferredPoster;
    delete video.dataset.deferredPoster;
    hydrated = true;
  }
  if (video.dataset.deferredPreload) {
    const p = video.dataset.deferredPreload;
    if (p === 'none' || p === 'metadata' || p === 'auto') {
      video.preload = p;
    }
    delete video.dataset.deferredPreload;
    hydrated = true;
  }
  for (const source of video.querySelectorAll<HTMLSourceElement>('source[data-src]')) {
    if (source.dataset.src) {
      source.src = source.dataset.src;
      delete source.dataset.src;
      hydrated = true;
    }
  }
  if (hydrated) video.load();
}

for (const ctrl of controllers.values()) {
  ctrl.video.addEventListener('play', () => syncButtonState(ctrl));
  ctrl.video.addEventListener('pause', () => syncButtonState(ctrl));

  ctrl.toggleBtn?.addEventListener('click', () => {
    if (ctrl.video.paused) {
      ctrl.userPaused = false;
      hydrateDeferredVideo(ctrl.video);
      tryPlayVideo(ctrl);
    } else {
      ctrl.userPaused = true;
      ctrl.video.pause();
    }
    syncButtonState(ctrl);
  });
}

// Safari / Firefox など HTMLMediaElement の loading="lazy" 未対応ブラウザ向けフォールバック
const supportsNativeLazyMedia = Object.hasOwn(HTMLMediaElement.prototype, 'loading');
if (!supportsNativeLazyMedia && 'IntersectionObserver' in window) {
  const lazyVideos = document.querySelectorAll<HTMLVideoElement>('video[loading="lazy"]');
  const observer = new IntersectionObserver(
    (entries, obs) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const video = entry.target as HTMLVideoElement;
        hydrateDeferredVideo(video);
        const name = video.dataset.demo ?? '';
        const ctrl = isDemoName(name) ? controllers.get(name) : undefined;
        if (ctrl && !ctrl.userPaused && !(reducedMotionQuery?.matches ?? false)) {
          tryPlayVideo(ctrl);
        }
        obs.unobserve(video);
      }
    },
    { rootMargin: '200px 0px' },
  );

  for (const video of lazyVideos) {
    if (video.hasAttribute('poster')) {
      video.dataset.deferredPoster = video.getAttribute('poster') ?? '';
      video.removeAttribute('poster');
    }
    if (video.hasAttribute('preload') && video.getAttribute('preload') !== 'none') {
      video.dataset.deferredPreload = video.getAttribute('preload') ?? 'metadata';
    }
    video.preload = 'none';
    for (const source of video.querySelectorAll<HTMLSourceElement>('source[src]')) {
      source.dataset.src = source.getAttribute('src') ?? '';
      source.removeAttribute('src');
    }
    observer.observe(video);
  }
}

// Section 01: 10タイトルのサムネイル一覧からプレビュー動画を切り替え
const showcaseStrip = document.getElementById('showcase-strip');
const showcaseTitle = document.getElementById('showcase-title');
const showcaseDesc = document.getElementById('showcase-desc');
const showcaseCtrl = controllers.get('showcase');

let activeSlug = games[0]?.slug ?? 'midnight-skyway';

function selectShowcaseGame(game: GameEntry): void {
  if (game.slug === activeSlug) return;
  activeSlug = game.slug;

  if (showcaseTitle) showcaseTitle.textContent = game.title;
  if (showcaseDesc) showcaseDesc.textContent = game.description;

  if (showcaseStrip) {
    for (const btn of showcaseStrip.querySelectorAll<HTMLButtonElement>('.showcase-thumb-btn')) {
      btn.setAttribute('aria-pressed', btn.dataset.slug === game.slug ? 'true' : 'false');
    }
  }

  if (showcaseCtrl) {
    const { video } = showcaseCtrl;
    video.poster = game.thumbnail;
    video.setAttribute('aria-label', `${game.title}のプレイプレビュー動画`);
    const source = video.querySelector<HTMLSourceElement>('source[type="video/webm"]');
    const nextSrc = `/previews/${game.slug}.webm`;
    if (source && source.getAttribute('src') !== nextSrc) {
      source.setAttribute('src', nextSrc);
      video.load();
      if (!showcaseCtrl.userPaused && !(reducedMotionQuery?.matches ?? false)) {
        tryPlayVideo(showcaseCtrl);
      } else {
        syncButtonState(showcaseCtrl);
      }
    }
  }
}

if (showcaseStrip) {
  for (const game of games) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'showcase-thumb-btn';
    btn.dataset.slug = game.slug;
    btn.dataset.group = game.group;
    btn.setAttribute('aria-pressed', game.slug === activeSlug ? 'true' : 'false');

    const img = document.createElement('img');
    img.src = game.thumbnail;
    img.alt = '';
    img.width = 1280;
    img.height = 720;
    img.decoding = 'async';

    const label = document.createElement('span');
    label.className = 'showcase-thumb-label';

    const name = document.createElement('span');
    name.className = 'showcase-thumb-name';
    name.textContent = game.title;

    label.append(name);
    btn.append(img, label);
    btn.addEventListener('click', () => selectShowcaseGame(game));
    showcaseStrip.appendChild(btn);
  }
}

const initialReducedMotion = reducedMotionQuery?.matches ?? false;
applyReducedMotion(initialReducedMotion, true);

reducedMotionQuery?.addEventListener('change', (ev) => {
  applyReducedMotion(ev.matches, false);
});
