import type { CampaignInventory } from '../../game/session/CampaignInventory';
import type { Award, AwardList } from '../contract/awards';
import { applyAwardItems, unsupportedItem, type AppliedItem } from './applyAwardItems';
import type { AwardsApi } from './AwardsApi';

export type AwardStatus = 'ready' | 'pending' | 'claimed' | 'needs-update';
export type ClaimResult =
  | { ok: true; award: Award; applied: AppliedItem[] }
  | { ok: false; reason: 'unknown-award' | 'already-claimed' | 'needs-update' };

export class AwardInbox {
  revision = 0;
  listed = false;
  occurrences: AwardList['occurrences'] = {};
  private rows = new Map<string, Award>();
  private readonly unsupported = new WeakMap<Award, boolean>();
  private sequence = Promise.resolve();
  private duringList?: Map<string, Award>;

  constructor(private readonly api: Pick<AwardsApi, 'list'>,
    private readonly inventory: Pick<CampaignInventory, 'data' | 'commitPermanent' | 'recordGemReward'>,
    private readonly now: () => number,
    private readonly deliver: () => Promise<void>,
    private readonly prepare: () => Promise<void>,
    private readonly playedSkin?: (id: string) => string | undefined) {}

  awards() { return [...this.rows.values()].filter(a => Date.parse(a.expiresAt) > this.now()); }
  status(award: Award): AwardStatus {
    if (this.rows.get(award.id)?.state === 'delivered') return 'claimed';
    if (this.inventory.data.lteAwardsApplied.includes(award.id)) return 'pending';
    let unsupported = this.unsupported.get(award);
    if (unsupported === undefined) {
      unsupported = !!unsupportedItem(award.items);
      this.unsupported.set(award, unsupported);
    }
    return unsupported ? 'needs-update' : 'ready';
  }
  stageAward(occurrenceId: string, stage: number) { return this.awards().find(a => a.occurrenceId === occurrenceId && a.stage === stage); }
  rankAward(occurrenceId: string) { return this.awards().find(a => a.occurrenceId === occurrenceId && a.kind === 'rank'); }
  outstanding() { return this.awards().filter(a => ['ready', 'pending'].includes(this.status(a))).length; }
  hasOpenAwards(occurrenceId: string) { return !this.listed || this.awards().some(a => a.occurrenceId === occurrenceId && a.state === 'vested'); }
  accept(awards: readonly Award[]) {
    for (const award of awards) {
      if (this.rows.get(award.id)?.state === 'delivered') continue;
      this.rows.set(award.id, award);
      this.duringList?.set(award.id, award);
    }
    if (awards.length) this.revision++;
  }
  private enqueue<T>(action: () => Promise<T>) {
    const work = this.sequence.then(action);
    this.sequence = work.then(() => {}, () => {});
    return work;
  }
  claim(ids: readonly string[]): Promise<ClaimResult[]> {
    return this.enqueue(async () => {
      // Save unmodified inventory first, including for players without a cloud backup.
      // Revalidate after the await: the award may expire.
      if (ids.some(id => {
        const award = this.rows.get(id);
        return award && Date.parse(award.expiresAt) > this.now() && this.status(award) === 'ready';
      })) await this.prepare();
      const result: ClaimResult[] = [], pending = new Set<string>();
      for (const id of ids) {
        const award = this.rows.get(id);
        if (!award || Date.parse(award.expiresAt) <= this.now()) { result.push({ ok: false, reason: 'unknown-award' }); continue; }
        const status = this.status(award);
        if (status === 'claimed' || pending.has(id)) result.push({ ok: false, reason: 'already-claimed' });
        else if (status === 'needs-update') result.push({ ok: false, reason: status });
        else { pending.add(id); result.push({ ok: true, award, applied: [] }); }
      }
      if (!pending.size) return result;
      this.inventory.commitPermanent(data => {
        const position = { city: data.location + 1, clearedVenues: data.levelIndex };
        for (const entry of result) if (entry.ok && !data.lteAwardsApplied.includes(entry.award.id)) {
          entry.applied = applyAwardItems(data, entry.award.items, position);
          for (const item of entry.applied) if (item.kind === 'gems') {
            const lte_id = entry.award.occurrenceId;
            const lte_name = this.playedSkin?.(lte_id) ?? this.occurrences[lte_id]?.skin.id;
            this.inventory.recordGemReward(item.amount, 'lte_' + entry.award.kind + '_reward',
              { game_context: 'lte', lte_id, ...(lte_name && { lte_name }) });
          }
          data.lteAwardsApplied.push(entry.award.id);
        }
      });
      this.revision++;
      // The local receipt preserves random box results across failures. Do not report
      // completion or prune it until the same inventory is durable in the cloud.
      await this.deliver();
      this.delivered(pending);
      return result;
    });
  }
  private delivered(ids: ReadonlySet<string>) {
    for (const id of ids) {
      const row = this.rows.get(id);
      if (row) this.rows.set(id, { ...row, state: 'delivered' });
    }
    this.revision++;
    this.prune(ids);
  }
  private prune(ids: ReadonlySet<string>) {
    if (!this.inventory.data.lteAwardsApplied.some(id => ids.has(id))) return;
    this.inventory.commitPermanent(data => { data.lteAwardsApplied = data.lteAwardsApplied.filter(id => !ids.has(id)); });
  }
  sync(): Promise<Award[]> {
    return this.enqueue(async () => {
      const appliedBefore = new Set(this.inventory.data.lteAwardsApplied);
      const concurrent = this.duringList = new Map<string, Award>();
      let list: AwardList;
      try { list = await this.api.list(); }
      finally { this.duringList = undefined; }
      this.rows = new Map(list.awards.map(a => [a.id, a]));
      for (const [id, award] of concurrent) if (!this.rows.has(id)) this.rows.set(id, award);
      this.occurrences = list.occurrences;
      this.listed = true;
      this.revision++;
      const missing = new Set<string>(), pending = new Set<string>(), recovered: Award[] = [];
      for (const id of [...this.inventory.data.lteAwardsApplied]) {
        const row = this.rows.get(id);
        if (row) {
          pending.add(id);
          if (appliedBefore.has(id)) recovered.push(row);
        } else missing.add(id);
      }
      this.prune(missing);
      if (pending.size) {
        await this.deliver();
        this.delivered(pending);
      }
      return recovered;
    });
  }
}
