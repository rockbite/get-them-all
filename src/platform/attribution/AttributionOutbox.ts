export interface AttributionIntent {
  id: string;
  cuid: string;
  /** An unbound intent can only acquire the first player loaded by its capturing launch. */
  identityBinding?: string;
  kind: 'event' | 'revenue' | 'purchase';
  payload: Record<string, unknown>;
  state: 'pending' | 'submitting';
}
type Receipt = 'submitted' | 'uncertain' | 'rejected';
interface OutboxData {
  version: 1;
  pending: AttributionIntent[];
  receipts: Record<string, Receipt>;
  uncertainty: { id: string; kind: AttributionIntent['kind']; reason: string }[];
  compactedUncertainty: number;
}
const empty = (): OutboxData => ({ version: 1, pending: [], receipts: {}, uncertainty: [], compactedUncertainty: 0 });

/** SDK handoff is distinct from receipt by AppsFlyer. Ambiguous calls are never blindly replayed. */
export class AttributionOutbox {
  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'>, private readonly key: string,
    private readonly capacity = 1000) {}

  read(): OutboxData {
    const raw = this.storage.getItem(this.key);
    if (!raw) return empty();
    const data = JSON.parse(raw) as OutboxData;
    if (!data || data.version !== 1 || !Array.isArray(data.pending) || !data.receipts || !Array.isArray(data.uncertainty) ||
      data.pending.some(row => !row?.id || (!row.cuid && !row.identityBinding) || !['event', 'revenue', 'purchase'].includes(row.kind) ||
        !['pending', 'submitting'].includes(row.state) || !row.payload))
      throw new Error('AppsFlyer delivery journal is damaged; original storage retained.');
    return data;
  }
  has(id: string): boolean { const data = this.read(); return !!data.receipts[id] || data.pending.some(row => row.id === id); }
  bind(identityBinding: string, cuid: string): void {
    const data = this.read();
    let changed = false;
    for (const row of data.pending) if (!row.cuid && row.identityBinding === identityBinding) {
      row.cuid = cuid; delete row.identityBinding; changed = true;
    }
    if (changed) this.write(data);
  }
  /** Related intents commit together; a full queue cannot capture only half a purchase/milestone pair. */
  enqueue(...intents: Omit<AttributionIntent, 'state'>[]): void {
    const data = this.read();
    let changed = false;
    for (const intent of intents) {
      if (data.receipts[intent.id] || data.pending.some(row => row.id === intent.id)) continue;
      if (data.pending.length >= this.capacity) throw new Error('AppsFlyer pending queue is full; retain the source intent.');
      data.pending.push({ ...intent, state: 'pending' });
      changed = true;
    }
    if (changed) this.write(data);
  }
  submitting(id: string): void {
    const data = this.read(), row = data.pending.find(item => item.id === id);
    if (!row || row.state !== 'pending') throw new Error('Attribution intent is not ready for submission.');
    row.state = 'submitting'; this.write(data);
  }
  settle(id: string, result: Receipt, reason: string = result, followUp?: Omit<AttributionIntent, 'state'>): void {
    const data = this.read(), row = data.pending.find(item => item.id === id);
    if (!row) return;
    data.receipts[id] = result;
    if (result === 'uncertain') {
      data.uncertainty.push({ id, kind: row.kind, reason });
      const excess = Math.max(0, data.uncertainty.length - 200);
      if (excess) { data.uncertainty.splice(0, excess); data.compactedUncertainty += excess; }
    }
    data.pending = data.pending.filter(item => item.id !== id);
    // The purchase acknowledgement and first-payer intent commit together. No claim-before-enqueue gap.
    if (followUp && result === 'submitted' && !data.receipts[followUp.id] && !data.pending.some(item => item.id === followUp.id))
      data.pending.push({ ...followUp, state: 'pending' });
    this.write(data);
  }
  recoverInterrupted(): void {
    for (const row of this.read().pending) if (row.state === 'submitting')
      this.settle(row.id, 'uncertain', 'Process ended during native submission; reconcile before retrying.');
  }
  private write(data: OutboxData): void { this.storage.setItem(this.key, JSON.stringify(data)); }
}
