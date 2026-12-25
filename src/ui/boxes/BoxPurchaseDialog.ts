import { t, plural, tContent, localeRevision } from '../../localization';
import type { RingFlyout } from '../RingFlyout';
import type { Container } from 'pixi.js';
import type { GameSession } from '../../game/GameSession';
import { boxRules, isBox, offerPrice, offerTitle, type CampaignBox, type ShopOffer } from '../../game/boxes/BoxOffers';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { percent } from '../managers/ManagerArt';
import { HudDialog } from '../HudDialog';
import { drawOfferView } from './OfferView';
import { HudKit } from '../HudKit';
import { playResourceSound } from '../../audio/ResourceSound';
import { cashPacks } from '../../game/managers/ManagerEconomy';
import { detailWidth, groupedInteger } from './OfferDetail';

/** Figma "Dialog · Big box" rarity dots. */
const rarityDots: Record<string, number> = { common: 0x79b879, rare: 0x5fa6df, epic: 0xc65fdf, legendary: 0xffc13c };

export class BoxPurchaseDialog {
  readonly dialog: HudDialog;
  private height = 350;
  private type: ShopOffer = 'small';
  private state = '';
  private saveError = false;
  constructor(
    private readonly kit: HudKit,
    private readonly game: GameSession,
    private readonly purchased: (box?: { type: CampaignBox; cards: string[] }) => void,
    private readonly openGemShop: () => void,
    private readonly cashFlight: RingFlyout
  ) {
    this.dialog = new HudDialog(kit, 'Offer details', 0.52, () => this.dialog.close());
  }
  open(type: ShopOffer, source: Container) {
    if (this.dialog.modal.open) return;
    this.type = type;
    this.saveError = false;
    this.draw();
    this.dialog.open(source);
  }
  private draw() {
    const { face, input } = this.dialog,
      { kit, type, game } = this;
    for (const old of face.removeChildren()) old.destroy({ children: true });
    const rows = isBox(type) ? Object.entries(boxRules[type].odds).filter(([, chance]) => chance > 0) : [];
    const price = offerPrice(type),
      enough = game.data.gems.compareTo(price) >= 0;
    const unlocked = game.canShopForManagers;
    this.state = [localeRevision(), enough, unlocked, formatRings(game.data.gems)].join('/');
    input.begin();
    this.height = drawOfferView(kit, this.dialog, {
      title: offerTitle(type), icon: isBox(type) ? 'box-' + type : type,
      headline: isBox(type) ? plural('{count} manager card', '{count} manager cards', boxRules[type].draws)
        : t('{amount} cash', { amount: groupedInteger(cashPacks[type].cash.toIntegerString()) }),
      subtitle: isBox(type) ? t('Each card goes to a random manager') : t('Use cash to level up managers.'),
      detail: t('Chance per card'),
      pill: isBox(type) ? undefined : { icon: 'cash', text: t('You have {amount} cash', { amount: formatRings(game.data.cash) }) },
      rows: rows.map(([name, chance]) => ({label: tContent(name[0].toUpperCase() + name.slice(1)), value: percent(chance / 100),
        dot: rarityDots[name]})),
      price: {icon: 'gem', amount: price, affordable: enough, missing: new BigNumber().set(price).sub(game.data.gems).round()},
      locked: unlocked ? undefined : t('Open your first manager box'), retry: this.saveError,
      obtain: () => {
        if (!game.data.gems.lessThen(price)) return this.draw();
        game.inventory.miniOffers.noteGemShortage(price);
        this.dialog.close();
        this.openGemShop();
      },
      buy: origin => {
        if (game.data.gems.lessThen(price)) return this.draw();
        let box: { type: CampaignBox; cards: string[] } | undefined;
        try {
          if (isBox(type)) {
            const cards = game.buyManagerBox(type);
            if (!cards) return this.draw();
            box = { type, cards };
          } else if (!game.buyManagerCash(type)) return this.draw();
        } catch (error) {
          console.error('Shop purchase could not be saved', error);
          this.saveError = true;
          return this.draw();
        }
        if (isBox(type)) playResourceSound('boxes', 'collect');
        else this.cashFlight.play(origin, cashPacks[type].cash);
        this.dialog.close();
        this.purchased(box);
      },
    });
    input.end();
  }
  update(dt: number, height: number, top: number, bottom: number) {
    if (!this.dialog.root.visible) return;
    const { game } = this,
      enough = game.data.gems.compareTo(offerPrice(this.type)) >= 0;
    if (
      !this.dialog.closing &&
      this.state !== [localeRevision(), enough, game.canShopForManagers, formatRings(game.data.gems)].join('/')
    )
      this.draw();
    this.dialog.layout(detailWidth, this.height, height, top, bottom);
    this.dialog.update(dt);
  }
}
