import { Enemy } from '../entities/Enemy';
import { Boss } from '../entities/Boss';
import { BossType, EnemyType } from '../types';
import { SoundManager } from '../audio/SoundManager';
import { ScreenEffects } from '../effects/ScreenEffects';

export interface WaveEvent {
  timeSeconds: number;
  type: 'BOSS_SPAWN' | 'LAST_MINUTE' | 'BERSERKER_HORDE' | 'ARMED_ASSAULT' | 'SURVIVAL_CLEARED';
  bossType?: BossType;
  executed: boolean;
}

export class WaveDirector {
  public gameTime: number = 0;

  private spawnTimer: number = 0;
  private nextPeriodicBossTime: number = 380;
  public activeBoss: Boss | null = null;
  public warningBannerText: string | null = null;
  public warningBannerTimer: number = 0;

  private scheduledEvents: WaveEvent[] = [
    { timeSeconds: 50, type: 'BERSERKER_HORDE', executed: false },
    { timeSeconds: 95, type: 'ARMED_ASSAULT', executed: false },
    { timeSeconds: 135, type: 'BOSS_SPAWN', bossType: 'TITAN_MECH', executed: false },
    { timeSeconds: 185, type: 'BERSERKER_HORDE', executed: false },
    { timeSeconds: 220, type: 'BOSS_SPAWN', bossType: 'VOID_WYRM', executed: false },
    { timeSeconds: 255, type: 'LAST_MINUTE', executed: false },
    { timeSeconds: 265, type: 'BOSS_SPAWN', bossType: 'OMEGA_OVERLORD', executed: false },
    { timeSeconds: 300, type: 'SURVIVAL_CLEARED', executed: false },
  ];

  public reset() {
    this.gameTime = 0;
    this.spawnTimer = 0;
    this.nextPeriodicBossTime = 380;
    this.activeBoss = null;
    this.warningBannerText = null;
    this.warningBannerTimer = 0;
    for (const ev of this.scheduledEvents) {
      ev.executed = false;
    }
  }

  private createBoss(
    bossType: BossType,
    contenders: { x: number; y: number; alive: boolean }[],
    soundManager: SoundManager,
    screenEffects: ScreenEffects
  ): Boss {
    soundManager.sfx.playBossWarning();
    soundManager.playTrack('BOSS');
    screenEffects.shake(18);
    screenEffects.flash('#ff0033', 0.6);

    const liveContenders = contenders.filter((c) => c.alive);
    const targetPos = liveContenders[0] || { x: 0, y: 0 };
    const angle = Math.random() * Math.PI * 2;
    const spawnDist = 520;
    const pos = this.resolveSpawnPos(targetPos.x, targetPos.y, angle, spawnDist, 1700);
    const boss = new Boss(pos.x, pos.y, bossType);
    this.warningBannerText = `ボス ${boss.bossName} 接近`;
    this.warningBannerTimer = 4.0;
    this.activeBoss = boss;
    return boss;
  }

  public update(
    dt: number,
    enemies: Enemy[],
    contenders: { x: number; y: number; alive: boolean }[],
    soundManager: SoundManager,
    screenEffects: ScreenEffects
  ): { spawnBoss: Boss | null; isGameOver: boolean } {
    this.gameTime += dt;
    if (this.warningBannerTimer > 0) {
      this.warningBannerTimer -= dt;
      if (this.warningBannerTimer <= 0) {
        this.warningBannerText = null;
      }
    }

    let bossToSpawn: Boss | null = null;

    for (const ev of this.scheduledEvents) {
      if (!ev.executed && this.gameTime >= ev.timeSeconds) {
        ev.executed = true;

        if (ev.type === 'BOSS_SPAWN' && ev.bossType) {
          // 前のボスがまだ残っている場合は退場させ、ボスが2体重ならないようにする
          if (this.activeBoss && this.activeBoss.alive) {
            this.activeBoss.alive = false;
          }
          bossToSpawn = this.createBoss(ev.bossType, contenders, soundManager, screenEffects);
        } else if (ev.type === 'BERSERKER_HORDE') {
          soundManager.sfx.playBossWarning();
          screenEffects.flash('#ff0033', 0.5);
          screenEffects.shake(12);
          this.warningBannerText = '突撃兵部隊 襲来';
          this.warningBannerTimer = 4.0;
          this.spawnSpecialCluster(enemies, contenders, 'BERSERKER', 3);
        } else if (ev.type === 'ARMED_ASSAULT') {
          soundManager.sfx.playBossWarning();
          screenEffects.flash('#e000ff', 0.5);
          screenEffects.shake(12);
          this.warningBannerText = '重火器兵 接近';
          this.warningBannerTimer = 4.0;
          this.spawnSpecialCluster(enemies, contenders, 'WEAPON_MASTER', 2);
        } else if (ev.type === 'LAST_MINUTE') {
          soundManager.playTrack('CLIMAX');
          screenEffects.flash('#ffdd00', 0.7);
          screenEffects.shake(15);
          this.warningBannerText = '残り45秒 ファイナルオーバードライブ';
          this.warningBannerTimer = 4.0;
          this.spawnSpecialCluster(enemies, contenders, 'BERSERKER', 3);
          this.spawnSpecialCluster(enemies, contenders, 'WEAPON_MASTER', 2);
        } else if (ev.type === 'SURVIVAL_CLEARED') {
          soundManager.sfx.playSpecialReady();
          soundManager.sfx.playRankUp();
          screenEffects.flash('#00f0ff', 0.8);
          screenEffects.shake(20);
          this.warningBannerText = '5分間生存 クリア';
          this.warningBannerTimer = 6.0;
        }
      }
    }

    if (this.gameTime >= this.nextPeriodicBossTime && (!this.activeBoss || !this.activeBoss.alive)) {
      this.nextPeriodicBossTime = this.gameTime + 90;
      const bossTypes: BossType[] = ['TITAN_MECH', 'VOID_WYRM', 'APEX_BEHEMOTH', 'OMEGA_OVERLORD'];
      const chosenBoss = bossTypes[Math.floor(Math.random() * bossTypes.length)];
      bossToSpawn = this.createBoss(chosenBoss, contenders, soundManager, screenEffects);
    }

    const bossAlive = !!(this.activeBoss && this.activeBoss.alive);
    const baseMaxEnemies = Math.min(220, Math.floor(75 + (this.gameTime / 60) * 40 + (this.gameTime / 300) * 75));
    const maxEnemies = bossAlive ? Math.floor(baseMaxEnemies * 0.65) : baseMaxEnemies;
    const difficultyMult = 1.0 + Math.min(1.65, (this.gameTime / 150) * 0.9);

    this.spawnTimer += dt;
    // ボス戦中は回避スペースを確保するため雑魚の湧き間隔を緩める
    const baseInterval = Math.max(
      0.06,
      0.18 - Math.min(0.10, (this.gameTime / 100) * 0.10) - (this.gameTime / 300) * 0.02
    );
    const spawnInterval = bossAlive ? Math.max(0.10, baseInterval * 1.35) : baseInterval;

    if (this.spawnTimer >= spawnInterval && enemies.length < maxEnemies) {
      this.spawnTimer = 0;
      this.spawnWaveBatch(enemies, contenders, difficultyMult);

      // 大量撃破直後の空白を防ぐため上限を大きく下回ったら追加湧きさせる
      if (!bossAlive && enemies.length < maxEnemies - 20) {
        this.spawnWaveBatch(enemies, contenders, difficultyMult);
      }
    }

    return { spawnBoss: bossToSpawn, isGameOver: false };
  }

  private resolveSpawnPos(
    originX: number,
    originY: number,
    angle: number,
    dist: number,
    limit: number = 1740
  ): { x: number; y: number } {
    let dx = Math.cos(angle) * dist;
    let dy = Math.sin(angle) * dist;
    if (originX + dx > limit || originX + dx < -limit) dx = -dx;
    if (originY + dy > limit || originY + dy < -limit) dy = -dy;
    return {
      x: Math.max(-limit, Math.min(limit, originX + dx)),
      y: Math.max(-limit, Math.min(limit, originY + dy)),
    };
  }

  private spawnSpecialCluster(
    enemies: Enemy[],
    contenders: { x: number; y: number; alive: boolean }[],
    type: EnemyType,
    count: number
  ) {
    const liveContenders = contenders.filter((c) => c.alive);
    if (liveContenders.length === 0) return;
    const target = liveContenders[0];
    const baseAngle = Math.random() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const angle = baseAngle + (i * Math.PI * 2) / count;
      const dist = 500 + Math.random() * 90;
      const pos = this.resolveSpawnPos(target.x, target.y, angle, dist, 1740);
      enemies.push(new Enemy(pos.x, pos.y, type, 1.3));
    }
  }

  private spawnWaveBatch(
    enemies: Enemy[],
    contenders: { x: number; y: number; alive: boolean }[],
    difficultyMult: number
  ) {
    const liveContenders = contenders.filter((c) => c.alive);
    if (liveContenders.length === 0) return;

    // 35%はプレイヤー周辺、残りは生存中の全参加者から選んで湧かせる
    const playerContender = liveContenders.find((c) => (c as any).isPlayer);
    const target = (playerContender && Math.random() < 0.35)
      ? playerContender
      : liveContenders[Math.floor(Math.random() * liveContenders.length)];

    const t = this.gameTime;
    let type: EnemyType = 'NORMAL';
    const roll = Math.random();

    if (t < 40) {
      type = roll < 0.58 ? 'NORMAL' : 'FAST';
    } else if (t < 70) {
      if (roll < 0.45) type = 'NORMAL';
      else if (roll < 0.82) type = 'FAST';
      else type = 'BERSERKER';
    } else if (t < 140) {
      if (roll < 0.28) type = 'NORMAL';
      else if (roll < 0.54) type = 'FAST';
      else if (roll < 0.72) type = 'BERSERKER';
      else if (roll < 0.86) type = 'WEAPON_MASTER';
      else type = 'TANK';
    } else if (t < 230) {
      if (roll < 0.16) type = 'NORMAL';
      else if (roll < 0.38) type = 'FAST';
      else if (roll < 0.60) type = 'BERSERKER';
      else if (roll < 0.80) type = 'WEAPON_MASTER';
      else if (roll < 0.90) type = 'TANK';
      else type = 'ELITE';
    } else {
      if (roll < 0.14) type = 'NORMAL';
      else if (roll < 0.34) type = 'FAST';
      else if (roll < 0.56) type = 'BERSERKER';
      else if (roll < 0.76) type = 'WEAPON_MASTER';
      else if (roll < 0.88) type = 'TANK';
      else type = 'ELITE';
    }

    // 群れ感を出すため敵種ごとの小集団で同時出現させる
    const clusterCount = type === 'ELITE'
      ? 1
      : type === 'WEAPON_MASTER'
      ? (Math.random() < 0.5 ? 2 : 1)
      : type === 'BERSERKER'
      ? (Math.random() < 0.45 ? 2 : 1)
      : type === 'TANK'
      ? (Math.random() < 0.5 ? 3 : 2)
      : Math.floor(3 + Math.random() * 3);
    const baseAngle = Math.random() * Math.PI * 2;
    // 交戦までの間を短くするため参加者の周囲 520〜610px に湧かせる
    const dist = 520 + Math.random() * 90;

    for (let i = 0; i < clusterCount; i++) {
      const angle = baseAngle + (i - (clusterCount - 1) / 2) * 0.14;
      const pos = this.resolveSpawnPos(target.x, target.y, angle, dist, 1740);
      enemies.push(new Enemy(pos.x, pos.y, type, difficultyMult));
    }
  }
}
