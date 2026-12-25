import { drawManagerInfo } from '../managers/ManagerRarity';
import { Container } from 'pixi.js';
import type { CurrencyCollectorLevel, CurrencyCollectorState } from '../../../vendor/lte-runner/src/runtime/CurrencyCollectorRuntime';
import { BigNumber } from '../../game-data/BigNumber';
import { formatPrice, formatRings } from '../../game-data/formatAmount';
import { t } from '../../localization';
import { inlineX, rightToLeft } from '../../localization/direction';
import type { EventManagerView } from '../../lte/economy/EventReadModel';
import { formatEventTime } from '../../lte/formatEventTime';
import { HudInput } from '../HudInput';
import { HudKit, ink, muted, placeInline } from '../HudKit';
import { outingDuration } from '../StationUpgradeCard';
import { managerNext, managerLevel, managerPanel, managerPortraitPlate, managerPurchase, managerStat, managerWell } from '../managers/ManagerDialogArt';
import { portrait, type PlayArt } from './EventPlayArt';

/** The shared detail and on-field callout for every event collector manager. */
export const collectorDetailWidth = 330;

const amount = (value: string) => formatRings(new BigNumber(value));
const leading = () => rightToLeft() ? 1 : 0;
const inline = (x: number) => inlineX(collectorDetailWidth, x);

function elapsedProduction(state: CurrencyCollectorState) {
  return 1 - state.remainingSeconds / state.intervalSeconds;
}

/** The upgrade section appears below a level that has a next level and a card and blue cash cost. */
function hasUpgrade(manager: EventManagerView, next?: CurrencyCollectorLevel) {
  return !!next && manager.cardsRequired !== undefined && !!manager.blueCashRequired;
}

export function collectorDetailHeight(manager: EventManagerView, next: CurrencyCollectorLevel | undefined, claimable: boolean) {
  if (!next) return claimable ? 352 : 384;
  if (!hasUpgrade(manager, next)) return claimable ? 370 : 402;
  return claimable ? 460 : 492;
}

interface Detail {
  title: string;
  artId: string;
  manager: EventManagerView;
  payout: CurrencyCollectorState;
  next?: CurrencyCollectorLevel;
  maximum: CurrencyCollectorLevel;
  cash: BigNumber;
  claim(): void;
  upgrade(): void;
}

/** Returns the timer update and the sheet's height, which grows when stat copy wraps past its base rows. */
export function drawCollectorDetail(art: PlayArt, { title, artId, manager, payout, next, maximum, cash, claim, upgrade }: Detail) {
  const { kit, face, input } = art;
  const base = collectorDetailHeight(manager, next, payout.claimable);
  const anchor = leading();
  const text = (value: string, x: number, y: number, size: number, room: number, tint = ink, align = anchor) => {
    const label = kit.label(face, value, inline(x), y, size, tint, true, align);
    label.scale.set(Math.min(1, room / Math.max(1, label.width)));
    return label;
  };

  const panel = managerPanel(kit, face, base, title);
  const center = managerPortraitPlate(face, manager.rarity);
  portrait(face, artId, center + (anchor ? -1 : 1), 107, 68);
  text(t('Collector'), 110, 67.5, 15, 192);
  drawManagerInfo(kit, face, manager.rarity, {
    locked: !manager.owned, eventOnly: true, description: t('Collects blue cash for you over time.'),
  });

  const levelWell = managerWell(kit, face, 170.5, next ? 86 : 68);
  managerLevel(kit, face, 180, t('Level {level}', { level: manager.level }),
    next ? t('Level {level}', { level: next.level }) : t('Max level'), next ? managerNext : ink);
  // Some events increase the amount and shorten the cycle on the same upgrade.
  const interval = outingDuration(payout.intervalSeconds);
  const nextInterval = next && outingDuration(next.intervalSeconds);
  const intervalChanges = !!nextInterval && nextInterval !== interval;
  const rateGrowth = managerStat(kit, face, 211, 'cash-blue', intervalChanges ? t('Blue cash') : t('Blue cash every {time}', { time: interval }),
    amount(payout.amount) + (intervalChanges ? ' / ' + interval : ''),
    next && (amount(next.amount) + (intervalChanges ? ' / ' + nextInterval : '')), undefined, true);
  if (next) {
    const cap = kit.label(face, t('Max level {level}', { level: maximum.level }), 0, 0, 12, ink, true);
    const icon = kit.icon(face, 'cash-blue', 0, 0, 14, 0xffffff);
    const rate = kit.label(face, amount(maximum.amount) + ' / ' + outingDuration(maximum.intervalSeconds), 0, 0, 12, ink, true);
    placeInline([cap, icon, rate], 165, 245 + rateGrowth, 4, .5);
  }
  levelWell.resize((next ? 86 : 68) + rateGrowth);

  const payoutY = (next ? 268 : 250) + rateGrowth;
  const payoutWell = managerWell(kit, face, payoutY, payout.claimable ? 84 : 116);
  let payoutGrowth = 0;
  text(payout.claimable ? t('Payout ready') : t('Production in progress'), 14, payoutY + 12.5, 15, 292);
  let update: ((state: CurrencyCollectorState) => void) | undefined;
  if (payout.claimable) {
    const payoutAmount = amount(payout.amount);
    const y = payoutY + 29;
    const button = kit.finishButton(face, '', 41, y, 246, 42, 18, 0, 'green');
    const collect = kit.label(button.face, t('Collect'), 0, 0, 18, ink, true);
    const cashIcon = kit.icon(button.face, 'cash-blue', 0, 0, 28, 0xffffff);
    const value = kit.label(button.face, payoutAmount, 0, 0, 18, ink, true);
    placeInline([collect, cashIcon, value], 165, y + 20, 3, .5);
    input.set('collect-manager-cash', { x: 41, y, width: 246, height: 42 }, {
      label: t('Collect {amount} blue cash', { amount: payoutAmount }), press: button.press, activate: claim,
    });
  } else {
    const y = payoutY + 47.5;
    payoutGrowth = managerStat(kit, face, y, 'cash-blue', t('{amount} blue cash', { amount: amount(payout.amount) }), '',
      undefined, undefined, false, 115);
    payoutWell.resize(116 + payoutGrowth);
    const timer = text('', 302, y + payoutGrowth / 2, 15, 115, muted, 1 - anchor);
    const fill = kit.progressMeter(face, 41, payoutY + 87 + payoutGrowth, 248, 9, 0xd9c9b9, 0x52a1e5);
    let lastSecond = -1;
    update = state => {
      const seconds = Math.ceil(state.remainingSeconds);
      if (seconds !== lastSecond) {
        lastSecond = seconds;
        timer.text = t('{time} left', { time: formatEventTime(seconds) });
        timer.scale.set(Math.min(1, 115 / Math.max(1, timer.getLocalBounds().width)));
      }
      fill(elapsedProduction(state));
    };
    update(payout);
  }

  if (hasUpgrade(manager, next) && manager.cardsRequired !== undefined && manager.blueCashRequired) {
    const top = (payout.claimable ? 363 : 395) + rateGrowth + payoutGrowth;
    const label = t('Upgrade to level {level}', { level: manager.level + 1 });
    const cards = t('{cards} / {required} cards', { cards: manager.cards, required: manager.cardsRequired });
    const available = formatRings(cash), required = formatPrice(manager.blueCashRequired);
    const cashLabel = t('{amount} / {required} blue cash', { amount: available, required });
    const button = managerPurchase(kit, face, top, label, [
      { icon: 'manager-cards', value: manager.cards + ' / ' + manager.cardsRequired, short: manager.cards < manager.cardsRequired },
      { icon: 'cash-blue', value: available + ' / ' + required, short: cash.compareTo(manager.blueCashRequired) < 0 },
    ]);
    input.set('upgrade', button.bounds, { label: [label, cards, cashLabel].join('. '), press: button.press, activate: upgrade });
  }
  const height = base + rateGrowth + payoutGrowth;
  panel.resize(height);
  return { update, height };
}

// The Figma callout's pointer sits 22 units right of the bubble's centre, with its tip on the bubble's baseline.
const designPointerX = 22;
const pointerTipY = -6;
const calloutWidth = 104;
const calloutReach = calloutWidth / 2 + designPointerX;

export class CollectorPopout {
  readonly root = new Container({ label: 'Collector production', visible: false });
  private readonly input = new HudInput(this.root);
  private readonly generating = this.root.addChildAt(new Container(), 0);
  private readonly ready = this.root.addChildAt(new Container(), 1);
  private readonly callout;
  private readonly readyTail;
  private readonly fill;
  private readonly timer;
  private readonly generatingAmount;
  private readonly readyIcon;
  private readonly readyAmount;
  private readonly button;
  private locale = -1;
  private lastAmount = '';
  private lastSecond = -1;
  private claimable = false;

  constructor(kit: HudKit, private readonly claim: () => void) {
    // These Figma exports are at 1× while the HUD atlas uses 2× sprites.
    // Bubble and pointer are one sprite (104 × 56, pointer 22 units right of centre) so no texture edge
    // crosses the silhouette and the drop shadow follows the combined outline.
    this.callout = kit.icon(this.generating, 'transit-chief-generating-callout', 0, -28, calloutWidth, 0xffffff);
    kit.icon(this.generating, 'cash-blue', -33, -43, 21, 0xffffff);
    this.generatingAmount = kit.label(this.generating, '', -21.5, -39, 14, ink, true);
    this.timer = kit.label(this.generating, '', 41, -39, 12, muted, false, 1);
    this.fill = kit.progressMeter(this.generating, -40, -29, 80, 10, 0xc4bbb3, 0x52a1e5);
    this.button = kit.finishButton(this.ready, '', -47, -57, 94, 44, 18, -8.5);
    this.readyTail = kit.icon(this.button.face, 'transit-chief-ready-tail', designPointerX, -9, 26, 0xffffff);
    // Figma's 23-unit icon frame holds a 19-unit glyph; the atlas sprite is cropped, so draw the glyph size.
    this.readyIcon = kit.icon(this.button.face, 'cash-blue', 0, 0, 19, 0xffffff);
    this.readyAmount = kit.label(this.button.face, '', 0, 0, 16, ink, true);
  }

  update(payout: CurrencyCollectorState, headX: number, headY: number, locale: number, gateX: number) {
    this.root.visible = true;
    // Prefer the side away from the door. At the screen edge, keep the longer side of the bubble in view.
    const extendRight = headX < calloutReach || (headX > gateX && headX + calloutReach <= 390);
    const pointerX = extendRight ? -designPointerX : designPointerX;
    this.callout.scale.x = extendRight ? -this.callout.scale.y : this.callout.scale.y;
    this.readyTail.x = pointerX;
    this.root.position.set(headX - pointerX, headY - pointerTipY);
    this.generating.visible = !payout.claimable;
    this.ready.visible = payout.claimable;
    const seconds = Math.ceil(payout.remainingSeconds);
    if (this.lastSecond !== seconds || this.locale !== locale) {
      this.lastSecond = seconds;
      this.timer.text = formatEventTime(seconds);
    }
    if (this.lastAmount !== payout.amount || this.claimable !== payout.claimable || this.locale !== locale) {
      this.claimable = payout.claimable;
      this.lastAmount = payout.amount;
      this.locale = locale;
      const formatted = amount(payout.amount);
      this.generatingAmount.text = this.readyAmount.text = formatted;
      // Figma: glyph and amount 2 apart, centred 31 below the plate's top; the icon frame's padding shifts the pair 1 right.
      placeInline([this.readyIcon, this.readyAmount], 1, -26, 2, .5);
      this.button.setTitle(t('Collect'));
      this.input.begin();
      if (payout.claimable) this.input.set('collect-manager-cash', { x: -47, y: -57, width: 94, height: 44 }, {
        label: t('Collect {amount} blue cash', { amount: formatted }), press: this.button.press, activate: this.claim,
      });
      this.input.end();
    }
    if (!payout.claimable) this.fill(elapsedProduction(payout));
  }

  destroy() {
    this.input.destroy();
    this.root.destroy({ children: true });
  }
}
