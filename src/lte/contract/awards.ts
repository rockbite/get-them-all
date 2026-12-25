import { parseContentRef, type ContentRef } from './calendar';
import { isConsumableId, maxConsumablesPerReward, type AwardItem } from '../../game/rewards/RewardItem';
export type { AwardItem } from '../../game/rewards/RewardItem';

export interface Award {
  id: string;
  occurrenceId: string;
  kind: 'stage' | 'rank';
  stage?: number;
  place?: number;
  rewardPack: string;
  items: AwardItem[];
  state: 'vested' | 'delivered';
  vestedAt: string;
  expiresAt: string;
  deliveredAt?: string;
}

export interface AwardList {
  awards: Award[];
  occurrences: Record<string, { skin: ContentRef; endsAt: string }>;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid award object');
  return value as Record<string, unknown>;
}
function string(value: unknown) {
  if (typeof value !== 'string' || !value.length) throw new Error('Invalid award string');
  return value;
}
function count(value: unknown, max = Number.MAX_SAFE_INTEGER) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > max) throw new Error('Invalid award count');
  return value;
}
function date(value: unknown) {
  const iso = string(value);
  if (!Number.isFinite(Date.parse(iso)) || new Date(iso).toISOString() !== iso) throw new Error('Invalid award timestamp');
  return iso;
}
export function parseAwardItem(value: unknown): AwardItem {
  const item = record(value), kind = string(item.kind);
  if (kind === 'consumable') {
    if (!isConsumableId(item.id) || (item.delivery !== 'activate' && item.delivery !== 'store')) {
      return { kind: 'unsupported', originalKind: kind };
    }
    return { kind, id: item.id, delivery: item.delivery, count: count(item.count, maxConsumablesPerReward) };
  }
  if (kind === 'cash' || kind === 'gems') {
    const amount = string(item.amount);
    if (!/^[1-9][0-9]{0,8}$/.test(amount)) throw new Error('Invalid award amount');
    return { kind, amount };
  }
  if (kind === 'manager-cards') return { kind, managerId: string(item.managerId), count: count(item.count, 500) };
  if (kind === 'event-manager-level') return { kind, managerId: string(item.managerId) };
  if (kind === 'box') {
    if (item.box !== 'small' && item.box !== 'big') throw new Error('Invalid award box');
    return { kind, box: item.box, count: count(item.count, 20) };
  }
  return { kind: 'unsupported', originalKind: kind };
}
export function parseAward(value: unknown): Award {
  const row = record(value);
  if (row.kind !== 'stage' && row.kind !== 'rank') throw new Error('Invalid award kind');
  if (row.state !== 'vested' && row.state !== 'delivered') throw new Error('Invalid award state');
  if (!Array.isArray(row.items) || !row.items.length) throw new Error('Empty award');
  const slot = row.kind === 'stage' ? { stage: count(row.stage) } : { place: count(row.place) };
  return { id: string(row.id), occurrenceId: string(row.occurrenceId), kind: row.kind, ...slot,
    rewardPack: string(row.rewardPack), items: row.items.map(parseAwardItem), state: row.state,
    vestedAt: date(row.vestedAt), expiresAt: date(row.expiresAt),
    ...(row.state === 'delivered' ? { deliveredAt: date(row.deliveredAt) } : {}) };
}
export function parseAwardList(value: unknown): AwardList {
  const list = record(value);
  if (!Array.isArray(list.awards)) throw new Error('Invalid award list');
  const awards = list.awards.map(parseAward);
  if (new Set(awards.map(a => a.id)).size !== awards.length) throw new Error('Duplicate award');
  const occurrences = Object.fromEntries(Object.entries(record(list.occurrences)).map(([id, value]) => {
    const row = record(value);
    return [id, { endsAt: date(row.endsAt), skin: parseContentRef(row.skin) }];
  }));
  if (awards.some(a => !Object.hasOwn(occurrences, a.occurrenceId))) throw new Error('Missing award occurrence');
  return { awards, occurrences };
}
export function parseAwardAck(value: unknown, id: string) {
  const row = record(value);
  if (row.id !== id || row.state !== 'delivered') throw new Error('Invalid award acknowledgement');
  return date(row.deliveredAt);
}
