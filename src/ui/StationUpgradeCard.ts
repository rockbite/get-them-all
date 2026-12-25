import type { GameLabel } from './GameLabel';
import { t, plural, currentLocale } from '../localization';
import type { GameMarkerManager } from '../game-markers/GameMarkerManager';
import { stationMarker } from '../game-markers/upgradeMarkers';
import { stationKind, stationName } from '../game/stations/StationLayout';
import { Graphics, type Sprite } from 'pixi.js';
import { inlineX } from '../localization/direction';
import type { LevelRun } from '#rules/economy/LevelRun';
import { BigNumber } from '../game-data/BigNumber';
import { formatRings } from '../game-data/formatAmount';
import type { DockPopout } from './DockPopout';
import { type HudKit, ink, itemTintOnPanel, muted, placeInline } from './HudKit';
import { cardInset as left, cardWellTint, cardWidth as width, chipFill, drawFlatChip, flatChip, levelHeading, nameLine, popoutFoot,
  priceButton, priceHeight, type CardPurchase } from './UpgradeCardControls';

// Figma "Station upgrade card · All states" (612:7937), in panel units: the panel's body starts 5 units in.
const center = width / 2;
const inner = width - 2 * left;
const nameY = 53.5, starsY = 83, starSize = 20, starStep = 24;
/** The star row. Compact cards (event stations) leave it out and move everything below it up. */
const starRowHeight = 25;
const wellY = 73, wellHeight = 66;
const rowX = left + 8, rowRoom = inner - 14.2;
const trackHeight = 8, trackRoom = 154;
const pillHeight = 22, pillGap = 8, pillWidths = [57, 41.8, 63.8], pillIcon = 15.4;
/** The next star's reward: one 27 x 20 cream pill at the meter's trailing end, its icon alone. */
const rewardX = left + 169, rewardWidth = 27, rewardHeight = 20;
/** Offsets inside the well: the reward pill, the meter beside it, and the stat pills below. */
const rewardTop = 8, trackTop = 14, pillsTop = 34;
const purchaseYFor = (compact: boolean) => wellY + (compact ? 0 : starRowHeight) + wellHeight + 8;
/** The full height of a station card, from its top to below its button. */
export const stationCardHeight = (compact: boolean) => purchaseYFor(compact) + priceHeight + popoutFoot;
const fillColor = 0xe67614;

/** The station's vehicle icon from the HUD atlas. Undefined for stations without one. */
export function stationIcon(level: Parameters<typeof stationKind>[0], index: number) {
  const override = level.stationIcon?.(index);
  if (override) return override;
  const kind = stationKind(level, index);
  return kind === 'disc' || kind === 'starship' ? undefined : 'evac-' + kind;
}

/**
 * How far the station has come from its last star, or from level 1, to its
 * next star: 0 to 1. Full once it has every star.
 */
export function starProgress(run: LevelRun, index: number) {
  const next = run.nextStar(index);
  if (!next) return 1;
  const earned = run.starsEarned(index);
  const from = earned ? run.def.starLevels[earned - 1] : 1;
  const span = next.level - from;
  return span > 0 ? Math.max(0, run.stationLevels[index] - from) / span : 0;
}

/** Base rings paid at the door for one walker at this station level. */
export function ringsPerWalker(run: LevelRun, index: number, level: number) {
  const rings = run.stationValueAt(index, level, BigNumber.pool());
  const text = fareText(run, rings);
  rings.free();
  return text;
}

function fareText(run: LevelRun, rings: BigNumber) {
  if (!run.def.campaign && rings.compareToNumber(1000) < 0) return rings.asString(3, false, true);
  return formatRings(rings);
}

/** Time between outings in the station card's compact stat row. */
export function outingDuration(seconds: number) {
  const rounded = Math.round(seconds * 100) / 100;
  if (rounded < 60) return t('{seconds}s', { seconds: rounded.toLocaleString(currentLocale()) });
  const whole = Math.round(rounded), remainder = whole % 60;
  const minutes = Math.floor(whole / 60);
  return remainder ? t('{minutes}m {seconds}s', { minutes, seconds: remainder }) : t('{minutes}m', { minutes });
}

interface StationCardData {
  level: number;
  earned: number;
  progress: number;
  nextLevel?: number;
  giftIcon: 'ring' | 'people' | 'box-small-mini';
  fare: string;
  walkers: number;
  seconds: number;
  cost?: BigNumber;
  ready: boolean;
}

/** One cream stat pill: an icon at its start and its value centred in the rest. */
interface StatPill { back: Graphics; icon: Sprite; text: GameLabel; least: number }

/** The station panel, star row, next-star well and price button shared by campaign and event stations. */
export class StationCardFace {
  private readonly setLevel: ReturnType<typeof levelHeading>;
  private readonly setPrice: ReturnType<typeof priceButton>;
  private readonly stars: Sprite[];
  private readonly cap: number;
  private readonly starCount: number;
  private readonly starExtent: number;
  private readonly starSummary?: GameLabel;
  private readonly fill: Graphics;
  private readonly reward: Sprite;
  private readonly pills: StatPill[];
  constructor(private readonly kit: HudKit, private readonly popout: DockPopout, markers: GameMarkerManager | undefined,
    options: { marker: string; key: string; title: string; cap: number; starCount: number; color: number;
      icon?: string; buy: CardPurchase; compact?: boolean }) {
    const { marker, key, title, cap, starCount, color, icon, buy } = options;
    const compact = !!options.compact;
    const top = wellY + (compact ? 0 : starRowHeight);
    this.cap = cap;
    this.starCount = starCount;
    const panel = popout.content;
    popout.frame(title, width, stationCardHeight(compact));
    this.setLevel = levelHeading(kit, popout, compact ? undefined : cap);

    // Figma: the station's 29-unit vehicle icon and its name, centred under the title.
    // A station without a vehicle icon keeps its colour chip.
    const badge = icon ? kit.icon(panel, icon, 0, nameY, 29, 0xffffff) : kit.icon(panel, 'meter', 0, nameY, 14, color);
    nameLine(kit, popout, badge, title, nameY);

    // Figma: 20-unit stars, two-tone orange once earned and ink before.
    if (compact) {
      this.stars = [];
      this.starExtent = starSize;
    } else if (starCount > 12) {
      this.starExtent = 18;
      this.stars = [kit.icon(panel, 'star-orange', center, starsY, 18)];
      this.starSummary = kit.label(panel, '', 0, starsY, 16, muted, 'black');
    } else {
      const step = Math.min(starStep, (inner - 8) / starCount);
      this.starExtent = Math.min(starSize, step - 2);
      this.stars = Array.from({ length: starCount }, (_, k) =>
        kit.icon(panel, 'star', center + (k - (starCount - 1) / 2) * step, starsY, this.starExtent, ink));
    }

    // A light tan well: the meter to the next star with that star's reward at its end, then the station's three stats.
    kit.panel(panel, 'well', left, top, inner, wellHeight).tint = cardWellTint;
    const trackY = top + trackTop;
    panel.addChild(new Graphics().roundRect(inlineX(width, rowX, trackRoom), trackY, trackRoom, trackHeight, trackHeight / 2).fill(chipFill));
    this.fill = panel.addChild(new Graphics());
    this.fill.y = trackY;
    const rewardY = top + rewardTop;
    flatChip(panel, inlineX(width, rewardX, rewardWidth), rewardY, rewardWidth, rewardHeight);
    this.reward = kit.icon(panel, 'gem', inlineX(width, rewardX + 14), rewardY + 11, 16);

    const pillsY = top + pillsTop;
    const stats = [['ring', 0xffffff], ['people', 0xffffff], ['clock', ink]] as const;
    this.pills = stats.map(([alias, tint], k) => {
      const back = panel.addChild(new Graphics());
      back.y = pillsY;
      const glyph = kit.icon(panel, alias, 0, pillsY + pillHeight / 2, pillIcon, tint);
      const text = kit.label(panel, '', 0, pillsY + pillHeight / 2, 13.2, ink, true, .5);
      return { back, icon: glyph, text, least: pillWidths[k] };
    });

    this.setPrice = priceButton(kit, popout, markers, marker, key, title, purchaseYFor(compact), {
      ...buy, keepPressedOnDrag: true, stayOnUpgradeShortfall: true,
    });
  }

  refresh({level, earned, progress, nextLevel, giftIcon, fare: value, walkers, seconds, cost, ready}: StationCardData) {
    const { kit } = this;
    this.setLevel(level || 'Locked');
    for (let k = 0; k < this.stars.length; k++) {
      const won = k < earned;
      kit.setIcon(this.stars[k], won ? 'star-orange' : 'star', won ? this.starExtent : this.starExtent * .92);
      this.stars[k].tint = won ? 0xffffff : ink;
    }
    if (this.starSummary) {
      this.starSummary.text = earned + ' / ' + this.starCount;
      placeInline([this.stars[0], this.starSummary], center, starsY, 4, .5);
    }

    // Figma: the next star's reward (a gem, or a box at event stations) in a pill at the meter's end; the earned star at the top.
    const crate = giftIcon === 'box-small-mini';
    const done = !nextLevel;
    const alias = done ? 'star-orange' : crate ? giftIcon : 'gem';
    kit.setIcon(this.reward, alias, done ? 14 : crate ? 18 : 16);
    this.reward.tint = done ? 0xffffff : itemTintOnPanel(alias);

    const filled = done ? trackRoom : Math.max(0, Math.min(1, progress)) * trackRoom;
    this.fill.clear();
    if (filled > 0) {
      const span = Math.max(trackHeight, filled);
      this.fill.roundRect(inlineX(width, rowX, span), 0, span, trackHeight, trackHeight / 2).fill(fillColor);
    }

    this.pills[0].text.text = value;
    this.pills[1].text.text = String(walkers);
    this.pills[2].text.text = outingDuration(seconds);
    this.placeStats();

    this.setPrice(cost, ready, !level);

    const fare = t(value === '1' ? '{value} ring per walker' : '{value} rings per walker', { value });
    const group = plural('{count} walker', '{count} walkers', walkers);
    const flow = t('{fare}, {group} every {time}', { fare, group, time: this.pills[2].text.text });
    let summary = level ? t('Level {level} of {cap}, {earned} of {stars} stars. {flow}.', { level, cap: this.cap, earned, stars: this.starCount, flow })
      : t('Locked. Once open: {flow}.', { flow });
    if (level && nextLevel) {
      const message = crate ? 'The star at level {level} awards a box.' : giftIcon === 'ring'
        ? 'The star at level {level} raises its rings per walker.' : 'The star at level {level} raises its walkers per outing.';
      summary += ' ' + t(message, { level: nextLevel });
    }
    this.popout.panel.accessibleHint = summary;
  }

  /**
   * Figma: fare, walkers and time in three flat cream pills across the well, the first and last at its edges.
   * A pill grows for a long value; when they no longer fit, all three values shrink alike.
   */
  private placeStats() {
    const { pills } = this;
    const frame = 6 + pillIcon + 4 + 9;
    for (const pill of pills) pill.text.scale.set(1);
    let widths = pills.map(pill => Math.max(pill.least, frame + pill.text.width));
    if (widths.reduce((sum, w) => sum + w, 2 * pillGap) > rowRoom) {
      const texts = pills.reduce((sum, pill) => sum + pill.text.width, 0);
      const shrink = Math.max(.4, (rowRoom - 3 * frame - 2 * pillGap) / Math.max(1, texts));
      for (const pill of pills) pill.text.scale.set(shrink);
      widths = pills.map(pill => frame + pill.text.width);
      const spare = rowRoom - widths.reduce((sum, w) => sum + w, 2 * pillGap);
      if (spare > 0) widths = widths.map(w => w + spare / 3);
    }
    const starts = [rowX, 0, rowX + rowRoom - widths[2]];
    starts[1] = Math.max(starts[0] + widths[0] + pillGap, Math.min(starts[2] - pillGap - widths[1], center - widths[1] / 2));
    pills.forEach((pill, k) => {
      pill.back.clear();
      drawFlatChip(pill.back, inlineX(width, starts[k], widths[k]), 0, widths[k], pillHeight);
      const iconAt = starts[k] + 6 + pillIcon / 2;
      pill.icon.x = inlineX(width, iconAt);
      pill.text.x = inlineX(width, (iconAt + pillIcon / 2 + starts[k] + widths[k] - 2) / 2);
    });
  }
}

export class StationUpgradeCard {
  private readonly face: StationCardFace;
  constructor(kit: HudKit, popout: DockPopout, markers: GameMarkerManager, private readonly run: LevelRun,
    private readonly index: number, color: number, buy: CardPurchase) {
    const { def } = run;
    this.face = new StationCardFace(kit, popout, markers, {
      marker: stationMarker(index), key: 'station-buy', title: stationName(def, index), cap: def.maxStationLevel,
      starCount: def.starLevels.length, color, icon: stationIcon(def, index), buy,
    });
  }

  refresh(ready: boolean) {
    const { run, index } = this;
    const level = run.stationLevels[index];
    const next = run.nextStar(index);
    const gift = next && run.outingCountAt(index, next.level) !== run.outingCountAt(index, next.level - 1) ? 'people' : 'ring';
    const offer = run.stationQuoteAt(index, level || 1);
    this.face.refresh({
      level, earned: run.starsEarned(index), progress: starProgress(run, index), nextLevel: next?.level, giftIcon: gift,
      fare: fareText(run, offer.ringsPerWalker), walkers: offer.walkers, seconds: offer.seconds, cost: run.stationCost(index), ready,
    });
  }
}
