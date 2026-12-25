import { immediateOffer, immediateRules, type ImmediateOffer } from '../game/session/ImmediateUpgrade';
import { canAffordUpgrade } from '../game/session/upgradeAffordability';
import type { RewardedAds } from '../app/RewardedAds';
import { uniqueId } from '../platform/UniqueId';
import type { VideoOffer } from './AdBreakDialog';
import { rewardAction } from './RewardAction';
import { inlineX } from '../localization/direction';
import { t, localeRevision } from '../localization';
import { playSound } from '../audio/GameSound';
import type { GameMarkerManager } from '../game-markers/GameMarkerManager';
import { registerUpgradeAlert } from './hud/doorDockArt';
import { rowMarker, shopUpgrades } from '../game-markers/upgradeMarkers';
import { Container } from 'pixi.js';
import type { GameSession } from '#rules/GameSession';
import type { UpgradeDef } from '#rules/economy/types';
import type { BigNumber } from '../game-data/BigNumber';
import { formatPrice } from '../game-data/formatAmount';
import type { HudEffects } from '../vfx/HudEffects';
import { ShopScroll } from './boxes/ShopScroll';
import { HudInput } from './HudInput';
import { HudDialog } from './HudDialog';
import { HudKit, ink, muted } from './HudKit';
import { upgradeRow, type UpgradeRowText } from './EvacuationUpgrades';
import { drawUpgradeRow, upgradeRowButtonSize } from './UpgradeRow';
import { drawOfferCard, offerButtonSize } from './OfferCard';

export { upgradeRow, type UpgradeRowText } from './EvacuationUpgrades';

const rowsTop = 68, rowStep = 65;
const offerEffectHeight = offerButtonSize.height + 4;
const width = 340, listHeight = 5 * rowStep, baseHeight = rowsTop + listHeight + 11;

interface Row {
  id: string;
  text: UpgradeRowText;
  top: number;
  height: number;
  /** Holds the row's art. Its `y` is how far the row still has to slide to reach its place. */
  slot: Container;
  control?: Container;
  affordable: boolean;
}

/** The cheapest unbought entries of the level's upgrade list. A bought one leaves and the next comes up. */
export class GeneralUpgradesDialog {
  private readonly dialog: HudDialog;
  get root() { return this.dialog.root; }
  private revision = -1;
  private languageRevision = -1;
  private runRevision = -1;
  private rows: Row[] = [];
  /** False until the face has been drawn for this visit. */
  private drawn = false;
  private height = baseHeight;
  private readonly scroll = new ShopScroll(0, true, () => this.cullRows(), width);
  private readonly rowArt = this.scroll.content.addChild(new Container({ eventMode: 'none' }));
  private readonly rowInput = new HudInput(this.scroll.content);
  private scrollScale = 1;
  private bought = false;
  private offer?: ImmediateOffer;
  private offerAppearance = '';
  private checkAt = 0;
  private saveError = false;
  private disposed = false;

  constructor(private readonly game: GameSession, private readonly kit: HudKit, private readonly fx: HudEffects,
    private readonly markers: GameMarkerManager,
    private readonly ads: () => RewardedAds | undefined, private readonly openVideo: (offer: VideoOffer, source?: Container) => void,
    private readonly openGems: (price: BigNumber) => void) {
    this.dialog = new HudDialog(kit, 'Upgrades', .52, () => this.dialog.close(), () => {
      this.scroll.stop();
      if (this.bought) this.game.onInterstitialTrigger?.('generalUpgradeVisitFinished');
    });
    this.dialog.input.root.addChild(this.scroll.root);
    this.scroll.layout(rowsTop, listHeight, this.scrollScale);
  }

  open(source?: Container) {
    if (this.dialog.modal.open || this.game.away.report) return;
    this.bought = false;
    this.scroll.scrollTo(0);
    this.saveError = false;
    this.revision = -1;
    this.drawn = false;
    this.refresh();
    this.dialog.open(source);
    this.dialog.input.focus('close');
  }

  update(dt: number, viewHeight: number, scale: number, top: number, bottom: number) {
    this.dialog.layout(width, this.height, viewHeight, top, bottom, .52);
    if (!this.dialog.modal.open) return;
    if (!this.dialog.closing) this.refresh();
    this.settle(dt);
    this.dialog.update(dt);
    const inputScale = scale * this.dialog.face.scale.y;
    if (inputScale !== this.scrollScale) {
      this.scrollScale = inputScale;
      this.scroll.layout(rowsTop, listHeight, inputScale);
    }
    this.scroll.root.alpha = this.dialog.face.alpha;
    this.scroll.update(dt);
  }

  private refresh() {
    const { game } = this;
    const languageChanged = this.languageRevision !== localeRevision();
    const now = performance.now();
    if (this.revision === game.revision && !languageChanged && now < this.checkAt) return;
    this.checkAt = now + 500;
    const previousId = this.offer?.id;
    this.offer = immediateOffer(game);
    if (this.offer?.id !== previousId) this.saveError = false;
    const offer = this.offer, gems = offer?.gems;
    const appearance = !offer ? '' : gems ? [offer.id, gems.toSaveString(), game.data.gems.lessThen(gems), this.saveError].join('/')
      : [offer.id, rewardAction(this.ads()).icon, offer.remaining].join('/');
    const offerChanged = appearance !== this.offerAppearance;
    this.offerAppearance = appearance;
    this.languageRevision = localeRevision();
    this.revision = game.revision;
    const list = shopUpgrades(game.run);
    const rowsChanged = !this.drawn || languageChanged || this.runRevision !== game.run.revision ||
      list.length !== this.rows.length || list.some((upgrade, i) => upgrade.id !== this.rows[i].id);
    if (rowsChanged) {
      this.runRevision = game.run.revision;
      this.drawRows(list);
    }
    if (rowsChanged || offerChanged) this.drawFace();
    this.drawn = true;
    // An entry's price never changes, so a row is redrawn only when the wallet reaches it or falls short of it.
    for (let k = 0; k < this.rows.length; k++) {
      const row = this.rows[k], affordable = canAffordUpgrade(game, row.id);
      if (affordable === row.affordable) continue;
      row.affordable = affordable;
      this.drawRow(row, k);
    }
  }

  private drawRows(list: readonly UpgradeDef[]) {
    const { game } = this;
    const before = this.drawn ? this.rows : [];
    const still = !before.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const old = this.rowArt.removeChildren();
    this.rowInput.begin();
    let top = 0;
    this.rows = list.map((upgrade, k) => {
      const was = before.find(row => row.id === upgrade.id);
      const slot = this.rowArt.addChild(new Container());
      if (!still) {
        slot.y = was ? was.top + was.slot.y - top : rowStep;
        slot.alpha = was ? 1 : 0;
      }
      const row: Row = {
        id: upgrade.id, text: upgradeRow(upgrade, game.run.def.stations, game.run.def, game.run),
        slot, top, height: 0, affordable: canAffordUpgrade(game, upgrade.id),
      };
      row.height = this.drawRow(row, k);
      top += row.height + 7;
      return row;
    });
    this.rowInput.end();
    for (const child of old) child.destroy({ children: true });
    this.scroll.extendContent(Math.max(0, top - 7));
    this.scroll.stop();
  }

  private drawFace() {
    const { game, kit } = this, { face, input } = this.dialog;
    for (const child of face.removeChildren()) child.destroy({ children: true });
    input.begin();
    kit.panel(face, 'panel', 0, 0, width, baseHeight);
    kit.label(face, t('Upgrades'), width / 2, 34, 21, ink, true, .5);
    this.dialog.closeButton(inlineX(width, 306), 32, t('Close upgrades'), () => this.dialog.close());
    if (!this.rows.length) {
      const complete = game.run.def.upgrades.every(upgrade => game.run.has(upgrade.id));
      const message = kit.label(face, t(complete ? 'All upgrades bought' : game.run.stationLevels.includes(0)
        ? 'Open another station for more upgrades' : 'Buy the Motor for the next upgrade'), width / 2, (rowsTop + baseHeight) / 2, 16, muted, true, .5);
      if (message.width > width - 24) message.scale.set((width - 24) / message.width);
    }
    this.height = baseHeight;
    if (this.offer && this.rows[0]?.id === this.offer.id) this.drawImmediate(this.offer, this.rows[0].text);
    input.end();
  }

  private cullRows() {
    const offset = -this.scroll.content.y;
    for (const row of this.rows) {
      const y = row.top + row.slot.y;
      row.slot.renderable = y < offset + listHeight && y + row.height > offset;
    }
  }

  private drawImmediate(offer: ImmediateOffer, text: UpgradeRowText) {
    const { face, input } = this.dialog, { kit } = this;
    // The same card as the ad ticket offer (Figma 20:2749): its orange tag reaches into the gap above.
    const y = this.height + 8;
    const mode = rewardAction(this.ads());
    const gems = offer.gems?.toIntegerString(), short = !!offer.gems && this.game.data.gems.lessThen(offer.gems);
    this.height = drawOfferCard(kit, face, input, 0, 0, y, width, {
      tag: t('Upgrade immediately'), art: text.icon, artSize: 64, sparkles: true, badge: text.badge, title: text.title, detail: text.detail,
      note: this.saveError ? t('Could not save. Tap to retry.') : undefined,
      button: {
        key: 'immediate-upgrade', icon: gems ? 'gem' : mode.icon, caption: gems ?? `(${offer.remaining}/${immediateRules.dailyLimit})`,
        short,
        label: gems ? short ? t('Get gems in the shop. Upgrade costs {price} gems', { price: gems })
          : t('Buy {offer} for {price} gems', { offer: text.title, price: gems })
          : t('{action}: {title}', {action: t(mode.cost), title: text.title}),
        activate: (x, cy) => this.activateImmediate(offer, text, x, cy),
      },
    });
  }

  private activateImmediate(offer: ImmediateOffer, text: UpgradeRowText, x: number, y: number) {
    const current = immediateOffer(this.game);
    if (!current || current.id !== offer.id || current.venue !== offer.venue || this.dialog.closing) return;
    const success = () => {
      if (this.disposed || !this.dialog.modal.open) return;
      this.bought = true;
      const { face } = this.dialog;
      this.fx.play('upgrade-general', face.x + x * face.scale.x, face.y + y * face.scale.y,
        face.scale.x * offerButtonSize.width / upgradeRowButtonSize.width,
        face.scale.y * offerEffectHeight / upgradeRowButtonSize.height);
      this.refresh();
    };
    if (offer.gems) {
      if (current.gems?.compareTo(offer.gems) !== 0) return;
      if (this.game.data.gems.lessThen(offer.gems)) {
        playSound('short');
        this.dialog.closeImmediately();
        this.openGems(offer.gems);
      } else {
        try {
          if (this.game.buyImmediateUpgrade(offer)) success();
        } catch (error) {
          console.error('Could not save the immediate upgrade', error);
          this.saveError = true;
          this.revision = -1;
          this.refresh();
        }
      }
      return;
    }
    if (current.gems) return;
    const active = () => !this.disposed && this.offer?.id === offer.id && this.offer.venue === offer.venue && !this.offer.gems;
    this.openVideo({
      get title() { return t('Upgrade immediately'); }, reward: text.title, description: text.detail, detail: '', icon: text.icon,
      isActive: active, isReady: () => !!this.ads()?.isReady('immediate-upgrade'),
      watch: async () => {
        const ads = this.ads(), quote = immediateOffer(this.game);
        if (!ads?.isReady('immediate-upgrade') || !quote || quote.gems || quote.id !== offer.id || quote.venue !== offer.venue)
          return 'Reward unavailable. Try again shortly.';
        const result = await ads.show('immediate-upgrade', { id: offer.id, venue: offer.venue });
        if (result === 'dismissed') return 'Finish the video to collect the reward.';
        if (result === 'unavailable' || (result === 'rewarded' && (this.disposed || !this.game.grantUpgradeAd(uniqueId(), offer))))
          return 'Reward unavailable. Try again shortly.';
        success();
      },
    }, this.dialog.input.get('immediate-upgrade'));
  }

  private drawRow(row: Row, k: number) {
    const { text, slot } = row;
    for (const child of slot.removeChildren()) child.destroy({ children: true });
    const price = formatPrice(this.game.run.upgradePrice(row.id));
    // Hit targets are named by place, so focus stays on the same row when the list moves up.
    const key = 'buy-' + k;
    const gems = this.game.run.upgradeCurrency(row.id) === 'gems';
    const buyLabel = gems ? t('Buy {offer} for {price} gems', { offer: text.title, price })
      : t('Buy {title}: {detail}, for {price} rings', { title: text.title, detail: text.detail, price });
    const { face, height } = drawUpgradeRow(this.kit, slot, this.rowInput, 11, row.top, {
      key, icon: text.icon, badge: text.badge,
      title: text.title, description: text.detail,
      button: {
        caption: price, icon: gems ? 'gem' : 'ring',
        accessibleLabel: buyLabel,
        affordable: row.affordable,
        focus: () => this.scroll.reveal(row.top, row.height),
        activate: (x, y) => this.buy(row.id, x, rowsTop + this.scroll.content.y + y + slot.y),
      },
    });
    row.control = this.rowInput.get(key)!;
    row.control.pivot.y = -slot.y;
    registerUpgradeAlert(this.markers, rowMarker(row.id), this.kit, face, 305, height / 2 - 19);
    return height;
  }

  /** Eases sliding rows into their places. */
  private settle(dt: number) {
    const left = Math.exp(-dt * 16);
    let moved = false;
    for (let k = 0; k < this.rows.length; k++) {
      const { slot, control } = this.rows[k];
      if (slot.y === 0 && slot.alpha === 1) continue;
      moved = true;
      slot.y = Math.abs(slot.y) < .5 ? 0 : slot.y * left;
      if (control) control.pivot.y = -slot.y;
      slot.alpha = slot.alpha > .98 ? 1 : 1 - (1 - slot.alpha) * left;
    }
    if (moved) this.cullRows();
  }

  private buy(id: string, x: number, y: number) {
    if (!this.dialog.modal.open || this.dialog.closing) return;
    if (this.game.run.upgradeCurrency(id) === 'gems' && !canAffordUpgrade(this.game, id)) {
      playSound('short');
      const price = this.game.run.upgradePrice(id);
      this.dialog.closeImmediately();
      this.openGems(price);
      return;
    }
    if (!this.game.buyUpgrade(id)) return;
    this.bought = true;
    const { face } = this.dialog;
    this.fx.play('upgrade-general', face.x + x * face.scale.x, face.y + y * face.scale.y, face.scale.x, face.scale.y);
    this.refresh();
  }

  destroy() {
    this.disposed = true;
    this.rowInput.destroy();
    this.dialog.destroy();
  }
}
