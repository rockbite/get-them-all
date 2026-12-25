import { inlineX } from '../../localization/direction';
import type { GameLabel } from '../GameLabel';
import { t, plural, localeRevision } from '../../localization';
import { Container } from 'pixi.js';
import { campaignBoxes, boxRules, offerPrice, offerTitle, type ShopOffer } from '../../game/boxes/BoxOffers';
import { cashPackIds } from '../../game/managers/ManagerEconomy';
import type { GameSession } from '../../game/GameSession';
import { formatRings } from '../../game-data/formatAmount';
import { HudModal } from '../HudModal';
import { HudInput } from '../HudInput';
import { HudKit, ink, placeInline, shortOnDark } from '../HudKit';
import { refreshCopy, refreshLabel } from './refreshCopy';
import { ownedChip, shopBack, shopBannerGap, shopBannerHeight, shopGlow, shopSectionGap, shopTile } from './ShopTile';
import { ShopScroll } from './ShopScroll';
import { RingShopSection, ringSectionY, ringSectionHeight, shopSectionHeading } from './RingShopSection';
import { RingOfferDialog } from './RingOfferDialog';
import type { PackCheckout } from '../../platform/billing/CurrencyPackStore';
import { PermanentProfitRow, permanentProfitRowHeight } from './PermanentProfitRow';
import { AdBreakOfferRow, adBreakOfferRowHeight } from './AdBreakOfferRow';
import { AdShopSection } from './AdShopSection';
import { GemPackSection, gemSectionHeight, shopStatus } from './GemPackSection';
import type { GemPackStore } from '../../platform/billing/GemPackStore';
import type { AdShop } from '../AdShop';
import type { GameMarkerManager } from '../../game-markers/GameMarkerManager';
import { DailyCashRow, dailyCashRowHeight } from './DailyCashRow';
import type { RingFlyout } from '../RingFlyout';
import type { TopBar } from '../TopBar';

const boxesSectionY = ringSectionY + ringSectionHeight;
const boxesTop = boxesSectionY + 41;
// The Daily cash row sits 14 below the 212-unit box cards, as on main.
const dailyCashY = boxesTop + 226;
const cashSectionY = dailyCashY + dailyCashRowHeight;
const cashSectionHeight = 204;
const gemSectionY = cashSectionY + cashSectionHeight;
const shopContentHeight = gemSectionY + gemSectionHeight;
const bumpDuration = .30;
const bumpStagger = .09;

export class BoxShopPage {
  readonly root = new Container({ label: 'Shop' });
  private readonly modal = new HudModal(this.root, () => this.close(), 'fullscreen');
  get ownsTopModal() { return this.modal === HudModal.top; }
  private readonly input: HudInput;
  private readonly scroll = new ShopScroll(shopContentHeight, false, (offset, height) => {
    // Until the opening scroll lands, the offset belongs to the previous visit.
    if (this.root.visible && this.managerSections.visible && this.targetY === undefined)
      this.daily.visibleIn(offset - this.headerHeight, height);
  });
  private readonly daily: DailyCashRow;
  private readonly rings: RingShopSection;
  private readonly ringOffer: RingOfferDialog;
  private readonly gems: GemPackSection;
  private readonly gemsY: number;
  private readonly offers = new Container();
  private readonly managerSections = new Container({ label: 'Manager offers' });
  private readonly ringSection = new Container({ label: 'Rings and boosts' });
  private readonly currencyPacks = new Container({ label: 'Currency packs' });
  private readonly permanentProfit: PermanentProfitRow;
  private readonly adBreakOffer?: AdBreakOfferRow;
  private get headerHeight() { return this.offers.y; }
  private readonly ads?: AdShopSection;
  private readonly title;
  private targetY?: number;
  private glideToTarget = false;
  private readonly prices: { offer: ShopOffer; label: GameLabel }[] = [];
  private readonly backs = new Map<ShopOffer, Container>();
  private revision = -1;
  private lastCash = '';
  private language = -1;
  private readonly tileInputs: HudInput[] = [];
  private readonly cashCards: Container[] = [];
  private bumpTime?: number;
  private readonly cashBalance;
  private readonly footer = new Container();
  private readonly background;
  private restoreBar?: () => void;
  private layoutKey = '';

  constructor(
    kit: HudKit,
    private readonly topbar: TopBar,
    private readonly game: GameSession,
    flights: Record<'cash' | 'gems' | 'rings', RingFlyout>,
    select: (type: ShopOffer, source: Container) => void,
    store?: GemPackStore,
    adShop?: AdShop,
    private readonly starterRow?: Container, profitCheckout?: PackCheckout, onPurchased?: () => void
  ) {
    this.root.visible = false;
    this.background = kit.rule(this.root, 0, 0, 390, 1, 0xf3eade);
    this.root.addChild(this.scroll.root, this.footer);
    const offers = this.scroll.content.addChild(this.offers);
    offers.addChild(this.ringSection, this.managerSections, this.currencyPacks);
    if (starterRow) {
      this.scroll.content.addChild(starterRow);
      starterRow.position.set(12, permanentProfitRowHeight + shopBannerGap);
    }
    this.title = kit.label(this.root, '', 195, 0, 25, ink, true, .5);
    refreshLabel(this.title, () => t('Shop'), 350);
    const tile = (parent: Container, id: ShopOffer, x: number, y: number, width: number, height: number, plate?: Parameters<typeof shopTile>[7]) => {
      const { card, back, buttonCenter, button } = shopTile(parent, kit, id, x, y, width, height, plate);
      this.backs.set(id, back);
      const gem = kit.icon(button.face, 'gem', 0, 0, 20, 0xffffff);
      const price = kit.label(button.face, formatRings(offerPrice(id)), 0, 0, 18, button.color, true);
      this.prices.push({ offer: id, label: price });
      placeInline([gem, price], width / 2, buttonCenter, 5, 0.5);
      const input = new HudInput(card);
      input.set('shop-' + id, { x: 0, y: 0, width, height }, {
        label: '', press: button.press, focus: () => this.scroll.reveal(this.headerHeight + y, height), activate: source => select(id, source)
      });
      refreshCopy(card, () => input.describe('shop-' + id, t('{offer}, {price} gems', {
        offer: offerTitle(id), price: formatRings(offerPrice(id)),
      })));
      this.tileInputs.push(input);
      return card;
    };
    const status = shopStatus(kit.label(this.footer, '', 221, 31, 13, ink, true, .5));
    this.permanentProfit = new PermanentProfitRow(this.scroll.content, kit, game.ringShop, profitCheckout, status,
      () => this.scroll.reveal(0, permanentProfitRowHeight), onPurchased);
    this.ringOffer = new RingOfferDialog(kit, game, status, () => this.open('gems'), flights.rings, onPurchased);
    this.rings = new RingShopSection(this.ringSection, kit, game, (id, origin) => {
      this.root.addChild(this.ringOffer.dialog.root);
      this.ringOffer.open(id, origin);
    },
      (y, height) => this.scroll.reveal(this.headerHeight + y, height));
    shopSectionHeading(this.managerSections, kit, boxesSectionY, () => t('Boxes'));
    // The Figma box card: title on top, the box on rays, its card count and a wide price button.
    campaignBoxes.forEach((id, i) => {
      const card = tile(this.managerSections, id, 15 + i * 188, boxesTop, 172, 212, { inset: 16, height: 44, bottom: 11 });
      const glow = card.addChild(new Container());
      glow.mask = kit.rule(card, 2, 2, 168, 150, 0xffffff);
      kit.icon(glow, 'shop-rays', 86, 80, 175, 0xffffff);
      card.addChildAt(glow, 1);
      kit.icon(card, 'box-' + id, 86, 86, 108, 0xffffff);
      refreshLabel(kit.label(card, '', 86, 18, 20, ink, 'black', 0.5), () => offerTitle(id), 160);
      refreshLabel(kit.label(card, '', 86, 145, 14, ink, false, 0.5),
        () => plural('{count} manager card', '{count} manager cards', boxRules[id].draws), 160);
    });
    this.daily = new DailyCashRow(this.managerSections, kit, game, adShop?.rewarded ?? (() => undefined), status,
      (y, height) => this.scroll.reveal(this.headerHeight + y, height), flights.cash);
    this.daily.layout(dailyCashY);
    // Figma: the owned cash sits in a cream chip at the end of the heading row, beside the narrower pill.
    shopSectionHeading(this.managerSections, kit, cashSectionY, () => t('Manager cash'), 132, undefined, 158);
    this.cashBalance = ownedChip(this.managerSections, kit, 'cash', cashSectionY + 2);
    cashPackIds.forEach((id, i) => {
      const card = tile(this.managerSections, id, 15 + i * 124, cashSectionY + 41, 114, 141);
      // Figma's soft orange glow: a blurred 34-unit #FFB948 disc behind the cash.
      shopGlow(this.backs.get(id)!, kit, 57, 41, 0xffb948);
      kit.icon(card, id, 57, 37, 52 + i * 8, 0xffffff);
      refreshLabel(kit.label(card, '', 57, 79, 17, ink, true, 0.5), () => offerTitle(id), 104);
      this.cashCards.push(card);
    });
    if (adShop?.pass) {
      this.adBreakOffer = new AdBreakOfferRow(kit, adShop.pass, (y, h) => this.scroll.reveal(y, h));
      this.scroll.content.addChild(this.adBreakOffer.root);
    }
    if (adShop?.tickets)
      this.ads = new AdShopSection(this.currencyPacks, this.root, kit, adShop.tickets, status, gemSectionY,
        (y, h) => this.scroll.reveal(this.headerHeight + this.currencyPacks.y + y, h), onPurchased);
    this.gemsY = gemSectionY + (this.ads?.height ?? 0);
    this.gems = new GemPackSection(this.currencyPacks, kit, store, status,
      (y, h) => this.scroll.reveal(this.headerHeight + this.currencyPacks.y + y, h), this.gemsY, (origin, amount) => {
      flights.gems.play(origin, amount);
      onPurchased?.();
    });
    kit.rule(this.footer, 0, 0, 390, 1, 0xd3c3b3);
    shopBack(this.footer, kit);
    this.input = new HudInput(this.root);
  }

  bindMarkers(markers: GameMarkerManager) { this.daily.bindMarkers(markers); }

  private updateManagerSections() {
    this.managerSections.visible = this.game.managerShopSectionsUnlocked;
    this.currencyPacks.y = this.managerSections.visible ? 0 : boxesSectionY - gemSectionY;
  }

  /** `daily` shows the boxes with the daily cash row beneath them. */
  open(section: 'offers' | 'rings' | 'cash' | 'gems' | 'daily' = 'offers') {
    this.updateManagerSections();
    if ((section === 'cash' || section === 'daily') && !this.managerSections.visible) section = 'offers';
    this.targetY = { offers: -1, cash: cashSectionY, rings: ringSectionY, daily: boxesSectionY,
      gems: this.gemsY + this.currencyPacks.y }[section];
    // The badge brings the player down past the paid offers to the free cash.
    this.glideToTarget = section === 'daily' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.layoutKey = '';
    if (this.modal.open) return;
    this.revision = -1;
    this.gems.open();
    this.permanentProfit.open();
    this.daily.open();
    this.ads?.open();
    if (section === 'cash' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) this.bumpTime = 0;
    this.restoreBar = this.topbar.attachToPage(this.root);
    this.modal.showModal();
    this.root.visible = true;
  }

  close() {
    if (!this.modal.open) return;
    this.ringOffer.dialog.closeImmediately();
    this.scroll.stop();
    this.ads?.close();
    this.gems.close();
    this.permanentProfit.close();
    this.daily.close();
    this.bumpTime = undefined;
    for (const card of this.cashCards) card.scale.set(1);
    this.restoreBar?.();
    this.restoreBar = undefined;
    this.root.visible = false;
    this.modal.close();
  }

  update(dt: number, height: number, scale: number, top: number, bottom: number) {
    if (!this.root.visible) return;
    this.updateManagerSections();
    this.scroll.update(dt);
    this.rings.update();
    this.permanentProfit.update();
    if (this.managerSections.visible) this.daily.update(dt);
    this.ringOffer.update(dt, height, top, bottom);
    if (this.bumpTime !== undefined) {
      const elapsed = this.bumpTime + dt;
      this.cashCards.forEach((card, index) => {
        const phase = Math.max(0, Math.min(1, (elapsed - index * bumpStagger) / bumpDuration));
        card.scale.set(1 + .09 * Math.sin(Math.PI * phase) ** 2);
      });
      this.bumpTime = elapsed < bumpDuration + bumpStagger * (this.cashCards.length - 1) ? elapsed : undefined;
    }
    if (this.revision !== this.game.upgradeRevision) {
      this.revision = this.game.upgradeRevision;
      for (const { label, offer } of this.prices) {
        label.tint = this.game.data.gems.lessThen(offerPrice(offer)) ? shortOnDark : ink;
      }
    }
    const cash = formatRings(this.game.data.cash);
    if (this.lastCash !== cash || this.language !== localeRevision()) {
      this.lastCash = cash;
      this.language = localeRevision();
      this.cashBalance.set(t('Owned: {amount}', { amount: cash }));
    }
    this.ads?.update(dt, this.game.adTicketBalance);
    // Figma: banners and the ad-break card 12 units apart, then the first heading 20 units below the last of them.
    let rowsBottom = this.starterRow?.visible ? this.starterRow.y + shopBannerHeight : permanentProfitRowHeight;
    this.adBreakOffer?.layout(rowsBottom + shopBannerGap);
    if (this.adBreakOffer?.root.visible) rowsBottom += adBreakOfferRowHeight;
    this.offers.y = rowsBottom + shopSectionGap;
    const key = [localeRevision(), height, scale, top, bottom, this.headerHeight, this.managerSections.visible].join('/');
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    this.background.height = height;
    this.title.y = top + 78;
    this.footer.y = height - bottom - 62;
    const start = top + 100; // Figma's first banner starts 104 units down; it sits 4 units into the scroll.
    this.scroll.layout(start, this.footer.y - start, scale, this.gemsY + this.currencyPacks.y + gemSectionHeight + this.headerHeight);
    if (this.targetY !== undefined) {
      const target = this.targetY < 0 ? 0 : this.targetY + this.headerHeight;
      this.targetY = undefined;
      if (this.glideToTarget) {
        this.scroll.scrollTo(0);
        this.scroll.glideTo(target);
      } else this.scroll.scrollTo(target);
    }
    this.input.begin(scale);
    this.input.set(
      'shop-back',
      { x: inlineX(390, 6, 54), y: this.footer.y + 4, width: 54, height: 54 },
      { label: t('Close shop'), activate: () => this.close() }
    );
    this.input.end();
  }

  destroy() {
    this.close();
    for (const input of this.tileInputs) input.destroy();
    this.adBreakOffer?.destroy();
    this.ads?.destroy();
    this.ringOffer.dialog.destroy();
    this.rings.destroy();
    this.permanentProfit.destroy();
    this.daily.destroy();
    this.gems.destroy();
    this.input.destroy();
    this.modal.destroy();
  }
}
