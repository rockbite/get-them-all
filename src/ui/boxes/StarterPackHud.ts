import { Container, Graphics } from 'pixi.js';
import type { GameSession } from '../../game/GameSession';
import { premiumStarterPack, starterPack } from '../../game/boxes/StarterPack';
import { boxRules } from '../../game/boxes/BoxOffers';
import { BigNumber } from '../../game-data/BigNumber';
import { managerCard } from '../../game/managers/ManagerEconomy';
import { currentLocale, localeRevision, plural, t, type Message } from '../../localization';
import { inlineX, rightToLeft } from '../../localization/direction';
import { formatEventTime } from '../../lte/formatEventTime';
import type { StarterPackStore } from '../../platform/billing/StarterPackStore';
import type { RingFlyout } from '../RingFlyout';
import { playResourceSound } from '../../audio/ResourceSound';
import { HudKit, dialogTitleY, ink, muted, placeInline } from '../HudKit';
import { optionCard } from '../AdBreakChoice';
import {
  buttonHeight, buttonWidth, buttonX, cardWidth, cardX, centreX, closeX, cornerBadge, detailHeight, detailWell, detailWidth, detailY, heroGlow, heroRays, infoPill, sparkle,
} from './OfferDetail';
import { HudDialog } from '../HudDialog';
import { HudInput } from '../HudInput';
import { HudModal } from '../HudModal';
import { percent, portrait } from '../managers/ManagerArt';
import { HudTile, tileSize } from '../hud/HudTile';
import type { GameLabel } from '../GameLabel';
import { drawPremiumStarterOffer, drawStarterChooser, premiumDialogWidth } from './PremiumStarterDialog';
import { shopBannerHeight } from './ShopTile';

const width = detailWidth,
  rowWidth = 366,
  rowHeight = shopBannerHeight;
const recruit = managerCard(
  { managers: { [starterPack.manager]: { level: 1, cards: 0 } }, cash: BigNumber.ZERO },
  starterPack.manager,
);
const odds = () => ({ chance: percent(recruit.abilityValue), multiple: 6 });
const gems = starterPack.gems.toIntegerString();

export class StarterPackHud {
  readonly entry = new Container({ visible: false });
  readonly row = new Container({ visible: false });
  readonly dialog: HudDialog;
  private readonly tileInput: HudInput;
  private readonly rowInput: HudInput;
  private readonly rowArt = new Container();
  private readonly tileArt = new Container();
  private readonly tile: HudTile;
  private rowClock?: GameLabel;
  private dialogClock?: GameLabel;
  /** Re-centres the classic offer's timer under the title after its text changes. */
  private clockPlace?: () => void;
  private appearance = '';
  private clockSecond = -1;
  private fareBadge?: Container;
  private fareTime = 0;
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  private height = 406;
  private dialogWidth = width;
  private receipt = false;
  private dialogFromShop = false;
  private feedback?: Message;
  private alive = true;
  private introductionRetryAt = 0;

  constructor(
    private readonly kit: HudKit,
    private readonly game: GameSession,
    private readonly store: StarterPackStore,
    private readonly onShopPurchase: () => void,
    private readonly gemFlight: RingFlyout,
  ) {
    this.dialog = new HudDialog(kit, t('Starter Pack'), 0.53, () => this.dialog.close());
    this.row.addChild(this.rowArt);
    this.rowInput = new HudInput(this.row);
    // HUD tile "Starter pack": an offer tile with the 48-unit starter art, sparkles and its timer.
    const tile = this.tile = new HudTile(kit, 'offer');
    this.entry.addChild(tile.root);
    tile.artLayer().addChild(this.tileArt);
    tile.setStatus({ kind: 'timer', text: '' });
    this.tileInput = new HudInput(this.entry);
    this.tileInput.set(
      'starter-pack-hud',
      { x: 0, y: 0, width: tileSize, height: tile.height },
      { label: t('Starter Pack'), press: down => { tile.root.y = down ? 2 : 0; }, activate: source => this.show(source) },
    );
  }

  private label(parent: Container, text: string, x: number, y: number, size: number, space: number, color = ink) {
    const label = this.kit.label(parent, text, x, y, size, color, true, 0.5);
    this.fit(label, space);
    return label;
  }

  private leading(parent: Container, text: string, x: number, y: number, size: number, space: number, color = ink) {
    const label = this.label(parent, text, x, y, size, space, color);
    label.anchor.x = rightToLeft() ? 1 : 0;
    return label;
  }

  /** A start-aligned title in the Black weight. */
  private heading(parent: Container, text: string, x: number, y: number, size: number, space: number) {
    const label = this.kit.label(parent, text, x, y, size, ink, 'black', rightToLeft() ? 1 : 0);
    this.fit(label, space);
    return label;
  }

  private fit(label: GameLabel, width: number) {
    label.scale.set(Math.min(1, width / Math.max(1, label.getLocalBounds().width)));
  }

  private get claimed() {
    return !!(this.game.data.premiumStarterReceipt || this.game.data.starterPackReceipt);
  }

  /** Column height of the HUD tile, with its timer. */
  get tileHeight() { return this.tile.height; }

  private get offerTitle() {
    if (this.store.variant === 'undecided') return t('Choose your pack');
    return this.store.variant === 'premium' ? t('Premium Pack') : t('Starter Pack');
  }

  private get quoted() {
    if (this.store.variant === 'undecided') return !!this.store.price && !!this.store.premiumPrice;
    return !!(this.store.variant === 'premium' ? this.store.premiumPrice : this.store.price);
  }

  private show(source?: Container, fromShop = false) {
    if (this.claimed || !this.quoted || Date.now() >= this.store.endsAt) return;
    this.dialogFromShop = fromShop;
    this.receipt = false;
    this.feedback = undefined;
    this.drawDialog();
    this.dialog.open(source);
  }

  private choose(variant: 'classic' | 'premium') {
    try {
      if (this.store.choose(variant)) {
        this.feedback = undefined;
        this.drawDialog();
        this.dialog.revealPage();
        return;
      }
    } catch (error) {
      console.warn('Starter pack choice could not be saved', error);
    }
    // Expiry or a targeting change may replace the chooser during the tap.
    this.feedback = this.store.variant === 'undecided' ? 'Could not save your choice. Please try again.' : undefined;
    this.drawDialog();
  }

  private async buy(source: Container, variant: 'classic' | 'premium', displayedPrice: string | undefined) {
    const price = variant === 'premium' ? this.store.premiumPrice : this.store.price;
    if (this.store.busy || this.claimed || this.store.variant !== variant || !price || price !== displayedPrice) return;
    const fromShop = !this.dialog.modal.open;
    const shopPurchase = fromShop || this.dialogFromShop;

    this.feedback = await this.store.buy(variant);
    if (!this.alive) return;
    if (shopPurchase && !this.feedback && this.claimed) this.onShopPurchase();
    // The verified premium grant opens its own venue presentation, including on delayed confirmation.
    if (this.game.data.premiumStarterReceipt) {
      this.dialog.closeImmediately();
      return;
    }
    this.receipt = !!this.game.data.starterPackReceipt;
    if (this.receipt) {
      if (!this.feedback && !source.destroyed) this.gemFlight.play(source, starterPack.gems);
      playResourceSound('boxes', 'collect');
      playResourceSound('managerCards', 'collect');
    }
    this.drawDialog();
    if (!this.dialog.modal.open && (this.receipt || (fromShop && this.row.visible))) this.dialog.open(source);
  }

  private drawTile() {
    const { kit, tileArt: art, store } = this;
    for (const child of art.removeChildren()) child.destroy({ children: true });
    // Figma Art/starter-pack: the manager 43 high at (3, 1) and the box 23 at (21, 29).
    if (store.variant === 'undecided') {
      kit.icon(art, 'premium-mystery', 24, 22, 36, 0xffffff);
    } else {
      const premium = store.variant === 'premium';
      portrait(art, premium ? premiumStarterPack.manager : starterPack.manager, 24, 24, 44);
      kit.icon(art, premium ? 'premium-door' : 'box-big-mini', inlineX(tileSize, 34), 37, premium ? 21 : 18, 0xffffff);
    }
  }

  /** A cream reward tile with its art and a short caption, as on the Figma starter banner. */
  /** Figma's payload tile: a flat 40-unit cream square with the 28-unit icon at the top and its caption inside the bottom. */
  private rewardTile(parent: Container, x: number, icon: string, caption: string) {
    parent.addChild(new Graphics().roundRect(x, 48, 40, 40, 10).fill(0xfdf3e8));
    this.kit.icon(parent, icon, x + 20, 64, 28, 0xffffff);
    this.label(parent, caption, x + 20, 81.5, 10, 38);
  }

  /** The Figma offer banner: art on rays over the cream top, details at the right, the title and price on the strip. */
  private drawRow() {
    const { kit, rowArt: art, rowInput: input } = this;
    for (const child of art.removeChildren()) child.destroy({ children: true });
    const x = (v: number) => inlineX(rowWidth, v);
    kit.panel(art, 'banner', -4, -4, rowWidth + 8, rowHeight + 8);
    const variant = this.store.variant;
    const premium = variant === 'premium';
    const scene = art.addChild(new Container());
    scene.mask = kit.rule(art, 1, 1, rowWidth - 2, 95, 0xffffff);
    kit.icon(scene, 'shop-rays', x(78), 65.7, 190, 0xffffff);
    const titleRoom = 205;
    if (variant === 'classic') {
      portrait(scene, starterPack.manager, x(77), 55, 100);
      this.heading(art, t('President'), x(181), 18, 18, 172);
      this.fit(kit.label(art, t('{chance} chance for {multiple}× walker value', odds()), x(181), 34, 11, ink, false, rightToLeft() ? 1 : 0), 172);
      this.rewardTile(art, x(182) - (rightToLeft() ? 40 : 0), 'box-big-mini', t('Big box'));
      this.rewardTile(art, x(230) - (rightToLeft() ? 40 : 0), 'gem', t('{amount} gems', { amount: gems }));
      this.heading(art, t('Starter Pack') + ' · ' + t('Legendary'), x(12), 121, 18, titleRoom);
    } else if (premium) {
      portrait(scene, premiumStarterPack.manager, x(72), 52, 92);
      kit.icon(scene, 'premium-door', x(104), 70, 40, 0xffffff);
      this.heading(art, t('Nasser'), x(181), 34, 18, 172);
      this.leading(art, t('Golden Door'), x(181), 58, 15, 172);
      this.heading(art, t('Premium Pack'), x(12), 121, 18, titleRoom);
    } else {
      kit.icon(scene, 'premium-mystery', x(85), 48, 80, 0xffffff);
      this.heading(art, t('Choose your pack'), x(12), 121, 18, titleRoom);
    }
    const bx = inlineX(rowWidth, 230, 124);
    const button = kit.dialogButton(art, 'buy', bx, 99, 124, 42, this.store.busy);
    const price = premium ? this.store.premiumPrice : this.store.price;
    const action = variant === 'undecided' ? t('Choose') : price ?? '';
    this.fit(kit.label(button.face, action, bx + 62, 117, 20, button.color, 'black', .5), 108);
    const chip = new Graphics().roundRect(0, 0, 58, 14, 7).fill({ color: ink, alpha: .33 });
    chip.position.set(inlineX(rowWidth, 3, 58), 3);
    art.addChild(chip);
    kit.icon(art, 'clock', x(12.5), 10, 11, 0xffffff);
    this.rowClock = kit.label(art, '', x(39.5), 10, 11, 0xffffff, 'shadow', .5);
    input.set(
      'starter-pack-shop-buy',
      variant === 'classic' ? { x: bx - 2, y: 96, width: 128, height: 50 } : { x: 0, y: 0, width: rowWidth, height: rowHeight },
      {
        label: variant === 'classic' ? t('Get starter pack · {price}', { price: action }) :
          premium ? t('{offer} · {price}', { offer: this.offerTitle, price: action }) : this.offerTitle,
        disabled: this.store.busy,
        press: button.press,
        activate: source => variant === 'classic' ? void this.buy(source, 'classic', price) : this.show(source, true),
      },
    );
  }

  private drawDialog() {
    const { kit, dialog } = this,
      { face, input } = dialog;
    for (const child of face.removeChildren()) child.destroy({ children: true });
    input.begin();
    dialog.root.label = this.offerTitle;
    this.dialogClock = undefined;
    this.clockPlace = undefined;
    this.fareBadge = undefined;
    this.clockSecond = -1;
    this.dialogWidth = this.store.variant === 'classic' ? width : premiumDialogWidth;
    if (this.store.variant === 'undecided') {
      this.height = drawStarterChooser(kit, dialog, this.store.price ?? '', this.store.premiumPrice ?? '',
        this.feedback, variant => this.choose(variant));
      this.drawPremiumClock();
      input.end();
      return;
    }
    if (this.store.variant === 'premium') {
      const price = this.store.premiumPrice;
      this.height = drawPremiumStarterOffer(kit, dialog, price, this.store.busy,
        this.feedback, source => void this.buy(source, 'premium', price));
      if (!this.receipt) this.drawPremiumClock();
      input.end();
      return;
    }
    // Figma "Dialog · Starter pack" and "Dialog · President recruited": a tan well with a warm hero card and two
    // reward cards, the orange action below.
    const x = (v: number) => inlineX(width, v), upper = (text: string) => text.toLocaleUpperCase(currentLocale());
    const receipt = this.receipt;
    this.height = detailHeight(receipt ? 453 : 451);
    kit.dialogPanel(face, 0, width, this.height, receipt ? t('{name} recruited!', { name: t('President') }) : t('Starter Pack'));
    const heroTop = receipt ? 68 : 70, heroHeight = receipt ? 190 : 164, rewardsTop = heroTop + heroHeight + 10;
    const rewardHeight = receipt ? 93 : 97;
    detailWell(kit, face, heroTop - 12, rewardsTop + rewardHeight + 12 - (heroTop - 12));
    optionCard(kit, face, cardX, detailY(heroTop), cardWidth, heroHeight, true);
    if (receipt) {
      heroGlow(kit, face, centreX, detailY(132));
      portrait(face, starterPack.manager, centreX, detailY(142), 120);
      sparkle(kit, face, centreX - 85, detailY(106), 16);
      sparkle(kit, face, centreX + 85.5, detailY(124.5), 13);
      sparkle(kit, face, centreX + 58.5, detailY(185.5), 11);
      sparkle(kit, face, centreX - 61.5, detailY(177.5), 11);
      this.fit(kit.label(face, upper(t('Legendary manager')), centreX, detailY(211), 11, muted, true, .5), cardWidth - 24);
      this.fit(kit.label(face, t('President'), centreX, detailY(232), 22, ink, 'black', .5), cardWidth - 24);
    } else {
      const timer = face.addChild(new Container());
      this.dialogClock = this.kit.label(timer, '', 0, 0, 12, ink, true);
      const clockIcon = kit.icon(timer, 'clock', 0, 0, 13);
      // The label is filled each second; keep the icon and the "left" phrase centred under the title.
      const place = () => placeInline([clockIcon, this.dialogClock!], centreX, detailY(43), 4, .5);
      this.clockPlace = place;
      dialog.closeButton(x(closeX), dialogTitleY, t('Close'), () => dialog.close());
      // The art and text keep their place from the card's leading edge, mirrored in right-to-left languages.
      const artX = x(cardX + 58);
      // Figma: rays behind the President, clipped to the art's upper half, and the gold "Limited" corner badge.
      heroRays(kit, face, x(cardX + 61), detailY(142), 167, detailY(86), 122, 70);
      heroGlow(kit, face, artX, detailY(132));
      cornerBadge(kit, face, cardX + cardWidth + 3, detailY(61), t('Limited'));
      portrait(face, starterPack.manager, artX, detailY(142), 105);
      sparkle(kit, face, x(cardX + 15), detailY(99), 14);
      sparkle(kit, face, x(cardX + 100), detailY(172), 12);
      const badge = (this.fareBadge = face.addChild(new Container()));
      const fare = infoPill(kit, badge, 0, detailY(210), 'ring', '6×', 72);
      fare.x = artX;
      const infoX = x(cardX + 116), anchor = rightToLeft() ? 1 : 0, infoWidth = cardWidth - 116 - 12;
      this.fit(kit.label(face, upper(t('Legendary manager')), infoX, detailY(99), 11, muted, true, anchor), infoWidth);
      this.fit(kit.label(face, t('President'), infoX, detailY(122), 22, ink, 'black', anchor), infoWidth);
      const paragraph = (text: string, top: number, size: number, bold: boolean, room: number) => {
        const label = kit.label(face, text, infoX, detailY(top), size, ink, bold, anchor);
        label.anchor.y = 0;
        label.style.align = rightToLeft() ? 'right' : 'left';
        label.style.wordWrap = true;
        label.style.wordWrapWidth = infoWidth;
        label.style.lineHeight = size + 2;
        label.scale.set(Math.min(1, room / Math.max(1, label.height), (infoWidth + 2) / Math.max(1, label.width)));
        return label;
      };
      const description = paragraph(t('At every station, each walker has a {chance} chance to be worth {multiple}× their normal value.', odds()),
        138, 11, false, 44);
      paragraph(t('+{bonus} walker value at all stations', { bonus: percent(recruit.circleBonus) }),
        Math.max(184, 138 + description.height + 4), 13, true, 32);
    }
    const cw = (cardWidth - 8) / 2, iconSize = receipt ? 40 : 44;
    const rewards = [
      { icon: 'box-big-mini', caption: receipt ? t('Big box') : t('Big Manager Box'),
        value: receipt ? '1' : plural('{count} card', '{count} cards', boxRules.big.draws) },
      { icon: 'gem', caption: t('Gems'), value: gems },
    ];
    rewards.forEach((reward, i) => {
      const left = inlineX(width, cardX + i * (cw + 8), cw), center = left + cw / 2, top = detailY(rewardsTop);
      kit.panel(face, 'panel', left - 5, top - 5, cw + 10, rewardHeight + 10);
      kit.icon(face, reward.icon, center, top + 8 + iconSize / 2, iconSize, 0xffffff);
      this.fit(kit.label(face, upper(reward.caption), center, top + (receipt ? 57 : 61), 11, muted, true, .5), cw - 16);
      this.fit(kit.label(face, reward.value, center, top + (receipt ? 74.5 : 78.5), 15, ink, 'black', .5), cw - 16);
    });
    const price = this.store.price;
    const by = detailY(rewardsTop + rewardHeight + 12 + 12),
      title = receipt ? t('Continue') : t('Get starter pack · {price}', { price: price ?? '' });
    const button = kit.dialogButton(face, 'video', buttonX, by, buttonWidth, buttonHeight, this.store.busy);
    this.fit(kit.label(button.face, title, centreX, by + buttonHeight / 2 - 2, 18, button.color, 'black', .5), buttonWidth - 24);
    input.set(
      receipt ? 'starter-pack-continue' : 'starter-pack-buy',
      { x: buttonX, y: by, width: buttonWidth, height: buttonHeight },
      {
        label: title,
        disabled: this.store.busy,
        press: button.press,
        activate: (source) => {
          if (this.receipt) dialog.close();
          else void this.buy(source, 'classic', price);
        },
      },
    );
    if (!receipt) {
      const note = this.feedback
        ? t(this.feedback)
        : this.store.gemPrice
          ? t('{amount} gems alone cost {price}.', { amount: gems, price: this.store.gemPrice })
          : '';
      this.fit(kit.label(face, note, centreX, by + buttonHeight + 13, 12, muted, false, .5), buttonWidth);
    }
    input.end();
  }

  private drawPremiumClock() {
    const x = (at: number) => inlineX(premiumDialogWidth, at);
    this.kit.icon(this.dialog.face, 'clock', x(228), 30, 15);
    this.dialogClock = this.label(this.dialog.face, '', x(266), 30, 14, 51);
  }

  update(dt: number, height: number, top: number, bottom: number, canIntroduce: boolean) {
    const now = Date.now(),
      data = this.game.data;
    if (
      !this.claimed &&
      (this.game.inventory.canIntroduceStarterPack || this.store.endsAt > now)
    )
      this.store.refresh(now);
    if (
      canIntroduce &&
      this.store.price &&
      !HudModal.active &&
      !this.game.suspended &&
      this.game.inventory.canIntroduceStarterPack &&
      now >= this.introductionRetryAt
    ) {
      this.introductionRetryAt = now + 5000;
      try {
        if (this.game.inventory.introduceStarterPack(now, this.store.canOfferChoice) && this.store.variant === 'classic')
          this.show();
      } catch (error) {
        console.warn('Starter pack introduction will retry', error);
      }
    }
    const remaining = Math.ceil((this.store.endsAt - now) / 1000);
    const active = remaining > 0 && !this.claimed && this.quoted &&
      (data.debugClearedVenues === undefined || this.game.inventory.reachedStarterPackStage);
    this.row.visible = active;
    this.entry.visible = this.game.shopUnlocked && active;
    if (data.premiumStarterReceipt && this.dialog.modal.open && !this.store.busy) this.dialog.closeImmediately();
    if (data.starterPackReceipt && this.dialog.modal.open && !this.receipt && !this.store.busy) {
      this.receipt = true;
      this.drawDialog();
    }
    if (!active && this.dialog.modal.open && !this.receipt && !this.store.busy && !this.claimed)
      this.dialog.close();
    const state = [localeRevision(), this.store.variant, this.store.price, this.store.premiumPrice, this.store.gemPrice,
      this.store.busy, active].join('/');
    if (this.appearance !== state) {
      this.appearance = state;
      if (active) {
        this.drawTile();
        this.drawRow();
      }
      if (this.dialog.modal.open && !this.dialog.closing) this.drawDialog();
      this.tileInput.describe('starter-pack-hud', this.offerTitle);
      this.clockSecond = -1;
    }
    if (active && remaining !== this.clockSecond) {
      this.clockSecond = remaining;
      this.tile.setStatus({ kind: 'timer', text: formatEventTime(remaining) });
      for (const [label, space] of [
        [this.rowClock, 39],
        [this.dialogClock, 51],
      ] as const) {
        if (!label || label.destroyed) continue;
        const centred = label === this.dialogClock && this.clockPlace;
        label.text = centred ? t('{time} left', { time: formatEventTime(remaining) }) : formatEventTime(remaining);
        this.fit(label, centred ? 150 : space);
        if (centred) this.clockPlace!();
      }
    }
    if (this.dialog.modal.open) {
      if (this.fareBadge && !this.reducedMotion.matches) {
        this.fareTime = (this.fareTime + dt) % 2;
        this.fareBadge.y = -4 * Math.sin((Math.PI * this.fareTime) / 2) ** 2;
      }
      this.dialog.layout(this.dialogWidth, this.height, height, top, bottom);
      this.dialog.update(dt);
    }
  }

  destroy() {
    this.alive = false;
    this.tileInput.destroy();
    this.rowInput.destroy();
    this.dialog.destroy();
  }
}
