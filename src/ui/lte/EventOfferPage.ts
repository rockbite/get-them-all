import { inlineX, rightToLeft } from '../../localization/direction';
import type { LteOfferAnalytics } from '../../analytics/LteAnalytics';
import type { GameLabel } from '../GameLabel';
import type { EventOfferStore } from '../../platform/billing/EventOfferStore';
import type { StoreProduct } from '../../platform/billing/StoreAdapter';
import { currentLocale, localeRevision, t, type Message } from '../../localization';
import { currentMonsterSkin } from '../../lte/content/currentMonsterSkin';
import { skinName } from '../../lte/content/skinText';
import { Container, FillGradient, Graphics, type Sprite } from 'pixi.js';
import { formatPrice } from '../../game-data/formatAmount';
import type { EventEconomy } from '../../lte/economy/EventEconomy';
import type { EventReward, BoxOpening } from '../../lte/economy/EventReadModel';
import type { ClosingOfferColumn, OfferSummary } from '../../lte/economy/EventOffers';
import { closingSaleBackground, drawClosingOfferCards, drawClosingStars } from './ClosingOfferCards';
import { formatEventTime } from '../../lte/formatEventTime';
import { cream, HudKit, ink, itemTintOnPanel, muted, placeInline, shortOnDark } from '../HudKit';
import { drawWash, shopGlow } from '../boxes/ShopTile';
import { drawChip } from '../UpgradeCardControls';
import { HudInput } from '../HudInput';
import { HudModal } from '../HudModal';
import { portrait } from '../managers/ManagerArt';
import { offerBenefit, offerStation, offerTitle, rewardAppearance, type OfferDetail } from './offerCopy';
import { offerLayout, type OfferSlot } from './offerLayout';

/** Figma's event offer sky, made once. */
let skyFill: FillGradient | undefined;

export class EventOfferPage {
  readonly root = new Container({ label: 'Event sale', visible: false });
  private readonly modal = new HudModal(this.root, () => this.close(), 'fullscreen');
  private readonly background = this.root.addChild(new Graphics());
  private readonly stars = this.root.addChild(new Container({ label: 'Event sale stars' }));
  private starsHeight = 0;
  private readonly frame = this.root.addChild(new Container());
  private readonly art = this.frame.addChild(new Container());
  private readonly input = new HudInput(this.frame);
  private detail?: OfferDetail;
  private items: EventReward[] = [];
  private selected = 0;
  private generation = 0;
  private quote?: StoreProduct;
  private readonly pendingImpressions: { offer: OfferSummary; sku?: string }[] = [];
  private paying?: string;
  private closing?: ClosingOfferColumn[];
  private closingKey = '';
  private status?: Message;
  private time?: GameLabel;
  private timerBack?: Graphics;
  private timerClock?: Sprite;
  private height = 0;
  private layoutKey = '';
  private inventoryKey = '';
  private checkAt = 0;
  private second = -1;

  constructor(private kit: HudKit, private economy: EventEconomy, private now: () => number,
    private shop: () => void, private reveal: (receipt: BoxOpening) => void, private store?: EventOfferStore,
    private analytics?: LteOfferAnalytics) {}

  get open() { return this.modal.open; }

  show(id: string) {
    const detail = this.economy.offerDetail(id);
    if (!detail) return;
    if (detail.closing) { this.showClosing(); return; }
    this.economy.markOfferSeen(id);
    this.closing = undefined;
    this.detail = detail;
    this.setItems(detail);
    this.selected = 0;
    this.inventoryKey = this.inventory();
    this.openPage();
  }

  showClosing() {
    const columns = this.economy.closingOfferColumns();
    if (!columns.length) return;
    this.detail = undefined;
    this.closing = columns;
    this.openPage();
  }

  private openPage() {
    this.generation++;
    this.quote = undefined;
    this.status = undefined;
    this.paying = undefined;
    this.root.visible = true;
    this.modal.showModal();
    this.layoutKey = '';
    this.checkAt = 0;
    this.second = -1;
  }

  private setItems(detail: OfferDetail) {
    const items = [...detail.rewards, ...detail.possibleRewards];
    // In a crew pack the lead is the hero. Keep authored order within each group.
    if (!detail.possibleRewards.length) {
      const lead = offerStation(this.economy, detail)?.lead?.characterId;
      const order = (item: EventReward) => item.id && item.id === lead ? 0 : item.id ? 1 : 2;
      items.sort((a, b) => order(a) - order(b));
    }
    this.items = items;
  }

  close() {
    this.generation++;
    this.modal.close();
    this.root.visible = false;
    this.detail = undefined;
    this.closing = undefined;
  }

  private inventory() {
    const m = this.economy.model;
    return [m.wallets.blueCash.toSaveString(), m.wallets.gems.toSaveString(),
      ...m.managers.map(v => [v.level, v.cards].join('/')),
      ...m.stations.map(v => [v.card?.level, v.card?.cards, v.automation.state].join('/'))].join('|');
  }

  update(h: number, top: number, bottom: number) {
    const d = this.detail;
    const expires = this.closing?.[0]?.offer.expiresAtMs ?? d?.expiresAtMs;
    if (expires === undefined) return;
    const now = this.now();
    if (now >= expires) { this.close(); return; }
    if (this.closing && now >= this.checkAt) {
      this.checkAt = now + 500;
      void this.store?.refreshPrices(now);
      this.closing = this.economy.closingOfferColumns();
      if (!this.closing.length) { this.close(); return; }
      this.closingKey = this.closing.map(({offer, claimed}) =>
        [offer.id, claimed, this.store?.quote(this.economy, offer)?.priceLabel].join(':')).join('/');
    }
    if (d && now >= this.checkAt) {
      this.checkAt = now + 500;
      if (this.store && d.storeReference) {
        void this.store.refreshPrices(now);
        this.quote = this.store.quote(this.economy, d.id) ?? undefined;
      }
      const inventory = this.inventory();
      if (!this.paying && !this.economy.contextualOffers().some(offer => offer.id === d.id)) { this.close(); return; }
      if (!this.paying && inventory !== this.inventoryKey) {
        const updated = this.economy.offerDetail(d.id);
        if (!updated) { this.close(); return; }
        this.inventoryKey = inventory;
        this.detail = updated;
        this.setItems(updated);
        this.selected = Math.min(this.selected, this.items.length - 1);
        this.layoutKey = '';
      }
    }
    const key = [h, top, bottom, this.selected, this.closing ? this.closingKey : '', this.quote?.priceLabel, this.paying, this.status, localeRevision()].join('/');
    if (key !== this.layoutKey) {
      this.layoutKey = key;
      const scale = Math.min(1, (h - top - bottom) / (this.closing ? 600 : 740));
      this.frame.scale.set(scale);
      this.frame.position.set((390 - scale * 390) / 2, top);
      this.height = (h - top - bottom) / scale;
      this.background.clear().rect(0, 0, 390, h).fill(this.closing ? closingSaleBackground() : 0xfff6e8);
      this.stars.visible = !!this.closing;
      if (this.closing && this.starsHeight !== h) { this.starsHeight = h; drawClosingStars(this.kit, this.stars, 390, h); }
      this.pendingImpressions.length = 0;
      if (this.closing) this.drawClosing();
      else this.draw();
    }
    // Keep the exact prices drawn on the page until its controls are visible and uncovered.
    if (this.analytics && this.pendingImpressions.length && !document.hidden && this.input.available('close-sale')
        && this.analytics.canObserveOffers?.() !== false) {
      for (const { offer, sku } of this.pendingImpressions) this.analytics.offerShown(offer, sku);
      this.pendingImpressions.length = 0;
    }
    const seconds = Math.ceil((expires - now) / 1000);
    if (this.time && seconds !== this.second) {
      this.time.text = t('{time} left', { time: formatEventTime(seconds) });
      this.second = seconds;
      this.placeTimer();
    }
  }

  private text(parent: Container, value: string, x: number, y: number, size: number,
    width: number, color = ink, anchor = 0, bold: boolean | 'black' = true) {
    const edge = rightToLeft() ? 1 - anchor : anchor;
    const label = this.kit.label(parent, value, x + (edge - anchor) * width, y, size, color, bold, edge);
    label.scale.set(Math.min(1, width / Math.max(1, label.width)));
    return label;
  }

  private button(id: string, title: string, x: number, y: number, w: number, h: number,
    activate: () => void, tone: 'buy' | 'continue' | 'video' = 'continue', disabled = false, short = false) {
    const b = this.kit.dialogButton(this.art, tone, x, y, w, h, disabled);
    this.text(b.face, title, x + w / 2, y + (h - 4) / 2, tone === 'continue' ? 17 : 18, w - 24, short ? shortOnDark : b.color, .5,
      tone === 'continue' ? true : 'black');
    const label = id === 'close-sale' ? t('Close') : id === 'previous-rewards' ? t('Previous rewards')
      : id === 'next-rewards' ? t('Next rewards') : title;
    this.input.set(id, { x, y, width: w, height: h }, { label, disabled, press: b.press, activate });
  }

  /** Figma's reward pager: a round cream tile with a solid arrow, grayed when there is no page that way. */
  private pager(id: 'previous-rewards' | 'next-rewards', x: number, y: number, forward: boolean, disabled: boolean, activate: () => void) {
    const tile = this.art.addChild(new Container());
    tile.position.set(x, y);
    this.kit.pill(tile, -17, -17, 34, 34);
    const arrow = this.kit.icon(tile, 'arrow-right', 1, 0, 16, disabled ? 0xb3aaa1 : ink);
    if (!forward) { arrow.scale.x *= -1; arrow.x = -1; }
    this.input.set(id, { x: x - 24, y: y - 24, width: 48, height: 48 }, {
      label: id === 'previous-rewards' ? t('Previous rewards') : t('Next rewards'), disabled,
      press: down => { tile.y = y + (down ? 2 : 0); }, activate,
    });
  }

  /**
   * Figma "Contextual pack · Polished" (794:88421): a cream card with a warm glow behind its art, the station or
   * manager tag at the top corner and a pink-to-orange count badge overhanging the other; the selected card glows.
   */
  private card(s: OfferSlot, y: number) {
    const { index, width: w, height: h } = s, item = this.items[index];
    const x = inlineX(390, s.x);
    const a = rewardAppearance(this.economy, item);
    const box = this.art.addChild(new Container());
    box.position.set(x, y + s.y);
    box.angle = rightToLeft() ? -s.angle : s.angle;
    const left = -w / 2, top = -h / 2, rtl = rightToLeft();
    if (this.selected === index) {
      // Figma's 16-unit #FFB13D outer glow, as fading rims.
      const glow = box.addChild(new Graphics());
      for (const [grow, alpha] of [[11, .1], [8, .16], [5, .24], [2.5, .34]]) {
        glow.roundRect(left - grow, top - grow, w + grow * 2, h + grow * 2, 10 + grow).stroke({ color: 0xffb13d, width: 3.5, alpha });
      }
    }
    this.kit.panel(box, 'panel', left - 5, top - 5, w + 10, h + 10);
    shopGlow(box, this.kit, 0, -h * .1, 0xffb948, Math.min(w, h) * .95, .55);
    // Figma fills most of the card with the character above its name.
    if (a.portrait) portrait(box, a.portrait, 0, -h * .08, h * .62);
    else this.kit.icon(box, a.icon, 0, -h * .1, Math.min(w * .62, h * .42), 0xffffff);
    this.text(box, a.name, 0, h / 2 - 21, h > 150 ? 15 : 14, w - 8, ink, .5);
    const large = h > 165, small = h < 130;
    const tag = item.kind === 'station-card' ? 'station-renovations' : a.portrait ? 'people' : undefined;
    if (tag) {
      const size = large ? 26 : small ? 19 : 21, cx = rtl ? w / 2 - 5 - size / 2 : left + 5 + size / 2, cy = top + 4 + size / 2;
      box.addChild(new Graphics().circle(cx, cy + .8, size / 2).fill({ color: 0x000000, alpha: .12 })
        .circle(cx, cy, size / 2).fill(0xfdf3e8));
      this.kit.icon(box, tag, cx, cy, size * .7, itemTintOnPanel(tag));
    }
    const qty = '×' + formatPrice(item.amount);
    const badgeHeight = large ? 31 : small ? 21 : 25;
    const badge = this.kit.label(box, qty, 0, 0, large ? 24 : small ? 16 : 20, 0xffffff, 'shadow', .5);
    badge.scale.set(Math.min(1, (w - 30) / Math.max(1, badge.width)));
    const badgeWidth = Math.max(badgeHeight * 1.4, badge.width + badgeHeight * .7);
    const badgeX = rtl ? left - 2 : w / 2 + 2 - badgeWidth, badgeY = top - 4;
    const back = new Graphics().roundRect(badgeX, badgeY + 2, badgeWidth, badgeHeight, badgeHeight / 2).fill({ color: 0x4e2a44, alpha: .35 });
    box.addChildAt(back, box.getChildIndex(badge));
    box.addChildAt(drawWash(new Graphics(), badgeX, badgeY, badgeWidth, badgeHeight, badgeHeight / 2, 0xff4fa3, 0xff8a3d, true),
      box.getChildIndex(badge));
    badge.position.set(badgeX + badgeWidth / 2, badgeY + badgeHeight / 2 - 1);
    this.input.set('reward-' + index, { x: x + left, y: y + s.y + top, width: w, height: h },
      { label: a.name + ', ' + qty, activate: () => { this.selected = index; } });
  }

  /** Figma's event offer stage: the blue sky, rays, the skyline with the event's monster and the hazard tape below. */
  private drawStage(tape: number, heroY: number, dy: number) {
    const kit = this.kit, art = this.art, scale = this.frame.scale.x;
    const left = -this.frame.x / scale, width = 390 / scale, skyTop = -this.frame.y / scale;
    art.addChild(new Graphics()).rect(left, skyTop, width, tape - skyTop).fill(skyFill ??= new FillGradient({
      type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: 'local',
      colorStops: [{ offset: 0, color: '#1b55c2' }, { offset: .5, color: '#2e7fe8' }, { offset: 1, color: '#62b4fb' }] }));
    const stage = art.addChild(new Container());
    stage.mask = kit.rule(art, left, skyTop, width, tape - skyTop, 0xffffff);
    kit.icon(stage, 'shop-rays', 195, heroY, 792, 0xffffff).alpha = .32;
    shopGlow(stage, kit, 195, heroY, 0xffe27a, 300, .44);
    const far = kit.icon(stage, 'offer-skyline-far', 195, tape - 50, 390, 0xffffff);
    far.width = width; far.x = left + width / 2;
    if (this.economy.content.skin?.id === currentMonsterSkin.id) {
      const kaiju = kit.icon(stage, 'offer-kaiju', inlineX(390, 322), tape - 55, 120, 0xffffff);
      if (rightToLeft()) kaiju.scale.x *= -1;
    }
    const near = kit.icon(stage, 'offer-skyline-near', 195, tape - 30, 390, 0xffffff);
    near.width = width; near.x = left + width / 2;
    // Figma "Hazard tape": a 12-unit yellow band of dark slanted stripes with a hard shadow.
    const band = art.addChild(new Graphics()).rect(left, tape + 12, width, 3).fill({ color: 0x352f2a, alpha: .18 })
      .rect(left, tape, width, 12).fill(0xffc531);
    for (let x = Math.floor(left / 16) * 16; x < left + width; x += 16) band.poly([x, tape + 12, x + 8, tape, x + 14, tape, x + 6, tape + 12]);
    band.fill(0x352f2a);
    for (const [x, y, size, alpha] of [[352, 446, 10, .7], [70, 168, 9, .95], [318, 446, 13, .7], [86, 455, 11, .95], [352, 214, 18, .7], [40, 196, 14, .95]]) {
      kit.icon(stage, 'offer-sparkle', inlineX(390, x), y + dy, size * 1.3, 0xffffff).alpha = alpha;
    }
    for (const [x, y, size, angle] of [[22, 182, 22, 12], [28, 448, 30, -18]]) {
      kit.icon(stage, 'cash-blue', inlineX(390, x), y + dy, size, 0xffffff).angle = rightToLeft() ? -angle : angle;
    }
  }

  private draw() {
    const d = this.detail!, kit = this.kit, H = this.height;
    this.art.removeChildren().forEach(node => node.destroy({ children: true }));
    this.input.begin();
    this.second = -1;
    const artY = 109 + (H - 650) * .37, dy = artY - 181;
    const buttonY = H - 84, wellTop = buttonY - 157, tape = wellTop - 27;
    this.drawStage(tape, artY + 126, dy);
    // Figma: a dark translucent timer pill with yellow text at the top corner, and the cream close button.
    this.timerBack = this.art.addChild(new Graphics());
    this.timerClock = undefined;
    kit.icon(this.art, 'clock', inlineX(390, 33), 32, 16, 0xffe27a);
    this.time = kit.label(this.art, '', inlineX(390, 46), 32, 13, 0xffe27a, true, rightToLeft() ? 1 : 0);
    const closeX = inlineX(390, 356), close = this.art.addChild(new Container());
    close.position.set(closeX, 32);
    kit.art(close, 'close-button', 0, 0);
    this.input.set('close-sale', { x: closeX - 27, y: 5, width: 54, height: 54 },
      { label: t('Close'), press: down => { close.alpha = down ? .82 : 1; }, activate: () => this.close() });
    // Figma: the white title with a hard blue shadow, and a pale blue subtitle.
    const titleOffset = Math.min(16, (H - 650) * .095), title = offerTitle(this.economy, d);
    this.text(this.art, title, 195, 87 + titleOffset, 36, 361, 0x0e3a85, .5, 'black').alpha = .55;
    this.text(this.art, title, 195, 84 + titleOffset, 36, 361, 0xffffff, .5, 'black');
    const station = offerStation(this.economy, d)?.name;
    const subtitle = d.possibleRewards.length ? t('Receive {count} of these rewards', { count: d.drawCount }) :
      [station, skinName(this.economy.content.skin)].filter(Boolean).join(' · ');
    this.text(this.art, subtitle, 195, 123 + titleOffset, 16, 355, 0xd7ebff, .5);
    const layout = offerLayout(this.items.length, this.selected, this.items.findIndex(i => i.kind === 'blue-cash'));
    layout.slots.forEach(s => this.card(s, artY));
    const chipY = artY + 250;
    if (layout.chip >= 0) {
      // Figma "Pill · +250 blue cash": a cream 32-unit pill with a soft blue shadow under the cards.
      const item = this.items[layout.chip];
      const back = this.art.addChild(new Graphics());
      const amount = kit.label(this.art, t('+{amount} blue cash', { amount: formatPrice(item.amount) }), 0, chipY + 16, 15, ink, true);
      amount.scale.set(Math.min(1, 200 / Math.max(1, amount.width)));
      const w = Math.max(148, Math.round(amount.width + 48));
      back.roundRect(195 - w / 2, chipY + 3, w, 33, 13).fill({ color: 0x0b3478, alpha: .22 })
        .roundRect(195 - w / 2, chipY, w, 32, 13).fill(0xfdf3e8);
      const cash = kit.icon(this.art, 'cash-blue', 0, chipY + 16, 22, 0xffffff);
      placeInline([cash, amount], 195, chipY + 16, 4, .5);
      this.input.set('cash-chip', { x: 195 - w / 2, y: chipY - 6, width: w, height: 44 },
        { label: t('Blue cash details'), activate: () => { this.selected = layout.chip; } });
    }
    if (layout.pages > 1) {
      this.pager('previous-rewards', inlineX(390, 135), chipY + 16, rightToLeft(), layout.page === 0, () => { this.selected = (layout.page - 1) * 6; });
      this.text(this.art, (layout.page + 1) + ' / ' + layout.pages, 195, chipY + 16, 15, 64, 0xffffff, .5);
      this.pager('next-rewards', inlineX(390, 255), chipY + 16, !rightToLeft(), layout.page + 1 === layout.pages, () => { this.selected = (layout.page + 1) * 6; });
    }
    const item = this.items[this.selected];
    // Figma "Detail & purchase": a tan well holding the gold hero card, the yellow buy button below it.
    this.art.addChild(new Graphics()).roundRect(14, wellTop, 362, 145, 10).fill(0xe8ddd0);
    if (item) this.drawDetail(d, item, wellTop);
    const price = d.gems;
    const short = !!price && this.economy.model.wallets.gems.compareTo(price) < 0;
    if (this.status) this.text(this.art, t(this.status), 195, buttonY + 67, 13, 340, ink, .5);
    this.button('purchase', this.priceLabel(d, this.quote), 18, buttonY, 354, 52,
      () => this.purchase(d, this.quote), 'video', !!this.paying || (d.purchase === 'unavailable' && !this.quote), short);
    this.input.end();
    this.priced(d, this.quote);
  }

  /** The timer pill grows with its text: centred and plum on the sale page, navy at the top corner of a pack page. */
  private placeTimer() {
    if (!this.time || !this.timerBack) return;
    const w = Math.round(this.time.width + 43);
    if (this.closing && this.timerClock) {
      const x = 195 - w / 2, rtl = rightToLeft();
      this.timerBack.clear().roundRect(x, 92, w, 24, 12).fill({ color: 0x4e2a44, alpha: .45 });
      this.timerClock.x = rtl ? x + w - 19 : x + 19;
      this.time.x = rtl ? x + w - 32 : x + 32;
      return;
    }
    const x = inlineX(390, 14, w);
    this.timerBack.clear().roundRect(x, 20, w, 24, 12).fill({ color: 0x0e2f6e, alpha: .45 });
  }

  /** The selected reward on the gold hero card: its tile, name and level, the gain, the reason and the upgrade cost. */
  private drawDetail(d: OfferDetail, item: EventReward, wellTop: number) {
    const kit = this.kit, art = this.art, top = wellTop + 10, rtl = rightToLeft();
    const info = offerBenefit(this.economy, d, item, d.possibleRewards.includes(item));
    const a = rewardAppearance(this.economy, item);
    kit.panel(art, 'panel', 19, top - 5, 352, 135);
    art.addChild(new Graphics()).roundRect(24, top, 342, 125, 10).fill(0xffdb99);
    const tileX = inlineX(390, 36, 78);
    kit.panel(art, 'panel', tileX - 5, top + 19, 88, 88);
    if (a.portrait) portrait(art, a.portrait, tileX + 39, top + 52, 56);
    else kit.icon(art, a.icon, tileX + 39, top + 52, 44, 0xffffff);
    this.text(art, '×' + formatPrice(item.amount), tileX + 39, top + 91, 13, 70, ink, .5);
    kit.icon(art, 'offer-sparkle', inlineX(390, 111), top + 26, 16, 0xffffff);
    const textX = 124, room = 230;
    const pillBack = art.addChild(new Graphics());
    const level = kit.label(art, info.level, 0, top + 21, 12, ink, true, .5);
    level.scale.set(Math.min(1, 140 / Math.max(1, level.width)));
    const pillWidth = Math.round(level.width + 18), pillX = inlineX(390, 354 - pillWidth, pillWidth);
    drawChip(pillBack, pillX, top + 11, pillWidth, 20);
    level.x = pillX + pillWidth / 2;
    this.text(art, info.title, textX, top + 21, 21, room - pillWidth - 8, ink, 0, 'black');
    const gain = /^(\S+×) (.*)$/.exec(info.headline);
    if (gain && !rtl) {
      const number = this.text(art, gain[1], textX, top + 47, 24, 80, 0xf2831f, 0, 'black');
      this.text(art, gain[2], textX + number.width + 5, top + 48, 17, room - number.width - 5, ink, 0, 'black');
    } else this.text(art, info.headline, textX, top + 47, 19, room, ink, 0, 'black');
    const reason = kit.label(art, info.reason, inlineX(390, textX), top + 62, 12, 0x6e5e50, true, rtl ? 1 : 0);
    reason.style.wordWrap = true; reason.style.wordWrapWidth = room; reason.style.lineHeight = 14; reason.anchor.y = 0;
    const reasonRoom = info.price || info.cost ? 30 : 52;
    if (reason.height > reasonRoom) reason.scale.set(reasonRoom / reason.height);
    if (info.price) {
      const caption = this.text(art, t('Upgrade cost').toLocaleUpperCase(currentLocale()), textX, top + 104, 12, 100, muted, 0);
      const chips = [
        { icon: 'manager-cards', text: formatPrice(info.price.cards) },
        { icon: 'cash-blue', text: formatPrice(info.price.cash) },
      ];
      let at = textX + caption.width + 6;
      for (const chip of chips) {
        const back = art.addChild(new Graphics());
        const glyph = kit.icon(art, chip.icon, 0, top + 104, 15, 0xffffff);
        const label = kit.label(art, chip.text, 0, top + 104, 12, ink, true);
        label.scale.set(Math.min(1, 70 / Math.max(1, label.width)));
        const w = Math.round(7 + 15 + 4 + label.width + 8), x = inlineX(390, at, w);
        drawChip(back, x, top + 93, w, 22);
        placeInline([glyph, label], x + w / 2, top + 104, 4, .5);
        at += w + 6;
      }
    } else if (info.cost) this.text(art, info.cost, textX, top + 104, 12, room, muted, 0);
  }

  private drawClosing() {
    this.art.removeChildren().forEach(node => node.destroy({ children: true }));
    this.input.begin();
    this.second = -1;
    // Figma 740:87115: the pink "Final day" badge, the white title with a plum shadow and the plum timer pill.
    const kit = this.kit, badge = kit.label(this.art, t('Final day').toLocaleUpperCase(currentLocale()), 195, 31, 12, 0xffffff, 'shadow', .5);
    badge.scale.set(Math.min(1, 140 / Math.max(1, badge.width)));
    const badgeWidth = Math.max(88, Math.round(badge.width + 24));
    this.art.addChildAt(new Graphics().roundRect(195 - badgeWidth / 2, 24, badgeWidth, 20, 10).fill({ color: 0x4e2a44, alpha: .35 }),
      this.art.getChildIndex(badge));
    this.art.addChildAt(drawWash(new Graphics(), 195 - badgeWidth / 2, 22, badgeWidth, 20, 10, 0xff4fa3, 0xff8a3d, true), this.art.getChildIndex(badge));
    for (const [offset, color, alpha] of [[3, 0x4e2a44, .85], [0, 0xffffff, 1]] as const) {
      const title = kit.label(this.art, t('Event Sale'), 195, 66 + offset, 30, color, true, .5);
      title.scale.set(Math.min(1, 280 / Math.max(1, title.width)));
      title.alpha = alpha;
    }
    this.timerBack = this.art.addChild(new Graphics());
    this.timerClock = kit.icon(this.art, 'clock', 0, 104, 16, 0xffe27a);
    this.time = kit.label(this.art, '', 0, 104, 13, 0xffe27a, true, rightToLeft() ? 1 : 0);
    const closeX = inlineX(390, 359), close = this.art.addChild(new Container());
    close.position.set(closeX, 30);
    this.kit.art(close, 'close-button', 0, 0);
    this.input.set('close-sale', { x: closeX - 27, y: 3, width: 54, height: 54 },
      { label: t('Close'), press: down => { close.alpha = down ? .82 : 1; }, activate: () => this.close() });
    const cards = this.closing!.map(column => {
      const quote = this.store?.quote(this.economy, column.offer) ?? undefined;
      const unavailable = column.offer.purchase === 'unavailable' && !quote;
      return { ...column, quote, buttonLabel: unavailable && this.paying !== column.offer.id ? t('Unavailable') : this.priceLabel(column.offer, quote),
        disabled: !!this.paying || column.claimed || unavailable };
    });
    drawClosingOfferCards(this.kit, this.art, this.input, cards, this.economy, this.height, id => {
      const card = cards.find(c => c.offer.id === id);
      if (card && !card.disabled) this.purchase(card.offer, card.quote);
    });
    if (this.status) this.text(this.art, t(this.status), 195, this.height - 26, 14, 370, cream, .5);
    this.input.end();
    for (const card of cards) if (!card.disabled) this.priced(card.offer, card.quote);
  }

  private priced(offer: OfferSummary, quote?: StoreProduct) {
    if (this.analytics && !this.paying && offer.purchase !== 'test' && (offer.gems || quote))
      this.pendingImpressions.push({ offer, sku: quote?.productId });
  }

  private priceLabel(offer: OfferSummary, quote?: StoreProduct) {
    if (this.paying === offer.id) return t('Waiting for purchase confirmation.');
    if (offer.gems) return t('Buy pack · {amount} gems', { amount: formatPrice(offer.gems) });
    if (quote) return t('Buy · {price}', { price: quote.priceLabel });
    return offer.purchase === 'test' ? t('Test purchase') : t('Store unavailable');
  }

  private purchase(offer: OfferSummary, quote?: StoreProduct) {
    if (this.paying) return;
    if (offer.gems && this.economy.model.wallets.gems.compareTo(offer.gems) < 0) {
      this.close();
      this.shop();
      return;
    }
    if (quote && this.store) {
      this.paying = offer.id;
      this.status = undefined;
      const generation = this.generation;
      void this.store.buy(this.economy, offer.id, quote, this.analytics?.offerRef(offer.id)).then(result => {
        if (generation !== this.generation) return;
        if (typeof result === 'string') this.status = result;
        else { this.close(); this.reveal(result); }
      }).catch(() => {
        if (generation === this.generation) this.status = 'Purchase unconfirmed. Try again later.';
      }).finally(() => { if (generation === this.generation) this.paying = undefined; });
      return;
    }
    if (offer.gems) this.analytics?.gemOfferTap(offer);
    const receipt = this.economy.buyContextualOffer(offer.id);
    if (receipt) {
      if (offer.gems) this.analytics?.gemOfferPurchased(offer);
      this.close();
      this.reveal(receipt);
    }
  }
  destroy() { this.generation++; this.modal.destroy(); this.input.destroy(); this.root.destroy({children:true}); }
}
