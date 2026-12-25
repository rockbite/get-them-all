import { t, localeRevision } from '../../localization';
import { Container, type Renderer } from 'pixi.js';
import { RingFlyout } from '../RingFlyout';
import type { GameSession } from '../../game/GameSession';
import type { GemPackStore } from '../../platform/billing/GemPackStore';
import type { HudEffects } from '../../vfx/HudEffects';
import { giftBoxType } from '../../game/managers/ManagerEconomy';
import type { PackCheckout } from '../../platform/billing/CurrencyPackStore';
import type { StarterPackStore } from '../../platform/billing/StarterPackStore';
import { StarterPackHud } from './StarterPackHud';
import { TutorialFinger } from '../TutorialFinger';
import { HudInput } from '../HudInput';
import { HudModal } from '../HudModal';
import { ink, type HudKit } from '../HudKit';
import { HudTile, tileSize } from '../hud/HudTile';
import { hudColumns, type StackedTile } from '../hud/hudColumns';
import type { AdShop } from '../AdShop';
import type { TopBar } from '../TopBar';
import { BoxShopPage } from './BoxShopPage';
import { BoxPurchaseDialog } from './BoxPurchaseDialog';
import type { GameMarkerManager } from '../../game-markers/GameMarkerManager';
import { dailyCashMarker, shopMarkerProviders } from '../../game-markers/shopMarkers';
import { BoxRevealHud } from './BoxRevealHud';
import { PremiumStarterCelebration } from './PremiumStarterCelebration';

const giftHintDelay = 3;

/** A tile of the HUD's left column, read when the column stacks. */
function leftSlot(target: () => Container | undefined, height: () => number): StackedTile {
  return {
    get shown() { return !!target()?.visible; },
    get height() { return height(); },
    place: top => target()?.position.set(hudColumns.left, top),
  };
}

export class BoxShopHud {
  readonly root = new Container();
  readonly entries = new Container();
  readonly reveal: BoxRevealHud;
  readonly premiumPresentation = new Container();
  private celebration?: PremiumStarterCelebration;
  get holdingGoldenDoorReveal() { return !!this.celebration && !this.celebration.showingDoor; }
  get showingGoldenDoor() { return this.celebration?.showingDoor === true; }
  private readonly entry = new Container();
  private readonly input: HudInput;
  private readonly gift = new Container({ label: 'Free manager box' });
  private readonly shopTile: HudTile;
  private readonly giftTile: HudTile;
  private readonly giftIcon;
  private readonly starter?: StarterPackHud;
  private readonly giftFinger: TutorialFinger;
  private giftWait = 0;
  private readonly giftInput: HudInput;
  private giftError = false;
  private readonly page: BoxShopPage;
  private readonly product: BoxPurchaseDialog;
  private readonly confetti;
  private readonly flights;
  private layoutKey = '';
  readonly markerProviders;
  get open() {
    return !!this.celebration || this.page.root.visible || this.reveal.active || !!this.starter?.dialog.modal.open;
  }

  constructor(
    private readonly game: GameSession,
    private readonly kit: HudKit,
    renderer: Renderer,
    private readonly topbar: TopBar,
    fx: HudEffects,
    store?: GemPackStore,
    adShop?: AdShop, starterStore?: StarterPackStore, profitCheckout?: PackCheckout
  ) {
    this.input = new HudInput(this.entry);
    this.giftInput = new HudInput(this.gift);
    // HUD tile "Free gift box": a plain tile with the box, the FREE ribbon, the "!" alert and the count under FREE.
    this.giftTile = new HudTile(kit, 'plain');
    this.gift.addChild(this.giftTile.root);
    this.giftIcon = this.giftTile.setIcon('box-small-mini', 32);
    this.giftTile.setCorner('action');
    this.giftFinger = this.gift.addChild(new TutorialFinger(kit));
    this.gift.visible = false;
    this.confetti = fx.createLocalCue('confetti');
    this.flights = {
      cash: new RingFlyout(kit, topbar.cashIcon, 'cash'),
      gems: new RingFlyout(kit, topbar.gem, 'gems'),
      rings: new RingFlyout(kit, topbar.ring),
    };
    this.premiumPresentation.addChild(this.flights.cash.root, this.flights.gems.root, this.flights.rings.root);
    this.reveal = new BoxRevealHud(kit, renderer, game, this.flights.cash);
    this.product = new BoxPurchaseDialog(kit, game, (box) => {
      if (box) this.reveal.open(box.type, box.cards, () => {});
      this.celebratePurchase();
    }, () => this.openGemShop(), this.flights.cash);
    if (starterStore) this.starter = new StarterPackHud(kit, game, starterStore, this.celebratePurchase, this.flights.gems);
    this.page = new BoxShopPage(kit, topbar, game, this.flights, (type, source) => this.product.open(type, source), store, adShop, this.starter?.row, profitCheckout, this.celebratePurchase);
    this.entries.addChild(this.entry, this.gift);
    this.root.addChild(this.page.root, this.product.dialog.root);
    if (this.starter) {
      this.entries.addChild(this.starter.entry);
      this.root.addChild(this.starter.dialog.root);
    }
    // HUD tile "Shop": the orange shop tile with the flat shop symbol, 46 at (1, 1).
    this.shopTile = new HudTile(kit, 'shop', { alias: 'shop', extent: 46, tint: ink });
    this.entry.addChild(this.shopTile.root);
    this.markerProviders = shopMarkerProviders(game);
  }

  readonly celebratePurchase = () => {
    if (this.root.destroyed || this.confetti.root.destroyed || !this.open) return;
    const overlay = this.reveal.active ? this.reveal.root : this.premiumPresentation;
    overlay.addChild(this.confetti.root);
    this.confetti.play();
  };

  /** The shop entry and the daily cash row share the free daily cash badge. */
  bindMarkers(markers: GameMarkerManager) {
    const unbind = markers.subscribe(dailyCashMarker, count => this.shopTile.setCorner(count > 0 && 'action'));
    this.entry.once('destroyed', unbind);
    this.page.bindMarkers(markers);
  }

  openBoxes() { if (this.game.managerShopSectionsUnlocked) this.page.open('daily'); }
  openRingOffers() { if (this.game.shopUnlocked) this.page.open('rings'); }
  openCashOffers() { if (this.game.managerShopSectionsUnlocked) this.page.open('cash'); }

  close() { this.starter?.dialog.closeImmediately(); this.page.close(); }
  openRestrictedShop() { this.page.open('gems'); }
  openGemShop() { if (this.game.shopUnlocked) this.page.open('gems'); }

  /** The shop, gift and starter pack tiles of the HUD's left column. */
  readonly column = {
    shop: leftSlot(() => this.entry, () => tileSize),
    gift: leftSlot(() => this.gift, () => this.giftTile.height),
    starter: leftSlot(() => this.starter?.entry, () => this.starter?.tileHeight ?? tileSize),
  };

  update(dt: number, height: number, scale: number, top: number, bottom: number, blocked: boolean) {
    const unlocked = this.game.shopUnlocked;
    this.starter?.update(dt, height, top, bottom, unlocked && !blocked && !this.open);
    const receipt = this.game.pendingPremiumStarterReveal;
    if (receipt && receipt === this.game.data.premiumStarterReceipt && !blocked && !document.hidden &&
        !this.game.suspended && !this.reveal.active && (!HudModal.active || this.page.ownsTopModal)) {
      this.page.close();
      this.celebration = new PremiumStarterCelebration(this.kit, this.game, this.topbar, this.giftIcon,
        () => this.finishCelebration());
      this.premiumPresentation.addChildAt(this.celebration.root, 0);
      this.game.pendingPremiumStarterReveal = undefined;
    }
    this.celebration?.update(dt, height, top, bottom);
    this.entries.interactiveChildren = !blocked && !this.open;
    const gifts = this.game.inventory.availableGifts;
    const pending = gifts.length;
    const boxType = giftBoxType(gifts[0]);
    const key = [localeRevision(), scale, unlocked, pending, boxType, this.giftError].join('/');
    if (this.layoutKey !== key) {
      this.layoutKey = key;
      this.entry.visible = unlocked;
      this.gift.visible = unlocked && pending > 0;
      this.giftTile.setRibbon('free', t('FREE'), pending > 1 ? t('{count}×', { count: pending }) : undefined);
      this.giftTile.setName(this.giftError ? t('Retry') : undefined);
      this.kit.setIcon(this.giftIcon, 'box-'+boxType+'-mini', 32);
      this.giftInput.begin(scale);
      if (this.gift.visible) this.giftInput.set('open-manager-gift', { x: 0, y: 0, width: tileSize, height: this.giftTile.height }, {
        label: boxType === 'big' ? t('Big Manager Box') : t('Open free manager box'), press: down => { this.giftTile.root.y = down ? 2 : 0; },
        activate: () => this.openGift(),
      });
      this.giftInput.end();
      this.input.begin(scale);
      if (unlocked)
        this.input.set(
          'box-shop',
          { x: 0, y: 0, width: tileSize, height: tileSize },
          {
            label: t('Shop'),
            press: (down) => {
              this.shopTile.root.y = down ? 2 : 0;
            },
            activate: () => {
              this.page.open(this.game.managerShopSectionsUnlocked && this.game.inventory.dailyCash.step() === 'free' ? 'daily' : 'offers');
            },
          }
        );
      this.input.end();
    }
    const canOpenGift = this.gift.visible && this.entries.interactiveChildren && !HudModal.active;
    if (!this.gift.visible) this.giftWait = 0;
    else if (canOpenGift) this.giftWait += dt;
    if (this.gift.visible && (canOpenGift || this.giftFinger.visible) && (gifts[0] === 0 || this.giftWait >= giftHintDelay))
      this.giftFinger.pointAt(18, 22, dt);
    else this.giftFinger.visible = false;
    this.page.update(dt, height, scale, top, bottom);
    this.product.update(dt, height, top, bottom);
    this.reveal.update(dt, height, scale, top, bottom);
    this.confetti.root.position.set(195, height / 2);
    this.confetti.update(dt);
    this.flights.cash.update(dt);
    this.flights.gems.update(dt);
    this.flights.rings.update(dt);
  }
  private finishCelebration() {
    this.celebration?.destroy();
    this.celebration = undefined;
  }

  private openGift() {
    if (this.reveal.active) return;
    let gift;
    try { gift = this.game.inventory.openManagerGift(); }
    catch (error) {
      console.error('Manager gift could not be saved', error);
      this.giftError = true;
      return;
    }
    if (!gift) return;
    this.giftError = false;
    this.reveal.open(gift.type, gift.cards, () => {});
  }

  venueReward() {
    return this.game.venueReward;
  }
  destroy() {
    this.finishCelebration();
    this.starter?.destroy();
    this.giftInput.destroy();
    this.confetti.destroy();
    this.reveal.destroy();
    this.product.dialog.destroy();
    this.page.destroy();
    this.input.destroy();
  }
}
