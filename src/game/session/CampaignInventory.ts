import { CampaignMiniOffers } from '../offers/CampaignMiniOffers';
import { CampaignSupplyRun } from '../offers/CampaignSupplyRun';
import type { GameSession } from '../GameSession';
import type { PlayerData } from '../../storage/PlayerSave';
import type { GameAnalytics } from '../../analytics/GameAnalytics';
import type { AnalyticsParams } from '../../analytics/RockbiteAnalytics';
import { CampaignDailyCash } from './CampaignDailyCash';
import { BigNumber } from '../../game-data/BigNumber';
import { premiumStarterPack, starterPack, type StarterPackChoice } from '../boxes/StarterPack';
import { protectAdBreaksAfterPurchase } from '../../platform/ads/AdBreakPolicy';
import { firstLegacyGiftVenue, firstManagerGiftVenue, firstManagerId, firstOrdinaryGiftVenue, tutorialBoxVenue, type VenueBox, giftBoxType, tutorialBoxCards,
  boxCards, cashPacks, type CashPack, grantCards, grantPremiumManager, levelManager, managerBoxPrices, managerCard,
  managerDef, managerUpgradeOffer, type ManagerUpgradeOffer, managerEventReward, type ManagerBox } from '../managers/ManagerEconomy';
import { applyConsumable, extendTimer, remainingSeconds, consumables } from '../rewards/Consumables';
import type { ConsumableId, ConsumableReward } from '../rewards/RewardItem';

const oneCharge = new BigNumber('1');

/** Permanent currencies, manager purchases and their receipts share one durable write. */
export class CampaignInventory {
  readonly miniOffers: CampaignMiniOffers;
  readonly supplyRun: CampaignSupplyRun;
  readonly dailyCash: CampaignDailyCash;
  constructor(private readonly game: GameSession, private readonly gemsChanged: () => void,
    private readonly requireCurrent: () => void, private readonly telemetry: GameAnalytics) {
    this.miniOffers = new CampaignMiniOffers(game, telemetry);
    this.dailyCash = new CampaignDailyCash(game, telemetry, requireCurrent);
    this.supplyRun = new CampaignSupplyRun(game, telemetry);
  }
  get data() { return this.game.data; }

  recordGemReward(amount: BigNumber, origin: string, context?: AnalyticsParams) {
    this.telemetry.gems('source', 'reward', origin, amount, context);
  }

  commit(change: (data: PlayerData) => void) {
    if (this.game.levelFinished) throw new Error('Campaign level is finished');
    this.commitPermanent(change);
  }

  commitPermanent(change: (data: PlayerData) => void) {
    this.requireCurrent();
    this.game.dailyQuests?.refresh();
    const { data } = this;
    const pending = data.analytics.pending.length;
    const previous = { dailyQuests: data.dailyQuests, miniOffers: data.miniOffers, lastAdGrant: data.lastAdGrant, lastTicketGrant: data.lastTicketGrant,
      consumableReceipts: data.consumableReceipts, consumableStock: data.consumableStock, consumableUntil: data.consumableUntil,
      supplyRun: data.supplyRun, managers: data.managers, managerGiftBoxes: data.managerGiftBoxes, cash: data.cash, gems: data.gems,
      managerIntroPending: data.managerIntroPending, starterPackEndsAt: data.starterPackEndsAt,
      starterPackChoice: data.starterPackChoice, premiumStarterEndsAt: data.premiumStarterEndsAt, premiumStarterReceipt: data.premiumStarterReceipt,
      goldenDoorEnabled: data.goldenDoorEnabled, adTickets: data.adTickets,
      starterPackReceipt: data.starterPackReceipt, gemPurchaseReceipts: data.gemPurchaseReceipts,
      lteAwardsApplied: data.lteAwardsApplied, puzzleRewards: data.puzzleRewards, puzzlesAccepted: data.puzzlesAccepted,
      lastManagerEvent: data.lastManagerEvent,
      managerEventCards: data.managerEventCards, managerEventId: data.managerEventId };
    data.managers = { ...data.managers };
    data.cash = new BigNumber().set(data.cash);
    data.gems = new BigNumber().set(data.gems);
    data.lteAwardsApplied = [...(data.lteAwardsApplied ?? [])];
    try { change(data); this.game.savePlayerData(); }
    catch (error) { Object.assign(data, previous); data.analytics.pending.length = pending; throw error; }
    if (data.gems.compareTo(previous.gems) !== 0) this.gemsChanged();
    this.game.inventoryChanged();
  }

  /** Use a stable, source-prefixed receipt for a future rewarded ad or other replayable grant. */
  grantConsumable(receipt: string, reward: ConsumableReward) {
    this.requireCurrent();
    if (!receipt) throw Error('Missing consumable grant receipt');
    if (this.data.consumableReceipts.includes(receipt)) return true;
    this.commitPermanent(account => {
      applyConsumable(account, reward, Date.now());
      account.consumableReceipts = [...account.consumableReceipts, receipt];
    });
    return true;
  }

  useConsumable(id: ConsumableId) {
    const { data } = this;
    if (this.game.suspended || this.game.levelFinished) return false;
    const stock = data.consumableStock[id];
    if (!stock || stock.lessThen(oneCharge)) return false;
    const timers = extendTimer(data.consumableUntil, id, Date.now());
    if (!timers) return false;
    this.commit(account => {
      account.consumableStock = { ...account.consumableStock, [id]: new BigNumber().set(stock).sub(oneCharge).round() };
      account.consumableUntil = timers;
    });
    return true;
  }

  get activeSuperDoor() {
    return !this.game.suspended && remainingSeconds(this.data.consumableUntil, 'superDoor', Date.now()) > 0
      ? consumables.superDoor : undefined;
  }

  grantCurrencyPurchase(receipt: string, currency: 'gems' | 'adTickets', amount: BigNumber,
    capture?: () => void, origin = 'gem_pack', context?: AnalyticsParams) {
    this.requireCurrent();
    if (!receipt) throw Error('Missing currency purchase receipt');
    const data = this.data;
    if (!data.gemPurchaseReceipts.includes(receipt)) {
      const previous = { ...data.adBreaks };
      try {
        this.commitPermanent(() => {
          data.gemPurchaseReceipts = [...data.gemPurchaseReceipts, receipt];
          data[currency] = new BigNumber().set(data[currency]).add(amount).round();
          if (currency === 'gems') this.telemetry.gems('source', 'iap', origin, amount, context);
          protectAdBreaksAfterPurchase(data.adBreaks, Date.now(), this.game.interstitialConfig.cooldowns.afterPurchaseDays);
          capture?.();
        });
      } catch (error) {
        Object.assign(data.adBreaks, { purchaseProtectedUntil: undefined, spacingSource: undefined }, previous);
        throw error;
      }
    }
    return { firstPayment: data.gemPurchaseReceipts[0] === receipt };
  }

  get managerStageAvailable() {
    const { data } = this;
    return data.debugClearedVenues === undefined || data.location > 0 ||
      data.levelIndex >= (data.legacyManagerBalance ? firstLegacyGiftVenue : firstManagerGiftVenue);
  }

  private giftSource?: VenueBox[];
  private giftVenue = -1;
  private eligibleGifts: VenueBox[] = [];

  get availableGifts() {
    const { data } = this;
    if (data.debugClearedVenues === undefined || data.location > 0) return data.managerGiftBoxes;
    if (this.giftSource !== data.managerGiftBoxes || this.giftVenue !== data.levelIndex) {
      this.giftSource = data.managerGiftBoxes;
      this.giftVenue = data.levelIndex;
      const ordinary = !!data.legacyManagerBalance || !!data.starterPackReceipt || !!data.premiumStarterReceipt || data.levelIndex >= firstOrdinaryGiftVenue;
      this.eligibleGifts = this.managerStageAvailable ? this.giftSource.filter(box =>
        typeof box === 'number' ? tutorialBoxVenue[box] <= data.levelIndex : ordinary) : [];
    }
    return this.eligibleGifts;
  }

  openManagerGift() {
    const box = this.availableGifts[0];
    if (this.game.levelFinished || box === undefined) return;
    const cards = typeof box === 'number' ? tutorialBoxCards[box] : box;
    this.commit(data => {
      const index = data.managerGiftBoxes.indexOf(box);
      data.managerGiftBoxes = data.managerGiftBoxes.slice();
      data.managerGiftBoxes.splice(index, 1);
      if (box === 0) data.managerIntroPending = true;
      for (const id of cards) grantCards(data, id, 1);
      this.game.dailyQuests.stage('boxes');
    });
    return { type: giftBoxType(box), cards };
  }

  /** A player who deferred the first box may have spent the venue cash on an event recruit. */
  beginManagerIntroduction() {
    if (this.game.levelFinished || !this.data.managerIntroPending) return false;
    const card = managerCard(this.data, firstManagerId);
    this.commit(data => {
      data.managerIntroPending = false;
      if (card.level === 1 && data.cash.lessThen(card.cashCost)) data.cash.set(card.cashCost);
    });
    return card.level === 1;
  }

  get reachedStarterPackStage() {
    const { game, data } = this;
    return data.location > 0 || game.levelIndex > 2 || (game.levelIndex === 2 && game.run.stationLevels[2] > 0);
  }

  get canIntroduceStarterPack() {
    const { data, game } = this;
    return !data.starterPackEndsAt && !data.starterPackReceipt && !data.premiumStarterReceipt && data.location === 0 &&
      !data.managers[starterPack.manager] && !!data.managers['rail-conductor'] && !data.managerIntroPending &&
      this.reachedStarterPackStage && game.levelIndex <= 3;
  }

  introduceStarterPack(now: number, offerChoice = false) {
    if (!this.canIntroduceStarterPack) return false;
    this.commit(data => {
      data.premiumStarterEndsAt = offerChoice ? now + premiumStarterPack.durationMs : undefined;
      data.starterPackEndsAt = (data.premiumStarterEndsAt ?? now) + starterPack.durationMs;
      data.starterPackChoice = offerChoice ? 'undecided' : 'classic';
    });
    return true;
  }

  chooseStarterPack(choice: Exclude<StarterPackChoice, 'undecided'>, now: number) {
    const data = this.data;
    if (data.starterPackChoice !== 'undecided' || data.starterPackReceipt || data.premiumStarterReceipt ||
        now >= (data.premiumStarterEndsAt ?? 0) || this.game.levelFinished) return false;
    this.commit(data => {
      data.starterPackChoice = choice;
      if (choice === 'classic') data.starterPackEndsAt = now + starterPack.durationMs;
    });
    return true;
  }

  /** A verified payment can finish after expiry or during restore. Fulfill the original purchase once. */
  grantStarterPack(receipt: string, premium = false, context?: AnalyticsParams) {
    if (!receipt) throw new Error('Missing starter pack receipt');
    const { playSeconds, spacingSource, purchaseProtectedUntil } = this.data.adBreaks;
    try {
      const receiptKey = premium ? 'premiumStarterReceipt' : 'starterPackReceipt';
      if (!this.data[receiptKey]) this.commitPermanent(data => {
        const pack = premium ? premiumStarterPack : starterPack;
        const boxes = Array.from({ length: premium ? premiumStarterPack.boxes : 1 },
          () => boxCards('big', 1, data.location + 1, this.game.levelIndex));
        if (premium) {
          grantPremiumManager(data, 'nasser');
          data.adTickets = new BigNumber().set(data.adTickets).add(premiumStarterPack.tickets).round();
          data.goldenDoorEnabled ??= true;
        } else grantCards(data, starterPack.manager, 1);
        data.managerGiftBoxes = [...data.managerGiftBoxes, ...boxes];
        data.gems.add(pack.gems).round();
        this.telemetry.gems('source', 'iap', pack.productId, pack.gems, context);
        data[receiptKey] = receipt;
        data.gemPurchaseReceipts = [...data.gemPurchaseReceipts, receipt];
        protectAdBreaksAfterPurchase(data.adBreaks, Date.now(), this.game.interstitialConfig.cooldowns.afterPurchaseDays);
      });
    } catch (error) {
      Object.assign(this.data.adBreaks, { playSeconds, spacingSource, purchaseProtectedUntil });
      throw error;
    }
    return { firstPayment: this.data.gemPurchaseReceipts[0] === receipt };
  }

  upgradeManager(id: string) {
    if (this.game.levelFinished || !managerCard(this.data, id).canUpgrade) return false;
    this.commit(() => { levelManager(this.data, id); this.game.dailyQuests.stage('manager'); });
    return true;
  }

  buyManagerUpgrade(quote: ManagerUpgradeOffer) {
    if (this.game.levelFinished) return false;
    const current = managerUpgradeOffer(this.data, quote.id);
    if (!current || current.level !== quote.level || current.missingCards !== quote.missingCards ||
      current.missingCash.compareTo(quote.missingCash) !== 0 || current.cashGranted.compareTo(quote.cashGranted) !== 0 ||
      current.gems.compareTo(quote.gems) !== 0 ||
      this.data.gems.lessThen(current.gems)) return false;
    this.commit(() => {
      this.data.gems.sub(current.gems).round();
      this.data.cash.add(current.cashGranted).round();
      if (current.missingCards) grantCards(this.data, current.id, current.missingCards);
      if (!levelManager(this.data, current.id)) throw new Error('Manager upgrade could not be applied');
      this.telemetry.gems('sink', 'upgrade', 'manager:' + current.id, current.gems);
      this.game.dailyQuests.stage('manager');
    });
    return true;
  }

  buyManagerCash(id: CashPack) {
    const pack = cashPacks[id];
    if (!this.game.canShopForManagers || this.data.gems.lessThen(pack.gems)) return false;
    this.commit(() => {
      this.data.gems.sub(pack.gems).round();
      this.data.cash.add(pack.cash).round();
      this.telemetry.gems('sink', 'shop', 'manager_cash:' + id, pack.gems);
    });
    return true;
  }

  buyManagerBox(box: ManagerBox, eventManagerId?: string) {
    if (!this.game.canShopForManagers || this.data.gems.lessThen(managerBoxPrices[box])) return;
    if (eventManagerId && managerDef(eventManagerId).eventExclusive) return;
    const drops = boxCards(box, 1, this.data.location + 1, this.game.levelIndex, eventManagerId);
    this.commit(() => {
      this.data.gems.sub(managerBoxPrices[box]).round();
      for (const id of drops) grantCards(this.data, id, 1);
      this.telemetry.gems('sink', 'shop', 'manager_box:' + box, managerBoxPrices[box]);
      this.game.dailyQuests.stage('boxes');
    });
    return drops;
  }

  /** A track can report cumulative cards at any milestone. Replays and older occurrences pay nothing. */
  grantManagerEvent(occurrence: number, id: string, earned = managerEventReward.cards) {
    const manager = managerDef(id);
    if (this.game.levelFinished || !Number.isSafeInteger(occurrence) || occurrence < 1 || manager.scope !== 'event' || manager.eventExclusive) return false;
    if (occurrence < this.data.lastManagerEvent || !Number.isInteger(earned) || earned < 1 || earned > managerEventReward.cards) return false;
    const same = occurrence === this.data.lastManagerEvent;
    if (same && this.data.managerEventId !== id) return false;
    const claimed = same ? this.data.managerEventCards : 0;
    if (earned <= claimed) return false;
    this.commit(() => {
      this.data.lastManagerEvent = occurrence;
      this.data.managerEventCards = earned;
      this.data.managerEventId = id;
      grantCards(this.data, id, earned - claimed);
      if (earned === managerEventReward.cards) this.data.cash.add(managerEventReward.cash).round();
    });
    return true;
  }

}
