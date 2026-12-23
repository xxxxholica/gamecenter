import { Player } from '../entities/Player';
import { Boss } from '../entities/Boss';
import { PickupItem } from '../items/ExpGem';
import { getInputMode } from '../../../../shared/arcadeGuide';
import { currentScale, drawChevron, drawShadowedLabel, LOCATOR_FONT } from './locatorSprites';
import { drawFilledText, drawOutlinedText } from './outlinedText';

const SPECIAL_BUTTONS_PAD = ['Y', 'LB', 'RB', 'RT'];
const SPECIAL_BUTTONS_KBD = ['Space'];

const SPECIAL_NAME = 'SWORD STORM';
const UI_FONT = "'Hiragino Kaku Gothic StdN', 'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic UI', 'Meiryo', system-ui, sans-serif";
const SPECIAL_TEXT_FONT = `900 38px ${UI_FONT}`;
const SPECIAL_TEXT_SPACING = '4px';

const SPECIAL_GAUGE_H = 40;

export class HudRenderer {
  private specialReadyClock: number = 0;
  private readonly specialRowMetrics = new Map<string, { badgeW: number[]; labelW: number }>();
  private readonly badgeWidths = new Map<string, number>();
  private rankChangeText: string | null = null;
  private rankChangeTimer: number = 0;
  private rankChangeIsUp: boolean = true;
  private rankChangeIsTop: boolean = false;

  public notifyRankChange(newRank: number, prevRank: number) {
    if (newRank < prevRank) {
      this.rankChangeText = newRank === 1 ? '現在 1位' : `RANK UP ${newRank}位`;
      this.rankChangeIsUp = true;
      this.rankChangeIsTop = newRank === 1;
      this.rankChangeTimer = 2.5;
    } else if (newRank > prevRank) {
      this.rankChangeText = `RANK DOWN ${newRank}位`;
      this.rankChangeIsUp = false;
      this.rankChangeIsTop = false;
      this.rankChangeTimer = 2.0;
    }
  }

  public update(dt: number, specialReady: boolean = false) {
    this.specialReadyClock = specialReady ? this.specialReadyClock + dt : 0;
    if (this.rankChangeTimer > 0) {
      this.rankChangeTimer -= dt;
      if (this.rankChangeTimer <= 0) {
        this.rankChangeText = null;
      }
    }
  }

  /** ボタンガイドと同じ見た目のバッジを描く。pad時は丸、key時はキートップ調。描いた幅を返す */
  private drawButtonBadge(ctx: CanvasRenderingContext2D, label: string, left: number, cy: number, isKey: boolean = false, tint?: string | CanvasGradient): number {
    ctx.save();
    ctx.font = isKey
      ? `800 16px ${UI_FONT}`
      : `900 17px ${UI_FONT}`;
    ctx.letterSpacing = '0px';
    const widthKey = `${isKey}|${label}`;
    let w = this.badgeWidths.get(widthKey);
    if (w === undefined) {
      w = Math.max(30, ctx.measureText(label).width + (isKey ? 22 : 18));
      this.badgeWidths.set(widthKey, w);
    }
    const h = isKey ? 32 : 30;
    const r = isKey ? 6 : h / 2;
    const hh = h / 2;
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(left + r, cy - hh);
    ctx.arcTo(left + w, cy - hh, left + w, cy + hh, r);
    ctx.arcTo(left + w, cy + hh, left, cy + hh, r);
    ctx.arcTo(left, cy + hh, left, cy - hh, r);
    ctx.arcTo(left, cy - hh, left + w, cy - hh, r);
    ctx.closePath();
    ctx.fillStyle = typeof tint === 'string' ? 'rgba(255, 215, 0, 0.22)' : tint ? 'rgba(255, 255, 255, 0.2)' : isKey ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.14)';
    ctx.fill();
    ctx.strokeStyle = tint ?? (isKey ? 'rgba(255, 255, 255, 0.45)' : 'rgba(255, 255, 255, 0.35)');
    ctx.lineWidth = 2;
    ctx.stroke();

    if (isKey) {
      ctx.strokeStyle = tint ?? 'rgba(255, 255, 255, 0.75)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(left + r, cy + hh - 1.5);
      ctx.lineTo(left + w - r, cy + hh - 1.5);
      ctx.stroke();
    }

    ctx.fillStyle = tint ?? '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawFilledText(ctx, label, left + w / 2, cy + (isKey ? -1 : 1));
    ctx.restore();
    return w;
  }

  /** progress が 0〜1 なら左から埋まるゲージ、null なら満タンの虹色として1行を描画する */
  private renderSpecialRow(ctx: CanvasRenderingContext2D, cx: number, cy: number, label: string, progress: number | null) {
    const isPad = getInputMode() === 'gamepad';
    const buttons = isPad ? SPECIAL_BUTTONS_PAD : SPECIAL_BUTTONS_KBD;
    ctx.save();
    ctx.font = SPECIAL_TEXT_FONT;
    ctx.letterSpacing = SPECIAL_TEXT_SPACING;
    // 文字の幅は、入力モードと文言が同じなら変わらないので、最初の1回だけ測る(毎フレーム measureText しない)
    const metricsKey = `${isPad}|${label}`;
    let metrics = this.specialRowMetrics.get(metricsKey);
    if (!metrics) {
      ctx.font = isPad
        ? `900 17px ${UI_FONT}`
        : `800 16px ${UI_FONT}`;
      ctx.letterSpacing = '0px';
      const widths = buttons.map((b) => Math.max(30, ctx.measureText(b).width + (isPad ? 18 : 22)));
      ctx.font = SPECIAL_TEXT_FONT;
      ctx.letterSpacing = SPECIAL_TEXT_SPACING;
      metrics = { badgeW: widths, labelW: ctx.measureText(label).width };
      this.specialRowMetrics.set(metricsKey, metrics);
    }
    const { badgeW, labelW } = metrics;
    const badgeGap = 6;
    const badgesW = badgeW.reduce((a, b) => a + b, 0) + badgeGap * (buttons.length - 1);
    const contentW = badgesW + 14 + labelW;
    const left = cx - contentW / 2;
    const textX = left + badgesW + 14;

    let fill: string | CanvasGradient = '#ffd700';
    if (progress === null) {
      const hue = (this.specialReadyClock * 120) % 360;
      const grad = ctx.createLinearGradient(left, 0, textX + labelW, 0); // ボタンから文字まで、1行ぜんたいで流れる虹色
      for (let i = 0; i <= 6; i++) grad.addColorStop(i / 6, `hsl(${(hue + i * 60) % 360}, 100%, 60%)`);
      fill = grad;
    }

    const drawRow = (textFill: string | CanvasGradient, alpha: number, badgeTint?: string | CanvasGradient) => {
      ctx.globalAlpha = alpha;
      let x = left;
      ctx.letterSpacing = '0px'; // ボタンの文字には字間を付けない
      buttons.forEach((b, i) => {
        this.drawButtonBadge(ctx, b, x, cy, !isPad, badgeTint);
        x += badgeW[i] + badgeGap;
      });
      ctx.font = SPECIAL_TEXT_FONT;
      ctx.letterSpacing = SPECIAL_TEXT_SPACING;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 6;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#000000';
      ctx.fillStyle = textFill;
      drawOutlinedText(ctx, label, textX, cy);
    };

    if (progress === null) {
      drawRow(fill, 1, fill);
    } else {
      // 下地(まだ埋まっていない部分)を暗く出し、その上に、左から progress の分だけ明るい1行を重ねる
      drawRow('#4a5566', 0.45);
      ctx.save();
      const clipH = SPECIAL_GAUGE_H + 8;
      ctx.beginPath();
      ctx.rect(left - 6, cy - clipH / 2, (contentW + 12) * progress, clipH);
      ctx.clip();
      drawRow(fill, 1, '#ffd700');
      ctx.restore();
    }
    ctx.restore();
  }

  public render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    player: Player,
    gameTime: number,
    activeBoss: Boss | null,
    warningBanner: string | null,
    activeItems?: PickupItem[],
    cameraX?: number,
    cameraY?: number
  ) {
    if (typeof location !== 'undefined' && location.search && new URLSearchParams(location.search).has('noHud')) return;
    ctx.save();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    if (activeBoss && activeBoss.alive) {
      const barW = 550;
      const barH = 26;
      const barX = (width - barW) / 2;
      const barY = height - 58 - SPECIAL_GAUGE_H - 12 - 14 - barH; // HPバーとスペシャルゲージの上
      const hpPct = Math.max(0, activeBoss.hp / activeBoss.maxHp);

      ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.strokeStyle = activeBoss.color;
      ctx.lineWidth = 3;
      ctx.shadowColor = activeBoss.color;
      ctx.shadowBlur = 15;
      ctx.fillRect(barX, barY, barW, barH);
      ctx.strokeRect(barX, barY, barW, barH);

      const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      grad.addColorStop(0, '#ff0033');
      grad.addColorStop(1, '#ff8800');
      ctx.fillStyle = grad;
      ctx.fillRect(barX + 3, barY + 3, (barW - 6) * hpPct, barH - 6);

      ctx.shadowBlur = 0;
      ctx.font = `900 18px ${UI_FONT}`;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      drawFilledText(ctx, `${activeBoss.bossName}  ${Math.round(hpPct * 100)}%`, width / 2, barY + 4);
    }

    if (this.rankChangeText) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 36px ${UI_FONT}`;

      const isTop = this.rankChangeIsTop;
      const textW = ctx.measureText(this.rankChangeText).width;
      const boxW = Math.min(width - 40, Math.max(500, Math.ceil(textW + 80)));
      const boxH = 75;
      const boxY = height * 0.28;

      ctx.fillStyle = 'rgba(5, 10, 25, 0.92)';
      ctx.strokeStyle = isTop ? '#ffd700' : this.rankChangeIsUp ? '#00ffaa' : '#ff2255';
      ctx.lineWidth = 4;
      ctx.shadowColor = ctx.strokeStyle;
      ctx.shadowBlur = 25;

      ctx.fillRect((width - boxW) / 2, boxY - boxH / 2, boxW, boxH);
      ctx.strokeRect((width - boxW) / 2, boxY - boxH / 2, boxW, boxH);

      ctx.fillStyle = ctx.strokeStyle;
      drawFilledText(ctx, this.rankChangeText, width / 2, boxY);
      ctx.restore();
    }

    if (warningBanner) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 32px ${UI_FONT}`;
      const textW = ctx.measureText(warningBanner).width;
      const boxW = Math.min(width - 40, Math.max(750, Math.ceil(textW + 80)));
      const boxH = 65;
      const boxY = height * 0.2;

      ctx.fillStyle = 'rgba(40, 0, 10, 0.92)';
      ctx.strokeStyle = '#ff0033';
      ctx.lineWidth = 4;
      ctx.shadowColor = '#ff0033';
      ctx.shadowBlur = 25;
      ctx.fillRect((width - boxW) / 2, boxY - boxH / 2, boxW, boxH);
      ctx.strokeRect((width - boxW) / 2, boxY - boxH / 2, boxW, boxH);

      const maxTextW = boxW - 56;
      if (textW > maxTextW) {
        const scaledPx = Math.max(18, Math.floor((32 * maxTextW) / textW));
        ctx.font = `900 ${scaledPx}px ${UI_FONT}`;
      }
      ctx.fillStyle = '#ffffff';
      drawFilledText(ctx, warningBanner, width / 2, boxY);
      ctx.restore();
    }

    this.renderPlayerStatus(ctx, width, height, player, gameTime);

    this.renderExpBar(ctx, width, height, player);

    if (activeItems && cameraX !== undefined && cameraY !== undefined) {
      this.renderSwordLocators(ctx, width, height, player, activeItems, cameraX, cameraY);
    }

    ctx.restore();
  }

  private statusLayoutCache: { width: number; height: number; value: ReturnType<HudRenderer['computeStatusLayout']> } | null = null;

  /** 配置は画面の大きさだけで決まるので、大きさが変わらない限り測り直さない(毎フレーム measureText を5回呼んでいた) */
  private statusLayout(ctx: CanvasRenderingContext2D, width: number, height: number) {
    const c = this.statusLayoutCache;
    if (c && c.width === width && c.height === height) return c.value;
    const value = this.computeStatusLayout(ctx, width, height);
    this.statusLayoutCache = { width, height, value };
    return value;
  }

  private computeStatusLayout(ctx: CanvasRenderingContext2D, width: number, height: number) {
    const barW = 440;
    const barX = (width - barW) / 2;
    const barY = height - 58;
    // 左端はHPラベル、右端はHP数値(3桁想定)の端に合わせ、その幅を3等分して列にする
    ctx.save();
    ctx.font = `900 20px ${UI_FONT}`;
    const spanL = barX - 12 - ctx.measureText('HP').width;
    const spanR = barX + barW + 12 + ctx.measureText('000').width;
    // 最も幅を取る値(8桁スコア、時刻、READY)が列に収まる最大サイズを求める
    ctx.font = `900 60px ${UI_FONT}`;
    const refW = Math.max(...['99,999,999', '00:00', 'READY'].map((t) => ctx.measureText(t).width));
    ctx.restore();
    const colW = (spanR - spanL) / 3;
    const valueSize = Math.max(28, Math.min(80, Math.floor((60 * (colW - 8)) / refW)));
    const labelSize = Math.round(valueSize * 0.4);
    const valueY = barY - 12;
    const labelY = valueY - valueSize - 4;
    const topY = labelY - labelSize;
    return { colW, spanL, valueSize, labelSize, valueY, labelY, topY };
  }

  private renderPlayerStatus(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    player: Player,
    gameTime: number
  ) {
    const barW = 440;
    const barH = 22;
    const barX = (width - barW) / 2;
    const barY = height - 58;
    const hpPct = Math.max(0, player.hp / player.maxHp);

    // 割合に応じて緑(100%)から黄、赤(0%)へ連続的に変化させる
    const hpColor = `hsl(${Math.round(hpPct * 120)}, 100%, 55%)`;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
    ctx.strokeStyle = hpColor;
    ctx.lineWidth = 2;
    ctx.fillRect(barX, barY, barW, barH);
    ctx.strokeRect(barX, barY, barW, barH);

    ctx.fillStyle = hpColor;
    ctx.fillRect(barX + 2, barY + 2, (barW - 4) * hpPct, barH - 4);

    this.drawBarLabel(ctx, 'HP', barX - 12, barY + barH / 2, 'right', hpColor);
    this.drawBarLabel(
      ctx,
      `${Math.ceil(player.hp)}`,
      barX + barW + 12,
      barY + barH / 2,
      'left',
      hpColor
    );

    const mins = Math.floor(gameTime / 60);
    const secs = Math.floor(gameTime % 60);
    const timeStr = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    const specPct = Math.min(1.0, player.specialGauge / 100);
    const { valueSize, labelSize } = this.statusLayout(ctx, width, height);
    const margin = 24;
    const topLabelY = margin + labelSize;
    const topValueY = topLabelY + valueSize + 4;
    const cols = [
      { x: margin, align: 'left' as CanvasTextAlign, label: 'TIME', value: timeStr, color: '#00f0ff' },
      { x: width - margin, align: 'right' as CanvasTextAlign, label: 'SCORE', value: player.score.toLocaleString(), color: '#ffffff' },
    ];
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 4;
    for (const col of cols) {
      ctx.textAlign = col.align;
      ctx.font = `900 ${labelSize}px ${UI_FONT}`;
      ctx.fillStyle = '#8899aa';
      drawOutlinedText(ctx, col.label, col.x, topLabelY);
      ctx.font = `900 ${valueSize}px ${UI_FONT}`;
      ctx.fillStyle = col.color;
      drawOutlinedText(ctx, col.value, col.x, topValueY);
    }
    ctx.restore();

    const cy = barY - 12 - SPECIAL_GAUGE_H / 2;
    if (player.isSpecialReady) this.renderSpecialRow(ctx, width / 2, cy, SPECIAL_NAME, null);
    else this.renderSpecialRow(ctx, width / 2, cy, SPECIAL_NAME, specPct);
  }

  private renderExpBar(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    player: Player
  ) {
    const barW = 440;
    const barH = 22;
    const barX = (width - barW) / 2;
    const barY = height - 30;
    const expPct = Math.min(1.0, player.exp / player.nextExp);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 2;
    ctx.fillRect(barX, barY, barW, barH);
    ctx.strokeRect(barX, barY, barW, barH);

    const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    grad.addColorStop(0, '#00aaff');
    grad.addColorStop(0.5, '#00f0ff');
    grad.addColorStop(1, '#ffd700');
    ctx.fillStyle = grad;
    ctx.fillRect(barX + 2, barY + 2, (barW - 4) * expPct, barH - 4);

    this.drawBarLabel(ctx, 'XP', barX - 12, barY + barH / 2, 'right', '#00f0ff');
    this.drawBarLabel(ctx, `LV ${player.level}`, barX + barW + 12, barY + barH / 2, 'left', '#ffd700');
  }

  private drawBarLabel(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    align: CanvasTextAlign,
    color: string
  ) {
    ctx.save();
    ctx.font = `900 20px ${UI_FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#000000';
    ctx.fillStyle = color;
    drawOutlinedText(ctx, text, x, y + 1);
    ctx.restore();
  }

  private renderSwordLocators(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    player: Player,
    items: PickupItem[],
    cameraX: number,
    cameraY: number
  ) {
    const swordItems = items.filter((it) => it.type === 'SWORD_ITEM' && it.active);
    if (swordItems.length === 0) return;

    ctx.save();
    ctx.font = LOCATOR_FONT;
    const scale = currentScale(ctx);
    const margin = 55;
    for (const item of swordItems) {
      const sx = item.x - cameraX + width / 2;
      const sy = item.y - cameraY + height / 2;

      if (sx >= margin && sx <= width - margin && sy >= margin && sy <= height - margin) {
        continue;
      }

      const dx = sx - width / 2;
      const dy = sy - height / 2;
      const angle = Math.atan2(dy, dx);
      const dist = Math.hypot(item.x - player.x, item.y - player.y);

      const hw = width / 2 - margin;
      const hh = height / 2 - margin;

      let px = 0;
      let py = 0;
      if (Math.abs(dx * hh) > Math.abs(dy * hw)) {
        px = Math.sign(dx) * hw;
        py = px * Math.tan(angle);
      } else {
        py = Math.sign(dy) * hh;
        px = py / Math.tan(angle);
      }

      const screenX = width / 2 + px;
      const screenY = height / 2 + py;

      // 毎フレームの shadowBlur を避けるため事前生成スプライトで描画する
      ctx.save();
      ctx.translate(screenX, screenY);
      drawChevron(ctx, angle, scale);
      drawShadowedLabel(ctx, `${Math.round(dist)}m`, 0, -18, scale);
      ctx.restore();
    }
    ctx.restore();
  }
}
