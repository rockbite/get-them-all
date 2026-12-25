import { z } from 'zod';
import { BigNumber } from '../../../../src/game-data/BigNumber';
import { levelForCity, levelForLegacyRun, levels } from '../../../../src/game/economy/Balance';
import { retainMutationUpgrades } from '../../../../src/game/economy/MutationUpgrades';
import { doorPrerequisites, validateRun } from '../../../../src/game/economy/RunRules';
import { campaignRouteReady } from '../../../../src/game/economy/UpgradeOrder';
import { doorUpgradeIds, type RunSnapshot } from '../../../../src/game/economy/types';
import { readManagerProgress } from '../../../../src/game/managers/ManagerEconomy';
import { questGemInterval, firstCadenceVisit } from '../../../../src/game/economy/CampaignQuestPayouts';
import { validateEventSave } from '../../../../src/lte/contract/eventSave';
import { AdminError } from '../../admin/occurrences';
import { profileSchema, revision } from '../backupContract';

export const currencies = { rings: 'Rings', gems: 'Gems', cash: 'Cash', adTickets: 'Ad tickets' };
export const eventCurrencies = { cash: 'Event rings', softCurrency: 'Blue cash' };
const strings = z.array(z.string());
const decimal = z.string().regex(/^(0|[1-9]\d*)(\.\d+)?$/);
const content = z.object({ id: z.string().min(1), version: z.int().positive(), sha256: z.string().min(1) });
const eventHeader = z.object({
  version: z.literal(1), playerId: z.string(), occurrenceId: z.string().min(1).max(180), endsAtMs: revision,
});
const finalScore = z.object({ localScore: z.string(), acceptedScore: z.string() });
const event = z.union([
  eventHeader.extend({ lifecycle: z.literal('settled'), final: finalScore }),
  eventHeader.extend({
    lifecycle: z.enum(['joined', 'ended']), paidThroughMs: z.number().nonnegative(),
    content: z.object({ balance: content, skin: content, rewardPack: content }),
    score: z.object({ accepted: z.string(), acceptedAtMs: z.number().nonnegative() }),
    final: finalScore.optional(),
    report: z.object({ id: z.string().min(1), seconds: z.number().nonnegative(), ended: z.boolean(), rings: z.string() }).optional(),
    economy: z.object({ version: z.literal(1), runner: z.object({
      version: revision.min(2).max(4), balanceId: z.string().min(1), lifetimeCashEarned: decimal,
      businesses: z.array(z.object({})), characters: z.array(z.object({})),
      cash: decimal, softCurrency: decimal, hardCurrency: decimal, timeScale: z.literal(1),
      paused: z.literal(false), savedAtMs: revision,
    }) }),
  }),
]);
const campaign = z.looseObject({
  version: z.literal(3), wheelCatalog: z.literal(1), venueLayout: z.enum(['previous', 'itinerary']).optional(),
  location: revision.max(999999999), levelIndex: revision.max(levels.length - 1),
  earlyV9Wheel: z.boolean().optional(), earlyGameEnabled: z.boolean().optional(),
  run: z.custom<RunSnapshot>(value => !!value && typeof value === 'object'),
  rings: z.string(), cash: z.string(), gems: z.string(), adTickets: z.string(),
  levelPeakRings: z.string(), levelSpentRings: z.string(), levelAdmitted: revision,
  savedAt: revision.max(8640000000000000), stationCreditUnit: z.literal('passengers'), stationCredit: z.array(z.number().nonnegative()),
  managers: z.record(z.string(), z.object({ level: revision, cards: revision })),
  tutorials: z.looseObject({ revealed: strings, dismissed: strings }),
  revealedDoorSlots: z.array(z.enum(doorUpgradeIds)).optional(), questsClaimed: strings,
  questCashFirst: z.boolean(), questPayouts: z.object({
    fromVisit: revision.min(firstCadenceVisit), position: revision.max(questGemInterval - 1),
  }).optional(),
  gemPurchaseReceipts: strings.optional(), lteAwardsApplied: strings.optional(), consumableReceipts: strings.optional(),
  puzzlesAccepted: z.array(z.int().positive()).refine(ids => new Set(ids).size === ids.length).optional(),
  dailyQuests: z.object({
    day: revision, bonusClaimed: z.boolean(), rerollReceipts: strings,
    quests: z.array(z.object({ claimedAt: revision.optional() })),
  }).optional(),
  vaultRanks: z.record(z.string(), revision).optional(),
});
const schema = z.object({ version: z.literal(1), profile: profileSchema, campaign, events: z.array(event).max(128) });
export type Save = z.infer<typeof schema>;
export type Campaign = Save['campaign'];

export function catalog(c: Campaign) {
  const select = c.venueLayout === 'itinerary' ? levelForCity : levelForLegacyRun;
  return retainMutationUpgrades(select(c.levelIndex, c.location + 1, undefined, c.earlyV9Wheel, c.earlyGameEnabled), c.run);
}

function validateCampaign(c: Campaign) {
  const level = catalog(c);
  validateRun(level, c.run);
  readManagerProgress(c.managers, 0);
  if (c.venueLayout && !c.questPayouts) throw new AdminError('Missing venue quest payout state.');
  if (c.run.retainedDoor && Object.entries(c.run.retainedDoor).some(([key, rank]) =>
    !doorUpgradeIds.some(id => id === key && c.run.door[id] === rank)))
    throw new AdminError('Retained hardware does not match the installed door.');
  if (c.venueLayout === 'itinerary') {
    const quests = new Set(level.quests?.map(q => q.id) ?? level.stations.flatMap((station, i) => [
      ...(i === 0 ? [] : ['open-' + station.id]), ...level.starLevels.map(rank => 'star-' + station.id + '-' + rank),
    ]));
    if (c.questsClaimed.some(id => !quests.has(id))) throw new AdminError('Quest claims do not fit this venue.');
  }
  if (c.stationCredit.length !== level.stations.length) throw new AdminError('Station credits do not fit the venue.');
  if (new Set(c.questsClaimed).size !== c.questsClaimed.length) throw new AdminError('Duplicate quest claims.');
  for (const key of ['rings', 'gems', 'cash', 'adTickets', 'levelPeakRings', 'levelSpentRings'] as const) {
    const value = BigNumber.fromSaveString(c[key]);
    if (value.compareToNumber(0) < 0 || value.toSaveString() !== c[key]) throw new AdminError('Invalid balance for ' + key);
    if (key === 'gems' && new BigNumber().set(value).compareTo(BigNumber.fromSaveString('1e10')) >= 0)
      throw new AdminError('Gems must stay below 10 billion for event compatibility.');
    if ((key === 'adTickets' || key === 'gems') && value.round().toSaveString() !== c[key])
      throw new AdminError('Gems and ad tickets require whole units.');
  }
  for (const id of doorUpgradeIds) {
    const required = doorPrerequisites[id];
    if (c.run.door[id] && required.length && !required.some(key => c.run.door[key]))
      throw new AdminError(id + ' requires ' + required.join(' or ') + '.');
  }
  const open = c.run.stations.filter(Boolean).length;
  for (const row of level.upgrades) {
    if (!c.run.upgrades.includes(row.id)) continue;
    if (row.requires && !c.run.upgrades.includes(row.requires)) throw new AdminError(row.id + ' requires ' + row.requires);
    if (row.motorSpeed !== undefined && !c.run.door.motor) throw new AdminError(row.id + ' requires a motor.');
    if (!campaignRouteReady(row, level, c.run.stations, open)) throw new AdminError('Open the route for ' + row.id);
  }
}

export function readSave(raw: unknown, player: string): Save {
  if (!raw) throw new AdminError('No cloud save yet. Ask the player to sync first.');
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const field = parsed.error.issues[0].path.join('.');
    throw new AdminError('Unsupported or incomplete cloud save at ' + field + '. Ask the player to load and sync a current save.');
  }
  // Validate without projecting the original through a schema that strips extensions.
  const save = raw as Save;
  if (save.campaign.lteGemTransfer) throw new AdminError('An event payment is pending. Sync after it settles.');
  const runs = new Set<string>();
  for (const e of save.events) {
    if (runs.has(e.occurrenceId)) throw new AdminError('Duplicate event run.');
    try { validateEventSave(e, player, e.occurrenceId); }
    catch { throw new AdminError('Invalid event save. Ask the player to load and sync a valid save.'); }
    runs.add(e.occurrenceId);
  }
  try { validateCampaign(save.campaign); }
  catch (error) {
    if (error instanceof AdminError) throw error;
    throw new AdminError('Invalid station, door, upgrade, manager or currency data for this venue.');
  }
  return save;
}
