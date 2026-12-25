import { z } from 'zod';
import raw from '../data/daily-quests.json';
import { BigNumber } from '../../game-data/BigNumber';
import { managerRoster } from '../managers/ManagerEconomy';

const positive = z.number().int().positive();
const amount = z.string().regex(/^[1-9]\d*$/);
const reward = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['manager_cash', 'gems', 'manager_card']), amount, weight: positive }),
  z.object({ kind: z.enum(['double_income', 'fivefold_income', 'super_door']), seconds: positive, weight: positive }),
]);
const template = z.object({
  id: z.string().min(1), family: z.enum(['levels', 'rings', 'ads', 'boxes', 'station', 'venue', 'gate', 'manager']),
  type: z.enum(['levels', 'rings', 'ads', 'boxes', 'upgrade']), difficulty: z.enum(['easy', 'normal', 'hard']),
  weight: positive.optional(), target: positive.optional(), targets: z.array(positive).optional(), seconds: positive.optional(),
}).refine(row => [row.target, row.targets, row.seconds].filter(value => value !== undefined).length === 1, 'Exactly one target rule is required')
  // The ring quest is never drawn by weight: its own chance and cooldown place it on the board.
  .refine(row => (row.family === 'rings') === (row.weight === undefined), 'Every quest except the ring quest needs a draw weight');
const odds = z.object({ common: z.number().nonnegative(), rare: z.number().nonnegative(), epic: z.number().nonnegative(), legendary: z.number().nonnegative() })
  .refine(row => Object.values(row).reduce((sum, weight) => sum + weight, 0) === 100, 'Card odds must total 100');
export const dailyQuestRules = z.object({
  unlockLevel: positive, resetHour: z.number().int().min(0).max(23), firstDayMinimumHours: positive,
  questsPerDay: positive, slots: z.object({ easy: positive, normal: positive, hard: z.literal(1) }),
  maxPerType: positive, maxUpgradesWithoutLevels: positive, stationLookaheadVenues: z.number().int().nonnegative(),
  ringQuest: z.object({ chance: z.number().int().min(0).max(100), cooldownDays: z.number().int().nonnegative() }),
  rerollsPerDay: z.literal(1), minimumRingTarget: amount, ringSignificantFigures: z.literal(2),
  pool: z.array(template).min(5), tiers: z.object({ easy: z.array(reward).nonempty(), normal: z.array(reward).nonempty(), hard: z.array(reward).nonempty() }),
  cardOdds: z.object({ quest: odds, bonus: odds }),
}).refine(rules => rules.slots.easy + rules.slots.normal + rules.slots.hard === rules.questsPerDay, 'Slots must add up to the daily quest count')
  .parse(raw);
if (new Set(dailyQuestRules.pool.map(row => row.id)).size !== dailyQuestRules.pool.length) throw Error('Duplicate daily quest template');
if (dailyQuestRules.pool.filter(row => row.family === 'rings').length !== 1) throw Error('Daily quests need exactly one ring quest');

export type DailyQuestTemplate = z.infer<typeof template>;
export type DailyQuestFamily = DailyQuestTemplate['family'];
export type DailyRewardKind = z.infer<typeof reward>['kind'];
export interface DailyReward { kind: DailyRewardKind; amount: BigNumber; managerId?: string }
export interface DailyQuest {
  slot: number; id: string; target: BigNumber; progress: BigNumber; reward: DailyReward; assignedAt: number;
  completedAt?: number; claimedAt?: number; fromReroll: boolean; shown?: boolean; progressStep: number;
}
export interface DailyQuestState {
  day: number; dayNumber: number; nextResetAt: number; venue: number; rerollUsed: boolean; bonusClaimed: boolean;
  quests: DailyQuest[]; bonus: DailyReward; summary?: DailyReward[]; rerollReceipts: string[];
  /** `dayNumber` of the last board with a ring quest, for the ring cooldown. */
  lastRingQuestDay?: number;
}
const byId = new Map(dailyQuestRules.pool.map(row => [row.id, row]));
export function dailyTemplate(id: string) {
  const row = byId.get(id);
  if (!row) throw Error('Unknown daily quest: ' + id);
  return row;
}
export const dailyComplete = (quest: DailyQuest) => quest.completedAt !== undefined;
export function cloneDailyQuests(state: DailyQuestState): DailyQuestState {
  return { ...state, quests: state.quests.map(quest => ({ ...quest,
    target: new BigNumber().set(quest.target), progress: new BigNumber().set(quest.progress) })) };
}

export function saveDailyQuests(state: DailyQuestState | undefined) {
  if (!state) return;
  const saveReward = (value: DailyReward) => ({ ...value, amount: value.amount.toSaveString() });
  return { ...state, bonus: saveReward(state.bonus), summary: state.summary?.map(saveReward),
    quests: state.quests.map(quest => ({ ...quest, target: quest.target.toSaveString(), progress: quest.progress.toSaveString(), reward: saveReward(quest.reward) })) };
}

const exact = z.string().regex(/^(?:0|[1-9](?:\.\d+)?e-?\d{1,9})$/).transform(value => BigNumber.fromSaveString(value));
const singleCard = new BigNumber('1');
const maximumDuration = new BigNumber('9007199254740');
const savedReward = z.object({ kind: z.enum(['manager_cash', 'gems', 'double_income', 'fivefold_income', 'super_door', 'manager_card']),
  amount: exact.refine(value => value.compareTo(BigNumber.ZERO) > 0), managerId: z.string().optional() })
  .refine(value => value.kind !== 'manager_card' || (value.amount.equals(singleCard) && managerRoster.some(manager => manager.id === value.managerId)))
  .refine(value => !(value.kind.endsWith('_income') || value.kind === 'super_door') ||
    (value.amount.compareTo(maximumDuration) < 0 && value.amount.equals(new BigNumber().set(value.amount).round())));
const savedState = z.object({ day: positive, dayNumber: positive, nextResetAt: positive, venue: positive,
  rerollUsed: z.boolean(), bonusClaimed: z.boolean(), bonus: savedReward, summary: z.array(savedReward).optional(),
  rerollReceipts: z.array(z.string()).default([]), lastRingQuestDay: positive.optional(), quests: z.array(z.object({ slot: positive,
    id: z.string().refine(id => byId.has(id)), target: exact.refine(value => value.compareTo(BigNumber.ZERO) > 0),
    progress: exact.refine(value => value.compareTo(BigNumber.ZERO) >= 0), reward: savedReward, assignedAt: positive,
    completedAt: positive.optional(), claimedAt: positive.optional(), fromReroll: z.boolean(), shown: z.boolean().optional(),
    progressStep: z.number().int().min(0).max(3).default(0),
  })).length(dailyQuestRules.questsPerDay),
});
export function readDailyQuests(value: unknown): DailyQuestState | undefined {
  if (value === undefined) return;
  const parsed = savedState.safeParse(value);
  if (!parsed.success) return;
  const state = parsed.data;
  if (state.nextResetAt <= state.day || state.quests.some((quest, i) => quest.slot !== i + 1 ||
    quest.progress.compareTo(quest.target) > 0 ||
    (quest.completedAt !== undefined && !quest.progress.equals(quest.target)) ||
    (quest.claimedAt !== undefined && quest.completedAt === undefined))) return;
  return state;
}
