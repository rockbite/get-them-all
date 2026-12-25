import type { AnalyticsEvents } from './AnalyticsEvents';
import type { AnalyticsParams, RecordedAnalyticsEvent } from './RockbiteAnalytics';
import type { EntryFailure } from '../lte/EventEntryFlow';
import type { EventVisit } from '../lte/ModeController';
import type { EventSave } from '../lte/save/EventSave';
import type { OfferSummary } from '../lte/economy/EventOffers';
import type { LteOfferRef } from './PurchaseAnalytics';
import type { LteQuestClaim } from './LteQuest';
import { captureGemMovement, gemValue, type GemMovement } from './GemAnalytics';
import type { OccurrenceDescriptor } from '../lte/contract/calendar';
import { uniqueId } from '../platform/UniqueId';
import { playerSaveKey } from '../storage/playerSaveScope';

type EntrySource = 'briefing' | 'notification' | 'retry';
type FailurePhase = 'calendar' | 'downloading' | 'joining' | 'switching';
type BriefingState = 'active' | 'upcoming' | 'update-required';

export interface LteAnalytics {
  available(occurrence: OccurrenceDescriptor): void;
  briefingOpen(occurrence: OccurrenceDescriptor, state: BriefingState): void;
  attempt(id: string, source: EntrySource): void;
  failed(id: string, phase: FailurePhase, reason: EntryFailure | 'rewards-pending', previewOnly?: boolean): void;
  enter(visit: EventVisit, hadSave: boolean): void;
  exit(visit: EventVisit, restricted: boolean): void;
  questClaimed(quest: LteQuestClaim): void;
  gemMovement(record: EventSave, movement: GemMovement): void;
}

export interface LteOfferAnalytics {
  canObserveOffers?(): boolean;
  offerAvailable(offer: OfferSummary, sku?: string): void;
  offerShown(offer: OfferSummary, sku?: string): void;
  offerRef(id: string): LteOfferRef | undefined;
  gemOfferTap(offer: OfferSummary): void;
  gemOfferPurchased(offer: OfferSummary): void;
}

interface Dependencies {
  events: AnalyticsEvents;
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  playerId(): string;
  accountCurrent(): boolean;
  canObserve(): boolean;
  activeOccurrence(): OccurrenceDescriptor | undefined;
  hasSave(id: string): boolean;
}

interface History {
  id: string;
  available?: true;
  visited?: boolean;
  activeSeconds: number;
  offers?: Record<string, 'available' | 'shown' | 'purchase'>;
}
interface Journal {
  runs: History[];
  pending: RecordedAnalyticsEvent[];
}
interface Flow {
  player: string;
  id: string;
  fields: AnalyticsParams;
}
type Action = 'available' | 'briefing_open' | 'enter_attempt' | 'enter_failed' | 'enter' | 'exit';

function advertised(occ?: OccurrenceDescriptor): AnalyticsParams {
  return occ ? { lte_name: occ.skin.id, skin_version: occ.skin.version, skin_source: 'scheduled' } : {};
}
function played(visit: EventVisit): AnalyticsParams {
  const skin = visit.persistence.record.content.skin;
  return { lte_name: skin.id, skin_version: skin.version, skin_source: 'played',
    stage: visit.economy.stagesReached, score: visit.economy.score };
}

/** Visits are local observations. Accepted stages, results and awards belong to the server. */
export class LteVisitAnalytics implements LteAnalytics, LteOfferAnalytics {
  private owner = '';
  private key = '';
  private journal?: Journal;
  private briefing?: Flow;
  private request?: Flow;
  private visit?: { flow: Flow; run: History; skin: string };
  private seen?: { player: string; id: string };
  private dirty = false;
  private checkpoint = 0;
  private counting = false;

  constructor(private readonly deps: Dependencies) {}

  available(occ: OccurrenceDescriptor) {
    // The same accessible HUD tile can be observed on every frame.
    const player = this.deps.playerId();
    if (!player || (this.seen?.player === player && this.seen.id === occ.id) || !this.deps.canObserve()) return;
    // Even if storage is unavailable, wait for the next checkpoint before retrying.
    this.seen = { player, id: occ.id };
    this.observe(player, occ.id, run => {
      if (!run.available) {
        this.record(run, 'available', advertised(occ), 'lte:available:' + player + ':' + occ.id);
        run.available = true;
      }
    });
  }

  briefingOpen(occ: OccurrenceDescriptor, state: BriefingState) {
    const player = this.deps.playerId();
    this.observe(player, occ.id, run => {
      const fields = { ...advertised(occ), briefing_id: uniqueId(), briefing_state: state };
      this.briefing = { player, id: occ.id, fields };
      this.record(run, 'briefing_open', fields);
    });
  }

  attempt(id: string, source: EntrySource) {
    const player = this.deps.playerId();
    if (source === 'notification') this.briefing = undefined;
    this.observe(player, id, run => {
      // The switch writes a save BEFORE mounting. Remember the pre-switch baseline
      // so a failed first mount and retry still yield a first playable visit.
      run.visited ??= this.deps.hasSave(id);
      const occ = this.deps.activeOccurrence();
      const briefing = this.briefing?.player === player && this.briefing.id === id
        ? this.briefing.fields : undefined;
      const fields = { ...briefing, ...advertised(occ?.id === id ? occ : undefined),
        entry_flow_id: uniqueId(), entry_source: source, entry_type: run.visited ? 'return' : 'first' };
      this.request = { player, id, fields };
      this.record(run, 'enter_attempt', fields);
    });
  }

  failed(id: string, phase: FailurePhase, reason: EntryFailure | 'rewards-pending', previewOnly = false) {
    const flow = previewOnly ? this.briefing : this.request;
    if (!flow || flow.id !== id) return;
    if (!previewOnly) this.request = undefined;
    this.observe(flow.player, id, run => {
      this.record(run, 'enter_failed', { ...flow.fields, failure_phase: phase, failure_reason: reason,
        ...(previewOnly && { entry_source: 'prepare' }) });
    });
  }

  enter(visit: EventVisit, hadSave: boolean) {
    const { playerId: player, occurrenceId: id } = visit.persistence.record;
    const request = this.request;
    this.request = this.briefing = undefined;
    this.observe(player, id, run => {
      const flow = request?.player === player && request.id === id ? request : {
        player, id, fields: { entry_flow_id: uniqueId(), entry_source: 'direct',
          entry_type: (run.visited ?? hadSave) ? 'return' : 'first' },
      };
      this.record(run, 'enter', { ...flow.fields, ...played(visit) });
      run.visited = true;
      this.visit = { flow, run, skin: visit.persistence.record.content.skin.id };
      this.counting = false;
    });
  }

  exit(visit: EventVisit, restricted: boolean) {
    const active = this.visit;
    this.visit = undefined;
    const record = visit.persistence.record;
    if (!active || active.flow.player !== record.playerId || active.flow.id !== record.occurrenceId) return;
    this.observe(active.flow.player, active.flow.id, run => {
      this.record(run, 'exit', { ...active.flow.fields, ...played(visit),
        exit_reason: restricted ? 'restricted' : visit.timekeeper.isOver ? 'ended' : 'home' });
    });
  }

  private map(run: History, skin: string) {
    return { game_context: 'lte', lte_player_id: this.owner, lte_id: run.id, lte_name: skin,
      lte_gameplay_time: run.activeSeconds / 60 };
  }

  questClaimed(quest: LteQuestClaim) {
    const active = this.visit;
    if (!active) return;
    this.observe(active.flow.player, active.flow.id, run => {
      const id = ['lte-quest', this.owner, run.id, quest.quest_lane, quest.quest_number].join(':');
      this.enqueue(this.deps.events.capture('lte_quest', { ...this.map(run, active.skin), ...quest }, id));
    });
  }

  /** Store and ad callbacks can settle against a saved run after the player has left. */
  gemMovement(record: EventSave, movement: GemMovement) {
    this.observe(record.playerId, record.occurrenceId, run => {
      const context = this.map(run, record.content.skin.id);
      const event = captureGemMovement(this.deps.events, movement, context);
      if (event) this.enqueue({ ...event, params: { ...event.params, ...context } });
    });
  }

  offerRef(offer_id: string): LteOfferRef | undefined {
    const flow = this.visit?.flow;
    try {
      if (!flow || flow.player !== this.deps.playerId() || !this.deps.accountCurrent()) return;
      // EventOffers activates an authored promo once per run. Different promos can share a SKU.
      return { offer_id, offer_instance_id: ['lte', flow.player, flow.id, offer_id].map(encodeURIComponent).join(':') };
    } catch (error) {
      console.warn('Could not identify the LTE offer.', error);
    }
  }

  offerAvailable(offer: OfferSummary, sku?: string) { this.offer('available', offer, sku); }
  offerShown(offer: OfferSummary, sku?: string) { this.offer('shown', offer, sku); }
  gemOfferTap(offer: OfferSummary) { this.offer('purchase_tap', offer); }
  gemOfferPurchased(offer: OfferSummary) { this.offer('purchase', offer); }
  canObserveOffers() { return !!this.visit && this.deps.canObserve(); }

  private offer(action: 'available' | 'shown' | 'purchase_tap' | 'purchase', offer: OfferSummary, sku?: string) {
    const active = this.visit;
    if (!active || (!sku && !offer.gems) || offer.purchase === 'test') return;
    if ((action === 'available' || action === 'shown') && !this.canObserveOffers()) return;
    // HUD refreshes poll the same promos. Check the run's in-memory state before reading storage.
    const key = 'promo:' + offer.id;
    const previous = active.run.offers?.[key];
    if (previous === 'purchase' || (previous && action === 'available') || (previous === 'shown' && action === 'shown')) return;
    const ref = this.offerRef(offer.id);
    if (!ref) return;
    this.observe(active.flow.player, active.flow.id, run => {
      const fields = { ...this.map(run, active.skin), ...ref,
        ...(offer.gems ? { price_currency: 'gems', price: gemValue(offer.gems) } : { sku: sku! }) };
      const offers = run.offers ??= {};
      // A quote may arrive after the page opens, before the next HUD refresh.
      if (!offers[key]) {
        this.enqueue(this.deps.events.capture('offer', { ...fields, action: 'available' }, 'offer-available:' + ref.offer_instance_id));
        offers[key] = 'available';
      }
      if (action === 'available') return;
      const id = action === 'purchase_tap' ? undefined : 'offer-' + action + ':' + ref.offer_instance_id;
      this.enqueue(this.deps.events.capture('offer', { ...fields, action }, id));
      if (action !== 'purchase_tap') offers[key] = action;
    });
  }

  /** Uses the platform's foreground frame clock, including its ad and billing interruption checks. */
  update(dt: number, eligibleSeconds: number) {
    if (this.visit) {
      if (this.counting && eligibleSeconds > 0) {
        this.visit.run.activeSeconds += Math.min(eligibleSeconds, 5);
        this.dirty = true;
      }
      this.counting = eligibleSeconds > 0;
    }
    this.checkpoint += dt;
    if (this.checkpoint >= 5) {
      this.checkpoint = 0;
      this.seen = undefined;
      this.flush();
    }
  }

  pause() {
    this.counting = false;
    this.flush();
  }

  private record(run: History, action: Action, fields: AnalyticsParams, eventId?: string) {
    const event = this.deps.events.capture('lte', {
      action, lte_player_id: this.owner, lte_id: run.id, lte_gameplay_time: run.activeSeconds / 60, ...fields,
    }, eventId);
    this.enqueue(event);
  }

  private enqueue(event: RecordedAnalyticsEvent) {
    this.journal!.pending.push(event);
    this.dirty = true;
  }

  private observe(player: string, id: string, write: (run: History) => void) {
    try {
      if (!player || player !== this.deps.playerId() || !this.deps.accountCurrent()) return;
      const journal = this.restore(player);
      let run = journal.runs.find(row => row.id === id);
      if (!run) {
        run = { id, activeSeconds: 0 };
        journal.runs.push(run);
        if (journal.runs.length > 8) journal.runs.shift();
      }
      write(run);
      this.flush();
    } catch (error) {
      console.warn('Could not capture LTE analytics.', error);
    }
  }

  private restore(player: string): Journal {
    if (player === this.owner && this.journal) return this.journal;
    const key = playerSaveKey('lte:analytics:v1:' + encodeURIComponent(player));
    const raw = this.deps.storage.getItem(key);
    const journal: Journal = raw ? JSON.parse(raw) : { runs: [], pending: [] };
    if (!Array.isArray(journal.runs) || !Array.isArray(journal.pending) ||
      journal.runs.some(run => !run.id || !Number.isFinite(run.activeSeconds) || run.activeSeconds < 0) ||
      journal.pending.some(event => !['lte', 'offer', 'lte_quest', 'gems'].includes(event.name) || event.params.lte_player_id !== player))
      throw Error('Invalid LTE analytics journal');
    this.key = key;
    this.owner = player;
    this.journal = journal;
    this.dirty = false;
    this.visit = undefined;
    this.request = this.briefing = undefined;
    return journal;
  }

  /** Save the observation and its payload together. Only release it after durable transport handoff. */
  flush() {
    try {
      const player = this.deps.playerId();
      if (!player || !this.deps.accountCurrent()) return;
      const journal = this.restore(player);
      if (this.dirty) {
        this.deps.storage.setItem(this.key, JSON.stringify(journal));
        this.dirty = false;
      }
      let accepted = 0;
      while (accepted < journal.pending.length && this.deps.events.deliver(journal.pending[accepted])) accepted++;
      if (accepted) {
        journal.pending.splice(0, accepted);
        this.dirty = true;
        this.deps.storage.setItem(this.key, JSON.stringify(journal));
        this.dirty = false;
      }
    } catch (error) {
      console.warn('LTE analytics remains pending.', error);
    }
  }
}
