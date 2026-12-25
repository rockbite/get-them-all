import type { TimedConsumableReward } from '../rewards/RewardItem';
import { BigNumber } from '../../game-data/BigNumber';
import { balanceAmount } from '../../game-data/balance/amount';
import { absoluteCampaignLevel } from '../economy/Balance';
import { progression as balance, bindBalance } from '../../game-data/balance/runtime';

export let miniRules = balance.miniOffers;
export function miniOffersUnlocked(campaign: { location: number; levelIndex: number }) {
  return absoluteCampaignLevel(campaign.location, campaign.levelIndex) >= miniRules.firstVenue;
}

export const miniKinds = ['superDoor', 'doubleIncome', 'gems'] as const;
export type MiniKind = typeof miniKinds[number];
export type SuperDoorQuote = { id: string; kind: 'superDoor'; seconds: number };
export type MiniQuote = SuperDoorQuote | { id: string; kind: 'doubleIncome'; seconds: number }
  | { id: string; kind: 'gems'; amount: string };
export function miniOfferItem(quote: SuperDoorQuote): TimedConsumableReward;
export function miniOfferItem(quote: MiniQuote): TimedConsumableReward | { kind: 'gems'; amount: string };
export function miniOfferItem(quote: MiniQuote): TimedConsumableReward | { kind: 'gems'; amount: string } {
  if (quote.kind === 'gems') return { kind: 'gems', amount: quote.amount };
  return { kind: 'consumable', id: quote.kind, delivery: 'activate', count: 1, secondsPerUse: quote.seconds };
}

export interface MiniHistory { last: number; ignores: number }
export interface MiniOfferState {
  play: number;
  due: number;
  history: Partial<Record<MiniKind, MiniHistory>>;
  active?: { quote: MiniQuote; remaining: number };
  shortfall?: { price: string; at: number };
}

export function initialMiniOffers(): MiniOfferState {
  return { play: 0, due: miniRules.firstWait, history: {} };
}

const natural = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
export function readMiniQuote(v: unknown): MiniQuote | undefined {
  if (!object(v) || typeof v.id !== 'string' || !v.id || v.id.length > 128) return;
  if (v.kind === 'gems' && typeof v.amount === 'string') {
    try {
      const amount = balanceAmount(v.amount);
      if (amount.compareTo(BigNumber.ZERO) > 0 && new BigNumber().set(amount).round().compareTo(amount) === 0)
        return { id: v.id, kind: v.kind, amount: v.amount };
    } catch { /* Discard only the malformed quote. */ }
  }
  if ((v.kind === 'superDoor' || v.kind === 'doubleIncome') && natural(v.seconds) &&
      Number.isSafeInteger(v.seconds) && v.seconds > 0 && v.seconds <= 7200) return { id: v.id, kind: v.kind, seconds: v.seconds };
}

export function readMiniOffers(v: unknown): MiniOfferState {
  if (!object(v) || !natural(v.play) || !natural(v.due)) return initialMiniOffers();
  const state: MiniOfferState = { play: v.play, due: v.due, history: {} };
  for (const kind of miniKinds) {
    const h = object(v.history) && v.history[kind];
    if (object(h) && natural(h.last) && natural(h.ignores)) state.history[kind] = { last: h.last, ignores: Math.min(3, Math.floor(h.ignores)) };
  }
  if (object(v.active) && natural(v.active.remaining) && v.active.remaining > 0) {
    const quote = readMiniQuote(v.active.quote);
    if (quote) state.active = { quote, remaining: Math.min(v.active.remaining, miniRules.visibleSeconds) };
  }
  if (object(v.shortfall) && typeof v.shortfall.price === 'string' && natural(v.shortfall.at)) {
    try {
      if (BigNumber.fromSaveString(v.shortfall.price).compareTo(BigNumber.ZERO) > 0)
        state.shortfall = { price: v.shortfall.price, at: v.shortfall.at };
    } catch { /* Discard just the invalid price from the hint. */ }
  }
  return state;
}

/** Repopulation's relevance × recency × ignore response, adapted to campaign fare pressure. */
export function chooseMiniOffer(state: MiniOfferState, need: {
  doorBacklog: boolean; upgradeWait: boolean; gemShortfall: boolean; doorActive: boolean; incomeActive: boolean;
}): MiniKind | undefined {
  const scores = { superDoor: need.doorActive ? 0 : need.doorBacklog ? 12 : 1,
    doubleIncome: need.incomeActive ? 0 : need.upgradeWait ? 6 : 2, gems: need.gemShortfall ? 9 : 1 };
  let best: MiniKind | undefined, high = 0;
  for (const kind of miniKinds) {
    const h = state.history[kind];
    const recency = h ? Math.min(1, Math.max(0, state.play - h.last - miniRules.repeatLock) / miniRules.repeatRecovery) : 1;
    const score = scores[kind] * recency * Math.pow(.5, h?.ignores ?? 0);
    if (score > high) { high = score; best = kind; }
  }
  return best;
}

bindBalance(() => { miniRules = balance.miniOffers; });
