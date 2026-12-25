import { BigNumber } from '../../game-data/BigNumber';
import type { GameSession } from '../GameSession';
import { levels } from '../economy/Balance';
import { campaignCardPool, cardsForLevel, managerCard, managerDef } from '../managers/ManagerEconomy';
import { dailyQuestRules as rules, dailyTemplate, type DailyQuest, type DailyQuestTemplate, type DailyReward } from './DailyQuestData';

type Difficulty = DailyQuestTemplate['difficulty'];
const ringTemplate = rules.pool.find(row => row.family === 'rings')!;

export function weighted<T>(rows: readonly T[], weight: (row: T) => number, random: () => number): T {
  if (!rows.length) throw Error('No eligible daily quest draw');
  let pick = random() * rows.reduce((sum, row) => sum + weight(row), 0);
  for (const row of rows) { pick -= weight(row); if (pick < 0) return row; }
  return rows[rows.length - 1];
}

export function ringQuestTarget(game: GameSession, seconds: number) {
  const factor = new BigNumber().set(seconds).mul(new BigNumber().set(game.ringShop.permanentMultiplier));
  const target = game.run.offlineProductionPerSecond(new BigNumber()).mul(factor);
  const minimum = new BigNumber(rules.minimumRingTarget);
  if (target.compareTo(minimum) < 0) return minimum;
  // Trim decimal digits of the exact scientific representation; never narrow a growing ring amount.
  const [mantissa, exponent] = target.toSaveString().split('e');
  const digits = mantissa.replace('.', '').slice(0, rules.ringSignificantFigures).padEnd(rules.ringSignificantFigures, '0');
  return BigNumber.fromSaveString(digits[0] + '.' + digits.slice(1) + 'e' + exponent);
}

/** Count targets are small; per-venue rows are indexed by the venue within the city. */
function countTarget(game: GameSession, row: DailyQuestTemplate) {
  const target = row.target ?? row.targets![game.levelIndex];
  if (!target) throw Error('Missing daily quest target for venue');
  return target;
}

export function questTarget(game: GameSession, row: DailyQuestTemplate) {
  return row.seconds ? ringQuestTarget(game, row.seconds) : new BigNumber().set(countTarget(game, row));
}

/** No ring quest for `cooldownDays` quest days after one appeared. */
export const ringQuestAllowed = (lastRingQuestDay: number | undefined, dayNumber: number) =>
  lastRingQuestDay === undefined || dayNumber - lastRingQuestDay > rules.ringQuest.cooldownDays;

/** Station levels left to buy; short opening venues also count the untouched next venue. */
function stationStock(game: GameSession) {
  let remaining = 0;
  for (const level of game.run.stationLevels) remaining += game.level.maxStationLevel - level;
  const next = levels[game.levelIndex + 1];
  if (game.levelIndex < rules.stationLookaheadVenues && next) remaining += next.stations.length * next.maxStationLevel;
  return remaining;
}

/** Level-ups the cards in hand already pay for, across owned managers, up to `limit`. */
function managerLevelUps(game: GameSession, limit: number) {
  let count = 0;
  for (const id of Object.keys(game.data.managers)) {
    if (managerDef(id).eventExclusive) continue;
    const card = managerCard(game.data, id);
    if (!card.level) continue;
    for (let level = card.level, cards = card.cards; level < card.maxLevel && cards >= cardsForLevel(level + 1); level++) {
      cards -= cardsForLevel(level + 1);
      if (++count >= limit) return count;
    }
  }
  return count;
}

/** Venue upgrade and gate quests carry into later venues, so only stations need stock in this one. */
function offered(game: GameSession, row: DailyQuestTemplate, ignoreStationStock: boolean) {
  switch (row.family) {
    case 'boxes': return game.inventory.availableGifts.length + game.venueReward.boxes >= countTarget(game, row);
    case 'manager': return managerLevelUps(game, countTarget(game, row)) >= countTarget(game, row);
    case 'station': return ignoreStationStock || stationStock(game) >= countTarget(game, row);
    default: return true;
  }
}

/** Without the levels quest the other types cannot fill five slots, so upgrades may take a third. */
function typeLimit(board: readonly DailyQuestTemplate[], type: DailyQuestTemplate['type']) {
  return type === 'upgrade' && board[0].family !== 'levels' ? rules.maxUpgradesWithoutLevels : rules.maxPerType;
}

function slotTemplate(game: GameSession, board: readonly DailyQuestTemplate[], difficulty: Difficulty, random: () => number) {
  const other: Difficulty = difficulty === 'easy' ? 'normal' : 'easy';
  // Fallback order: relax station stock first, then take the other easy/normal difficulty.
  for (const [wanted, relaxed] of [[difficulty, false], [difficulty, true], [other, false], [other, true]] as const) {
    const pool = rules.pool.filter(row => row.difficulty === wanted && row.family !== 'rings' &&
      !board.some(picked => picked.family === row.family) &&
      board.filter(picked => picked.type === row.type).length < typeLimit(board, row.type) && offered(game, row, relaxed));
    if (pool.length) return weighted(pool, row => row.weight!, random);
  }
  throw Error('No eligible daily quest draw');
}

export function drawDailyCard(game: GameSession, bonus: boolean, random: () => number): DailyReward {
  const odds = rules.cardOdds[bonus ? 'bonus' : 'quest'];
  const rarity = weighted(Object.keys(odds) as (keyof typeof odds)[], key => odds[key], random);
  const pool = campaignCardPool(game.data.location + 1, game.levelIndex).filter(manager => manager.rarity === rarity);
  if (!pool.length) throw Error('No eligible daily quest manager: ' + rarity);
  return { kind: 'manager_card', amount: new BigNumber('1'), managerId: pool[Math.floor(random() * pool.length)].id };
}

function drawQuest(game: GameSession, row: DailyQuestTemplate, now: number, random: () => number, slot: number, fromReroll: boolean): DailyQuest {
  const picked = weighted(rules.tiers[row.difficulty], reward => reward.weight, random);
  const reward: DailyReward = picked.kind === 'manager_card' ? drawDailyCard(game, false, random)
    : { kind: picked.kind, amount: 'seconds' in picked ? new BigNumber().set(picked.seconds) : new BigNumber(picked.amount) };
  return { slot, id: row.id, target: questTarget(game, row), progress: new BigNumber(), reward,
    assignedAt: now, fromReroll, progressStep: 0 };
}

/** One hard quest first, the rare ring quest, then normal and easy slots; shown easy → normal → hard. */
export function drawDailyBoard(game: GameSession, now: number, random: () => number, ringAllowed: boolean) {
  const board = [weighted(rules.pool.filter(row => row.difficulty === 'hard' && offered(game, row, false)), row => row.weight!, random)];
  const slots: Difficulty[] = [...Array<Difficulty>(rules.slots.normal).fill('normal'), ...Array<Difficulty>(rules.slots.easy).fill('easy')];
  if (ringAllowed && random() * 100 < rules.ringQuest.chance) { board.push(ringTemplate); slots.shift(); }
  for (const difficulty of slots) board.push(slotTemplate(game, board, difficulty, random));
  const order = { easy: 0, normal: 1, hard: 2 };
  board.sort((a, b) => order[a.difficulty] - order[b.difficulty]);
  return board.map((row, i) => drawQuest(game, row, now, random, i + 1, false));
}

/** Same difficulty, a family not on the board, never levels or rings; the per-type limit does not apply. */
export function replacementPool(game: GameSession, board: readonly DailyQuest[], replaced: DailyQuest) {
  const old = dailyTemplate(replaced.id);
  if (old.difficulty === 'hard') return [];
  const families = new Set(board.map(quest => dailyTemplate(quest.id).family));
  return rules.pool.filter(row => row.difficulty === old.difficulty && row.family !== 'levels' && row.family !== 'rings' &&
    !families.has(row.family) && offered(game, row, false));
}

export function drawReplacement(game: GameSession, board: readonly DailyQuest[], old: DailyQuest, now: number, random: () => number) {
  const pool = replacementPool(game, board, old);
  if (!pool.length) return;
  return drawQuest(game, weighted(pool, row => row.weight!, random), now, random, old.slot, true);
}
