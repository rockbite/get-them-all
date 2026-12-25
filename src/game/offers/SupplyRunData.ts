import { z } from 'zod';
import { BigNumber } from '../../game-data/BigNumber';
import { gemPacks } from '../boxes/GemPacks';
import authored from '../data/sandwich-offer.json';

const id = z.string().min(1);
const integer = z.number().int().nonnegative();
const amount = z.string().regex(/^[1-9]\d*$/);
export const supplyRunPacks = z.array(z.object({ sku: id, gems: amount, listPriceUsd: z.number().positive() }))
  .parse(authored.products).map(({ sku, gems, listPriceUsd }) => ({ productId: sku, amount: new BigNumber(gems), listPriceUsd }));
// Older saved runs and unfinished orders can still reference a shop pack.
const packsById = new Map([...supplyRunPacks, ...gemPacks].map(pack => [pack.productId, pack]));
if (packsById.size !== supplyRunPacks.length + gemPacks.length) throw Error('Duplicate gem pack SKU');
const reward = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['cash', 'gems']), amount }),
  z.object({ kind: z.literal('box'), size: z.enum(['small', 'big']) }),
]);
const step = z.discriminatedUnion('claim', [
  z.object({ id, claim: z.literal('free'), reward }),
  z.object({ id, claim: z.literal('ad'), videos: integer.positive(), reward }),
  z.object({ id, claim: z.literal('iap'), sku: id.refine(s => packsById.has(s), 'Unknown gem pack'), bonusGems: amount.optional() }),
]);
const rules = z.object({
  id, version: integer.positive(), durationHours: integer.positive(), recurrenceHours: integer.positive(),
  steps: z.array(step).nonempty(),
}).refine(r => r.durationHours <= r.recurrenceHours && new Set(r.steps.map(s => s.id)).size === r.steps.length,
  'Invalid offer schedule or duplicate step');
export const supplyRunRules = rules.parse(authored);
// The campaign unlock applies to both new runs and snapshots saved before it changed.
export const supplyRunUnlockLevel = integer.positive().parse(authored.unlockAtCampaignLevel);
export type SupplyStep = z.infer<typeof step>;
export type SupplyReward = z.infer<typeof reward>;
export function packReward(sku: string, bonusGems?: string) {
  const pack = packsById.get(sku);
  if (!pack) throw Error('Unknown supply run gem pack: ' + sku);
  const total = new BigNumber().set(pack.amount);
  if (bonusGems) total.add(new BigNumber(bonusGems));
  return { kind: 'gems' as const, amount: total.toIntegerString() };
}
export function stepReward(s: SupplyStep): SupplyReward {
  return s.claim === 'iap' ? packReward(s.sku, s.bonusGems) : s.reward;
}

// New box receipts keep only the cards actually added to the roster, plus their cash conversion.
const notice = z.object({ id, reward, cards: z.array(id).optional(), boxCash: z.string().regex(/^(0|[1-9]\d*)$/).optional() })
  .refine(n => n.reward.kind === 'box'
    ? !!n.cards && (n.cards.length > 0 || (n.boxCash !== undefined && n.boxCash !== '0'))
    : !n.cards && n.boxCash === undefined, 'Invalid saved reward presentation');
export type SupplyNotice = z.infer<typeof notice>;
const order = z.object({
  owner: id, sku: id, bonusGems: amount.optional(), start: integer, step: id, waiting: z.boolean(), receipt: id.optional(),
  offerId: id, version: integer.positive(), index: integer.positive(), venue: id,
});
const state = z.object({
  rules, start: integer, endsAt: integer, index: integer, shown: z.boolean(), opens: integer, expired: z.boolean(),
  ads: z.array(id), orders: z.record(id, order), notices: z.array(notice),
}).refine(s => {
  if (s.index > s.rules.steps.length || s.endsAt < s.start || s.endsAt > s.start + s.rules.durationHours * 3_600_000) return false;
  const completed = s.rules.steps.slice(0, s.index).reduce((n, step) => n + (step.claim === 'ad' ? step.videos : 0), 0);
  const next = s.rules.steps[s.index], progress = s.ads.length - completed;
  return new Set(s.ads).size === s.ads.length && progress >= 0 && progress < (next?.claim === 'ad' ? next.videos : 1);
}, 'Invalid saved supply run');
export type SupplyState = z.infer<typeof state>;
export function readSupplyRun(raw: unknown) {
  return raw === undefined ? undefined : state.parse(raw);
}
export interface SupplyTarget { start: number; step: string; watched: number }
export function currentStep(state: SupplyState | undefined, now: number) {
  if (state && !state.expired && now >= state.start && now < state.endsAt) return state.rules.steps[state.index];
}
