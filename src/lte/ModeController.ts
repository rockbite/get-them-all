import type { LteAnalytics } from '../analytics/LteAnalytics';
import { miniOffersUnlocked } from '../game/offers/MiniOfferPolicy';
import { balloonDay } from './economy/EventBalloon';
import { haykBalloonEnabled } from '../experiments/hayk-balloon/HaykBalloonExperiment';
import type { EventAdPlacement, EventAdTarget } from '../app/RewardedAds';
import type { Container } from 'pixi.js';
import type { WebGPURenderer } from 'three/webgpu';
import type { GameSession } from '../game/GameSession';
import type { OccurrenceDescriptor, CalendarResponse } from './contract/calendar';
import type { EventContent, EventContentRefs } from './content/types';
import { EventEconomy } from './economy/EventEconomy';
import type { EventSession } from './EventSession';
import { pinnedPlayableSkin, type EventSave, type SettledEventSave } from './save/EventSave';
import { EventPersistence } from './save/EventPersistence';
import type { EventSaveStore } from './save/EventSaveStore';
import { EventClock } from './time/EventClock';
import { EventTimekeeper } from './time/EventTimekeeper';
import { settleEventAway, recordAway } from './time/settleEventAway';

import type { StorePlatform, StoreProduct } from '../platform/billing/StoreAdapter';
import { StoreError } from '../platform/billing/StoreAdapter';
import { uniqueId } from '../platform/UniqueId';
import type { OfferCheckout } from './economy/EventOffers';

interface SavedCheckout {
  record: EventSave | SettledEventSave;
  id: string;
  checkout: Pick<OfferCheckout, 'productId' | 'contextId' | 'transactionId' | 'owner'>;
}

export interface ModeHud {
  readonly root: Container;
  update(dt: number): void;
  readonly taps: {
    balloon?(until: number): void;
    markerAt(x: number,y: number): number | undefined;
    open(index: number): void;
    dismiss(): void;
    fieldActionAt?(x: number, y: number): (() => void) | undefined;
  };
  beforeWorldRender?(renderer: WebGPURenderer,dt: number): void;
  renderOverlayScene?(renderer: WebGPURenderer,dt: number): boolean;
  readonly busy: boolean;
  over?(): void;
  destroy(): void;
}
interface MountedVisit { session: EventSession; hud: ModeHud; dispose(): void }
export interface EventVisit extends MountedVisit {
  economy: EventEconomy; timekeeper: EventTimekeeper; persistence: EventPersistence;
}
export type Mode = {kind:'home'} | {kind:'switching'} | {kind:'event'; occurrenceId:string; visit:EventVisit};
export class ModeSwitchError extends Error {
  constructor(readonly reason: 'campaign-busy'|'save', cause?: unknown) { super(reason, {cause}); }
}
export interface ModeCalendar {
  snapshot: CalendarResponse | null;
  serverNow(): number;
  refresh(reason: 'boundary'|'foreground'|'enter'|'rejected'): Promise<CalendarResponse>;
  onChange(listener: (value: CalendarResponse | null) => void): () => void;
  readonly status?: string;
}
export interface ModeDependencies {
  analytics?: Pick<LteAnalytics, 'enter'|'exit'|'questClaimed'|'gemMovement'>;
  game: GameSession; homeHud: ModeHud; store: EventSaveStore; playerId(): string;
  calendar: ModeCalendar;
  testOfferPurchases?: boolean;
  loadContent(refs: EventContentRefs): Promise<EventContent>;
  mount(occ: OccurrenceDescriptor, content: EventContent, economy: EventEconomy, timekeeper: EventTimekeeper, persistence: EventPersistence): MountedVisit;
  notify(reason: 'enter'|'home'|'background'|'away'|'time-forward'): void;
  restoreScene?(): void;
  canSettle?(id: string): boolean;
  prune?(refs: EventContentRefs[]): void | Promise<void>;
}
const adReceiptPrefix: Record<EventAdPlacement, string> = {
  'event-mini-offer': 'mini/',
  'event-balloon': 'balloon/',
  'event-away-earnings': 'away/',
  'event-package-action': 'action/',
  'event-income-boost': 'boost/',
  'event-blue-cash': 'blue/',
};
function grantEventAd(economy: EventEconomy, record: EventSave, placement: EventAdPlacement, grantId: string, payment?: 'ad-ticket' | 'reserved-ad-ticket', target?: EventAdTarget) {
  const debit = payment === 'ad-ticket' ? payment : undefined;
  switch (placement) {
    case 'event-mini-offer': return !!target && typeof target === 'object' && 'kind' in target && target.kind === 'superDoor' &&
      economy.grantMiniOffer(grantId, target, payment);
    case 'event-balloon': return typeof target === 'number' && economy.grantBalloon(grantId, target, debit);
    case 'event-away-earnings': return !!target && typeof target === 'object' && 'reportId' in target && economy.grantAwayBonus(record, target, grantId, debit);
    case 'event-package-action':
      if (target && typeof target === 'object' && 'skinHash' in target)
        return target.skinHash === record.content.skin.sha256 && economy.grantPackageAction(grantId, payment, target.instance);
      return !record.playableSkinPinned && (target === undefined || typeof target === 'number') &&
        economy.grantPackageAction(grantId, payment, target);
    case 'event-income-boost': return economy.grantAdBoost(grantId, debit);
    case 'event-blue-cash': return economy.grantBlueCashAd(grantId, debit);
  }
}

export class ModeController {
  mode: Mode = {kind:'home'};
  private unsubscribe: () => void;
  private reconciling = false;
  private again = false;
  private stopped = false;
  private trimmed = new Set<string>();
  constructor(private deps: ModeDependencies) {
    this.unsubscribe = deps.calendar.onChange(() => { void this.refreshRecords(); });
  }
  get joined() { return new Set(this.deps.store.ids(this.deps.playerId())); }
  get activeHud() { return this.mode.kind === 'event' ? this.mode.visit.hud : this.deps.homeHud; }
  redeemAdTicket(id: string, placement: EventAdPlacement, grantId: string, reserved = false, target?: EventAdTarget) {
    const mode = this.mode;
    if (mode.kind !== 'event' || mode.occurrenceId !== id || (mode.visit.timekeeper.simulationPaused && placement !== 'event-away-earnings') ||
      this.deps.calendar.serverNow() >= mode.visit.persistence.record.endsAtMs) return false;
    if (!grantId) return false;
    return grantEventAd(mode.visit.economy, mode.visit.persistence.record, placement, grantId, reserved ? 'reserved-ad-ticket' : 'ad-ticket', target);
  }
  async applyAdReward(id: string, placement: EventAdPlacement, grantId: string, target?: EventAdTarget): Promise<boolean> {
    const record = this.record(id);
    if (!record || !grantId) return false;
    if (record.lifecycle === 'settled') return false;
    if (record.economy.earlierAdGrants?.includes(adReceiptPrefix[placement] + grantId)) return true;
    const receipt = placement === 'event-income-boost' ? record.economy.lastAdBoostGrant : record.economy.lastBlueCashAdGrant;
    if ((placement === 'event-income-boost' || placement === 'event-blue-cash') && receipt === grantId) return true;
    if (record.lifecycle === 'ended' || this.deps.calendar.serverNow() >= record.endsAtMs) return false;
    if (this.mode.kind === 'event' && this.mode.occurrenceId === id) return grantEventAd(this.mode.visit.economy, record, placement, grantId, undefined, target);
    const content = await this.deps.loadContent(record.content);
    if (this.stopped || this.deps.playerId() !== record.playerId) return false;
    // Fetching can span another callback, an entry or an end. Use the newest record.
    const live = this.mode;
    if (live.kind === 'event' && live.occurrenceId === id) return this.applyAdReward(id,placement,grantId,target);
    const latest = this.record(id);
    if (!latest || latest.lifecycle !== 'joined' || this.deps.calendar.serverNow() >= latest.endsAtMs) return false;
    if (latest.content.skin.sha256 !== record.content.skin.sha256) return this.applyAdReward(id,placement,grantId,target);
    let persistence: EventPersistence;
    const economy = new EventEconomy({
      profitMultiplier: this.profitMultiplier,
      nowMs: () => this.deps.calendar.serverNow(), endsAtMs: () => latest.endsAtMs,
      content, otherBalloonClaims: this.otherBalloonClaims(id), saved: latest.economy, gems: this.deps.game.gemJournal, commit: (...args) => persistence.commit(...args),
    });
    try {
      persistence = new EventPersistence(latest,economy,this.deps.store,this.deps.game.gemJournal);
      this.trackGems(economy, latest);
      recordAway(latest,settleEventAway(economy,latest,this.deps.calendar.serverNow()));
      persistence.commit();
      return grantEventAd(economy, latest, placement, grantId, undefined, target);
    } finally { economy.dispose(); }
  }
  reserveOffer(economy: EventEconomy, id: string, quote: StoreProduct, openContext?: string,
    platform: StorePlatform = 'android', owner?: string) {
    this.deps.store.requireCurrentAccount();
    const mode = this.mode;
    if (this.stopped || mode.kind !== 'event' || mode.visit.economy !== economy ||
        mode.visit.persistence.record.playerId !== this.deps.playerId() || mode.visit.timekeeper.simulationPaused)
      throw Error('Event checkout is no longer available.');
    if (openContext && mode.visit.persistence.record.economy.offers?.activations[id]?.checkout?.contextId !== openContext)
      throw Error('Another offer at this price is awaiting store confirmation.');
    if (!openContext && mode.visit.persistence.record.economy.offers?.activations[id]?.checkout?.pendingApproval)
      throw new StoreError('pending', 'Waiting for purchase confirmation.');
    const contextId = economy.reserveOffer(id, quote, uniqueId(), platform, owner);
    if (!contextId) throw Error('Event offer is no longer available.');
    return contextId;
  }
  cancelOffer(economy: EventEconomy, id: string, contextId: string) {
    if (!this.stopped && this.mode.kind === 'event' && this.mode.visit.economy === economy &&
        this.mode.visit.persistence.record.playerId === this.deps.playerId()) economy.cancelOffer(id, contextId);
  }
  pendingOffer(economy: EventEconomy, id: string, contextId: string) {
    if (!this.stopped && this.mode.kind === 'event' && this.mode.visit.economy === economy &&
        this.mode.visit.persistence.record.playerId === this.deps.playerId()) economy.pendingOffer(id, contextId);
  }
  private savedCheckouts(player: string) {
    return this.deps.store.list(player).flatMap<SavedCheckout>(record => record.lifecycle === 'settled'
      ? (record.paidOffers ?? []).map(checkout => ({ record, id: '', checkout }))
      : Object.entries(record.economy.offers?.activations ?? {}).flatMap(([id, activation]) =>
        activation.checkout ? [{ record, id, checkout: activation.checkout }] : []));
  }
  offerContextOwner(productId: string, contextId: string) {
    this.deps.store.requireCurrentAccount();
    const player = this.deps.playerId();
    if (!player || !contextId || this.stopped) return undefined;
    const matches = this.savedCheckouts(player).filter(entry => entry.checkout.contextId === contextId);
    return matches.length === 1 && matches[0].checkout.productId === productId ? matches[0].checkout.owner : undefined;
  }
  async fulfillOffer(productId: string, contextId: string, transactionId: string) {
    const { store } = this.deps;
    store.requireCurrentAccount();
    const player = this.deps.playerId();
    if (!player || !contextId || !transactionId || this.stopped) throw Error('Event purchase recovery pending.');
    const entries = this.savedCheckouts(player);
    const prior = entries.find(entry => entry.checkout.transactionId === transactionId);
    if (prior) {
      if (prior.checkout.productId === productId && prior.checkout.contextId === contextId) return null;
      throw Error('Transaction already belongs to another event offer.');
    }
    const entry = entries.find(entry => entry.checkout.contextId === contextId);
    if (!entry || entry.record.lifecycle === 'settled' || entry.checkout.productId !== productId || entry.checkout.transactionId)
      throw Error('No matching event checkout for this purchase.');
    const record = entry.record;
    const grant = (economy: EventEconomy) => {
      const result = economy.fulfillOffer(entry.id, productId, contextId, transactionId);
      if (!result) throw Error('Event offer does not match the purchase.');
      return result;
    };
    const mounted = () => this.mode.kind === 'event' && this.mode.occurrenceId === record.occurrenceId &&
      this.mode.visit.persistence.record.playerId === player ? this.mode.visit.economy : undefined;
    const current = mounted();
    if (current) return grant(current);
    const content = await this.deps.loadContent(record.content);
    store.requireCurrentAccount();
    if (this.stopped || this.deps.playerId() !== player) throw Error('Event player changed.');
    // Loading the pinned package can overlap entry, expiry or a save. Resume on the current owner.
    const live = mounted();
    if (live) return grant(live);
    const latest = store.load(player, record.occurrenceId);
    if (!latest || latest.lifecycle === 'settled') throw Error('Event checkout is unavailable.');
    let persistence: EventPersistence;
    const economy = new EventEconomy({
      profitMultiplier: this.profitMultiplier,
      content, saved: latest.economy, gems: this.deps.game.gemJournal,
      nowMs: () => this.deps.calendar.serverNow(), endsAtMs: () => latest.endsAtMs,
      commit: (...args) => persistence.commit(...args),
    });
    try {
      persistence = new EventPersistence(latest, economy, store, this.deps.game.gemJournal);
      this.trackGems(economy, latest);
      return grant(economy);
    } finally { economy.dispose(); }
  }
  private readonly profitMultiplier = () => this.deps.game.ringShop.permanentMultiplier;

  private trackGems(economy: EventEconomy, record: EventSave) {
    const analytics = this.deps.analytics;
    if (analytics) economy.onGemMovement = movement => analytics.gemMovement(record, movement);
  }

  private otherBalloonClaims(occurrenceId: string) {
    const day = balloonDay(this.deps.calendar.serverNow());
    let count = 0;
    for (const record of this.deps.store.list(this.deps.playerId())) {
      if (record.occurrenceId === occurrenceId) continue;
      const claims = record.lifecycle === 'settled' ? record.balloonClaims : record.economy.balloon?.claims;
      if (claims?.day === day) count += claims.count;
    }
    return { day, count };
  }
  scoreState() {
    if (this.mode.kind !== 'event') return null;
    const {occurrenceId,visit} = this.mode;
    return {occurrenceId, endsAtMs:visit.persistence.record.endsAtMs, score:visit.economy.score,
      stageThresholds:visit.economy.content.stages.map(stage => stage.threshold)};
  }
  onClosed(_id: string) { void this.deps.calendar.refresh('rejected').catch(() => {}); }
  record(id: string) {
    return this.mode.kind === 'event' && this.mode.occurrenceId === id ? this.mode.visit.persistence.record :
      this.deps.store.load(this.deps.playerId(), id);
  }
  resultsSeen(id: string) {
    const save = this.record(id);
    return save?.lifecycle === 'settled' || !!save?.resultsSeen;
  }
  markResultsSeen(id: string) {
    const record = this.record(id);
    if (!record || record.lifecycle === 'settled') return;
    record.resultsSeen = true;
    this.write(record);
    void this.refreshRecords();
  }
  onAccepted(score: string, acceptedAtMs: number, id: string) {
    const record = this.record(id);
    if (!record || record.lifecycle === 'settled' || acceptedAtMs < record.score.acceptedAtMs) return;
    record.score = {accepted:score, acceptedAtMs};
    if (record.final) record.final.acceptedScore = score;
    this.write(record);
  }
  private write(record: EventSave) {
    if (this.mode.kind === 'event' && this.mode.occurrenceId === record.occurrenceId) this.mode.visit.persistence.commit();
    else this.deps.store.write(record);
  }
  enter(occ: OccurrenceDescriptor, content: EventContent) {
    const {game,homeHud,store,calendar} = this.deps;
    if (this.mode.kind !== 'home' || homeHud.busy || game.levelFinished || game.drainingLevel || game.away.report)
      throw new ModeSwitchError('campaign-busy');
    this.mode = {kind:'switching'};
    let keeper: EventTimekeeper | undefined, mounted: MountedVisit | undefined, ownedEconomy: EventEconomy | undefined;
    try {
      game.suspend();
      const playerId = this.deps.playerId();
      const saved = store.load(playerId,occ.id);
      if (saved && (saved.lifecycle !== 'joined' || saved.content.balance.id !== occ.balance.id ||
        saved.content.balance.version !== occ.balance.version || saved.content.balance.sha256 !== occ.balance.sha256))
        throw new Error('Event save is incompatible with this occurrence');
      const pinned = pinnedPlayableSkin(saved, occ);
      if (pinned && pinned.sha256 !== content.refs.skin.sha256)
        throw Error('Event package changed during entry');
      let persistence: EventPersistence;
      const canAct = () => !keeper?.isOver && !!persistence && calendar.serverNow() < persistence.record.endsAtMs &&
        persistence.record.paidThroughMs < persistence.record.endsAtMs;
      const endsAtMs = Date.parse(occ.endsAt);
      const economy = ownedEconomy = new EventEconomy({
        managerAccountCurrent: () => store.accountCurrent,
        profitMultiplier: this.profitMultiplier,
        nowMs: () => calendar.serverNow(), endsAtMs: () => persistence?.record.endsAtMs ?? endsAtMs,
        otherBalloonClaims: this.otherBalloonClaims(occ.id), testOfferPurchases: this.deps.testOfferPurchases, canAct, content, saved: saved?.economy, gems: game.gemJournal,
        onTimeForward: () => this.deps.notify('time-forward'), commit: (...args) => persistence.commit(...args),
      });
      economy.miniOffers.campaignUnlocked = miniOffersUnlocked(game.data);
      economy.balloon.finalizeOnDisplay = haykBalloonEnabled(game.data);
      const paidThroughMs = Math.min(calendar.serverNow(), endsAtMs);
      const skin = (occ.playableSkin || saved?.playableSkinPinned) ? content.refs.skin : occ.skin;
      const refs = {skin, balance:occ.balance, rewardPack:occ.rewardPack};
      const record: EventSave = saved ?? {version:1, occurrenceId:occ.id, playerId, lifecycle:'joined', endsAtMs, paidThroughMs,
        content:refs, economy:economy.save(Math.floor(paidThroughMs)), score:{accepted:'0',acceptedAtMs:0}};
      record.endsAtMs = endsAtMs;
      record.content = refs;
      if (skin.sha256 !== occ.skin.sha256) record.playableSkinPinned = true;
      persistence = new EventPersistence(record,economy,store,game.gemJournal);
      this.trackGems(economy, record);
      const clock = new EventClock(calendar, () => record.endsAtMs);
      recordAway(record,settleEventAway(economy,record,clock.serverNow()));
      persistence.commit();
      keeper = new EventTimekeeper(economy,persistence,clock,reason => calendar.refresh(reason), reason => this.deps.notify(reason), () => {
        if (calendar.snapshot?.previous?.occurrence.id === occ.id) this.finish(record,economy);
        mounted?.hud.over?.();
      });
      mounted = this.deps.mount(occ,content,economy,keeper,persistence);
      homeHud.root.visible = false;
      this.mode = {kind:'event',occurrenceId:occ.id,visit:{...mounted,economy,timekeeper:keeper,persistence}};
      keeper.start();
      this.deps.notify('enter');
      this.deps.analytics?.enter(this.mode.visit, !!saved);
      if (this.deps.analytics) economy.onQuestClaimed = quest => this.deps.analytics?.questClaimed(quest);
    } catch (error) {
      try { keeper?.dispose(); mounted?.dispose(); ownedEconomy?.dispose(); this.deps.restoreScene?.(); game.resume(); }
      finally { homeHud.root.visible = true; this.mode = {kind:'home'}; }
      throw new ModeSwitchError('save',error);
    }
  }
  goHome(restricted = false) {
    if (this.mode.kind !== 'event' || (!restricted && this.mode.visit.hud.busy)) return;
    const {visit} = this.mode;
    visit.persistence.commit();
    this.collectDoorPassages(visit.persistence.record);
    this.deps.notify('home');
    this.deps.analytics?.exit(visit, restricted);
    this.mode = {kind:'switching'};
    visit.timekeeper.dispose();
    visit.dispose();
    visit.economy.dispose();
    this.deps.restoreScene?.();
    this.deps.game.resume();
    this.deps.homeHud.root.visible = true;
    this.mode = {kind:'home'};
    void this.refreshRecords();
  }
  private collectDoorPassages(record: EventSave) {
    const count = record.economy.doorPassages;
    if (count && count !== '0') this.deps.game.collectEventDoorPassages(record.occurrenceId, count);
  }

  private finish(record: EventSave, economy: EventEconomy) {
    record.lifecycle = 'ended';
    delete record.report;
    record.final = {localScore:economy.score,acceptedScore:record.score.accepted};
    record.economy = economy.save(Math.floor(record.paidThroughMs));
    this.write(record);
  }
  async refreshRecords() {
    if (this.reconciling) { this.again = true; return; }
    this.reconciling = true;
    try {
      const {store,calendar} = this.deps, snapshot = calendar.snapshot, player = this.deps.playerId();
      if (!player || this.stopped) return;
      if (!this.trimmed.has(player)) { store.trimSettled(player, calendar.serverNow()); this.trimmed.add(player); }
      for (const id of store.ids(player)) {
        const record = this.record(id);
        if (!record || record.lifecycle === 'settled') continue;
        const visit = this.mode.kind === 'event' && this.mode.occurrenceId === id ? this.mode.visit : undefined;
        if (!visit) this.collectDoorPassages(record);
        if (!snapshot) continue;
        const previous = snapshot.previous?.occurrence.id === id ? snapshot.previous : null;
        const active = snapshot.active?.occurrence.id === id ? snapshot.active.occurrence : null;
        const descriptor = active ?? previous?.occurrence;
        if (descriptor && Date.parse(descriptor.endsAt) !== record.endsAtMs) {
          record.endsAtMs = Date.parse(descriptor.endsAt);
          this.write(record);
        }
        if (visit) {
          if (previous && visit.timekeeper.isOver && record.lifecycle === 'joined') this.finish(record,visit.economy);
          visit.timekeeper.pollEnd();
          continue;
        }
        if (record.lifecycle === 'ended') {
          const checkouts = Object.values(record.economy.offers?.activations ?? {}).flatMap(a => a.checkout ?? []);
          if (checkouts.some(c => !c.transactionId)) continue;
          if (record.resultsSeen && (previous?.finalized || !previous) && this.deps.canSettle?.(id) && record.final)
            store.write({version:1,playerId:player,occurrenceId:id,endsAtMs:record.endsAtMs,final:record.final,lifecycle:'settled',
              ...(record.economy.balloon?.claims && { balloonClaims: record.economy.balloon.claims }),
              ...(checkouts.length > 0 && { paidOffers: checkouts.map(({contextId, productId, transactionId, owner}) =>
                ({contextId, productId, transactionId: transactionId!, ...(owner && { owner })})) })});
          continue;
        }
        if (active || (!previous && (calendar.status !== 'fresh' || calendar.serverNow() < record.endsAtMs))) continue;
        const content = await this.deps.loadContent(record.content);
        if (this.stopped || calendar.snapshot !== snapshot || (this.mode.kind === 'event' && this.mode.occurrenceId === id)) continue;
        const latest = store.load(player,id);
        if (latest?.lifecycle !== 'joined') continue;
        const economy = new EventEconomy({
          profitMultiplier: this.profitMultiplier,
          nowMs: () => calendar.serverNow(), endsAtMs: () => latest.endsAtMs,
          content, saved: latest.economy, gems: this.deps.game.gemJournal, commit() {},
        });
        try {
          settleEventAway(economy,latest,latest.endsAtMs);
          economy.settleAllTransit();
          latest.paidThroughMs = latest.endsAtMs;
          this.finish(latest,economy);
        } finally { economy.dispose(); }
      }
      if (!snapshot) return;
      const refs = [snapshot.active,snapshot.next,snapshot.previous].flatMap(slot => {
        if (!slot) return [];
        const occ = slot.occurrence;
        return occ.playableSkin ? [occ, {...occ, skin:occ.playableSkin}] : [occ];
      });
      await this.deps.prune?.([...refs,...store.contentRefs(player)]);
    } catch (error) { console.warn('Event record maintenance will retry.',error); }
    finally {
      this.reconciling = false;
      if (this.again && !this.stopped) { this.again = false; void this.refreshRecords(); }
    }
  }
  update(dt: number) {
    if (this.mode.kind === 'event') this.mode.visit.timekeeper.pollEnd();
    this.activeHud.update(dt);
  }
  destroy() {
    this.stopped = true;
    this.unsubscribe();
    if (this.mode.kind === 'event') {
      const {visit} = this.mode;
      visit.persistence.commit(); visit.timekeeper.dispose(); visit.dispose(); visit.economy.dispose();
    }
  }
}
