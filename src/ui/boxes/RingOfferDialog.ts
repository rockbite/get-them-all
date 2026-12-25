import { Container } from 'pixi.js';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import type { GameSession } from '../../game/GameSession';
import { ringBoosts, ringPrices, type RingOffer } from '../../game/session/CampaignRingShop';
import { t, localeRevision } from '../../localization';
import { inlineX } from '../../localization/direction';
import { HudDialog } from '../HudDialog';
import { HudKit, placeInline, shortOnDark, ink } from '../HudKit';
import { outingDuration } from '../StationUpgradeCard';
import type { ShopStatus } from './GemPackSection';
import { ringOfferName } from './RingOfferArt';
import {
  buttonHeight, buttonWidth, buttonX, centreX, closeX, detailCard, detailHeight, detailWell, detailWidth, detailY, heroGlow, infoPill, sparkle,
} from './OfferDetail';
import type { RingFlyout } from '../RingFlyout';

const width = detailWidth, height = detailHeight(341);
const action = { x: buttonX, y: detailY(273), width: buttonWidth, height: buttonHeight };

export class RingOfferDialog {
  readonly dialog: HudDialog;
  private id: RingOffer = 'instantRings';
  private readonly quote = new BigNumber();
  private drawState?: () => void;
  private revision = -1;
  private second = -1;
  private language = -1;
  private retry = false;

  constructor(private readonly kit: HudKit, private readonly game: GameSession, private readonly status: ShopStatus,
    private readonly openGems: () => void, private readonly flight: RingFlyout, private readonly onPurchased?: () => void) {
    this.dialog = new HudDialog(kit, 'Ring offer', .55, () => this.dialog.close());
  }

  open(id: RingOffer, source: Container) {
    if (this.dialog.modal.open) return;
    this.id = id;
    this.retry = false;
    this.build();
    this.dialog.open(source);
  }

  /** Figma "Dialog · ×2 ring income": the art, headline and duration pill on a hero card in the well, then Buy for. */
  private build() {
    const { id, kit, dialog, game } = this, { face, input } = dialog;
    this.language = localeRevision();
    for (const old of face.removeChildren()) old.destroy({ children: true });
    input.begin();
    kit.dialogPanel(face, 0, width, height, ringOfferName(id));
    dialog.closeButton(inlineX(width, closeX), 32, t('Close offer details'), () => dialog.close());
    detailWell(kit, face, 56, 205);
    detailCard(kit, face, 68, 181);
    heroGlow(kit, face, centreX, detailY(120.5));
    const icon = kit.icon(face, 'shop-' + id, centreX, detailY(132), 82, 0xffffff);
    sparkle(kit, face, centreX + 54, detailY(93), 14);
    sparkle(kit, face, centreX - 63.5, detailY(149.5), 11);
    const headline = kit.label(face, '', centreX, detailY(198.5), 18, ink, 'black', .5);
    const detail = face.addChild(new Container());
    const button = kit.dialogButton(face, 'buy', action.x, action.y, action.width, action.height, false);
    const caption = kit.label(button.face, '', 0, 0, 18, ink, 'black');
    const gem = kit.icon(button.face, 'gem', 0, 0, 22, 0xffffff);
    const price = kit.label(button.face, '', 0, 0, 18, ink, 'black');
    let shownDetail = '';
    this.drawState = () => {
      const remaining = id === 'instantRings' ? 0 : Math.ceil(game.ringShop.remaining(id));
      const limit = id !== 'instantRings' && game.ringShop.atLimit(id);
      const enough = !game.data.gems.lessThen(ringPrices[id]);
      game.ringShop.instantRings(this.quote);
      kit.setIcon(icon, 'shop-' + id, 82);
      headline.text = id === 'instantRings' ? t('+{amount} rings', { amount: formatRings(this.quote) })
        : ringBoosts[id].multiplier === 2 ? t('Doubles all ring income')
          : t('Multiplies all ring income by {multiplier}', { multiplier: ringBoosts[id].multiplier });
      headline.scale.set(Math.min(1, 250 / Math.max(1, headline.getLocalBounds().width)));
      // The notice or the boost's duration sits in the pill; instant rings have no duration.
      const notice = this.retry ? t('Could not save. Tap to retry.') : limit ? t('Max') : '';
      const duration = id === 'instantRings' ? '' : outingDuration(remaining || ringBoosts[id].seconds);
      const next = notice || duration;
      if (next !== shownDetail) {
        shownDetail = next;
        for (const old of detail.removeChildren()) old.destroy({ children: true });
        if (next) infoPill(kit, detail, centreX, detailY(225), notice ? undefined : 'clock', next, 250);
      }
      button.face.alpha = limit ? .65 : 1;
      const amount = formatRings(ringPrices[id]);
      caption.text = limit ? t('Max') : t('Buy for');
      gem.visible = price.visible = !limit;
      price.text = amount;
      price.tint = !enough && !limit ? shortOnDark : ink;
      price.scale.set(Math.min(1, 116 / Math.max(1, price.getLocalBounds().width)));
      placeInline(limit ? [caption] : [caption, gem, price], centreX, action.y + 24, 6, .5);
      input.set('confirm-ring-offer', action, {
        label: limit ? t('Max') : enough ? t('Buy {offer} for {price} gems', { offer: ringOfferName(id), price: amount }) : t('Get gems in the shop'),
        disabled: limit, press: button.press, activate: origin => this.confirm(origin),
      });
    };
    this.drawState();
    input.end();
  }

  private confirm(origin: Container) {
    if (this.dialog.closing) return;
    const { id, game } = this;
    if (game.data.gems.lessThen(ringPrices[id])) {
      game.inventory.miniOffers.noteGemShortage(ringPrices[id]);
      this.dialog.closeImmediately();
      this.openGems();
      return;
    }
    try {
      if (game.ringShop.buy(id, this.quote)) {
        this.retry = false;
        this.onPurchased?.();
        if (id === 'instantRings') {
          this.flight.play(origin, this.quote);
          const awarded = new BigNumber().set(this.quote);
          this.status(() => t('+{amount} rings', { amount: formatRings(awarded) }));
          this.dialog.close();
          return;
        }
      }
    } catch (error) {
      console.error('Ring shop purchase could not be saved', error);
      this.retry = true;
    }
    this.drawState?.();
  }

  update(dt: number, viewHeight: number, top: number, bottom: number) {
    if (!this.dialog.modal.open) return;
    if (this.language !== localeRevision()) this.build();
    const second = Math.floor(Date.now() / 1000);
    if (this.second !== second || this.revision !== this.game.upgradeRevision) {
      this.second = second;
      this.revision = this.game.upgradeRevision;
      this.drawState?.();
    }
    this.dialog.layout(width, height, viewHeight, top, bottom, .52);
    this.dialog.update(dt);
  }
}
