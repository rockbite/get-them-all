import type { EventDockLayout } from '../../ui/lte/eventDockLayout';
import type { GameLabel } from '../../ui/GameLabel';
import { currentLocale, localeRevision, plural, t } from '../../localization';
import { Container, Graphics } from 'pixi.js';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings as fmt } from '../../game-data/formatAmount';
import { uniqueId } from '../../platform/UniqueId';
import { drawOfferView } from '../../ui/boxes/OfferView';
import { eventDetail } from '../../ui/boxes/OfferDetail';
import { IncomeBoostHud } from '../../ui/IncomeBoostHud';
import { AdBreakDialog, type VideoOffer } from '../../ui/AdBreakDialog';
import { HudDialog } from '../../ui/HudDialog';
import { HudKit, ink, muted } from '../../ui/HudKit';
import { shopCard, shopGlow } from '../../ui/boxes/ShopTile';
import type { HudEffects } from '../../vfx/HudEffects';
import type { EventTradeSide } from '../economy/EventReadModel';
import { durationName, eventClock, itemName, type EventCommerceSource, type EventShopSection, type OfferKind } from './EventCommerceSource';
import { tradeCard, tradeSide } from './TradeCard';
import { portrait } from '../../ui/managers/ManagerArt';
import { traderArt } from '../../game/stations/TradeCart';
import { EventShopPage } from './EventShopPage';
import { blueCashPackArt, sourceBoxRows, storeBoxArt } from './EventShopArt';

type Selection = {kind: OfferKind; id: string} | {kind: 'trade'} | {kind: 'receipt'; reward: EventTradeSide};
const zero = new BigNumber();

export class EventCommerceHud {
  readonly root = new Container({label: 'Event commerce'});
  private readonly shop: EventShopPage;
  private readonly shopConfetti;
  private readonly dialog: HudDialog;
  private readonly videos: AdBreakDialog;
  readonly boost: IncomeBoostHud;
  private boostBottom = -1;
  private boostX = -1;
  private selection?: Selection;
  private panelHeight = 270;
  /** Trades keep their 328-unit panel; purchases use Figma's 330-unit event dialog. */
  private panelWidth = 328;
  private tradeCountdown?: GameLabel;
  private shownCountdown = -1;
  private refreshIn = 0;
  private languageRevision = -1;
  private lastSignature = '';
  private alive = true;

  constructor(private readonly kit: HudKit, fx: HudEffects, private readonly source: EventCommerceSource) {
    this.shopConfetti = fx.createLocalCue('confetti');
    this.dialog = new HudDialog(kit, 'Event offer', .52, () => this.dialog.close(), () => { this.selection = undefined; });
    this.videos = new AdBreakDialog(kit, (origin, amount) => source.fly?.({kind: 'event-rings', amount}, origin), source.ads, source.ticketStore);
    this.shop = new EventShopPage(kit, source, {
      offer: (kind, id, origin) => this.select({kind, id}, origin),
      celebrate: () => this.shopConfetti.play(),
      video: origin => this.video('event-blue-cash', origin),
    });
    this.boost = new IncomeBoostHud({
      get secondsLeft() { return source.economy.model.adBoost.secondsLeft; },
      get durationSeconds() { return source.economy.model.adBoost.secondsPerAd; },
      get claimSeconds() { return source.economy.model.adBoost.secondsPerAd; },
      get multiplier() { return source.economy.model.adBoost.multiplier; },
      offer: () => this.videoOffer('event-income-boost'),
    }, kit, fx, source.ads, (offer, origin) => this.videos.open(offer, {}, origin));
    this.root.addChild(this.shop.root, this.dialog.root, this.videos.root, this.shopConfetti.root);
  }

  get busy() { return this.shop.root.visible || this.dialog.modal.open || this.videos.root.visible; }
  dismiss() { this.videos.dismiss(); this.dialog.closeImmediately(); this.shop.close(); }

  openShop(section?: EventShopSection) { this.shop.open(section); }
  openVideo(offer: VideoOffer, origin?: Container) { this.videos.open(offer, {}, origin); }
  openTrade(origin?: Container) { this.select({kind: 'trade'}, origin); }
  openBoost(origin?: Container) { this.video('event-income-boost', origin); }

  private select(selection: Selection, origin?: Container) {
    if (this.dialog.modal.open) return;
    this.selection = selection;
    this.lastSignature = '';
    this.draw(); this.dialog.open(origin);
  }
  private video(placement: 'event-income-boost' | 'event-blue-cash', origin?: Container) {
    this.videos.open(this.videoOffer(placement, origin), {}, origin);
  }
  private videoOffer(placement: 'event-income-boost' | 'event-blue-cash', origin?: Container): VideoOffer {
    const {source} = this;
    const cash = placement === 'event-blue-cash';
    const model = source.economy.model;
    const cashReward = cash ? new BigNumber().set(model.shop.blueCashAd.reward) : undefined;
    return {
      get title() { return cash ? t('Blue cash') : t('Event income boost'); },
      icon: cash ? 'cash-blue' : 'ring',
      get reward() { return cashReward ? t('+{amount} blue cash', { amount: fmt(cashReward) }) : t('×{multiplier} event rings', { multiplier: model.adBoost.multiplier }); },
      get detail() { return cash ? t('Event reward') : durationName(model.adBoost.secondsPerAd); },
      get description() { return cash ? t('Collect blue cash for your event upgrades.') : t('Boost event station income.'); },
      // Figma 671:13193 and 671:13731: blue cash names its source in a pill; the boost shows its length on a clock pill.
      get duration() { return cash ? undefined : durationName(model.adBoost.secondsPerAd); },
      detailPill: cash,
      isActive: () => {
        if (!this.alive || !cashReward) return this.alive;
        const ad = source.economy.model.shop.blueCashAd;
        return !ad.lock && ad.secondsLeft <= 0 && ad.reward.equals(cashReward);
      },
      isReady: () => !!source.ads()?.isReady(placement),
      watch: async () => {
        const provider = source.ads();
        if (!provider?.isReady(placement)) return 'Reward unavailable. Try again shortly.';
        const outcome = await provider.show(placement, source.instanceId);
        if (outcome === 'dismissed') return 'Finish the video to collect the reward.';
        if (outcome === 'unavailable') return 'Reward unavailable. Try again shortly.';
        if (!this.alive) return;
        if (outcome === 'rewarded') {
          const id = uniqueId();
          if (!(cash ? source.economy.grantBlueCashAd(id) : source.economy.grantAdBoost(id))) return 'Reward unavailable.';
        }
        if (cashReward && origin) source.fly?.({kind: 'blue-cash', amount: cashReward}, origin);
      },
    };
  }

  private signature() {
    const m = this.source.economy.model, selection = this.selection;
    if (!selection) return '';
    if (selection.kind === 'receipt') return 'receipt';
    if (selection.kind === 'trade') {
      const offer = m.trade.offer;
      return offer ? [offer.id, offer.affordable, fmt(offer.takes.owned), fmt(offer.gives.owned)].join('/') : 'waiting';
    }
    const offer = this.getOffer(selection.kind, selection.id);
    if (!offer) return '';
    return [offer.id, fmt(m.wallets.gems), fmt(offer.gems),
      'rings' in offer ? fmt(offer.rings) : 'blueCash' in offer ? fmt(m.wallets.blueCash) : ''].join('/');
  }

  private getOffer(kind: OfferKind, id: string) {
    const shop = this.source.economy.model.shop;
    switch (kind) {
      case 'box': return shop.storeBoxes.find(row => row.id === id);
      case 'pack': return shop.blueCashPacks.find(row => row.id === id);
      case 'time': return shop.timeForwards.find(row => row.id === id);
    }
  }
  private draw() {
    const selection = this.selection;
    if (!selection) return;
    const {face, input} = this.dialog;
    this.lastSignature = this.signature();
    this.languageRevision = localeRevision();
    this.tradeCountdown = undefined; this.shownCountdown = -1;
    face.removeChildren().forEach(child => child.destroy({children: true}));
    this.panelWidth = selection.kind === 'trade' || selection.kind === 'receipt' ? 328 : eventDetail.width;
    input.begin();
    if (selection.kind === 'trade') this.drawTrade();
    else if (selection.kind === 'receipt') {
      // Figma "Trade complete" (33:9424): the card centred on the trade dialog's width, a full-width button below.
      this.panelHeight = 328;
      this.kit.dialogPanel(face, 0, 328, this.panelHeight, t('Trade complete'));
      tradeCard(this.kit, face, this.source, selection.reward, 102, 72);
      this.button('done', t('Continue'), 16, 296, true, () => this.dialog.close(), 44, 18, 16);
    } else this.drawPurchase(selection.kind, selection.id);
    if (selection.kind === 'trade') this.dialog.closeButton(295, 32, t('Close'), () => this.dialog.close());
    input.end();
  }

  /** A clay button along the dialog's foot: green for the main action, peach otherwise. */
  private button(id: string, title: string, x: number, w: number, primary: boolean,
    action: (origin: Container) => void, h = 46, size = 17, foot = 16) {
    const y = this.panelHeight - foot - h;
    const btn = this.kit.dialogButton(this.dialog.face, primary ? 'buy' : 'continue', x, y, w, h, false);
    const label = this.kit.label(btn.face, title, x + w / 2, y + (h - 2) / 2, size, btn.color, true, .5);
    label.scale.set(Math.min(1, (w - 12) / Math.max(1, label.width)));
    this.dialog.input.set(id, {x, y, width: w, height: h}, {
      label: title, press: btn.press, activate: origin => {
        if (!this.dialog.closing) action(origin);
      },
    });
  }

  private drawTrade() {
    const {kit, source} = this, {trade} = source.economy.model, {face} = this.dialog;
    const offer = trade.offer;
    // Figma "Trade · Offer" (23:4009) and "Trade · Cooldown" (23:4068): a tan well under the title holds the two
    // sides of the offer, or the trader with the countdown; the buttons sit 13 units below it.
    this.panelHeight = offer ? 314 : 305;
    kit.dialogPanel(face, 0, 328, this.panelHeight, offer ? t('Want to trade?') : t('Trade'));
    face.addChild(new Graphics()).roundRect(9, 52, 310, offer ? 186 : 176, 9.4).fill(0xe8ddd0);
    if (!offer) {
      const card = face.addChild(new Container());
      card.position.set(21, 64);
      shopCard(card, kit, 286, 154);
      const halo = shopGlow(card, kit, 143, 48, 0xffb948, 150, .75);
      halo.height = 90;
      portrait(card, traderArt, 143, 50, 72);
      kit.label(card, t('Next trade').toLocaleUpperCase(currentLocale()), 143, 98, 11, muted, true, .5);
      this.tradeCountdown = kit.label(card, '', 143, 125, 34, ink, 'black', .5);
      this.updateTradeCountdown();
      this.button('close-trade', t('Close'), 41, 246, false, () => this.dialog.close(), 44, 17, 18);
      return;
    }
    const offerId = offer.id;
    tradeSide(kit, face, source, offer.takes, 21, 64, t('You give'), false, !offer.affordable);
    const rewardArt = tradeSide(kit, face, source, offer.gives, 175, 64, t('You get'), true);
    kit.icon(face, 'arrow-right', 164, 145, 14);
    const trading = [44, 15, 19] as const;
    this.button('skip', t('Decline'), 17, 94, false, () => {
      if (source.economy.model.trade.offer?.id === offerId && source.economy.skipTrade()) this.dialog.close();
    }, ...trading);
    this.button('later', t('Later'), 117, 94, false, () => this.dialog.close(), ...trading);
    this.button('trade', t('Trade'), 217, 94, true, () => {
      const current = source.economy.model.trade.offer;
      if (current?.id !== offerId) { this.draw(); return; }
      if (!current.affordable) {
        this.dialog.closeImmediately();
        this.shop.open(current.takes.kind === 'gems' ? 'gems' : current.takes.kind === 'blue-cash' ? 'blue-cash' : 'cards');
        return;
      }
      const reward = { ...current.gives, quantity: new BigNumber().set(current.gives.quantity),
        owned: new BigNumber().set(current.gives.owned).add(current.gives.quantity) };
      if (current.takes.kind === reward.kind && current.takes.id === reward.id) reward.owned.sub(current.takes.quantity);
      if (source.economy.completeTrade()) {
        this.shopConfetti.play();
        source.fly?.({kind: reward.kind, id: reward.id, amount: reward.quantity}, rewardArt);
        this.selection = {kind: 'receipt', reward};
        this.draw();
      }
    }, ...trading);
  }

  private updateTradeCountdown() {
    if (!this.tradeCountdown) return;
    const remaining = Math.ceil(this.source.economy.model.trade.secondsToNext);
    if (remaining !== this.shownCountdown) {
      this.shownCountdown = remaining;
      // Figma: the clock alone in big type under the "Next trade" caption.
      this.tradeCountdown.text = eventClock(remaining);
    }
  }

  private drawPurchase(kind: OfferKind, id: string) {
    const {kit, source} = this, offer = this.getOffer(kind, id);
    if (!offer) { this.dialog.close(); return; }
    const m = source.economy.model;
    const crate = 'boxId' in offer ? (source.content ?? source.economy.content)?.balance.crates.find(c => c.id === offer.boxId) : undefined;
    const rows = crate?.sourcePayloads ? sourceBoxRows(crate) : (crate?.contents ?? []).map(entry => {
      const label = entry.assetId ? itemName(source, entry.assetId) : /SoftCurrency/.test(entry.kind) ? t('Blue cash')
        : /HardCurrency/.test(entry.kind) ? t('Gems') : /IdleCurrency/.test(entry.kind) ? t('Event rings') : t('Cards');
      const max = entry.displayedMax ?? entry.quantityMax;
      return {label, value: entry.quantityMin === max ? String(max) : entry.quantityMin + ' - ' + max};
    });
    this.panelHeight = drawOfferView(kit, this.dialog, {
      title: 'seconds' in offer ? durationName(offer.seconds) : kind === 'box' ? storeBoxArt(crate).title : t('Blue cash'),
      icon: 'blueCash' in offer ? blueCashPackArt(m.shop.blueCashPacks, offer) : kind === 'box' ? storeBoxArt(crate).icon : 'time-forward',
      headline: 'rings' in offer ? t('Automated stations earn +{amount} rings', { amount: fmt(offer.rings) })
        : 'blueCash' in offer ? t('+{amount} blue cash', { amount: fmt(offer.blueCash) }) : crate && !crate.sourcePayloads ? plural('{count} reward', '{count} rewards', crate.numberOfRewards) : t('Rewards'),
      subtitle: 'rings' in offer ? t('The event end time stays the same.') : undefined,
      pill: 'blueCash' in offer ? { icon: 'cash-blue', text: t('After purchase: {amount}', { amount: fmt(new BigNumber().set(m.wallets.blueCash).add(offer.blueCash)) }) } : undefined,
      detail: t('What can be inside'),
      rows, price: {icon: 'gem', amount: offer.gems, affordable: offer.affordable, missing: new BigNumber().set(offer.gems).sub(m.wallets.gems)},
      locked: 'rings' in offer && offer.rings.compareTo(zero) <= 0 ? t('Automate a station first') : undefined,
      // Figma: the same tones as the shop cards, gold for boxes, blue for blue cash, violet for time forward.
      tone: 'rings' in offer ? {wash: 0xe9e4ff, glow: 0x9c8cff} : 'blueCash' in offer ? {wash: 0xdcedff, glow: 0x5aaeff}
        : {wash: 0xffedbf, glow: 0xffc53d},
      width: eventDetail.width,
      obtain: () => { this.dialog.closeImmediately(); this.shop.open('gems'); },
      buy: origin => {
        const live = this.getOffer(kind, id);
        if (!live || !live.affordable) { this.draw(); return; }
        if (kind === 'box') {
          const box = source.economy.buyStoreBox(id);
          if (!box) return;
          this.dialog.closeImmediately(); source.reveal(box); this.shopConfetti.play(); return;
        }
        if (kind === 'time') {
          const credit = source.economy.buyTimeForward(id);
          if (!credit) return;
          source.fly?.({kind: 'event-rings', amount: credit.rings}, origin);
        } else {
          if (!('blueCash' in live) || !source.economy.buyBlueCashPack(id)) return;
          source.fly?.({kind: 'blue-cash', amount: live.blueCash}, origin);
        }
        this.shopConfetti.play(); this.dialog.close();
      },
    });
  }

  update(dt: number, height: number, scale: number, top: number, bottom: number, dock: EventDockLayout, blocked = false) {
    this.shopConfetti.root.position.set(195, height / 2);
    this.shopConfetti.update(dt);
    if (dock.boostX !== this.boostX || dock.boostBottom !== this.boostBottom) {
      this.boostX = dock.boostX;
      this.boostBottom = dock.boostBottom;
      this.boost.layout(dock.boostX, dock.boostBottom, true);
    }
    this.boost.update(dt, blocked || this.busy);
    this.shop.update(dt, height, scale, top, bottom);
    this.videos.update(dt, height, top, bottom);
    if (!this.dialog.modal.open) return;
    this.refreshIn -= dt;
    if (!this.dialog.closing && this.refreshIn <= 0) {
      this.refreshIn = .12;
      if (this.languageRevision !== localeRevision() || this.signature() !== this.lastSignature) this.draw();
      this.updateTradeCountdown();
    }
    this.dialog.layout(this.panelWidth, this.panelHeight, height, top, bottom); this.dialog.update(dt);
  }
  destroy() {
    this.alive = false;
    this.shopConfetti.destroy();
    this.boost.destroy(); this.videos.destroy(); this.dialog.destroy(); this.shop.destroy();
    this.root.destroy({children: true});
  }
}
