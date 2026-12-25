import { inlineX, rightToLeft } from '../../localization/direction';
import { plural, t } from '../../localization';
import { playSound } from '../../audio/GameSound';
import { BigNumber } from '../../game-data/BigNumber';
import { toGame, type Exact } from '../../lte/economy/EventAmounts';
import { outingDuration } from '../StationUpgradeCard';
import { Sprite, Texture } from 'pixi.js';
import { ManagerPortrait } from '../../game/managers/ManagerPortrait';
import type { World } from '../../game/World';
import { loadManagerArt } from '../managers/ManagerArt';
import { managerOfferFace, offerHeight } from '../managers/ManagerOfferFace';
import { formatPrice, formatRings } from '../../game-data/formatAmount';
import type { EventContent } from '../../lte/content/types';
import type { EventEconomy } from '../../lte/economy/EventEconomy';
import type { EventManagerView, ManagerGemOffer } from '../../lte/economy/EventReadModel';
import { rewardAppearance } from './offerCopy';
import type { EventGoto } from './EventUiTypes';
import { PlayArt } from './EventPlayArt';
import { stationQuestIcon } from '../../game/stations/StationLayout';
import { eventVenueLevel } from '../../lte/content/eventVenue';
import { fitDialogPortrait } from '../managers/ManagerDialogPortrait';
import { managerPurchase, managerWell } from '../managers/ManagerDialogArt';
import { drawEventManagerDetail, drawEventManagerInspection, eventManagerFooter } from './EventManagerDetail';
import { cardUpgradeShots, type UpgradeShot } from './cardUpgradeResult';
import { drawEventStationDetail } from './EventStationDetail';
import { ink, muted, placeInline, shortOnLight } from '../HudKit';

const portraitWidth = 78, portraitHeight = 93;

function offerNotes(economy: EventEconomy, offer: ManagerGemOffer) {
  const notes: string[] = [];
  if (offer.stockCopies) {
    notes.push(t('{items} from the card shop', { items: plural('{count} card', '{count} cards', offer.stockCopies) }));
  }
  if (offer.tradeId) notes.push(t('Uses the current trade'));
  if (offer.additionalOwnedBlueCash.compareToNumber(0) > 0) {
    notes.push(t('Also spend {items}', { items: t('{amount} blue cash', { amount: offer.additionalOwnedBlueCash.toIntegerString() }) }));
  }
  if (offer.tradeCardsSpent) {
    const { id, quantity } = offer.tradeCardsSpent;
    const name = rewardAppearance(economy, { kind: 'station-card', id }).name;
    notes.push(t('Also spend {items}', { items: plural('{count} {name} card', '{count} {name} cards', quantity, { name }) }));
  }
  const surplus = [];
  if (offer.surplusCards) surplus.push(plural('{count} card', '{count} cards', offer.surplusCards));
  if (offer.surplusBlueCash.compareToNumber(0) > 0) {
    surplus.push(t('{amount} blue cash', { amount: offer.surplusBlueCash.toIntegerString() }));
  }
  if (surplus.length) {
    const items = surplus.length === 1 ? surplus[0] : t('{first} and {second}', { first: surplus[0], second: surplus[1] });
    notes.push(t('You keep {items}', { items }));
  }
  return notes;
}

export class EventRoster {
  readonly portrait: ManagerPortrait;
  offerFaceHeight = offerHeight;
  private failedOffer?: string;
  private readonly live: Texture;
  private textures?: ReadonlyMap<string, Texture>;
  private artId?: string;
  private liveReady = false;
  private photo?: Sprite;
  private inspection = false;
  constructor(
    world: World,
    private economy: EventEconomy,
    private content: EventContent,
    private show: (page: string, id?: string) => void,
    private goto: (id: EventGoto) => void,
    private upgraded: (shots: UpgradeShot[]) => void
  ) {
    this.portrait = new ManagerPortrait(world.managers);
    this.live = Texture.from(this.portrait.canvas);
    void loadManagerArt().then(atlas => { this.textures = atlas.icons; });
    this.portrait.onDraw = () => {
      this.liveReady = true;
      this.live.source.update();
      if (this.photo && !this.photo.destroyed && this.photo.texture !== this.live) {
        this.photo.texture = this.live;
        if (this.inspection) { this.photo.width = portraitWidth; this.photo.height = portraitHeight; }
        else fitDialogPortrait(this.photo, true);
      }
    };
  }
  clearPortrait() {
    this.artId = undefined; this.photo = undefined; this.liveReady = false;
    this.portrait.clear();
  }
  destroy() { this.clearPortrait(); this.live.destroy(true); }

  private celebrateManager(id: string, before: number) {
    this.show('manager', id);
    this.portrait.celebrate();
    this.upgraded(cardUpgradeShots(this.economy, 'manager', id, before));
  }

  upgradeManager(manager: EventManagerView) {
    const { id, level, canUpgrade, gemOffer, blockedBy } = manager;
    if (canUpgrade) {
      if (this.economy.upgradeManager(id)) {
        playSound('managerUpgrade');
        this.celebrateManager(id, level);
      } else this.show('manager', id);
    } else if (gemOffer) this.show('offer', id);
    else if (blockedBy === 'cards' || blockedBy === 'blue-cash')
      this.goto(blockedBy === 'blue-cash' ? 'shop:blue-cash' : 'shop:cards');
  }

  private upgradeStationCard(id: string) {
    const card = this.economy.model.stations.find(s => s.id === id)?.card;
    if (!card) return;
    if (card.canUpgrade) {
      const before = card.level;
      if (this.economy.upgradeStationCard(id)) {
        playSound('upgrade');
        this.upgraded(cardUpgradeShots(this.economy, 'station-card', id, before));
      } else this.show('station-card', id);
    } else this.goto(card.blockedBy === 'blue-cash' ? 'shop:blue-cash' : 'shop:cards');
  }

  /** Returns how much a Manager or station card dialog's stats grew past their base rows, or nothing for other sheets. */
  drawDetail(art: PlayArt, mode: string, id: string, inspectOnly = false) {
    const { model } = this.economy;
    const manager = model.managers.find((m) => m.id === id);
    const station = model.stations.find((s) => s.id === id);
    const data = mode === 'station-card' ? station?.card : manager;
    if (!data) return;
    const appearance = this.content.managers.get(id);
    if (mode === 'offer') {
      const live = manager?.gemOffer;
      if (!manager || !live) { this.failedOffer = undefined; this.show('manager', id); return; }
      // The event read model reuses its objects. Confirm exactly the price and route this frame displayed.
      const offer = {
        ...live,
        gems: new BigNumber().set(live.gems),
        missingBlueCash: new BigNumber().set(live.missingBlueCash),
        surplusBlueCash: new BigNumber().set(live.surplusBlueCash),
        additionalOwnedBlueCash: new BigNumber().set(live.additionalOwnedBlueCash),
        tradeCardsSpent: live.tradeCardsSpent && { ...live.tradeCardsSpent }
      };
      const notes = offerNotes(this.economy, offer);
      const short = !offer.affordable;
      const price = offer.gems.toIntegerString();
      const { cancel, buy, cancelBounds, buyBounds, height } = managerOfferFace(art.kit, art.face, {
        level:offer.level, cards:offer.missingCards,
        cash:offer.missingBlueCash.compareToNumber(0)>0 ? offer.missingBlueCash.toIntegerString() : undefined,
        cashIcon:'cash-blue', rarity:manager.rarity, icon:appearance && this.textures?.get(appearance.art), price, short, notes, saveError: this.failedOffer === live.routeKey,
      });
      this.offerFaceHeight = height;
      art.input.set('cancel', cancelBounds, {label:t('Cancel upgrade'),press:cancel.press,activate:() => {
        this.failedOffer = undefined;
        this.show('manager', id);
      }});
      art.input.set('confirm', buyBounds, {
        label:[t(price === '1' ? 'Upgrade for 1 gem' : 'Upgrade for {amount} gems', { amount: price }), ...notes].join('\n'), press:buy.press, activate:() => {
          const current = this.economy.model.managers.find(item => item.id === id)?.gemOffer;
          if (!current || current.routeKey !== offer.routeKey || current.affordable !== offer.affordable ||
              !current.gems.equals(offer.gems)) {
            this.show('offer', id);
            return;
          }
          if (short) { this.goto('shop:gems'); return; }
          this.failedOffer = undefined;
          try {
            if (!this.economy.buyManagerUpgrade(offer)) { this.show('offer', id); return; }
          } catch (error) {
            console.error('Event manager upgrade could not be saved', error);
            this.failedOffer = offer.routeKey;
            this.show('offer', id);
            return;
          }
          playSound('managerUpgrade');
          this.celebrateManager(id, offer.level);
        },
      });
      return;
    }
    if (appearance && manager) {
      if (this.artId !== appearance.art || this.inspection !== inspectOnly) {
        this.clearPortrait();
        this.artId = appearance.art;
        this.inspection = inspectOnly;
        void this.portrait.show(appearance.art, !inspectOnly).catch(error => console.error('Could not load manager portrait', error));
      }
      this.photo = new Sprite(this.liveReady ? this.live : this.textures?.get(appearance.art));
      this.photo.anchor.set(.5);
      if (inspectOnly) { this.photo.width = portraitWidth; this.photo.height = this.liveReady ? portraitHeight : portraitWidth; }
      const character = this.economy.runtime.characterById.get(id)!;
      if (inspectOnly) {
        drawEventManagerInspection(art, this.content, appearance, character, manager, this.photo);
        if (!manager.owned || manager.blockedBy === 'max-level') {
          art.text(manager.owned ? t('Max level') : t('Locked'), 170, 287, 18, 250);
        } else if (manager.cardsRequired !== undefined && manager.blueCashRequired) {
          const costs = [
            { label: t('Cards'), icon: 'manager-cards', value: manager.cards + ' / ' + manager.cardsRequired, short: manager.cards < manager.cardsRequired },
            { label: t('Blue cash'), icon: 'cash-blue', value: formatRings(model.wallets.blueCash) + ' / ' + formatPrice(manager.blueCashRequired),
              short: model.wallets.blueCash.compareTo(manager.blueCashRequired) < 0 },
          ];
          for (const [index, cost] of costs.entries()) {
            const center = inlineX(340, 100 + index * 140);
            art.text(cost.label, center, 278, 13, 128, muted);
            const icon = art.kit.icon(art.face, cost.icon, 0, 0, 21, 0xffffff);
            const value = art.kit.label(art.face, cost.value, 0, 0, 17, cost.short ? shortOnLight : ink, true);
            value.scale.set(Math.min(1, (128 - icon.width - 5) / Math.max(1, value.width)));
            placeInline([icon, value], center, 298, 5, .5);
          }
        }
        return;
      }
      const grown = drawEventManagerDetail(art, this.content, appearance, character, manager, this.photo, this.liveReady);
      const footer = eventManagerFooter(character, manager) + grown;
      if (manager.blockedBy === 'locked') {
        managerWell(art.kit, art.face, footer, inspectOnly ? 42 : 79, true);
        if (inspectOnly) art.text(t('Locked'), 165, footer + 20, 14, 280);
        else {
          const fromQuest = this.content.balance.goals.some(g => g.reward.characterId === id);
          art.text(fromQuest ? t('Unlock this manager through event quests') : t('Unlock this manager in an event box'),
            165, footer + 14, 14, 284);
          const label = fromQuest ? t('View quests') : t('View boxes');
          const button = art.kit.finishButton(art.face, label, 41, footer + 28, 246, 44, 18);
          art.input.set('get-manager', { x: 41, y: footer + 28, width: 246, height: 44 }, {
            label, press: button.press, activate: () => this.goto(fromQuest ? 'quests' : 'shop:boxes'),
          });
        }
      } else if (manager.blockedBy === 'max-level') {
        managerWell(art.kit, art.face, footer, 42, true);
        art.text(t('Max level'), 165, footer + 20, 14, 280);
      } else if (manager.cardsRequired !== undefined && manager.blueCashRequired) {
        const label = t('Upgrade to level {level}', { level: manager.level + 1 });
        const button = managerPurchase(art.kit, art.face, footer, label, [
          { icon: 'manager-cards', value: manager.cards + ' / ' + manager.cardsRequired, short: manager.cards < manager.cardsRequired },
          { icon: 'cash-blue', value: formatRings(model.wallets.blueCash) + ' / ' + formatPrice(manager.blueCashRequired),
            short: model.wallets.blueCash.compareTo(manager.blueCashRequired) < 0 },
        ]);
        if (!inspectOnly) art.input.set('upgrade', button.bounds, { label, press: button.press, activate: () => this.upgradeManager(manager) });
      } else if (!inspectOnly) {
        const label = t('Upgrade to level {level}', { level: manager.level + 1 });
        managerWell(art.kit, art.face, footer, 79, true);
        const button = art.kit.finishButton(art.face, label, 41, footer + 28, 246, 44, 18);
        art.input.set('upgrade', { x: 41, y: footer + 28, width: 246, height: 44 }, {
          label, press: button.press, activate: () => this.upgradeManager(manager),
        });
      }
      return grown;
    } else if (station?.card && !inspectOnly) {
      return drawEventStationDetail(art, this.economy, this.content, station, station.card, () => this.upgradeStationCard(id));
    } else if (station) {
      // A received station card keeps its compact preview.
      art.kit.panel(art.face, 'quiet', inlineX(340, 14, 138), 74, 138, 164).tint = 0xede1d3;
      const {icon,tint} = stationQuestIcon(eventVenueLevel(this.content),station.slot);
      art.kit.icon(art.face,icon,inlineX(340, 83),156,102,tint);
      const level = art.kit.label(art.face, t('Level {level} / {max}', { level: data.level, max: data.maxLevel }), inlineX(340, 164), 91, 18, ink, true, rightToLeft() ? 1 : 0);
      level.scale.set(Math.min(1, 154 / Math.max(1, level.width)));
      const runtime = this.economy.runtime;
      const now = runtime.getBusinessStats(id);
      const next = data.level < data.maxLevel ? runtime.getBusinessStats(id, data.level + 1) : now;
      const amount = BigNumber.pool();
      const rings = (value: Exact) => formatRings(toGame(value, amount));
      const stat = (label: string, row: number, current: string, forecast: string) => {
        const y = 126 + row * 51;
        const heading = art.kit.label(art.face, label, inlineX(340, 164), y, 13, muted, false, rightToLeft() ? 1 : 0);
        heading.scale.set(Math.min(1, 158 / heading.width));
        const values = current === forecast ? current : rightToLeft() ? forecast + ' ← ' + current : current + ' → ' + forecast;
        art.kit.label(art.face, values, inlineX(340, 164), y + 19, 16, ink, true, rightToLeft() ? 1 : 0);
      };
      stat(t('Rings per outing'), 0, rings(now.payout), rings(next.payout));
      stat(t('Outing duration'), 1, outingDuration(now.durationSeconds), outingDuration(next.durationSeconds));
      if (now.nextLevelCost && next.nextLevelCost && !now.discountMultiplier.eq(next.discountMultiplier)) {
        stat(t('Station level price'), 2, rings(now.nextLevelCost), rings(next.nextLevelCost));
      }
      amount.free();
    }
    if (!manager) art.kit.rule(art.face, 18, 250, 304, 1, 0xd8c4ae);
    const locked = data.blockedBy === 'locked';
    if (!manager && !locked && data.cardsRequired !== undefined)
      art.text(
        t('{cards} / {required} cards', { cards: data.cards, required: data.cardsRequired }),
        170,
        274,
        15,
        260,
        data.cards < data.cardsRequired ? shortOnLight : undefined
      );
    if (!manager && !locked && data.blueCashRequired)
      art.text(
        t('{amount} / {required} blue cash', { amount: formatRings(model.wallets.blueCash), required: formatPrice(data.blueCashRequired) }),
        170,
        301,
        15,
        260,
        model.wallets.blueCash.compareTo(data.blueCashRequired) < 0 ? shortOnLight : undefined
      );
    if (data.blockedBy === 'locked' || data.blockedBy === 'max-level')
      art.text(data.blockedBy === 'locked' ? (station ? t('Open this station to upgrade its card') : t('Locked')) : t('Max level'), 170, 287, 18, 250);

  }
}
