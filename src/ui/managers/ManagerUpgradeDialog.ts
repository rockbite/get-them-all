import { inlineX } from '../../localization/direction';
import { t, tContent, localeRevision } from '../../localization';
import type { Container, Texture } from 'pixi.js';
import type { GameSession } from '../../game/GameSession';
import { managerUpgradeOffer, type ManagerDef, type ManagerUpgradeOffer } from '../../game/managers/ManagerEconomy';
import { HudDialog } from '../HudDialog';
import { HudKit } from '../HudKit';

import { managerOfferFace, offerWidth as width, offerHeight as height } from './ManagerOfferFace';

/** The manager stays open beneath the separate buy-missing confirmation. */
export class ManagerUpgradeDialog {
  readonly dialog: HudDialog;
  private manager?: ManagerDef;
  private icon?: Texture;
  private liveIcon = false;
  private revision = -1;
  private language = -1;
  private saveError = false;
  private faceHeight = height;

  constructor(private readonly game: GameSession, private readonly kit: HudKit,
    private readonly openGemShop: () => void, private readonly purchased: () => void) {
    this.dialog = new HudDialog(kit, 'Buy missing upgrade resources', .45, () => this.dialog.close());
  }

  open(manager: ManagerDef, icon: Texture, source: Container, liveIcon = false) {
    if (this.dialog.modal.open) return;
    const offer = managerUpgradeOffer(this.game.data, manager.id);
    if (!offer) return;
    this.manager = manager;
    this.icon = icon;
    this.liveIcon = liveIcon;
    this.saveError = false;
    this.draw(offer);
    this.dialog.open(source);
    this.dialog.input.focus('close');
  }

  private draw(offer: ManagerUpgradeOffer) {
    const { kit, dialog, game } = this, { face, input } = dialog;
    this.revision = game.upgradeRevision;
    this.language = localeRevision();
    for (const old of face.removeChildren()) old.destroy({ children: true });
    const short = game.data.gems.lessThen(offer.gems), price = offer.gems.toIntegerString();
    const notes = [];
    if (offer.surplusCash.compareToNumber(0) > 0) {
      notes.push(t('You keep {items}', { items: t('{amount} cash', { amount: offer.surplusCash.toIntegerString() }) }));
    }
    const { cancel, buy, amounts, cancelBounds, buyBounds, height: faceHeight } = managerOfferFace(kit, face, {
      level:offer.level, cards:offer.missingCards, cash:offer.missingCash.compareToNumber(0)>0 ? offer.missingCash.toIntegerString() : undefined,
      cashIcon:'cash', icon:this.icon, liveIcon:this.liveIcon, rarity:this.manager!.rarity, price, short, notes, saveError:this.saveError,
    });
    this.faceHeight = faceHeight;
    input.begin();
    dialog.closeButton(inlineX(width, 301), 25, t('Cancel upgrade'), () => dialog.close());
    input.set('cancel', cancelBounds, {
      label: t('Cancel upgrade'), press: cancel.press, activate: () => dialog.close()
    });
    const items = amounts.length > 1 ? t('{first} and {second}', { first: amounts[0], second: amounts[1] }) : amounts[0];
    const params = { items, name: tContent(this.manager!.name), price };
    const label = short
      ? t(price === '1' ? 'Get gems in the shop. Upgrade costs 1 gem' : 'Get gems in the shop. Upgrade costs {price} gems', params)
      : t(price === '1' ? 'Buy {items} and upgrade {name} for 1 gem' : 'Buy {items} and upgrade {name} for {price} gems', params);
    input.set('confirm-manager', buyBounds, {
      label: [label, ...notes].join('\n'),
      press: buy.press, activate: () => {
        if (dialog.closing) return;
        if (game.data.gems.lessThen(offer.gems)) {
          game.inventory.miniOffers.noteGemShortage(offer.gems);
          this.openGemShop();
          return;
        }
        if (short) { this.refresh(); return; }
        try {
          if (!game.buyManagerUpgrade(offer)) { this.refresh(); return; }
        } catch (error) {
          console.error('Manager upgrade could not be saved', error);
          this.saveError = true;
          this.refresh();
          return;
        }
        dialog.close();
        this.purchased();
      }
    });
    input.end();
  }

  private refresh() {
    const offer = managerUpgradeOffer(this.game.data, this.manager!.id);
    if (offer) this.draw(offer);
    else this.dialog.close();
  }

  update(dt: number, viewHeight: number, top: number, bottom: number) {
    if (!this.dialog.modal.open) return;
    if (!this.dialog.closing && (this.revision !== this.game.upgradeRevision || this.language !== localeRevision())) this.refresh();
    this.dialog.layout(width, this.faceHeight, viewHeight, top, bottom);
    this.dialog.update(dt);
  }
}
