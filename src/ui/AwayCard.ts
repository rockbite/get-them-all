import { inlineX, rightToLeft } from '../localization/direction';
import { localeRevision, plural, t } from '../localization';
import { Container, Graphics, type Sprite } from 'pixi.js';
import type { GameLabel } from './GameLabel';
import type { RewardedAds } from '../app/RewardedAds';
import { amount } from '#rules/UpgradeCatalog';
import { BigNumber } from '../game-data/BigNumber';
import { formatAwayRings, formatRings } from '../game-data/formatAmount';
import type { TicketPackStore } from '../platform/billing/TicketPackStore';
import { drawTicketAddition, InlineTicketCheckout } from './TicketAddition';
import { rewardAction } from './RewardAction';
import { EarningsCounter } from './EarningsCounter';
import { HudDialog } from './HudDialog';
import { HudKit, dialogTitleY, ink, itemTintOnPanel, placeInline } from './HudKit';
import {
  buttonHeight, buttonWidth, buttonX, cardWidth, centreX, closeX, detailHeight, detailWell, detailWidth, detailY, sparkle,
} from './boxes/OfferDetail';
import { drawWash, mixColor } from './boxes/ShopTile';

export interface AwayCardReport {
  id: string;
  seconds: number;
  rings: BigNumber;
  offline?: boolean;
  capSeconds?: number;
  bonusClaimed?: boolean;
  cash?: BigNumber;
  people?: number;
  bought?: number;
  waiting?: number;
}

export interface AwayCardSource {
  multiplier: number;
  placement: 'away-earnings' | 'event-away-earnings';
  ads(): RewardedAds | undefined;
  ticketStore?: TicketPackStore;
  report(): AwayCardReport | undefined;
  shown?(report: AwayCardReport): void;
  reward(ads: RewardedAds, report: AwayCardReport): ReturnType<RewardedAds['show']>;
  collect(report: AwayCardReport, result?: 'rewarded' | 'granted'): void;
  closed?(): void;
}

function duration(seconds: number, exact = false) {
  const minutes = Math.floor((seconds + 1e-8) / 60);
  const remainder = exact ? Math.floor(seconds + 1e-8) % 60 : 0;
  if (minutes < 60) return remainder ? t('{minutes}m {seconds}s', { minutes, seconds: remainder }) : t('{minutes} min', { minutes });
  const hours = Math.floor(minutes / 60);
  if (remainder) return t('{hours}h {minutes}m {seconds}s', { hours, minutes: minutes % 60, seconds: remainder });
  return minutes % 60 ? t('{hours}h {minutes}m', { hours, minutes: minutes % 60 }) : t('{hours}h', { hours });
}

// Figma's hero surface: cream under a #76C2F2 wash at 72% that fades to 21% of that by the bottom edge.
const heroWidth = 306, heroHeight = 100, heroRadius = 10, heroBlue = 0x76c2f2, heroCream = 0xfdf3e8;
const heroTop = mixColor(heroCream, heroBlue, .72), heroBottom = mixColor(heroCream, heroBlue, .72 * (1 - .794));

/**
 * The hero card at its top-left (x, y): the panel art's soft shadow, then the gradient, which sits two units low inside
 * the card's outline so Figma's white inner highlight shows along the top edge.
 */
function rewardHero(kit: HudKit, parent: Container, x: number, y: number) {
  kit.panel(parent, 'panel', x - 5, y - 5, heroWidth + 10, heroHeight + 10);
  const hero = parent.addChild(new Container());
  hero.position.set(x, y);
  hero.addChild(new Graphics()).roundRect(0, 0, heroWidth, heroHeight, heroRadius).fill(0xffffff);
  const wash = hero.addChild(drawWash(new Graphics(), 0, 2, heroWidth, heroHeight, heroRadius, heroTop, heroBottom));
  // Figma blurs the highlight by one unit, so it fades into the gradient over the next unit.
  wash.addChild(new Graphics()).rect(0, 2, heroWidth, 1).fill({ color: 0xffffff, alpha: .35 });
  wash.mask = hero.addChild(new Graphics()).roundRect(0, 0, heroWidth, heroHeight, heroRadius).fill(0xffffff);
}

export class AwayCard {
  private readonly dialog: HudDialog;
  get root() { return this.dialog.root; }
  private get input() { return this.dialog.input; }
  private counter!: EarningsCounter;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly tickets?: InlineTicketCheckout;
  private ticketRevision = -1;
  private rewardMode = rewardAction();
  private age = 0;
  private language = -1;
  private report?: AwayCardReport;
  private ready = false;
  private pending = false;
  private retry = false;
  private disposed = false;
  private height = 0;
  private top = 0;
  private bottom = 0;

  constructor(private readonly kit: HudKit, private readonly source: AwayCardSource,
    private readonly flyRings: (source: Container, amount: BigNumber) => void) {
    this.dialog = new HudDialog(kit, t('While you were away'), .48, () => {
      if (this.report && !this.pending && !this.tickets?.busy) this.finish(this.report);
    }, source.closed);
    if (source.ticketStore) this.tickets = new InlineTicketCheckout(source.ticketStore, kit, this.root, () => source.ads()?.ticketBalance);
  }

  update(dt: number, height: number, top: number, bottom: number) {
    this.tickets?.update(dt, top);
    this.dialog.update(dt);
    if (this.dialog.closing || this.pending) return;
    const report = this.source.report();
    if (!report) {
      if (this.report) {
        this.tickets?.close();
        this.dialog.close();
        this.report = undefined;
      }
      return;
    }
    const ads = this.source.ads();
    const canBoost = !report.bonusClaimed && report.rings.compareToNumber(0) > 0;
    const ready = canBoost && !!ads?.isReady(this.source.placement);
    const fresh = report !== this.report;
    if (fresh) {
      if (canBoost) this.tickets?.open();
      this.report = report;
      this.age = 0;
      this.retry = false;
    }
    const mode = rewardAction(ads);
    if (fresh || this.language !== localeRevision() || mode !== this.rewardMode || this.ticketRevision !== (this.tickets?.revision ?? -1) || ready !== this.ready || height !== this.height || top !== this.top || bottom !== this.bottom) {
      this.rewardMode = mode;
      this.ticketRevision = this.tickets?.revision ?? -1;
      this.ready = ready;
      this.height = height; this.top = top; this.bottom = bottom;
      this.layout(report);
      if (fresh) {
        this.dialog.open();
        this.source.shown?.(report);
      }
    }
    this.age += dt;
    this.counter.update(this.reducedMotion.matches ? Infinity : this.age);
  }

  /**
   * Figma "Offline earnings · Combined rewards" (1177:109015): the rings and manager cash side by side on a blue hero
   * card, the waiting walkers under the rings, then the time line and its track, all in a tan well; below it the
   * yellow ad claim button. Figma's dialog x 175 is the face's 0.
   */
  private layout(report: AwayCardReport) {
    this.dialog.face.removeChildren().forEach(child => child.destroy({ children: true }));
    const { kit } = this;
    const face = this.dialog.face.addChild(new Container());
    const w = detailWidth;
    face.x = centreX;
    const left = -centreX, at = (figmaX: number) => figmaX - 175;
    const showAd = !report.bonusClaimed && report.rings.compareToNumber(0) > 0 && (!!this.tickets || this.ready || this.pending || this.retry);
    const people = report.people ?? 0;
    const cash = report.cash;
    const showCash = !!cash && cash.compareToNumber(0) > 0;
    const waiting = report.waiting ?? 0;
    const notes: string[] = [];
    if (waiting) notes.push(plural('{amount} waiting walker at half value', '{amount} waiting walkers at half value', waiting, { amount: amount(waiting) }));
    if (report.bought) notes.push(t('Upgrades bought: {amount}', { amount: amount(report.bought) }));
    const wellBottom = report.capSeconds ? 216 : 204;
    const footerY = detailY(wellBottom + 12);
    // The panel runs to Figma's 296-unit bottom plus the art's five-unit shadow margin.
    const h = showAd ? footerY + buttonHeight + 16 + 5 : detailHeight(wellBottom + 16);

    this.language = localeRevision();
    this.root.label = t('While you were away');
    kit.dialogPanel(face, left, w, h, t((report.offline || report.capSeconds) ? 'Offline earnings' : 'Station earnings'));
    detailWell(kit, face, 56, wellBottom - 56).x -= centreX;
    rewardHero(kit, face, at(22), detailY(68));
    sparkle(kit, face, at(301), detailY(82), 12);

    // Rings, then cash, centred together on the card: Figma's 42-unit icon frames, each art 32 across, beside 30-unit
    // black amounts.
    const rewardY = detailY(109);
    this.counter = new EarningsCounter(face, kit, formatAwayRings(report.rings), rewardY,
      !report.offline && !report.capSeconds && !this.reducedMotion.matches, { icon: 32, pad: 5, size: 30, weight: 'black', gap: 0 });
    this.counter.update(this.age);
    const rings = this.counter.row;
    let cashRow: Container | undefined, cashWidth = 0;
    if (showCash) {
      cashRow = face.addChild(new Container());
      kit.icon(cashRow, 'cash', 21, 0, 32, 0xffffff);
      const value = kit.label(cashRow, '+' + formatRings(cash), 42, 0, 30, ink, 'black');
      cashWidth = value.x + value.width;
      cashRow.y = rewardY;
    }
    const gap = cashRow ? 28 : 0, total = this.counter.width + gap + cashWidth;
    const ringStart = rightToLeft() ? total / 2 - this.counter.width : -total / 2;
    rings.x = ringStart;
    if (cashRow) cashRow.x = rightToLeft() ? -total / 2 : -total / 2 + this.counter.width + gap;
    // Each scales down together only if a very long amount would leave the card.
    const room = cardWidth - 24;
    if (total > room) {
      const scale = room / total;
      for (const row of [rings, cashRow]) if (row) { row.scale.set(scale); row.x *= scale; }
    }
    if (notes.length) {
      const note = kit.label(face, '', (ringStart + this.counter.width / 2) * rings.scale.x, detailY(130), 10, ink, true, .5);
      note.anchor.y = 0;
      note.alpha = .68;
      note.style.align = 'center';
      note.style.lineHeight = 11.5;
      note.style.wordWrap = true;
      note.style.wordWrapWidth = 92;
      note.text = notes.join('\n');
      const below = cardWidth / 2 - Math.abs(note.x) - 4;
      if (note.width > below * 2) note.scale.set(below * 2 / note.width);
      if (note.height * note.scale.y > 34) note.scale.set(Math.min(note.scale.x, 34 / note.height));
    }

    // Figma "Time earned": a 14-unit clock beside 13-unit bold text, centred under the card.
    const time = report.capSeconds
      ? t('{earned} earned / {cap} max', { earned: duration(Math.min(report.seconds, report.capSeconds), true), cap: duration(report.capSeconds, true) })
      : t(report.offline ? '{time} away' : '{time} idle', { time: duration(report.seconds) });
    const line: (GameLabel | Sprite)[] = [kit.icon(face, 'clock', 0, 0, 14, ink), kit.label(face, time, 0, 0, 13, ink, true)];
    if (people > 0) line.push(kit.icon(face, 'people', 0, 0, 14, itemTintOnPanel('people')),
      kit.label(face, plural('{amount} visitor admitted', '{amount} visitors admitted', people, { amount: amount(people) }), 0, 0, 13, ink, true));
    const lineWidth = line.reduce((sum, item) => sum + item.width, 0) + line.length - 1 + (people > 0 ? 11 : 0);
    if (lineWidth > cardWidth) for (const item of line) item.scale.set(item.scale.x * cardWidth / lineWidth, item.scale.y * cardWidth / lineWidth);
    placeInline(line, 0, detailY(185), 1, .5);
    if (people > 0) {
      const shift = 6;
      line.slice(0, 2).forEach(item => { item.x -= shift; });
      line.slice(2).forEach(item => { item.x += shift; });
    }
    if (report.capSeconds) {
      const width = 240, y = detailY(194), x = at(55);
      face.addChild(new Graphics()).roundRect(x, y, width, 10, 5).fill({ color: 0x0e0911, alpha: .22 })
        .roundRect(x, y, Math.max(10, width * Math.min(1, report.seconds / report.capSeconds)), 10, 5).fill(0xfe790d);
    }

    this.input.begin();
    this.dialog.closeButton(inlineX(w, closeX), dialogTitleY, t('Close and collect {amount} rings', { amount: formatAwayRings(report.rings) }),
      () => { if (!this.pending && !this.tickets?.busy) this.finish(report); }, this.pending || !!this.tickets?.busy);
    if (showAd) {
      const disabled = this.pending || !!this.tickets?.busy || !this.ready;
      const { face: button, color, press } = kit.dialogButton(face, 'video',
        buttonX - centreX, footerY, buttonWidth, buttonHeight, disabled);
      const ticket = this.rewardMode.icon === 'ad-ticket';
      const action = t(ticket ? 'Use 1 ticket' : this.retry ? 'Retry ad' : 'Watch ad');
      const description = this.pending ? t(ticket ? 'Using 1 ticket...' : 'Playing ad...') : !this.ready ? t('Unavailable')
        : t('{action} · ×{multiplier}', { action, multiplier: this.source.multiplier });
      // Only the rings are multiplied; the cash is the same either way.
      const icon = kit.icon(button, this.rewardMode.icon, 0, 0, 24, 0xffffff);
      if (disabled && !ticket) icon.tint = color;
      const label = kit.label(button, t('Claim rings ×{multiplier}', { multiplier: this.source.multiplier }), 0, 0, 18, color, 'black');
      const labelRoom = buttonWidth - 24 - 6 - 32;
      if (label.width > labelRoom) label.scale.set(labelRoom / label.width);
      placeInline([icon, label], 0, footerY + buttonHeight / 2 - 2, 6, .5);
      this.input.set('away-ad', { x: buttonX, y: footerY, width: buttonWidth, height: buttonHeight }, {
        label: description, disabled, press, activate: () => void this.watch(report),
      });
    }
    const fullHeight = showAd && this.tickets
      // Figma's ad tickets strip is 330 wide, inset 10 from the dialog, its body 24 below the dialog; the ticket art
      // fills about 48 units of its 64-unit frame.
      ? drawTicketAddition(kit, face, this.input, this.tickets, left + 10, h + 6, w - 20, this.pending,
        { inputX: 10, artSize: 48 }) : h;
    this.dialog.layout(w, fullHeight, this.height, this.top, this.bottom);
    this.input.end();
  }

  private finish(report: AwayCardReport, result?: 'rewarded' | 'granted') {
    const current = this.source.report();
    if (current !== report && !(result === 'granted' && !current)) return;
    this.source.collect(report, result);
    const total = BigNumber.pool(report.rings);
    if (result) total.mul(this.source.multiplier);
    this.flyRings(this.counter.ring, total);
    total.free();
  }

  private async watch(report: AwayCardReport) {
    const ads = this.source.ads();
    if (this.pending || this.tickets?.busy || this.source.report() !== report || !ads?.isReady(this.source.placement)) return;
    this.pending = true;
    this.layout(report);
    try {
      const result = await this.source.reward(ads, report);
      if (this.disposed) return;
      if (result === 'rewarded' || result === 'granted') this.finish(report, result);
      else this.retry = true;
    } catch {
      this.retry = true;
    } finally {
      this.pending = false;
      if (!this.disposed && this.source.report() === report) this.layout(report);
    }
  }

  destroy() {
    this.disposed = true;
    this.tickets?.close();
    this.dialog.destroy();
  }
}
