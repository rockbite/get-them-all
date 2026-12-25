import { Container, Graphics } from 'pixi.js';
import type { RewardedAds } from '../../app/RewardedAds';
import type { CampaignSupplyRun } from '../../game/offers/CampaignSupplyRun';
import { supplyRvOffer } from '../../game/offers/CampaignRvOffers';
import { stepReward, type SupplyNotice, type SupplyReward, type SupplyState, type SupplyStep, type SupplyTarget } from '../../game/offers/SupplyRunData';
import { formatRings } from '../../game-data/formatAmount';
import { BigNumber } from '../../game-data/BigNumber';
import { t, localeRevision, type Message } from '../../localization';
import { formatEventTime } from '../../lte/formatEventTime';
import { uniqueId } from '../../platform/UniqueId';
import type { SupplyRunStore } from '../../platform/billing/SupplyRunStore';
import type { BoxRevealHud } from '../boxes/BoxRevealHud';
import { SupplyRunFlyouts, type SupplyRunTargets } from './SupplyRunFlyouts';
import { SupplyRunPath, type SupplyCard } from './SupplyRunPath';
import { HudDialog } from '../HudDialog';
import { HudInput } from '../HudInput';
import { HudModal } from '../HudModal';
import { HudKit, ink, muted, placeInline } from '../HudKit';
import { closeX, detailWidth, detailY, wellWidth, wellX } from '../boxes/OfferDetail';
import { HudTile, tileSize } from '../hud/HudTile';
import { mixColor } from '../boxes/ShopTile';

const width = detailWidth;
/** Figma 782:90956: the dusk well starts 56 down the dialog, with the countdown pill 8 inside its top. */
const wellTop = detailY(56), timerTop = wellTop + 8, timerWidth = 120, timerHeight = 22;
const gridTop = wellTop;

/** Figma's dusk sky, from deep blue through violet and rose to warm peach. */
const dusk = [[0, 0x2a417c], [.3, 0x8b68b1], [.6, 0xd58a86], [.84, 0xefae8c], [1, 0xf7c899]] as const;
function duskAt(amount: number) {
  let index = 1;
  while (index < dusk.length - 1 && amount > dusk[index][0]) index++;
  const [from, a] = dusk[index - 1], [to, b] = dusk[index];
  return mixColor(a, b, (amount - from) / (to - from));
}

/**
 * Figma's "Inset": the dusk gradient drawn in rows, with its 12-unit corners, a soft drop shadow and the lavender
 * inner highlight along the top.
 */
function drawDuskWell(well: Graphics, x: number, y: number, w: number, h: number) {
  const radius = 12, step = 1;
  well.roundRect(x, y + 2, w, h, radius).fill({ color: 0x000000, alpha: .14 });
  for (let at = 0; at < h; at += step) {
    const edge = Math.min(at + step / 2, h - at - step / 2), dip = edge < radius ? radius - Math.sqrt(radius * radius - (radius - edge) ** 2) : 0;
    // The inner shadow falls two units down, so the highlight shows along the top edge only.
    const sky = duskAt((at + step / 2) / h);
    well.rect(x + dip, y + at, w - 2 * dip, Math.min(step, h - at)).fill(at < 3 ? mixColor(sky, 0x838be9, .7 - at * .2) : sky);
  }
}

function supplyBoxIcon(kit: HudKit, parent: Container, x: number, y: number, size: number) {
  const icon = parent.addChild(new Container({ label: 'Supply box' }));
  icon.position.set(x, y);
  icon.scale.set(size / 44);
  kit.icon(icon, 'box-small', 0, 2, 44, 0xffffff);
  const contents = icon.addChild(new Container());
  kit.icon(contents, 'cash-medium', 4, -6, 17, 0xffffff);
  kit.icon(contents, 'gem', -5, -5, 17, 0xffffff);
  // Follow the two sloping front edges of the open box in its 44-unit frame.
  contents.mask = icon.addChild(new Graphics()
    .poly([-16.7, -22, 15.2, -22, 15.2, -8.6, 6.4, -2.8, -16.7, -5.2]).fill(0xffffff));
  return icon;
}

function rewardArt(reward: SupplyReward): Pick<SupplyCard, 'tone' | 'icon' | 'label'> {
  if (reward.kind === 'box') return { tone: 'box', icon: 'box-' + reward.size, label: t(reward.size === 'big' ? 'Big box' : 'Small box') };
  const amount = formatRings(new BigNumber(reward.amount));
  if (reward.kind === 'cash') return { tone: 'cash', icon: 'cash', label: t('{amount} cash', { amount }) };
  return { tone: 'gems', icon: 'gem', label: t('{amount} gems', { amount }) };
}

export class SupplyRunHud {
  readonly root = new Container({ eventMode: 'passive' });
  readonly entry = new Container({ label: 'Supply Run entry' });
  private readonly tile: HudTile;
  private readonly input = new HudInput(this.entry);
  private clockText = '';
  private panelHeight = 456;
  private readonly dialog: HudDialog;
  private setHeaderTime?: (value: string) => void;
  private path?: SupplyRunPath;
  private readonly cardInput: HudInput;
  private gridHeight = 0;
  private gridScale = 0;
  private state?: SupplyState;
  private language = -1;
  private priceRevision = -1;
  private second = -1;
  private ready = false;
  private busy = false;
  private dirty = true;
  private status?: Message;
  private readonly flights: SupplyRunFlyouts;
  private readonly entryIcon;
  private free?: boolean;
  private retryNoticeAt = 0;
  private revealedBox?: string;
  private openedRun?: number;
  private availableAdState?: SupplyState;

  constructor(private readonly kit: HudKit, private readonly offer: CampaignSupplyRun,
    private readonly store: SupplyRunStore, private readonly ads: () => RewardedAds | undefined,
    targets: SupplyRunTargets, private readonly boxes: Pick<BoxRevealHud, 'openContents' | 'active'>) {
    this.dialog = new HudDialog(kit, 'Special Delivery', .55, () => this.dialog.close());
    this.flights = new SupplyRunFlyouts(kit, targets);
    this.root.addChild(this.dialog.root, this.flights.root);
    this.cardInput = new HudInput(this.dialog.face);
    // HUD tile "Special Delivery": a plain tile with the full-tile box art, sparkles and the countdown. A free
    // step adds the FREE ribbon and the "!" alert.
    const tile = this.tile = new HudTile(kit, 'plain');
    this.entry.addChild(tile.root);
    tile.setSparkles(true);
    this.entryIcon = supplyBoxIcon(kit, tile.artLayer(), tileSize / 2, tileSize / 2, 40);
    tile.setStatus({ kind: 'timer', text: '' });
    this.entry.addChild(this.input.root);
    this.entry.visible = false;
    this.bindEntry();
  }
  get open() { return this.dialog.modal.open; }
  get bottom() { return this.entry.y + this.tile.height; }
  get tileHeight() { return this.tile.height; }

  private bindEntry() {
    this.input.begin();
    this.input.set('supply-run', { x: 0, y: 0, width: tileSize, height: this.tile.height }, {
      label: t('Special Delivery'), press: down => { this.tile.root.y = down ? 2 : 0; },
      activate: source => {
        if (this.open || !this.offer.opened()) return;
        this.state = undefined;
        this.gridHeight = SupplyRunPath.height(this.offer.state!.rules.steps.length - this.offer.state!.index);
        this.status = undefined;
        this.dirty = true;
        this.openedRun = this.offer.state!.start;
        this.dialog.open(source);
        this.observeAd('opened', this.offer.state!, this.offer.availableStep(Date.now()));
      },
    });
    this.input.end();
  }

  private observeAd(action: 'available' | 'opened', state: SupplyState, step?: SupplyStep) {
    const previous = this.availableAdState;
    const sameSlot = previous?.start === state.start && previous.index === state.index && previous.ads.length === state.ads.length;
    if (step?.claim !== 'ad' || (action === 'available' && sameSlot)) return;
    const provider = this.ads();
    if (!provider?.observe) return;
    const offer = supplyRvOffer({ start: state.start, step: step.id, watched: this.offer.watched(state) });
    if (!sameSlot) {
      provider.observe('available', offer);
      this.availableAdState = state;
    }
    if (action === 'opened') provider.observe('opened', offer);
  }

  private actionLabel(step: SupplyStep, watched: number) {
    if (step.claim === 'free') return t('Free');
    if (step.claim === 'iap') return this.store.price(step.sku) ?? t('Unavailable');
    return t('Watch {watched}/{required}', { watched, required: step.videos });
  }

  private async claim(step: SupplyStep, target: SupplyTarget) {
    if (this.busy || this.dialog.closing) return;
    this.busy = true;
    this.dirty = true;
    this.status = undefined;
    try {
      if (step.claim === 'free') this.offer.claimFree(target);
      else if (step.claim === 'iap') this.status = await this.store.buy(target, step.sku);
      else {
        const ads = this.ads();
        if (!ads?.isReady('sandwich-offer', true)) { this.status = 'Video unavailable'; return; }
        const result = await ads.show('sandwich-offer', target);
        if (result === 'rewarded') this.offer.watch(target, uniqueId());
        if (result === 'unavailable') this.status = 'Video unavailable. Try again shortly.';
      }
    } catch (error) {
      console.error('Supply Run claim failed', error);
      this.status = 'Could not save. Tap to retry.';
    } finally { this.busy = false; this.dirty = true; }
  }

  private label(parent: Container, text: string, x: number, y: number, size: number, max: number, color = ink, bold = true, anchor = 0) {
    const label = this.kit.label(parent, text, x, y, size, color, bold, anchor);
    label.scale.set(Math.min(1, max / Math.max(1, label.width)));
    return label;
  }
  private draw(s: SupplyState, step: SupplyStep, inputScale: number) {
    const { kit, dialog } = this, { face, input } = dialog;
    const offset = this.path && this.state?.start === s.start ? -this.path.scroll.content.y : 0;
    this.path = undefined;
    // Keep the retained button in this modal's keyboard scope while rebuilding its card.
    dialog.root.addChild(this.cardInput.root);
    for (const child of face.removeChildren()) child.destroy({ children: true });
    face.interactiveChildren = true;
    input.begin();
    this.cardInput.begin();
    const target = { start: s.start, step: step.id, watched: this.offer.watched(s) };
    const waiting = step.claim === 'iap' && this.offer.order(target)?.[1].waiting;
    const message = this.status ?? (waiting ? 'Waiting for purchase confirmation.' :
      step.claim === 'ad' && !this.ready ? 'Video unavailable' : undefined);
    const gridBottom = gridTop + this.gridHeight;
    this.panelHeight = gridBottom + 23 + (message ? 20 : 0);
    kit.dialogPanel(face, 0, width, this.panelHeight, t('Special Delivery'));
    dialog.closeButton(closeX, 32, t('Close'), () => dialog.close());
    drawDuskWell(face.addChild(new Graphics({ label: 'Supply Run well' })), wellX, wellTop, wellWidth, this.gridHeight);
    const tab = new Container({ label: 'Supply Run countdown' });
    tab.position.set((width - timerWidth) / 2, timerTop);
    tab.addChild(new Graphics({ label: 'Supply Run countdown pill' }))
      .roundRect(0, 0, timerWidth, timerHeight, timerHeight / 2).fill({ color: 0x1f1840, alpha: .6 });
    const clockIcon = kit.icon(tab, 'clock', 0, 0, 14, 0xffe27a);
    const countdown = kit.label(tab, '', 0, 0, 13, 0xffe27a, true);
    this.setHeaderTime = value => {
      countdown.text = value;
      countdown.scale.set(Math.min(1, (timerWidth - 20 - clockIcon.width - 4) / Math.max(1, countdown.getLocalBounds().width)));
      placeInline([clockIcon, countdown], timerWidth / 2, timerHeight / 2, 4, .5);
    };
    this.setHeaderTime(this.clockText);
    if (message) this.label(face, t(message), width / 2, gridBottom + 14, 13, width - 32, muted, false, .5);
    const disabled = this.busy || !!waiting || (step.claim === 'iap' && !this.store.price(step.sku)) ||
      (step.claim === 'ad' && !this.ready);
    const cards = s.rules.steps.slice(s.index).map((item, index): SupplyCard => ({
      id: item.id, claim: item.claim, ...rewardArt(stepReward(item)),
      action: this.actionLabel(item, index === 0 ? target.watched : 0),
    }));
    this.path = new SupplyRunPath(kit, cards, face, this.cardInput, disabled, () => void this.claim(step, target));
    this.path.scroll.root.x = wellX;
    // Figma's "Scroll fade": the cards melt into the well's peach floor when more steps wait below.
    if (SupplyRunPath.scrolls(cards.length)) {
      const fade = face.addChild(new Graphics({ label: 'Supply Run fade' }));
      for (let at = 0; at < 26; at++) {
        const edge = 25.5 - at, dip = edge < 12 ? 12 - Math.sqrt(144 - (12 - edge) ** 2) : 0;
        fade.rect(wellX + dip, gridBottom - 26 + at, wellWidth - 2 * dip, 1).fill({ color: 0xf7c899, alpha: (at + .5) / 26 });
      }
    }
    face.addChild(tab);
    this.layoutGrid(inputScale);
    this.path.scroll.scrollTo(offset);
    this.cardInput.end();
    input.end();
  }

  private layoutGrid(scale: number) {
    this.gridScale = scale;
    this.path?.scroll.layout(gridTop, this.gridHeight, scale);
  }

  private present(notice: SupplyNotice, s: SupplyState, now: number) {
    if (now < this.retryNoticeAt) return;
    if (notice.reward.kind === 'box' && this.revealedBox !== notice.id) {
      this.boxes.openContents(notice.reward.size, this.offer.boxPayout(notice), () => { this.revealedBox = notice.id; });
      return;
    }
    // Capture the claim icon before the new step replaces it. Recovered receipts can arrive on the HUD.
    const previous = this.state;
    const fromCard = this.open && this.openedRun === s.start && previous?.start === s.start &&
      previous.index + 1 === s.index && !previous.notices.length;
    const source = fromCard ? this.path?.rewardIcon : this.entry.visible ? this.entryIcon : undefined;
    try {
      this.offer.dismiss(notice.id);
    } catch (error) {
      this.retryNoticeAt = now + 1000;
      console.error('Could not save Supply Run presentation', error);
      return;
    }
    this.retryNoticeAt = 0;
    this.revealedBox = undefined;
    this.status = undefined;
    if (notice.reward.kind !== 'box') this.flights.play(notice.reward.kind, new BigNumber(notice.reward.amount), source);
  }

  update(dt: number, viewHeight: number, scale: number, top: number, bottom: number, enabled: boolean) {
    const now = Date.now();
    this.offer.refresh(now);
    let s = this.offer.state;
    const step = this.offer.availableStep(now);
    this.entry.visible = !!step;
    const free = step?.claim === 'free';
    if (free !== this.free || this.language !== localeRevision()) {
      this.free = free;
      this.tile.setRibbon(free ? 'free' : undefined, t('FREE'));
      this.tile.setCorner(free && 'action');
    }
    this.entry.interactiveChildren = enabled;
    if (!s) return;
    if (enabled && step && !document.hidden) this.offer.seen(now);
    if (this.language !== localeRevision()) { this.bindEntry(); this.dirty = true; }
    const second = Math.ceil((s.endsAt - now) / 1000);
    if (second !== this.second || this.language !== localeRevision()) {
      this.second = second;
      this.clockText = formatEventTime(second);
      this.tile.setStatus({ kind: 'timer', text: this.clockText });
      this.setHeaderTime?.(this.clockText);
    }
    this.language = localeRevision();
    const notice = s.notices[0];
    const canPresent = this.open ? HudModal.top === this.dialog.modal && !this.dialog.closing : enabled && !HudModal.active;
    if (!this.open && canPresent && !this.boxes.active && !document.hidden) this.observeAd('available', s, step);
    if (notice && canPresent && !this.boxes.active && !document.hidden) {
      this.present(notice, s, now);
      s = this.offer.state!;
    }
    this.flights.update(dt);
    if (!this.open || this.boxes.active) return;
    const advanced = this.openedRun === s.start && this.state?.start === s.start && this.state.index + 1 === s.index;
    if (advanced && !s.expired && now < s.endsAt && !this.dialog.closing && this.path && !this.path.advance(dt)) {
      this.dialog.layout(width, this.panelHeight, viewHeight, top, bottom);
      this.dialog.update(dt);
      return;
    }
    if (!step || this.openedRun !== s.start) { this.dialog.closeImmediately(); return; }
    if (canPresent && !document.hidden) this.observeAd('available', s, step);
    this.store.refresh(now);
    const ready = step.claim === 'ad' && !!this.ads()?.isReady('sandwich-offer', true);
    if (this.state !== s || this.ready !== ready || this.priceRevision !== this.store.revision || this.dirty) {
      this.ready = ready; this.priceRevision = this.store.revision; this.dirty = false;
      this.draw(s, step, scale);
      this.state = s;
    }
    this.dialog.layout(width, this.panelHeight, viewHeight, top, bottom);
    const fit = Math.min(1, Math.max(1, viewHeight - top - bottom - 12) / this.panelHeight);
    if (scale * fit !== this.gridScale) this.layoutGrid(scale * fit);
    this.dialog.update(dt);
    this.path?.scroll.update(dt);
  }
  destroy() {
    this.cardInput.destroy();
    this.input.destroy();
    this.dialog.destroy();
    this.root.destroy({ children: true });
    this.entry.destroy({ children: true });
  }
}
