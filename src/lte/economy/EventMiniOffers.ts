import { miniOfferItem, miniRules, readMiniOffers, type SuperDoorQuote } from '../../game/offers/MiniOfferPolicy';
import { applyConsumable, consumables, type ConsumableTimers } from '../../game/rewards/Consumables';
import { uniqueId } from '../../platform/UniqueId';
import { remoteConfig } from '../../remote-config/RemoteConfig';

export interface EventMiniOfferSave {
  play: number;
  due: number;
  active?: { quote: SuperDoorQuote; remaining: number };
  consumableUntil?: Pick<ConsumableTimers, 'superDoor'>;
}

/** The occurrence owns both the foreground offer clock and the real-time boost expiry. */
export class EventMiniOffers {
  state: EventMiniOfferSave;
  campaignUnlocked = false;
  private readonly enabled = remoteConfig.flag('lte_super_door_mini_offer_enabled', true);

  constructor(private readonly now: () => number, saved?: EventMiniOfferSave) {
    const { play, due, active } = readMiniOffers(saved);
    this.state = { play, due };
    if (this.enabled && active?.quote.kind === 'superDoor') this.state.active = { quote: active.quote, remaining: active.remaining };
    const until = saved?.consumableUntil?.superDoor;
    if (until && Number.isSafeInteger(until)) this.state.consumableUntil = { superDoor: until };
  }

  get active() { return this.campaignUnlocked ? this.state.active : undefined; }
  get boost() { return (this.state.consumableUntil?.superDoor ?? 0) > this.now() ? consumables.superDoor : undefined; }

  tick(dt: number, canSee: boolean, adReady: boolean) {
    if (!this.campaignUnlocked || !this.enabled || !canSee || !Number.isFinite(dt) || dt <= 0) return;
    const state = this.state;
    state.play += dt;
    if (state.active) {
      state.active.remaining -= dt;
      if (state.active.remaining <= 0) this.pass(state.active.quote.id);
    } else if (state.play >= state.due && adReady && !this.boost) {
      state.active = { quote: { id: uniqueId(), kind: 'superDoor', seconds: miniRules.doorSeconds }, remaining: miniRules.visibleSeconds };
      state.due = state.play + miniRules.repeatLock;
    }
  }

  pass(id: string) {
    if (this.active?.quote.id !== id) return;
    delete this.state.active;
    this.state.due = Math.max(this.state.due, this.state.play + miniRules.ignoredWait);
  }

  activate(quote: SuperDoorQuote) {
    // Replace the schedule so a failed event save can restore it with its original timer.
    const state = { ...this.state, active: undefined, due: this.state.play + miniRules.claimedWait };
    // The server clock offset can include half a millisecond after a round-trip measurement.
    applyConsumable(state, miniOfferItem(quote), Math.floor(this.now()));
    this.state = state;
  }
}
