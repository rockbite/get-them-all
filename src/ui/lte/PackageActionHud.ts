import { decoyGuide } from '../../lte/content/eventCastArt';
import type { EventDockLayout } from './eventDockLayout';
import { Raycaster, Vector2, type Camera } from 'three/webgpu';
import { activateWithSound } from '../../audio/GameSound';
import { actionText, packageText } from '../../lte/content/skinText';
import { currentLocale, t, localeRevision } from '../../localization';
import { rightToLeft } from '../../localization/direction';
import { detailCard, detailWell, detailY, eventDetail, heroGlow, sparkle } from '../boxes/OfferDetail';
import { shopGlow } from '../boxes/ShopTile';
import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { RewardedAds } from '../../app/RewardedAds';
import { captureCrash } from '../../platform/crash/CrashReporting';
import { formatRings } from '../../game-data/formatAmount';
import { BigNumber } from '../../game-data/BigNumber';
import type { EventEconomy } from '../../lte/economy/EventEconomy';
import type { PackageAction } from '../../lte/eventClass/PackageGameplay';
import { uniqueId } from '../../platform/UniqueId';
import type { TicketPackStore } from '../../platform/billing/TicketPackStore';
import { drawTicketAddition, InlineTicketCheckout } from '../TicketAddition';
import { rewardAction } from '../RewardAction';
import { HudInput } from '../HudInput';
import { dialogTitleY, HudKit, ink, muted, placeInline, shortOnDark } from '../HudKit';
import { EventDialog } from './EventDialog';
import { PackageActionCount } from './PackageActionCount';
import { watchPackageAction } from './watchPackageAction';
import { HudTile, tileSize } from '../hud/HudTile';

/**
 * Figma art that replaces a package's own icon shapes and packaged action icon, by event class. Published packages
 * keep sending those, so the art is chosen here. Figma "Art/event-offer-*" (🧩 Components & Assets, Art · 3D renders),
 * drawn on the HUD tile at the size and centre of "Event HUD · Up to date" (933:100397).
 */
const actionArt: Partial<Record<string, { alias: string; extent: number; x: number; y: number }>> = {
  'godzilla-evacuation': { alias: 'event-offer-strike', extent: 42, x: 25, y: 21 },
  'zombie-outbreak': { alias: 'event-offer-cure', extent: 34, x: 25, y: 23 },
  'the-great-flood': { alias: 'event-offer-pump', extent: 34, x: 24, y: 24 },
};

export class PackageActionHud {
  readonly root = new Container({ label: 'Package action' });
  readonly tile = new Container();
  private readonly face = this.tile.addChild(new Container());
  private readonly input = new HudInput(this.tile);
  private readonly panel: EventDialog;
  private readonly raycaster = new Raycaster();
  private readonly pointer = new Vector2();
  private locale = -1;
  private shown?: PackageAction;
  private hero?: Texture;
  private tileIcon?: Texture;
  private bonus?: BigNumber;
  private pending = false;
  private readonly tickets?: InlineTicketCheckout;
  previewNextOffer = false;
  private alive = true;
  private status?: 'dismissed' | 'unavailable';
  private signature = '';
  private countLabel?: PackageActionCount;
  constructor(
    private kit: HudKit,
    private economy: EventEconomy,
    private id: string,
    private ads: () => RewardedAds | undefined,
    private shop: () => void,
    private readonly header: () => Texture | undefined,
    store?: TicketPackStore,
    private readonly playableSkinHash?: string,
    private readonly portrait?: typeof import('../managers/ManagerArt').portrait,
  ) {
    this.panel = new EventDialog(kit, 'Event action');
    this.panel.cancel = () => { if (!this.pending && !this.tickets?.busy) this.close(); };
    this.root.addChild(this.panel.root);
    if (store) this.tickets = new InlineTicketCheckout(store, kit, this.panel.root, () => ads()?.ticketBalance);
    for (const [key, field] of [['action-art', 'hero'], ['action-icon', 'tileIcon']] as const) {
      const bytes = economy.content.installed?.assets.get(key);
      if (!bytes) continue;
      void createImageBitmap(new Blob([new Uint8Array(bytes)], {type: 'image/webp'})).then(bitmap => {
        if (!this.alive) { bitmap.close(); return; }
        this[field] = Texture.from(bitmap);
        this.locale = -1;
        this.signature = '';
      }).catch(captureCrash);
    }
  }
  get open() {
    return this.panel.dialog.modal.open;
  }
  close() {
    this.tickets?.close();
    this.panel.close();
    this.signature = '';
  }
  private icon(parent: Container, action: PackageAction, x: number, y: number, size = 48) {
    const drawn = actionArt[this.economy.content.skin.eventClass];
    if (drawn) {
      this.kit.icon(parent, drawn.alias, x + size / 2, y + size / 2, size, 0xffffff);
      return;
    }
    const icon = this.tileIcon ?? this.hero;
    if (action.useActionArt && icon) {
      const sprite = parent.addChild(new Sprite(icon));
      sprite.anchor.set(.5);
      sprite.position.set(x + size / 2, y + size / 2);
      sprite.scale.set(size * 46 / 48 / Math.max(icon.width, icon.height));
      return;
    }
    const art = parent.addChild(new Graphics());
    art.position.set(x, y);
    art.scale.set(size / 48);
    for (const shape of action.icon) art.poly([...shape.points]).fill(shape.color);
  }
  update(dt: number, height: number, top: number, bottom: number, dock: EventDockLayout, blocked: boolean) {
    this.tickets?.update(dt, top);
    const action = this.economy.packageAction;
    if (!action || this.economy.packageProgress.granted) {
      this.tile.visible = false;
      if (this.open) this.close();
      return;
    }
    if (this.open && (this.shown !== action || blocked)) this.close();
    this.tile.visible = true;
    this.tile.interactiveChildren = !blocked && !this.open;
    this.tile.position.set(dock.actionX, dock.actionY);
    if (this.shown !== action || this.locale !== localeRevision()) {
      this.locale = localeRevision();
      this.shown = action;
      this.face.removeChildren().forEach((child) => child.destroy({ children: true }));
      this.input.begin();
      // HUD tile "Strike" / "Cure" / "Pump": an Offer-2 tile at the top of the left column's offers
      // (docs/hud-widget-rules.md), with the event's art at its Figma size, or the package's 32-unit icon.
      const tile = new HudTile(this.kit, 'offer-2');
      this.face.addChild(tile.root);
      const art = actionArt[this.economy.content.skin.eventClass];
      if (art) tile.setIcon(art.alias, art.extent, art.x, art.y);
      else this.icon(tile.artLayer(), action, 8, 8, 32);
      this.input.set(
        'package-action',
        { x: 0, y: 0, width: tileSize, height: tileSize },
        {
          label: packageText(this.economy.content.skin, action.title),
          press: (down) => { this.face.y = down ? 2 : 0; },
          activate: () => this.show(action),
        },
      );
      this.input.end();
    }
    if (!blocked && this.previewNextOffer && import.meta.env.DEV) {
      this.previewNextOffer = false;
      this.show(action);
    }
    if (this.open) {
      this.draw(action);
      this.panel.layout(dt, height, top, bottom);
    }
  }
  fieldActionAt(x: number, y: number, camera: Camera, viewHeight: number) {
    const action = this.economy.packageAction;
    if (!this.tile.visible || !this.tile.interactiveChildren || this.open || this.economy.packageProgress.granted || !action) return;
    if (action.hitTestScreen) {
      if (!action.hitTestScreen(x, y, viewHeight)) return;
    } else {
      if (!action.hitTest) return;
      this.raycaster.setFromCamera(this.pointer.set(2 * x, -2 * y), camera);
      if (!action.hitTest(this.raycaster)) return;
    }
    return () => {
      if (this.alive && this.tile.visible && this.tile.interactiveChildren && !this.open && this.economy.packageAction === action && !this.economy.packageProgress.granted)
        activateWithSound(() => this.show(action), 'button');
    };
  }
  private show(action: PackageAction) {
    if (action.gemPrice) this.tickets?.open();
    this.status = undefined;
    this.signature = '';
    this.bonus = this.economy.quotePackageIncome();
    this.draw(action);
    this.panel.open();
  }
  private draw(action: PackageAction) {
    const videoOnly = action.gemPrice === undefined;
    const hero = action.header === 'event' ? this.header() : this.hero;
    const tender = rewardAction(videoOnly ? undefined : this.ads());
    const ready = !!this.ads()?.isReady('event-package-action', videoOnly);
    const price = action.gemPrice ? BigNumber.pool(action.gemPrice) : undefined;
    const affordable = !price || this.economy.model.wallets.gems.compareTo(price) >= 0;
    price?.free();
    const signature = [localeRevision(), hero?.uid, ready, tender.icon, this.tickets?.revision, affordable, this.pending, this.status].join('/');
    if (signature === this.signature) {
      this.countLabel?.update();
      return;
    }
    this.signature = signature;
    const p = this.panel;
    const skin = this.economy.content.skin;
    const status = this.status === 'dismissed' ? actionText(skin, action.videoDismissed ?? 'Finish the video to collect the reward.') :
      this.status === 'unavailable' ? t('Reward unavailable. Try again.') : this.pending ? t('Collecting...') : '';
    // Figma "Dialog · Strike" (33:9056): the title in the header, the art framed in a cream card in the tan well with
    // the description under it, the gold bonus card below, then the gem and video buttons.
    const { kit } = this, face = p.face;
    const imageHeight = hero ? 120 : 76;
    const cardTop = detailY(64), cardHeight = imageHeight + 38, cardBottom = cardTop + cardHeight;
    const bonusTop = cardBottom + 10, wellBottom = (this.bonus ? bonusTop + 62 : cardBottom) + 11;
    const buttonsY = wellBottom + 13 + (status ? 22 : 0);
    p.begin(buttonsY + 44 + 23);
    const title = kit.label(face, packageText(skin, action.title), eventDetail.centreX, dialogTitleY, 21, ink, 'black', .5);
    title.scale.set(Math.min(1, 216 / Math.max(1, title.width)));
    detailWell(kit, face, 53, wellBottom - detailY(53), eventDetail);
    detailCard(kit, face, 64, cardHeight, undefined, eventDetail);
    const { cardX, cardWidth, centreX } = eventDetail;
    const imageX = cardX + 6, imageY = cardTop + 6, imageWidth = cardWidth - 12;
    if (hero) {
      const scale = Math.max(imageWidth / hero.width, imageHeight / hero.height);
      const w = hero.width * scale, h = hero.height * scale;
      const image = p.image(hero, imageX + (imageWidth - w) / 2, imageY + (imageHeight - h) / 2, w, h)!;
      image.mask = face.addChild(new Graphics().roundRect(imageX, imageY, imageWidth, imageHeight, 6).fill(0xffffff));
      const guide = decoyGuide(skin);
      if (guide) this.portrait?.(face, guide.art, imageX + 29, imageY + imageHeight - 29, 52);
    } else {
      heroGlow(kit, face, centreX, imageY + imageHeight / 2);
      this.icon(face, action, centreX - 24, imageY + imageHeight / 2 - 24);
    }
    const captionY = imageY + imageHeight + 16;
    if (action.count) {
      this.countLabel = new PackageActionCount(kit, face, skin, action.count, captionY);
      this.countLabel.update();
    } else {
      this.countLabel = undefined;
      p.text(packageText(skin, action.description), centreX, captionY, 13, cardWidth - 20, true, ink);
    }
    if (this.bonus) {
      // Figma "Strike bonus": a gold card with a warm glow, the ring beside an uppercase caption over the amount.
      kit.panel(face, 'panel', cardX - 5, bonusTop - 5, cardWidth + 10, 72);
      face.addChild(new Graphics().roundRect(cardX, bonusTop, cardWidth, 62, 9.5).fill(0xffdb99));
      shopGlow(face, kit, centreX, bonusTop + 20, 0xffb948, 150, .55).height = 70;
      const ring = kit.icon(face, 'ring', 0, bonusTop + 31, 38);
      const caption = kit.label(face, actionText(skin, action.bonusLabel ?? 'Event reward').toLocaleUpperCase(currentLocale()),
        0, bonusTop + 17, 11, muted, true, 0);
      const amount = kit.label(face, '+' + formatRings(this.bonus), 0, bonusTop + 39, 26, ink, 'black', 0);
      const room = cardWidth - 110;
      for (const text of [caption, amount]) text.scale.set(Math.min(1, room / Math.max(1, text.width)));
      const textWidth = Math.max(caption.width, amount.width), groupWidth = 38 + 10 + textWidth;
      const left = centreX - groupWidth / 2, rtl = rightToLeft();
      ring.x = rtl ? left + groupWidth - 19 : left + 19;
      for (const text of [caption, amount]) {
        text.anchor.set(rtl ? 1 : 0, .5);
        text.x = rtl ? left + textWidth : left + 48;
      }
      sparkle(kit, face, cardX + 28, bonusTop + 15, 11);
      sparkle(kit, face, cardX + 257, bonusTop + 34.5, 12);
    }
    if (status) p.text(status, centreX, wellBottom + 13, 12, 304, false, muted);
    if (action.gemPrice) this.actionButton('gems', action.gemPrice, 21, buttonsY, this.pending || !!this.tickets?.busy, affordable, tender, () => {
      if (this.pending) return;
      if (!affordable) { this.close(); this.shop(); return; }
      if (this.economy.grantPackageAction(undefined, undefined, action.instance)) this.close();
    });
    this.actionButton('watch', t(ready ? tender.cost : 'Unavailable'), videoOnly ? centreX - 72 : 175, buttonsY,
      !ready || this.pending || !!this.tickets?.busy, true, tender, () => { void this.watch(action); });
    if (!videoOnly && this.tickets) p.height = drawTicketAddition(this.kit, p.face, p.dialog.input, this.tickets, 0, p.height, 340, this.pending);
    p.finish();
  }

  private actionButton(id: 'gems' | 'watch', title: string, x: number, y: number,
    disabled: boolean, affordable: boolean, tender: ReturnType<typeof rewardAction>, activate: () => void) {
    const p = this.panel, primary = id === 'gems';
    // Figma's 144 by 44 buttons: green clay with the gem price, yellow clay with the video, 17-unit black labels.
    const w = 144, h = 44;
    const control = this.kit.dialogButton(p.face, primary ? 'buy' : 'video', x, y, w, h, disabled);
    const color = disabled ? muted : affordable ? ink : shortOnDark;
    const icon = this.kit.icon(control.face, primary ? 'gem' : tender.icon, 0, 0,
      primary ? 21 : 23, primary || tender.icon === 'ad-ticket' ? 0xffffff : color);
    const label = this.kit.label(control.face, title, 0, 0, 17, color, 'black');
    label.scale.set(Math.min(1, (w - icon.width - 20) / Math.max(1, label.width)));
    placeInline([icon, label], x + w / 2, y + h / 2 - 2, 6, .5);
    p.dialog.input.set(id, {x, y, width: w, height: h}, {
      label: primary ? t('{amount} gems', { amount: title }) : title, disabled, press: control.press, activate,
    });
  }
  private async watch(action: PackageAction) {
    const ads = this.ads();
    if (this.pending || this.tickets?.busy || !ads?.isReady('event-package-action', action.gemPrice === undefined)) return;
    this.pending = true;
    try {
      const outcome = action.instance === undefined ? await ads.show('event-package-action', this.id,
        this.playableSkinHash ? {skinHash:this.playableSkinHash} : undefined) :
        await watchPackageAction(ads, this.id, action.instance, instance => this.economy.reservePackageAction(instance), !!action.gemPrice, this.playableSkinHash);
      if (!this.alive) return;
      if (this.economy.packageAction !== action) return;
      if (outcome === 'granted' || (outcome === 'rewarded' && this.economy.grantPackageAction(uniqueId())))
        this.close();
      else this.status = outcome === 'dismissed' ? 'dismissed' : 'unavailable';
    } catch {
      if (this.alive && this.economy.packageAction === action) this.status = 'unavailable';
    } finally {
      this.pending = false;
    }
  }
  destroy() {
    this.alive = false;
    this.tickets?.close();
    this.input.destroy();
    this.panel.destroy();
    this.hero?.destroy(true);
    this.tileIcon?.destroy(true);
    this.tile.destroy({ children: true });
    this.root.destroy({ children: true });
  }
}
