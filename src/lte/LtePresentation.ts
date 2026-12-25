import { eventAwayCardSource } from './eventAwayCardSource';
import type { LteOfferAnalytics } from '../analytics/LteAnalytics';
import type { GameCommerce } from '../platform/GamePlatform';
import type { GameHud } from '../ui/GameHud';
import type { HudKit } from '../ui/HudKit';
import type { HudEffects } from '../vfx/HudEffects';
import type { World } from '../game/World';
import { CampaignEventEntry } from '../ui/lte/CampaignEventEntry';
import { EventHud } from '../ui/lte/EventHud';
import { EventPlayPresentation } from './EventPlayPresentation';
import type { CampaignEventOptions, EventScreenSource } from '../ui/lte/EventUiTypes';
import type { AwardInbox } from './awards/AwardInbox';
import type { EventContentLoader } from './content/EventContentLoader';
import type { EventContent } from './content/types';
import type { OccurrenceDescriptor } from './contract/calendar';
import type { StandingsResponse } from './contract/competition';
import type { EventEconomy } from './economy/EventEconomy';
import type { EventSession } from './EventSession';
import type { TutorialManager } from '../tutorial/TutorialManager';
import type { EntryFailure, EntryPhase, EventEntryFlow } from './EventEntryFlow';
import { eventEntryState, rewardQueue, type EventEntryState } from './eventEntry';
import { EventPresentationContent } from './EventPresentationContent';
import type { ModeController } from './ModeController';
import type { EventCalendar } from './net/EventCalendar';
import type { EventAwayReport } from './save/EventSave';

interface PresentationOptions {
  analytics?: CampaignEventOptions['analytics'] & LteOfferAnalytics;
  http: import('./net/LteHttp').LteHttp;
  storage: Storage;
  host: HTMLElement; kit: HudKit; fx: HudEffects; campaignHud: GameHud;
  uiRenderer: import('pixi.js').Renderer;
  calendar: EventCalendar; loader: EventContentLoader; inbox: AwardInbox;
  flow: EventEntryFlow; modes: ModeController;
  commerce?: GameCommerce;
  preview?: string;
  flushScore(): Promise<void>;
  unlocked(): boolean;
  standings(id: string): Promise<StandingsResponse>;
  place(id: string): number | undefined;
  setPlace(id: string, place: number): void;
}

export interface EventHudVisit {
  playableSkinHash?: string;
  tutorial: TutorialManager;
  uiRenderer: import('pixi.js').Renderer;
  occurrence: OccurrenceDescriptor; content: EventContent; economy: EventEconomy; world: World; session?: EventSession;
  away(): EventAwayReport | undefined;
  dismissAway(id: string): void;
}

export class LtePresentation {
  private readonly cards: EventPresentationContent;
  private readonly entry: CampaignEventEntry;
  private readonly unsubscribe: () => void;
  private readonly source: EventScreenSource;
  private readonly preview = import.meta.env.DEV ? new URLSearchParams(location.search).get('ltePreview') : null;
  private previewStarted = false;
  private previewPhase: EntryPhase | undefined;
  private syncing?: Promise<void>;
  private disposed = false;
  private revision = -1;
  private claimable: {occurrenceId: string; count: number}[] = [];
  private nextAwardExpiry = Infinity;
  private updateOnly?: string;
  private legacyFinalChecked?: string;
  private stages = new Map<string, number>();
  private lastSecond = NaN;
  private cachedEntry: EventEntryState = {kind: 'hidden'};

  constructor(private readonly options: PresentationOptions) {
    const { kit, fx, inbox, calendar, campaignHud } = options;
    this.cards = new EventPresentationContent(options.loader, options.uiRenderer, calendar);
    if (this.preview === 'briefing') {
      const phase = new URLSearchParams(location.search).get('phase');
      if (phase === 'downloading') this.previewPhase = {kind:'downloading',progress:.49,transfer:{ received:490000, total:1000000, bytesPerSecond:82000 }};
      else if (phase === 'joining' || phase === 'switching') this.previewPhase = {kind:phase};
      else if (phase && ['offline','server','stale','download','content','update-required','campaign-busy','save'].includes(phase))
        this.previewPhase = {kind:'failed',reason:phase as EntryFailure};
    }
    this.source = {
      storage: options.storage,
      uiRenderer: options.uiRenderer,
      playerMenu: campaignHud.playerMenu,
      inspectManager: (manager, source, layer) => campaignHud.managers?.inspect(manager, source, layer),
      refreshResults: () => { void calendar.refresh('boundary').catch(() => {}); },
      inbox, standings: id => this.standings(id),
      syncStage: async id => {
        const mode = options.modes.mode;
        if (mode.kind === 'event' && mode.occurrenceId === id && calendar.serverNow() < mode.visit.persistence.record.endsAtMs)
          await options.flushScore();
        const active = calendar.snapshot?.active;
        const joinedAtHome = mode.kind === 'home' && active?.joined && active.occurrence.id === id;
        await Promise.all([this.receiveAwards(), joinedAtHome && this.standings(id)]);
      }, resultsSeen: id => options.modes.markResultsSeen(id),
      prepare: id => this.prepare(id),
      details: id => {
        this.refreshAwards();
        const mode = options.modes.mode;
        const reached = mode.kind === 'event' && mode.occurrenceId === id ? mode.visit.economy.model.score.stagesReached : this.stages.get(id) ?? 0;
        return this.cards.details(id, calendar.serverNow(), reached, options.place(id));
      },
    };
    this.entry = new CampaignEventEntry({
      analytics: options.analytics,
      ...this.source, kit, fx, entry: () => this.state(), stale: () => calendar.status === 'stale',
      prepareEntry: id => options.flow.prepare(id), retry: () => options.flow.retry(),
      phase: () => this.previewPhase ?? options.flow.phase, enter: id => { this.previewPhase = undefined; options.flow.enter(id); }, closeBriefing: () => options.flow.cancel(),
      olderResults: id => this.updateOnly === id ? undefined : this.updateOnly,
    });
    campaignHud.attachEventEntry(this.entry);
    this.unsubscribe = calendar.onChange(() => this.refresh(true));
    this.refresh();
  }

  private refreshAwards() {
    const { inbox, calendar } = this.options;
    const now = calendar.serverNow();
    if (this.revision === inbox.revision && now < this.nextAwardExpiry) return;
    this.revision = inbox.revision;
    const awards = inbox.awards();
    const finished = calendar.snapshot?.awards.finished ?? [];
    this.claimable = rewardQueue(finished, awards, award => inbox.status(award), now);
    this.nextAwardExpiry = Infinity;
    for (const award of [...awards, ...finished]) {
      const expiry = Date.parse(award.expiresAt);
      if (expiry > now) this.nextAwardExpiry = Math.min(expiry, this.nextAwardExpiry);
    }
    this.stages.clear();
    this.updateOnly = awards.find(a => a.occurrenceId !== calendar.snapshot?.active?.occurrence.id &&
      inbox.status(a) === 'needs-update')?.occurrenceId;
    for (const award of awards) {
      if (award.stage) this.stages.set(award.occurrenceId, Math.max(award.stage, this.stages.get(award.occurrenceId) ?? 0));
    }
    for (const [id, meta] of Object.entries(inbox.occurrences)) this.cards.rememberAward(id, meta.skin, meta.endsAt);
    this.lastSecond = NaN;
  }

  rewardsBeforeEntry() { return this.state().kind === 'results'; }

  private state() {
    this.refreshAwards();
    const { calendar, modes, unlocked } = this.options;
    const nowMs = calendar.serverNow();
    const second = Math.floor(nowMs / 1000);
    if (this.lastSecond !== second) {
      this.lastSecond = second;
      this.cachedEntry = eventEntryState({ unlocked: unlocked(), nowMs, calendar: calendar.snapshot,
        checkingAwards: calendar.snapshot?.awards.finished === undefined &&
          !!calendar.snapshot?.awards.outstanding && this.legacyFinalChecked !== calendar.snapshot.previous?.occurrence.id,
        hasSave: id => modes.joined.has(id), claimable: this.claimable });
    }
    const state = this.cachedEntry;
    if (state.kind === 'active' && !state.updateRequired && this.cards.needsUpdate(state.occurrence.id))
      return {...state, updateRequired:true};
    return state;
  }

  refresh(fresh = false) {
    const snapshot = this.options.calendar.snapshot;
    this.lastSecond = NaN;
    this.revision = -1;
    if (!snapshot) return;
    const occurrences = [snapshot.active, snapshot.next, snapshot.previous].flatMap(slot => slot ? [slot.occurrence] : []);
    this.cards.reconcile(occurrences, Object.keys(this.options.inbox.occurrences));
    const vested = this.options.inbox.awards().filter(a => a.state === 'vested').length;
    const legacyFinal = snapshot.awards.finished === undefined && snapshot.previous?.finalized
      ? snapshot.previous.occurrence.id : undefined;
    if (legacyFinal && legacyFinal !== this.legacyFinalChecked) {
      // Queue a list begun after finalization even if an earlier list is in flight.
      void this.options.inbox.sync().then(() => {
        this.legacyFinalChecked = legacyFinal;
        this.lastSecond = NaN;
      }).catch(() => {});
    } else if (snapshot.awards.outstanding !== vested || snapshot.awards.finished?.length ||
        (!this.options.inbox.listed && snapshot.previous)) void this.syncAwards();
    if (fresh && this.preview !== null && !this.previewStarted) {
      this.previewStarted = true;
      if (['entry','briefing','results','upcoming'].includes(this.preview)) this.entry.preview(this.preview);
      else if (snapshot.active) this.options.flow.enter(snapshot.active.occurrence.id);
    }
  }

  restoreIcons() { this.cards.restoreIcons(); }

  private async standings(id: string) {
    const result = await this.options.standings(id);
    this.cards.rememberScore(id, result.self.score);
    return result;
  }

  private prepare(id: string) {
    this.cards.prepare(id);
    try {
      const record = this.options.modes.record(id);
      if (record) this.cards.rememberScore(id, record.lifecycle === 'settled' ? record.final.acceptedScore : record.score.accepted);
      return record;
    } catch {
      // The rewards view can still use standings when the device's event save is unreadable.
      return undefined;
    }
  }

  prepared(id: string, content: EventContent) {
    const slot = this.options.calendar.snapshot?.active;
    if (slot?.occurrence.id !== id) return;
    this.cards.remember(slot.occurrence).content = this.options.loader.peek(slot.occurrence) ?? content;
    const record = this.prepare(id);
    if (slot.joined && !record) void this.standings(id).catch(() => {});
  }

  createHud(visit: EventHudVisit) {
    const { options } = this;
    this.cards.remember(visit.occurrence).content = options.loader.peek(visit.occurrence) ?? visit.content;
    this.cards.prepare(visit.occurrence.id);
    const play = new EventPlayPresentation(visit, options, () => hud, () => options.calendar.serverNow(),
      () => this.cards.header(visit.occurrence.id));
    const hud: EventHud = new EventHud({ ...this.source, id: visit.occurrence.id, host: options.host, kit: options.kit, fx: options.fx, play,
      http:options.http, world:visit.world, serverNow:() => options.calendar.serverNow(),
      onPlace: place => options.setPlace(visit.occurrence.id, place),
      model: () => visit.economy.model, goHome: () => options.flow.goHome(),
      lendEffects: root => options.campaignHud.lendEffects(root),
      away: eventAwayCardSource(visit, options.commerce),
      saveError: () => {
        const mode = options.modes.mode;
        return mode.kind === 'event' && mode.occurrenceId === visit.occurrence.id && !!mode.visit.persistence.error;
      },
      retrySave: () => {
        const mode = options.modes.mode;
        if (mode.kind !== 'event') return;
        try { mode.visit.persistence.commit(); } catch { /* The save error stays visible until a retry succeeds. */ }
      },
    });
    play.setMarkers(hud.markers);
    queueMicrotask(() => { if (options.modes.mode.kind === 'event') this.entry.close(); });
    void this.syncAwards();
    if (import.meta.env.DEV && this.preview && this.preview !== 'live' && !play.preview(this.preview)) hud.preview(this.preview);
    return hud;
  }

  private receiveAwards() {
    return this.syncing ??= this.options.inbox.sync().then(awards => {
      if (this.disposed || !awards.length) return;
      const mode = this.options.modes.mode;
      if (mode.kind === 'event' && mode.visit.hud instanceof EventHud) mode.visit.hud.notifyDelivered(awards);
      else this.entry.notifyDelivered(awards);
    }).finally(() => { this.syncing = undefined; });
  }

  syncAwards() {
    // Passive sync retries on the next calendar refresh, foreground, visit or results opening.
    return this.receiveAwards().catch(() => {});
  }

  dispose() {
    this.disposed = true;
    this.unsubscribe();
    this.cards.destroy();
  }
}
