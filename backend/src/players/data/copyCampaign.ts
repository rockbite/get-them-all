import { readDailyQuests, saveDailyQuests } from '../../../../src/game/daily-quests/DailyQuestData';
import { isConsumableId } from '../../../../src/game/rewards/RewardItem';
import { managerRoster, readVenueBoxes } from '../../../../src/game/managers/ManagerEconomy';
import { BigNumber } from '../../../../src/game-data/BigNumber';
import { AdminError } from '../../admin/occurrences';
import type { Campaign, Save } from './save';

// Cloud v1 / campaign v3. New fields stay with their owner until explicitly classified.
// In particular, analytics, ads, store offers, receipts, rewards and experiment overrides
// never come from the other account. Assign saved amounts verbatim, including the exponent.
export const gameplayV1 = [
  'wheelCatalog', 'balanceVersion', 'openingCity', 'earlyV9Wheel', 'earlyGameEnabled', 'venueLayout',
  'legacyCatchUpIndex', 'tutorials', 'revealedDoorSlots', 'crankHintDone', 'vaultRanks',
  'rings', 'levelPeakRings', 'levelSpentRings', 'gems', 'adTickets', 'cash',
  'managers', 'managerGiftBoxes', 'managerGiftSchedule', 'managerIntroPending', 'legacyManagerBalance',
  'questCashFirst', 'questPayouts', 'questsClaimed', 'dailyQuests', 'awayCashSeconds',
  'doorPassages', 'eventDoorPassages', 'admitted', 'location', 'levelIndex', 'levelAdmitted', 'run', 'stationCredit', 'stationCreditUnit', 'plaza',
  'incomeBoostUntil', 'tutorialIncomeBoostUntil', 'incomeBoostDurationSeconds', 'miniOffers',
  'consumableUntil', 'consumableStock', 'balloonCooldown', 'haykBalloonArrival', 'balloonOffer',
  'offlineOffer',
] as const;

export function checkJournals(save: Save, role: string) {
  const c = save.campaign;
  const supply = c.supplyRun as { orders?: Record<string, { receipt?: string }> } | undefined;
  if (Object.values(supply?.orders ?? {}).some(order => !order?.receipt))
    throw new AdminError(role + ' has an unresolved Supply Run purchase. Finish store recovery and sync.', 409);
  if (c.managerGiftBoxes !== undefined && (!Array.isArray(c.managerGiftBoxes) ||
      readVenueBoxes(c.managerGiftBoxes).length !== c.managerGiftBoxes.length))
    throw new AdminError(role + ' has incompatible manager boxes.', 409);
  if (c.dailyQuests && !readDailyQuests(c.dailyQuests))
    throw new AdminError(role + ' has an invalid daily quest board. Sync it before copying.', 409);
  for (const [key, text] of Object.entries(c.consumableStock ?? {})) {
    try {
      if (!isConsumableId(key) || typeof text !== 'string' || BigNumber.fromSaveString(text).compareTo(BigNumber.ZERO) < 0)
        throw Error();
    } catch { throw new AdminError(role + ' has invalid consumable stock.', 409); }
  }
}

// Keep only the claim markers in the expiring backup. A later autosave can
// change the revision without the destination ever collecting a reward.
export function copiedClaims(c: Campaign) {
  const board = c.dailyQuests;
  return {
    location: c.location, levelIndex: c.levelIndex, venue: c.questsClaimed,
    day: board?.day, bonus: board?.bonusClaimed,
    slots: board?.quests.map(q => q.claimedAt ?? null),
  };
}

export function restoreEmptyQuests(next: Campaign, current: Campaign, baseline: ReturnType<typeof copiedClaims> | undefined) {
  if (baseline && baseline.location === current.location && baseline.levelIndex === current.levelIndex)
    next.questsClaimed = next.questsClaimed.filter(id => !baseline.venue.includes(id));
  const board = readDailyQuests(current.dailyQuests);
  if (!board) return;
  const sameDay = baseline?.day === board.day;
  const bonus = board.bonusClaimed && !(sameDay && baseline?.bonus);
  let claimed = false;
  for (const [i, quest] of board.quests.entries()) {
    if (quest.claimedAt !== undefined && !(sameDay && baseline?.slots?.[i] === quest.claimedAt)) {
      claimed = true;
      continue;
    }
    delete quest.claimedAt;
    delete quest.completedAt;
    quest.progress = new BigNumber();
    quest.progressStep = 0;
  }
  if (!claimed && !bonus && !board.rerollReceipts.length) {
    delete next.dailyQuests;
    return;
  }
  // Keep consumed slots but never leave a copied completion or bonus payable.
  board.bonusClaimed = bonus || board.quests.every(q => q.claimedAt !== undefined);
  delete board.summary;
  next.dailyQuests = saveDailyQuests(board);
}

function dailyBoard(next: Campaign, current: Campaign) {
  const before = current.dailyQuests, board = next.dailyQuests;
  if (!before) {
    if (board) board.rerollReceipts = [];
    return;
  }
  // Preserve consumed slots on independently randomized boards. No payout is invoked.
  if (!board || before.day > board.day) {
    next.dailyQuests = before;
    return;
  }
  board.rerollReceipts = before.rerollReceipts;
  if (board.day !== before.day) return;
  const old = before as typeof before & { rerollUsed?: boolean };
  if (old.rerollUsed) Object.assign(board, { rerollUsed: true });
  board.bonusClaimed ||= before.bonusClaimed;
  for (const [i, quest] of before.quests.entries()) {
    if (quest.claimedAt === undefined) continue;
    if (!board.quests[i]) throw new AdminError('Daily quest boards have incompatible claimed slots.', 409);
    if (!board.quests[i].claimedAt) board.quests[i] = quest;
  }
}

export function mapCampaign(source: Campaign, current: Campaign | undefined, at: number) {
  const next = structuredClone(current ?? { version: 3, createdAt: at }) as Campaign;
  const original = structuredClone(source);
  for (const key of gameplayV1) {
    if (Object.hasOwn(original, key)) Object.assign(next, { [key]: original[key] });
    else delete next[key];
  }
  // Manager event counters are grant high-water marks. Only the resulting
  // manager levels and cards are inventory, so leave those counters untouched.
  next.savedAt = at;
  next.legacyGateMigration = 1;
  // Recompute future offline income with the owner's multiplier.
  delete next.offlineBalance;
  for (const manager of managerRoster) {
    if (!manager.premiumExclusive) continue;
    delete next.managers[manager.id];
    if (current?.premiumStarterReceipt)
      next.managers[manager.id] = current.managers[manager.id] ?? { level: 1, cards: 0 };
  }
  delete next.run.guestFareProgress;
  if (current?.premiumStarterReceipt) {
    next.goldenDoorEnabled ??= true;
    if (current.run.guestFareProgress) next.run.guestFareProgress = current.run.guestFareProgress;
  }
  if (!current?.premiumStarterReceipt) delete next.goldenDoorEnabled;
  if (current && current.location === next.location && current.levelIndex === next.levelIndex)
    next.questsClaimed = [...new Set([...next.questsClaimed, ...current.questsClaimed])];
  if (current) dailyBoard(next, current);
  else if (next.dailyQuests) next.dailyQuests.rerollReceipts = [];
  return next;
}
