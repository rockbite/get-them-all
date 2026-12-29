import { BigNumber } from '../game-data/BigNumber';
import catalog from '../game/data/minigames.json';

const rules = catalog.tickets;
if (!/^[1-9]\d*$/.test(rules.capacity) || Number(rules.capacity) > 100
  || !Number.isSafeInteger(rules.regenerationSeconds) || rules.regenerationSeconds < 1)
  throw Error('Invalid Rescue ticket rules');

export const rescueTicketCapacity = new BigNumber(rules.capacity);
export const rescueTicketIntervalMs = rules.regenerationSeconds * 1000;
const entryCost = new BigNumber('1');

export interface RescueTickets { amount: string; nextAtMs: number }
export interface RescueTicketBalance {
  readonly tickets: BigNumber;
  ticketSeconds(): number;
}

export function freshRescueTickets(): RescueTickets {
  return { amount: rescueTicketCapacity.toSaveString(), nextAtMs: 0 };
}

/** Older standalone saves receive a full wallet without changing any existing progress. */
export function readRescueTickets(value: unknown): RescueTickets {
  if (value === undefined) return freshRescueTickets();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid Rescue tickets');
  const saved = value as RescueTickets;
  if (typeof saved.amount !== 'string' || !Number.isSafeInteger(saved.nextAtMs) || saved.nextAtMs < 0)
    throw Error('Invalid Rescue tickets');
  const amount = BigNumber.fromSaveString(saved.amount);
  const count = amount.toNativeInt();
  if (saved.amount.startsWith('-') || amount.toSaveString() !== saved.amount
    || amount.compareTo(new BigNumber(String(count))) !== 0 || amount.compareTo(rescueTicketCapacity) > 0
    || (amount.compareTo(rescueTicketCapacity) === 0) !== (saved.nextAtMs === 0))
    throw Error('Invalid Rescue tickets');
  return { amount: saved.amount, nextAtMs: saved.nextAtMs };
}

/** Mutates only the transaction's draft; elapsed time survives reload and backgrounding. */
export function regenerateRescueTickets(tickets: RescueTickets, now: number) {
  if (!tickets.nextAtMs || now < tickets.nextAtMs) return;
  const amount = BigNumber.pool(), grant = BigNumber.pool();
  try {
    amount.set(BigNumber.fromSaveString(tickets.amount));
    const ticks = Math.floor((now - tickets.nextAtMs) / rescueTicketIntervalMs) + 1;
    amount.add(grant.set(ticks));
    if (amount.compareTo(rescueTicketCapacity) >= 0) {
      amount.set(rescueTicketCapacity);
      tickets.nextAtMs = 0;
    } else tickets.nextAtMs += ticks * rescueTicketIntervalMs;
    tickets.amount = amount.toSaveString();
  } finally { amount.free(); grant.free(); }
}

export function spendRescueTicket(tickets: RescueTickets, now: number): boolean {
  regenerateRescueTickets(tickets, now);
  const amount = BigNumber.pool();
  try {
    amount.set(BigNumber.fromSaveString(tickets.amount));
    if (amount.compareTo(entryCost) < 0) return false;
    tickets.amount = amount.sub(entryCost).toSaveString();
    if (!tickets.nextAtMs) tickets.nextAtMs = now + rescueTicketIntervalMs;
    return true;
  } finally { amount.free(); }
}
