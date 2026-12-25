import type { LteAnalytics } from '../analytics/LteAnalytics';
import type { DownloadProgress } from './content/EventContentLoader';
import type { ContentRef, OccurrenceDescriptor } from './contract/calendar';
import type { EventContent } from './content/types';
import { ModeSwitchError, type ModeCalendar, type ModeController } from './ModeController';

export type EntryFailure = 'changed'|'storage'|'offline'|'server'|'stale'|'download'|'content'|'update-required'|'campaign-busy'|'save';
export type EntryPhase = {kind:'idle'|'joining'|'switching'} | {kind:'downloading';progress:number; transfer?: DownloadProgress} | {kind:'failed';reason:EntryFailure};
interface EntryDeps {
  analytics?: Pick<LteAnalytics, 'attempt'|'failed'>;
  calendar: ModeCalendar;
  modes: Pick<ModeController,'joined'|'enter'|'goHome'|'record'>;
  loadContent(refs: OccurrenceDescriptor,onProgress:(progress:DownloadProgress)=>void, signal:AbortSignal): Promise<EventContent>;
  prepared?(id: string, content: EventContent): void;
  rewardsBeforeEntry?(): boolean;
  join(id:string, playedSkin?: ContentRef): Promise<unknown>;
}
export class EventEntryFlow {
  phase: EntryPhase = {kind:'idle'};
  revision = 0;
  private generation = 0;
  private id?: string;
  private download?: AbortController;
  private previewOnly = false;
  private prepared?: { occurrence: OccurrenceDescriptor; content: EventContent };
  constructor(private deps: EntryDeps) {}
  private set(phase: EntryPhase) { this.phase = phase; this.revision++; }
  prepare(id: string) { this.start(id, 'prepare'); }
  enter(id: string, source: 'briefing'|'notification' = 'briefing') { this.start(id, source); }
  private start(id: string, source: 'prepare'|'briefing'|'notification'|'retry') {
    if (this.phase.kind !== 'idle' && this.phase.kind !== 'failed') return;
    this.id = id;
    this.previewOnly = source === 'prepare';
    if (source !== 'prepare') this.deps.analytics?.attempt(id, source);
    void this.run(id,++this.generation,this.previewOnly);
  }
  private async run(id: string, epoch: number, previewOnly: boolean) {
    const {calendar,modes,analytics} = this.deps, current = () => epoch === this.generation;
    // The download dialog also covers the initial calendar check.
    let phase: 'calendar'|'downloading'|'joining'|'switching' = 'calendar';
    const fail = (reason: EntryFailure, pendingRewards = false) => {
      if (!current()) return;
      this.set({kind:'failed',reason});
      analytics?.failed(id, phase, pendingRewards ? 'rewards-pending' : reason, previewOnly);
    };
    this.set({kind:'downloading',progress:0});
    try {
      let snapshot;
      try { snapshot = await calendar.refresh('enter'); }
      catch (error) {
        const status = (error as { status?: number })?.status;
        if (!modes.joined.has(id) || (status && status < 500 && status !== 429)) { fail(network(error) ? 'offline':'server'); return; }
        snapshot = calendar.snapshot;
      }
      if (!current()) return;
      const slot = snapshot?.active;
      if (this.deps.rewardsBeforeEntry?.()) {
        this.set({kind:'idle'});
        analytics?.failed(id, phase, 'rewards-pending', previewOnly);
        return;
      }
      if (!slot || slot.occurrence.id !== id || Date.parse(slot.occurrence.endsAt) <= calendar.serverNow()) { fail('stale'); return; }
      if (!slot.eligibility.eligible) { fail('update-required'); return; }
      phase = 'downloading';
      let content: EventContent;
      this.download = new AbortController();
      const prepared = this.prepared;
      if (!previewOnly && prepared && sameOffer(prepared.occurrence, slot.occurrence)) {
        content = prepared.content;
      } else try { content = await this.deps.loadContent(slot.occurrence,transfer => {
        if (current()) this.set({kind:'downloading',progress:transfer.received / transfer.total, transfer});
      }, this.download.signal); } catch (error) {
        const reason = (error as {reason?:string})?.reason;
        fail(reason === 'update-required' || reason === 'storage' ? reason : reason === 'invalid' ? 'content' : 'download');
        return;
      }
      if (!current()) return;
      const checkActive = () => {
        const active = calendar.snapshot?.active;
        const pending = this.deps.rewardsBeforeEntry?.();
        const live = active?.occurrence.id === id && Date.parse(active.occurrence.endsAt) > calendar.serverNow();
        if (live && !pending && active.eligibility.eligible && sameOffer(active.occurrence, slot.occurrence)) return true;
        fail(live ? 'changed' : 'stale', pending);
        return false;
      };
      if (!checkActive()) return;
      if (previewOnly) {
        this.prepared = {occurrence: slot.occurrence, content};
        this.deps.prepared?.(id, content);
        this.set({kind:'idle'});
        return;
      }
      const playedSkin = slot.occurrence.playableSkin ? content.refs.skin : undefined;
      const saved = playedSkin ? modes.record(id) : undefined;
      const changedPackage = playedSkin && saved?.lifecycle === 'joined' && saved.content.skin.sha256 !== playedSkin.sha256;
      if (!modes.joined.has(id) || changedPackage) {
        phase = 'joining';
        this.set({kind:'joining'});
        try { await this.deps.join(id, playedSkin); } catch (error) {
          if (!current()) return;
          if (['occurrence_closed','occurrence_not_started','occurrence_ended','unknown_occurrence','occurrence_cancelled','occurrence_not_found'].includes((error as {code:string})?.code)) {
            void calendar.refresh('rejected').catch(() => {});
            fail('stale');
          } else fail(network(error) ? 'offline':'server');
          return;
        }
      }
      if (!current()) return;
      if (calendar.serverNow() >= Date.parse(slot.occurrence.endsAt) || calendar.snapshot?.active?.occurrence.id !== id) { fail('stale'); return; }
      phase = 'switching';
      this.set({kind:'switching'});
      // The shared scene is rebuilt synchronously. Present the loading cover first.
      if (typeof document !== 'undefined' && !document.hidden && typeof requestAnimationFrame === 'function') {
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      }
      if (!current() || !checkActive()) return;
      modes.enter(slot.occurrence,content);
      this.prepared = undefined;
      this.set({kind:'idle'});
    } catch (error) { fail(error instanceof ModeSwitchError ? error.reason : 'save'); }
  }
  retry() { if (this.phase.kind === 'failed' && this.id) this.start(this.id, this.previewOnly ? 'prepare' : 'retry'); }
  cancel() {
    if (this.phase.kind === 'switching') return;
    this.prepared = undefined;
    this.download?.abort();
    this.generation++;
    this.set({kind:'idle'});
  }
  goHome() { this.deps.modes.goHome(); }
}
function sameOffer(a: OccurrenceDescriptor, b: OccurrenceDescriptor) {
  return a.id === b.id && a.revision === b.revision && a.playableSkin?.sha256 === b.playableSkin?.sha256;
}
function network(error: unknown) {
  return error instanceof TypeError || (error as {code?:string})?.code === 'offline' ||
    (typeof navigator !== 'undefined' && navigator.onLine === false);
}
