import { playSound } from '../../audio/GameSound';
import { inlineX } from '../../localization/direction';
import { wrapToFit } from '../../ui/twoLines';
import type { GameLabel } from '../../ui/GameLabel';
import { localeRevision, plural, t, type Message } from '../../localization';
import { Container, Graphics } from 'pixi.js';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings as fmt } from '../../game-data/formatAmount';
import { AdShopSection } from '../../ui/boxes/AdShopSection';
import { GemPackSection, gemSectionHeight, shopStatus } from '../../ui/boxes/GemPackSection';
import { rewardAction } from '../../ui/RewardAction';
import { ShopScroll } from '../../ui/boxes/ShopScroll';
import { drawWash, ownedChip, shopBack, shopCard, shopGlow } from '../../ui/boxes/ShopTile';
import { shopSectionHeading } from '../../ui/boxes/RingShopSection';
import { HudInput } from '../../ui/HudInput';
import { HudKit, ink, lockedText, muted, placeInline, pressedTint, shortOnDark } from '../../ui/HudKit';
import { HudModal } from '../../ui/HudModal';
import { drawChip } from '../../ui/UpgradeCardControls';
import { UpgradeHold } from '../../ui/UpgradeHold';
import { blueCashPackArt, setEventShopArt, storeBoxArt } from './EventShopArt';
import { durationName, eventClock, itemName, type EventCommerceSource, type EventShopSection, type OfferKind } from './EventCommerceSource';

const zero = new BigNumber();
const shopOpeningPause = .12, timeScrollDuration = .24, timeRowPause = .12;

/**
 * Figma "B · Event shop" (23:3700). Every section is a centred heading pill that fades from its tone into cream,
 * 42 units above its cards, and 20 units below the previous section. The list starts four units into the scroll.
 */
const headingTop = 4, headingGap = 42, sectionGap = 20;
const tones = {
  boxes: 0xffe7b8, cards: 0xffddc2, blue: 0xd3e8ff, time: 0xe3dcff,
} as const;

type Kind = 'box' | 'card' | 'cash' | 'time';
/** Figma's card shapes: size, art, title, detail and button, measured from the card's top-left. */
const shapes: Record<Kind, {
  width: number; height: number; columns: number; rowGap: number; icon: number; iconY: number; titleY: number; titleSize: number;
  detailY?: number; button: { x: number; y: number; width: number; height: number }; glowY: number;
}> = {
  box: { width: 172, height: 212, columns: 2, rowGap: 16, icon: 108, iconY: 86, titleY: 18, titleSize: 20, detailY: 145,
    button: { x: 16, y: 157, width: 140, height: 44 }, glowY: 80 },
  card: { width: 114, height: 177, columns: 3, rowGap: 12, icon: 60, iconY: 38, titleY: 80, titleSize: 17, detailY: 118,
    button: { x: 10, y: 126, width: 94, height: 40 }, glowY: 51 },
  cash: { width: 114, height: 142, columns: 3, rowGap: 12, icon: 60, iconY: 38, titleY: 80, titleSize: 17,
    button: { x: 10, y: 91, width: 94, height: 40 }, glowY: 41 },
  time: { width: 114, height: 176, columns: 3, rowGap: 12, icon: 60, iconY: 38, titleY: 80, titleSize: 17, detailY: 108,
    button: { x: 10, y: 125, width: 94, height: 40 }, glowY: 51 },
};
const cardX = (kind: Kind, column: number) => kind === 'box' ? 15 + column * 188 : 15 + column * 123;
const rowsHeight = (kind: Kind, count: number) => {
  const rows = Math.max(1, Math.ceil(count / shapes[kind].columns));
  return rows * shapes[kind].height + (rows - 1) * shapes[kind].rowGap;
};

interface Tile {
  title: string; detail?: string; assetId?: string; icon: string; iconExtent?: number; price: string; currencyIcon?: 'gem' | 'cash-blue';
  short?: boolean;
  /** Not for sale now: the gray button. `lock` shows the padlock and "Locked"; otherwise the price is a countdown. */
  locked?: boolean; lock?: boolean; badge?: boolean;
  /** Figma's top of the card gradient and the glow behind the art. */
  wash?: number; glow?: number;
  activate(origin: Container, repeat: boolean): boolean | void;
}
interface ShopActions {
  offer(kind: OfferKind, id: string, origin: Container): void;
  video(origin: Container): void;
  celebrate(): void;
}

export class EventShopPage {
  readonly root = new Container({label: 'Event shop', visible: false});
  private readonly modal = new HudModal(this.root, () => this.close(), 'fullscreen');
  private readonly input = new HudInput(this.root);
  private readonly footer = new Container();
  private readonly scroll: ShopScroll;
  private readonly gems: GemPackSection;
  private readonly tickets?: AdShopSection;
  private readonly background;
  private readonly title;
  private readonly updates: (() => void)[] = [];
  private readonly holds: UpgradeHold[] = [];
  private readonly tileInputs: HudInput[] = [];
  private readonly abort = new AbortController();
  private readonly positions: Record<EventShopSection, number>;
  private readonly groups: { root: Container; y: number; height: number }[] = [];
  private readonly cashCards: Container[] = [];
  private readonly timeCards: Container[];
  private bumpCards: readonly Container[] = [];
  private bump = 0;
  private timeScroll?: { card: Container; from: number; elapsed: number };
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private restore?: () => void;
  private height = -1;
  private scale = -1;
  private top = -1;
  private bottom = -1;
  private target?: EventShopSection;
  private epoch = -1;
  private languageRevision = -1;
  private readonly headings = new Map<GameLabel, Message>();
  private elapsed = 0;

  constructor(private readonly kit: HudKit, private readonly source: EventCommerceSource, private readonly actions: ShopActions) {
    const economy = source.economy;
    const content = source.content ?? economy.content;
    const shop = economy.model.shop;
    const slots = content?.balance.settings.cardShop.offerSlots ?? shop.cards.length;
    const boxCount = shop.storeBoxes.length + Number(!!economy.model.timedBox);
    // Each heading pill's top, as in Figma: the cards 42 units below it (72 under the card timer), the next pill 20 below them.
    const boxes = headingTop;
    const cards = boxes + headingGap + rowsHeight('box', boxCount) + sectionGap;
    const cardsTop = cards + 72;
    const blue = cardsTop + rowsHeight('card', slots) + sectionGap;
    const blueRow = blue + headingGap, blueTop = blueRow + 61 + 8;
    const time = blueTop + rowsHeight('cash', shop.blueCashPacks.length) + sectionGap;
    const timeTop = time + headingGap;
    const gems = timeTop + rowsHeight('time', shop.timeForwards.length) + sectionGap;
    this.positions = {boxes: 0, cards: cards - headingTop, 'blue-cash': blue - headingTop, time: time - headingTop, gems};
    this.scroll = new ShopScroll(gems + 305);
    const cancelSuggestion = () => {
      this.timeScroll = undefined;
      if (this.target === 'time') this.target = undefined;
    };
    this.scroll.root.on('pointerdowncapture', cancelSuggestion).on('wheelcapture', cancelSuggestion);
    this.background = kit.rule(this.root, 0, 0, 390, 1, 0xf3eade);
    this.root.addChild(this.scroll.root, this.footer);
    this.title = kit.label(this.root, t('Event shop'), 195, 0, 25, ink, true, .5);
    this.headings.set(this.title, 'Event shop');
    const list = this.scroll.content;
    const heading = (message: Message, y: number, tone: number, least = 200) =>
      shopSectionHeading(list, kit, y + 2, () => t(message), least === 200 ? 300 : 126, tone, least);

    heading('Boxes', boxes, tones.boxes);
    const rewards = (id?: string) => {
      const box = content?.balance.crates.find(c => c.id === id);
      const cash = box?.sourcePayloads?.find(p => p.type === 'uc');
      if (cash) return t('+{amount} blue cash', {amount: cash.amount});
      return box ? plural('{count} reward', '{count} rewards', box.numberOfRewards) : '';
    };
    const boxesTop = boxes + headingGap;
    let i = 0;
    if (economy.model.timedBox) {
      const id = content?.balance.storeCrates.find(c => c.purchaseCurrencyType === -1)?.crateId;
      this.tile('box', 0, boxesTop, () => ({
        title: t('Free box'), detail: rewards(id), icon: 'box-small', wash: 0xe2f6d2,
        price: economy.model.timedBox?.ready ? t('Open') : eventClock(economy.model.timedBox?.secondsLeft ?? 0),
        locked: !economy.model.timedBox?.ready, badge: !!economy.model.timedBox?.ready, activate: () => {
          const box = economy.claimTimedBox();
          if (box) { source.reveal(box); actions.celebrate(); }
        },
      }));
      i++;
    }
    for (const offer of shop.storeBoxes) this.tile('box', i++, boxesTop, () => {
      const current = economy.model.shop.storeBoxes.find(b => b.id === offer.id)!;
      const crate = content?.balance.crates.find(c => c.id === current.boxId);
      return { ...storeBoxArt(crate), detail: rewards(current.boxId), price: fmt(current.gems), currencyIcon: 'gem', wash: 0xffedbf,
        short: !current.affordable, activate: origin => actions.offer('box', current.id, origin) };
    });

    heading('Cards', cards, tones.cards);
    // Figma: the refresh countdown in a cream chip centred under the heading.
    const refresh = list.addChild(new Container());
    refresh.y = cards + headingGap;
    const refreshBack = refresh.addChild(new Graphics());
    const refreshClock = kit.icon(refresh, 'clock', 0, 10, 14, ink);
    const refreshText = kit.label(refresh, '', 0, 10, 12, ink, true);
    this.updates.push(() => {
      refreshText.text = t('New cards in {time}', { time: eventClock(shop.cardsRefreshSeconds) });
      refreshText.scale.set(Math.min(1, 220 / Math.max(1, refreshText.getLocalBounds().width)));
      const width = Math.round(7 + 14 + 4 + refreshText.width + 9);
      drawChip(refreshBack.clear(), 195 - width / 2, 0, width, 20);
      placeInline([refreshClock, refreshText], 195 - 1, 10, 4, .5);
    });
    for (let index = 0; index < slots; index++) this.tile('card', index, cardsTop, () => {
      const card = economy.model.shop.cards[index];
      if (!card) return;
      const owner = economy.model.managers.find(row => row.id === card.assetId) ?? economy.model.stations.find(row => row.id === card.assetId)?.card;
      return {assetId: card.assetId, title: itemName(source, card.assetId), detail: owner ? owner.cards + ' / ' + (owner.cardsRequired ?? t('Max')) : '', icon: 'manager-cards',
        wash: 0xffe4cc, glow: 0xff9e66,
        price: fmt(card.price), currencyIcon: card.currency === 'gems' ? 'gem' : 'cash-blue', short: !card.affordable, activate: (origin, repeat) => {
          if (!card.affordable) {
            if (!repeat) {
              playSound('short');
              this.open(card.currency === 'gems' ? 'gems' : 'blue-cash');
            }
            return false;
          }
          const bought = economy.buyShopCard(card.assetId);
          if (bought) {
            actions.celebrate();
            source.fly?.({kind: economy.model.managers.some(m => m.id === card.assetId) ? 'manager-card' : 'station-card',
              id: card.assetId, amount: new BigNumber().set(1)}, origin);
          }
          return bought && !!economy.model.shop.cards.find(c => c.assetId === card.assetId)?.affordable;
        }};
    }, true);

    heading('Blue cash', blue, tones.blue, 158);
    const owned = ownedChip(list, kit, 'cash-blue', blue + 4);
    this.updates.push(() => owned.set(t('Owned: {amount}', { amount: fmt(economy.model.wallets.blueCash) })));
    this.videoRow(blueRow);
    shop.blueCashPacks.forEach((offer, index) => this.cashCards.push(this.tile('cash', index, blueTop, () => {
      const pack = economy.model.shop.blueCashPacks.find(p => p.id === offer.id)!;
      return {title: t('{amount} cash', { amount: fmt(pack.blueCash) }), icon: blueCashPackArt(economy.model.shop.blueCashPacks, pack),
        iconExtent: 60, wash: 0xdcedff, glow: 0x5aaeff, price: fmt(pack.gems), currencyIcon: 'gem', short: !pack.affordable,
        activate: origin => actions.offer('pack', pack.id, origin)};
    })));

    heading('Time forward', time, tones.time);
    this.timeCards = shop.timeForwards.map((offer, index) => this.tile('time', index, timeTop, () => {
      const skip = economy.model.shop.timeForwards.find(t => t.id === offer.id)!;
      const locked = skip.rings.compareTo(zero) <= 0;
      return {title: durationName(skip.seconds), detail: locked ? t('Automate a station first') : t('+{amount} rings', { amount: fmt(skip.rings) }),
        icon: 'time-forward', wash: 0xe9e4ff, glow: 0x9c8cff, price: locked ? t('Locked') : fmt(skip.gems),
        currencyIcon: locked ? undefined : 'gem', short: !skip.affordable, locked, lock: locked,
        activate: origin => actions.offer('time', skip.id, origin)};
    }));
    const status = shopStatus(kit.label(this.footer, '', 216, 30, 13, ink, true, .5));
    if (source.ticketStore) this.tickets = new AdShopSection(list, this.root, kit, source.ticketStore, status, gems,
      (y, h) => this.scroll.reveal(y, h), actions.celebrate);
    this.positions.gems += this.tickets?.height ?? 0;
    this.gems = new GemPackSection(list, kit, source.store, status, (y, h) => this.scroll.reveal(y, h), this.positions.gems,
      (origin, amount) => {
        source.fly?.({ kind: 'gems', amount }, origin);
        actions.celebrate();
      });
    kit.rule(this.footer, 0, 0, 390, 1, 0xd3c3b3);
    shopBack(this.footer, kit);
    this.root.addChild(this.input.root);
  }

  /** Figma's "+30 blue cash" row: a pale blue strip with the yellow video button, gray while it waits or is locked. */
  private videoRow(y: number) {
    const {kit, source, actions} = this;
    const economy = source.economy;
    const list = this.scroll.content;
    const width = 360, height = 61;
    const row = list.addChild(new Container());
    row.position.set(15, y);
    shopCard(row, kit, width, height);
    drawWash(row.addChild(new Graphics()), 0, 0, width, height, 10, 0xe8f4ff, 0xcde6ff, true);
    const icon = kit.icon(row, 'cash-blue', 32, 30.5, 40, 0xffffff);
    const reward = kit.label(row, '', 62, 30.5, 20, ink, 'black');
    const requirement = kit.label(row, '', 62, 41, 12, muted, true);
    const button = row.addChild(new Container());
    const buttonX = 212, buttonY = 8, buttonWidth = 140, buttonHeight = 44;
    const watch = kit.clay(button, 'yellow', buttonX, buttonY, buttonWidth, buttonHeight);
    const wait = kit.clay(button, 'gray', buttonX, buttonY, buttonWidth, buttonHeight);
    const face = buttonY + (buttonHeight - 4) / 2;
    const tender = kit.icon(button, 'boost-video', 0, face, 22);
    const label = kit.label(button, '', 0, face, 15, ink, true);
    const marker = kit.icon(row, 'upgrade-marker', 346, 3, 16, 0xffffff);
    const input = new HudInput(list);
    this.tileInputs.push(input);
    let tenderAlias = '';
    this.updates.push(() => {
      const ad = economy.model.shop.blueCashAd;
      const ready = !ad.lock && ad.secondsLeft <= 0;
      marker.visible = ready;
      watch.visible = ready;
      wait.visible = !ready;
      const gate = ad.lock && t('{station} to level {level}', { station: itemName(source, ad.lock.stationId), level: ad.lock.level });
      fit(reward, t('+{amount} blue cash', { amount: fmt(ad.reward) }), 140);
      reward.y = gate ? 24 : 30.5;
      requirement.visible = !!gate;
      if (gate) fit(requirement, gate, 140);
      const mode = rewardAction(source.ads());
      const alias = ad.lock ? 'lock' : ad.secondsLeft > 0 ? 'clock' : mode.icon;
      if (alias !== tenderAlias) {
        tenderAlias = alias;
        kit.setIcon(tender, alias, alias === 'lock' || alias === 'clock' ? 18 : 22);
      }
      tender.tint = ready ? mode.tint : lockedText;
      label.tint = ready ? ink : lockedText;
      fit(label, ad.lock ? t('Locked') : ad.secondsLeft > 0 ? eventClock(ad.secondsLeft) : t(mode.cost), 92);
      placeInline([tender, label], buttonX + buttonWidth / 2, face, 6, .5);
      for (const node of [icon, reward, requirement]) node.x = inlineX(width, node === icon ? 32 : 62, node === icon ? 0 : node.width);
      row.x = inlineX(390, 15, width);
      const press = (down: boolean) => {
        button.y = down && ready ? 2 : 0;
        watch.tint = down && ready ? pressedTint : 0xffffff;
      };
      input.set('video-cash', {x: row.x, y, width, height}, {
        label: gate || t(mode.icon === 'ad-ticket' ? 'Use ticket for blue cash' : 'Watch ad for blue cash'),
        disabled: !ready, press, activate: origin => actions.video(origin),
      });
    });
  }

  private tile(kind: Kind, index: number, start: number, read: () => Tile | undefined, repeat = false) {
    const {kit} = this;
    const shape = shapes[kind];
    const {width, height} = shape;
    const column = index % shape.columns;
    const x = cardX(kind, column);
    const y = start + Math.floor(index / shape.columns) * (height + shape.rowGap);
    const card = this.scroll.content.addChild(new Container({ label: 'event-offer' }));
    card.pivot.set(width / 2, height / 2);
    card.y = y + card.pivot.y;
    this.groups.push({root: card, y, height});
    // The surface and its glow sit under the art; the wash tone is set once the offer is known.
    shopCard(card, kit, width, height);
    const wash = kit.panel(card, 'wash', 0, 0, width, height);
    const glow = shopGlow(card, kit, width / 2, shape.glowY, 0xffffff);
    let rays: Container | undefined;
    if (kind === 'box') {
      // Figma: the box on the shop rays, clipped to the card above the subtitle.
      rays = card.addChild(new Container());
      rays.mask = kit.rule(card, 2, 2, width - 4, 145, 0xffffff);
      kit.icon(rays, 'shop-rays', width / 2, shape.iconY - 6, 175, 0xffffff);
    }
    const icon = kit.icon(card, 'clock', width / 2, shape.iconY, shape.icon);
    const sparkles = kind === 'box' ? [kit.icon(card, 'offer-sparkle', 17, 43, 14, 0xffffff), kit.icon(card, 'offer-sparkle', 151, 76, 12, 0xffffff)] : [];
    const title = kit.label(card, '', width / 2, shape.titleY, shape.titleSize, ink, kind === 'box' ? 'black' : true, .5);
    title.style.align = 'center';
    title.style.lineHeight = 20;
    const detailY = shape.detailY ?? 0;
    const detail = kit.label(card, '', width / 2, detailY, kind === 'box' ? 14 : 12, kind === 'box' ? ink : muted, true, .5);
    detail.style.align = 'center';
    detail.style.lineHeight = 14;
    detail.visible = shape.detailY !== undefined;
    const {x: bx, y: by, width: bw, height: bh} = shape.button;
    const face = card.addChild(new Container());
    const buy = kit.clay(face, 'green', bx, by, bw, bh);
    const gray = kit.clay(face, 'gray', bx, by, bw, bh);
    const buttonCenter = by + (bh - 4) / 2;
    const lock = kit.icon(face, 'lock', 0, buttonCenter, 21, lockedText);
    const price = kit.label(face, '', width / 2, buttonCenter, 16, ink, true, .5);
    const currency = kit.icon(face, 'gem', 0, 0, 16, 0xffffff);
    const badge = kit.icon(card, 'upgrade-marker', width - 12, 0, 16, 0xffffff);
    const input = new HudInput(card);
    this.tileInputs.push(input);
    const hold = repeat ? new UpgradeHold(this.abort.signal) : undefined;
    if (hold) this.holds.push(hold);
    let repeated = false;
    let pressedAsset: string | undefined;
    let titleSource = '', detailSource = '', tone = -1;
    const act = (origin: Container) => {
      const item = read();
      if (!item || item.locked || (repeat && item.assetId !== pressedAsset)) return false;
      const bought = item.activate(origin, repeated);
      repeated = true;
      return !!bought;
    };
    this.updates.push(() => {
      const item = read();
      card.visible = !!item;
      if (!item) return;
      card.x = inlineX(390, x, width) + card.pivot.x;
      badge.visible = !!item.badge;
      if (tone !== (item.wash ?? -2)) {
        tone = item.wash ?? -2;
        wash.visible = item.wash !== undefined;
        wash.tint = item.wash ?? 0xffffff;
        glow.visible = item.glow !== undefined;
        glow.tint = item.glow ?? 0xffffff;
        for (const sparkle of sparkles) sparkle.visible = item.currencyIcon === 'gem';
      }
      setEventShopArt(kit, icon, this.source, item.icon, item.iconExtent ?? shape.icon, item.assetId);
      if (titleSource !== item.title) {
        titleSource = item.title;
        // Figma lets a long card title take a second line; the line below it moves down with it.
        const twoLines = kind !== 'box' && wrapToFit(title, item.title, width - 10);
        if (kind === 'box') fit(title, item.title, width - 12);
        title.y = shape.titleY + (twoLines ? 10 : 0);
      }
      if (detailSource !== (item.detail ?? '')) {
        detailSource = item.detail ?? '';
        const twoLines = wrapToFit(detail, detailSource, width - 12);
        detail.y = detailY + (kind === 'time' && !twoLines ? -7 : 0);
      }
      buy.visible = !item.locked;
      gray.visible = !!item.locked;
      lock.visible = !!item.lock;
      fit(price, item.price, bw - (item.currencyIcon || item.lock ? 40 : 20));
      price.tint = item.locked ? lockedText : item.short ? shortOnDark : ink;
      currency.visible = !!item.currencyIcon && !item.locked;
      if (currency.visible) {
        kit.setIcon(currency, item.currencyIcon!, 16);
        placeInline([currency, price], width / 2, buttonCenter, 2, .5);
      } else if (item.lock) placeInline([lock, price], width / 2, buttonCenter, 2, .5);
      else placeInline([price], width / 2, buttonCenter, 0, .5);
      const costLabel = item.currencyIcon === 'gem' ? t('{amount} gems', { amount: item.price })
        : item.currencyIcon ? t('{amount} blue cash', { amount: item.price }) : item.price;
      const base = {label: item.title + ', ' + costLabel, disabled: item.locked, focus: () => this.scroll.reveal(y, height),
        press: (down: boolean) => {
          if (down) { repeated = false; pressedAsset = item.assetId; }
          face.y = down && !item.locked ? 2 : 0;
          buy.tint = down && !item.locked ? pressedTint : 0xffffff;
        }};
      input.set('buy', {x: 0, y: 0, width, height}, hold
        ? {...base, hold, activate: () => act(card)} : {...base, activate: act});
    });
    return card;
  }

  open(section: EventShopSection = 'boxes') {
    this.timeScroll = undefined;
    this.target = section;
    if (this.modal.open) return;
    if (section === 'time' && !this.reducedMotion.matches) this.scroll.scrollTo(0);
    this.restore = this.source.attachToPage?.(this.root);
    this.gems.open();
    this.tickets?.open();
    this.modal.showModal(); this.root.visible = true;
    this.epoch = -1; this.elapsed = 1;
  }
  close() {
    this.target = undefined;
    this.timeScroll = undefined;
    this.clearBump();
    this.scroll.stop();
    this.tickets?.close();
    this.restore?.(); this.restore = undefined;
    this.holds.forEach(h => h.cancel());
    this.root.visible = false; this.modal.close();
  }
  private clearBump() {
    for (const card of this.bumpCards) card.scale.set(1);
    this.bumpCards = [];
    this.bump = 0;
  }

  private scrollToSection(section: EventShopSection) {
    this.clearBump();

    if (section === 'time') {
      const offers = this.source.economy.model.shop.timeForwards;
      let best = -1;
      for (const [index, offer] of offers.entries()) {
        if (offer.affordable && (best < 0 || offer.gems.compareTo(offers[best].gems) > 0)) best = index;
      }
      const card = this.timeCards[best >= 0 ? best : Math.floor(offers.length / 2)];
      if (card) {
        if (this.reducedMotion.matches) {
          this.scroll.scrollTo(this.scroll.centeredOffset(card.y));
        } else {
          this.timeScroll = { card, from: -this.scroll.content.y, elapsed: 0 };
        }
        return;
      }
    }
    this.scroll.scrollTo(this.positions[section]);
    if (section === 'blue-cash' && !this.reducedMotion.matches) this.bumpCards = this.cashCards;
  }

  private advanceTimeScroll(dt: number) {
    const move = this.timeScroll;
    if (!move) return;
    move.elapsed += Math.min(dt, .05);
    if (move.elapsed <= shopOpeningPause) return;
    const t = Math.min(1, (move.elapsed - shopOpeningPause) / timeScrollDuration);
    const eased = t * t * (3 - 2 * t);
    this.scroll.scrollTo(move.from + (this.scroll.centeredOffset(move.card.y) - move.from) * eased);
    if (move.elapsed >= shopOpeningPause + timeScrollDuration + timeRowPause) {
      this.timeScroll = undefined;
      this.bumpCards = [move.card];
    }
  }

  update(dt: number, height: number, scale: number, top: number, bottom: number) {
    if (!this.root.visible) return;
    this.scroll.update(dt);
    this.holds.forEach(h => h.update(dt));
    this.tickets?.update(dt, this.source.ads()?.ticketBalance);
    this.elapsed += dt;
    const model = this.source.economy.model;
    const localeChanged = this.languageRevision !== localeRevision();
    if (localeChanged) {
      this.languageRevision = localeRevision();
      this.headings.forEach((message, label) => { label.text = t(message); });
    }
    if (localeChanged || (this.epoch !== model.revision && this.elapsed >= .1) || this.elapsed >= .5) {
      this.epoch = model.revision; this.elapsed = 0;
      for (const update of this.updates) update();
    }
    // Figma's first heading pill starts 104 units down, four units into the list.
    const listTop = top + 100;
    if (localeChanged || height !== this.height || scale !== this.scale || top !== this.top || bottom !== this.bottom) {
      this.height = height; this.scale = scale; this.top = top; this.bottom = bottom;
      this.background.height = height; this.title.y = top + 78;
      this.footer.y = height - bottom - 62;
      this.scroll.layout(listTop, this.footer.y - listTop, scale, this.positions.gems + gemSectionHeight + 2);
      this.input.set('back', {x: inlineX(390, 6, 54), y: this.footer.y + 4, width: 54, height: 54}, {label: t('Back to event'), activate: () => this.close()});
    }
    if (this.target) { this.scrollToSection(this.target); this.target = undefined; }
    else this.advanceTimeScroll(dt);
    const offset = -this.scroll.content.y;
    for (const group of this.groups) group.root.renderable = group.y + group.height >= offset && group.y <= offset + this.footer.y - listTop;
    if (this.bumpCards.length) {
      this.bump += dt;
      this.bumpCards.forEach((card, i) => card.scale.set(1 + .08 * Math.sin(Math.PI * Math.min(1, Math.max(0, (this.bump - i * .08) / .3))) ** 2));
      if (this.bump >= .3 + (this.bumpCards.length - 1) * .08) this.clearBump();
    }
  }
  destroy() {
    this.close(); this.abort.abort(); this.gems.destroy(); this.tickets?.destroy();
    this.tileInputs.forEach(input => input.destroy());
    this.input.destroy(); this.modal.destroy(); this.root.destroy({children: true});
  }
}

function fit(label: GameLabel, text: string, width: number) {
  if (label.text === text) return;
  label.text = text;
  label.scale.set(Math.min(1, width / Math.max(1, label.getLocalBounds().width)));
}

