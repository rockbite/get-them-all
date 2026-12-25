import type { Pool, PoolClient } from 'pg';
import type { Queryable, ServerClock } from '../module';
import type { ContentRef, OccurrenceDescriptor } from '../../../src/lte/contract/calendar';
export type OccurrenceState = 'draft' | 'scheduled' | 'active' | 'ended' | 'finalized' | 'cancelled';
export interface OccurrenceRow {
  id: string;
  state: OccurrenceState;
  revision: number;
  startsAt: Date;
  endsAt: Date;
  skin: ContentRef;
  balance: ContentRef;
  rewardPack: ContentRef;
  minClientVersion: string | null;
}
export type WindowCheck =
  | { open: true; occurrence: OccurrenceRow }
  | {
      open: false;
      code: 'occurrence_not_found' | 'occurrence_not_started' | 'occurrence_closed' | 'occurrence_cancelled';
    };
/** Return false when durable work remains; this is not a finalization failure. */
export type EndHandler = (occurrence: OccurrenceRow) => Promise<void | boolean>;
export type FinalizationWorker = (occurrenceId: string) => Promise<void>;
export interface CalendarApi {
  occurrence(id: string): Promise<OccurrenceRow | null>;
  checkWindow(tx: PoolClient, id: string): Promise<WindowCheck & { now: Date }>;
  onEnded(name: string, handler: EndHandler): void;
  onFinalizing(name: string, worker: FinalizationWorker): void;
}
const ref = (alias: string) =>
  "json_build_object('id'," +
  alias +
  ".id,'version'," +
  alias +
  ".version,'bytes'," +
  alias +
  ".bytes,'sha256'," +
  alias +
  '.sha256)';
export const occurrenceSelect = `SELECT o.id,o.state,o.revision,o.starts_at AS "startsAt",o.ends_at AS "endsAt",o.min_client_version AS "minClientVersion",
 ${ref('s')} AS skin,${ref('b')} AS balance,${ref('r')} AS "rewardPack" FROM occurrences o
 JOIN content_versions s ON (s.kind,s.id,s.version)=(o.skin_kind,o.skin_id,o.skin_version)
 JOIN content_versions b ON (b.kind,b.id,b.version)=(o.balance_kind,o.balance_id,o.balance_version)
 JOIN content_versions r ON (r.kind,r.id,r.version)=(o.reward_pack_kind,o.reward_pack_id,o.reward_pack_version)`;
export function descriptor({ state: _, startsAt, endsAt, ...row }: OccurrenceRow): OccurrenceDescriptor {
  return { ...row, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() };
}
export class Calendar implements CalendarApi {
  readonly handlers = new Map<string, EndHandler>();
  readonly workers = new Map<string, FinalizationWorker>();
  constructor(
    private db: Pool,
    private clock: ServerClock
  ) {}
  private async read(db: Queryable, id: string, lock = false) {
    const result = await db.query<OccurrenceRow>(
      occurrenceSelect + " WHERE o.id=$1 AND o.state<>'draft'" + (lock ? ' FOR SHARE OF o' : ''),
      [id]
    );
    return result.rows[0] ?? null;
  }
  occurrence(id: string) {
    return this.read(this.db, id);
  }
  async checkWindow(tx: PoolClient, id: string): Promise<WindowCheck & { now: Date }> {
    const row = await this.read(tx, id, true),
      now = this.clock.now();
    if (!row) return { open: false, code: 'occurrence_not_found', now };
    if (row.state === 'cancelled') return { open: false, code: 'occurrence_cancelled', now };
    if (row.startsAt > now) return { open: false, code: 'occurrence_not_started', now };
    if (row.endsAt <= now || row.state === 'ended' || row.state === 'finalized')
      return { open: false, code: 'occurrence_closed', now };
    return { open: true, occurrence: row, now };
  }
  onEnded(name: string, handler: EndHandler) {
    if (this.handlers.has(name)) throw Error('Duplicate boundary handler ' + name);
    this.handlers.set(name, handler);
  }
  /** Workers coordinate their own claims across replicas, before the exclusive end boundary. */
  onFinalizing(name: string, worker: FinalizationWorker) {
    if (this.workers.has(name)) throw Error('Duplicate finalization worker ' + name);
    this.workers.set(name, worker);
  }
}
