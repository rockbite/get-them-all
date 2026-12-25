import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { BigNumber } from '../../../../src/game-data/BigNumber';
import { doorUpgradeIds } from '../../../../src/game/economy/types';
import { AdminError } from '../../admin/occurrences';
import { currencies, eventCurrencies, readSave, type Campaign, type Save } from './save';

const venueFields = [
  'location', 'levelIndex', 'venueLayout', 'run', 'stationCredit', 'plaza', 'questsClaimed', 'questPayouts',
  'questCashFirst', 'levelAdmitted', 'levelPeakRings', 'levelSpentRings', 'rings', 'balloonOffer',
  'haykBalloonArrival', 'offlineOffer', 'offlineBalance', 'tutorials', 'crankHintDone', 'revealedDoorSlots',
] as const;
const editable = [...venueFields, 'cash', 'adTickets', 'gems'] as const;
type Field = typeof editable[number];
type EventKey = keyof typeof eventCurrencies;
const eventKeys = Object.keys(eventCurrencies) as EventKey[];
export interface Scope {
  campaign: Field[];
  destination: [number, number];
  questClaims: string;
  paidUpgrades: string;
  managers: string[];
  events: { id: string; key: EventKey; after?: string }[];
  // Older backups have no post-edit values. They can only undo the latest revision.
  after?: {
    campaign: Partial<Pick<Campaign, Field>>;
    managers: Campaign['managers'];
  };
}
export const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const moved = (a: Campaign, b: Campaign) => a.location !== b.location || a.levelIndex !== b.levelIndex;

function runner(save: Save, id: string) {
  const event = save.events.find(e => e.occurrenceId === id);
  if (!event || event.lifecycle === 'settled') throw new AdminError('Event ' + id + ' ended or left this save. Its balance cannot be restored.', 409);
  return event.economy.runner;
}

// Compare the original, corrected and live values. Only the private, expiring
// backup holds these values. The audit and history never need save contents.
export function scope(before: Save, after: Save): Scope {
  const a = before.campaign, b = after.campaign;
  const campaign = editable.filter(k => !isDeepStrictEqual(a[k], b[k]));
  const ids = new Set([...Object.keys(a.managers), ...Object.keys(b.managers)]);
  const managers = [...ids].filter(id => !isDeepStrictEqual(a.managers[id], b.managers[id]));
  const events: Scope['events'] = [];
  for (const e of before.events) {
    if (e.lifecycle === 'settled') continue;
    const next = runner(after, e.occurrenceId);
    for (const key of eventKeys) if (next[key] !== e.economy.runner[key]) events.push({ id: e.occurrenceId, key, after: next[key] });
  }
  if (!campaign.length && !managers.length && !events.length) throw new AdminError('No changes to save.');
  const keys = moved(a, b) ? new Set([...venueFields, ...campaign]) : new Set(campaign);
  const corrected = {
    campaign: Object.fromEntries([...keys].map(key => [key, b[key]])),
    managers: Object.fromEntries(managers.map(id => [id, b.managers[id]])),
  };
  return { campaign, managers, events, after: corrected, destination: [b.location, b.levelIndex],
    questClaims: hash(b.questsClaimed), paidUpgrades: hash(b.run.mutationUpgrades?.map(row => row.id) ?? []) };
}

function unchanged(current: unknown, corrected: unknown, label: string) {
  if (!isDeepStrictEqual(current, corrected))
    throw new AdminError(label + ' changed after this correction. Restore could erase a later purchase or progress. Use a targeted edit.', 409);
}

// Net out a cash grant only when all amounts and the result are whole units
// below BigNumber's mantissa snapping threshold. Never approximate a reversal.
function undoCash(before: string, corrected: string, current: string) {
  const exact = (text: string) => {
    const value = BigNumber.fromSaveString(text);
    return value.compareTo(BigNumber.fromSaveString('1e8')) < 0 && BigNumber.fromSaveString(text).round().toSaveString() === text;
  };
  if ([before, corrected, current].every(exact)) {
    const increase = BigNumber.fromSaveString(current).sub(BigNumber.fromSaveString(corrected));
    if (increase.compareToNumber(0) > 0) {
      const result = increase.add(BigNumber.fromSaveString(before)).toSaveString();
      if (exact(result) && BigNumber.fromSaveString(result).sub(BigNumber.fromSaveString(before))
        .add(BigNumber.fromSaveString(corrected)).toSaveString() === current) return result;
    }
  }
  throw new AdminError('Cash changed after this correction. A later purchase or spend cannot be separated safely. Use a targeted edit.', 409);
}

function undoRun(before: Campaign, corrected: Campaign['run'], live: Campaign, expected: Partial<Pick<Campaign, Field>>) {
  const old = before.run, run = live.run;
  for (const [i, level] of old.stations.entries()) {
    if (level === corrected.stations[i]) continue;
    const name = 'Station ' + String.fromCharCode(65 + i);
    unchanged(run.stations[i], corrected.stations[i], name);
    if (!level) {
      unchanged(live.stationCredit[i], (expected.stationCredit ?? before.stationCredit)[i], name + ' passengers');
      unchanged(live.plaza, before.plaza, 'Plaza queues');
    }
    if (old.triageRemaining?.[i] !== corrected.triageRemaining?.[i] || !level) {
      unchanged(run.triageRemaining?.[i], corrected.triageRemaining?.[i], name + ' boosted fares');
      if (run.triageRemaining && old.triageRemaining) run.triageRemaining[i] = old.triageRemaining[i];
    }
    run.stations[i] = level;
  }
  for (const id of doorUpgradeIds) {
    if (old.door[id] === corrected.door[id] && old.retainedDoor?.[id] === corrected.retainedDoor?.[id]) continue;
    unchanged(run.door[id], corrected.door[id], 'Door ' + id);
    unchanged(run.retainedDoor?.[id], corrected.retainedDoor?.[id], 'Retained door ' + id);
    run.door[id] = old.door[id];
    const rank = old.retainedDoor?.[id];
    if (rank === undefined) delete run.retainedDoor?.[id];
    else (run.retainedDoor ??= {})[id] = rank;
  }
  for (const id of new Set([...old.upgrades, ...corrected.upgrades])) {
    const owned = old.upgrades.includes(id);
    if (owned === corrected.upgrades.includes(id)) continue;
    unchanged(run.upgrades.includes(id), !owned, 'Upgrade ' + id);
    if (owned) run.upgrades.splice(old.upgrades.indexOf(id), 0, id);
    else run.upgrades.splice(run.upgrades.indexOf(id), 1);
  }
}

export function restore(current: Save, prior: Save, fields: Scope, player: string, at: number, later: boolean) {
  const after = fields.after;
  if (later && !after)
    throw new AdminError('This older backup cannot distinguish later purchases. Use a targeted edit.', 409);
  const next = structuredClone(current);
  const a = prior.campaign, c = next.campaign;
  const changingVenue = fields.campaign.includes('location') || fields.campaign.includes('levelIndex');
  const touchesRun = changingVenue || fields.campaign.includes('run');
  if (!changingVenue && moved(a, c) && fields.campaign.some(key => venueFields.some(field => key === field)))
    throw new AdminError('The player moved to another venue. This correction belongs to the earlier venue.', 409);
  if (changingVenue && (fields.destination[0] !== c.location || fields.destination[1] !== c.levelIndex))
    throw new AdminError('The player left the corrected venue. Restoring could reopen completed quests.', 409);
  if (touchesRun && hash(c.questsClaimed) !== fields.questClaims)
    throw new AdminError('New venue quest claims would be reopened. Restore refused to prevent duplicate rewards.', 409);
  if (touchesRun && hash(c.run.mutationUpgrades?.map(row => row.id) ?? []) !== fields.paidUpgrades)
    throw new AdminError('Restoring would remove a later gem upgrade.', 409);
  const protectedKeys = ['gemPurchaseReceipts', 'consumableReceipts', 'lteAwardsApplied', 'puzzleRewards', 'puzzlesAccepted', 'lastTicketGrant',
    'lastLegacyTicketGrant', 'lastAdGrant', 'starterPackReceipt', 'premiumStarterReceipt', 'permanentProfitReceipt',
    'dailyCash', 'managerGiftBoxes', 'managerEventCards', 'lastBalloonOfferAd', 'consumableStock', 'supplyRun'];
  // Daily progress advances just by opening a venue. Only grants and rerolls
  // affect the safety of a reversal, and the live quest board is never replaced.
  function dailyClaims(campaign: Campaign) {
    const daily = campaign.dailyQuests;
    if (!daily) return [];
    return [...daily.quests.flatMap(q => q.claimedAt === undefined ? [] : [q.claimedAt]),
      ...daily.rerollReceipts, ...(daily.bonusClaimed ? [daily.day] : [])];
  }
  if (!changingVenue) protectedKeys.push('questsClaimed');
  if ((!isDeepStrictEqual(dailyClaims(a), dailyClaims(c)) || protectedKeys.some(k => !isDeepStrictEqual(a[k], c[k]))) &&
      (changingVenue || fields.managers.length || fields.campaign.some(key => Object.hasOwn(currencies, key))))
    throw new AdminError('A purchase, reward or claim changed after this backup. Restoring balances or inventory could lose a grant. Use a targeted edit.', 409);
  const keys = new Set(fields.campaign);
  if (changingVenue) {
    for (const key of venueFields) keys.add(key);
    c.savedAt = at;
  }
  for (const key of keys) {
    if (!editable.includes(key)) throw new AdminError('Unsupported backup field.');
    if (later && after) {
      const expected = after.campaign;
      if (key === 'offlineBalance') continue;
      if (!changingVenue && key === 'run' && expected.run) {
        undoRun(a, expected.run, c, expected);
        continue;
      }
      if (!changingVenue && key === 'stationCredit' && expected.stationCredit) {
        for (const [i, value] of a.stationCredit.entries()) {
          if (value === expected.stationCredit[i]) continue;
          unchanged(c.stationCredit[i], expected.stationCredit[i], 'Station passengers');
          c.stationCredit[i] = value;
        }
        continue;
      }
      if (key === 'cash' && expected.cash && c.cash !== expected.cash) {
        c.cash = undoCash(a.cash, expected.cash, c.cash);
        continue;
      }
      unchanged(c[key], expected[key], key === 'run' ? 'Venue progress' : key);
    }
    if (Object.hasOwn(a, key)) Object.assign(c, { [key]: a[key] });
    else delete c[key];
  }
  if (later && (touchesRun || fields.managers.length)) delete c.offlineBalance;
  for (const id of fields.managers) {
    if (after) unchanged(c.managers[id], after.managers[id], 'Manager ' + id);
    if (a.managers[id]) c.managers[id] = a.managers[id];
    else delete c.managers[id];
  }
  for (const { id, key, after: corrected } of fields.events) {
    const previous = runner(prior, id), target = runner(next, id);
    const oldRun = prior.events.find(e => e.occurrenceId === id);
    const active = next.events.find(e => e.occurrenceId === id);
    function withoutBalances(event: Save['events'][number] | undefined) {
      if (!event || event.lifecycle === 'settled') return;
      const { cash, softCurrency, ...runner } = event.economy.runner;
      return { ...event, economy: { ...event.economy, runner } };
    }
    if (!eventKeys.includes(key) || !isDeepStrictEqual(withoutBalances(active), withoutBalances(oldRun)))
      throw new AdminError('Event ' + id + ' progressed after the edit. Restore could undo a purchase or claim.', 409);
    if (after) unchanged(target[key], corrected, eventCurrencies[key] + ' in ' + id);
    target[key] = previous[key];
  }
  return readSave(next, player);
}

export interface Change { field: string; before: string; after: string }
export function changes(before: Save, after: Save, fields: Scope) {
  const labels: Record<string, string> = {
    ...currencies, levelPeakRings: 'Peak rings', levelSpentRings: 'Rings spent', levelAdmitted: 'Venue admissions',
    stationCredit: 'Passengers held by station', questCashFirst: 'Cash first in quest payouts',
    questsClaimed: 'Claimed quests', revealedDoorSlots: 'Revealed door slots', crankHintDone: 'Crank hint completed',
    venueLayout: 'Venue layout', plaza: 'Plaza queues', offlineOffer: 'Away earnings offer',
    balloonOffer: 'Balloon offer', offlineBalance: 'Offline income terms', haykBalloonArrival: 'Balloon arrival',
  };
  const rows: Change[] = [];
  const a = before.campaign, b = after.campaign;
  function add(field: string, left: unknown, right: unknown) {
    if (isDeepStrictEqual(left, right)) return;
    const show = (value: unknown) => value === undefined ? '—' : typeof value === 'string' ? value : JSON.stringify(value);
    rows.push({ field, before: show(left), after: show(right) });
  }
  add('City', a.location + 1, b.location + 1);
  add('Venue', a.levelIndex + 1, b.levelIndex + 1);
  add('Campaign checkpoint', new Date(a.savedAt).toISOString(), new Date(b.savedAt).toISOString());
  for (const key of fields.campaign) {
    if (key === 'location' || key === 'levelIndex') continue;
    if (key === 'run') {
      const left = a.run, right = b.run;
      for (let i = 0; i < Math.max(left.stations.length, right.stations.length); i++)
        add('Station ' + String.fromCharCode(65 + i), left.stations[i], right.stations[i]);
      for (const id of doorUpgradeIds) add('Door · ' + id, left.door[id], right.door[id]);
      add('Upgrades', left.upgrades.join(', ') || 'None', right.upgrades.join(', ') || 'None');
      for (const id of doorUpgradeIds) add('Retained door · ' + id, left.retainedDoor?.[id], right.retainedDoor?.[id]);
      add('Remaining boosted fares', left.triageRemaining, right.triageRemaining);
      add('Guest fare progress', left.guestFareProgress, right.guestFareProgress);
      add('Outbreak count', left.outbreak?.count, right.outbreak?.count);
      add('Highest outbreak fare', left.outbreak?.highestFare, right.outbreak?.highestFare);
      add('Wheel rank unit', left.wheelRankUnit, right.wheelRankUnit);
      add('Venue gem upgrades', left.mutationUpgrades?.map(r => r.id), right.mutationUpgrades?.map(r => r.id));
    } else if (key === 'tutorials') {
      add('Revealed features', a.tutorials.revealed.join(', ') || 'None', b.tutorials.revealed.join(', ') || 'None');
      add('Dismissed hints', a.tutorials.dismissed.join(', ') || 'None', b.tutorials.dismissed.join(', ') || 'None');
    } else if (key === 'questPayouts') {
      add('Quest payout position', a.questPayouts?.position, b.questPayouts?.position);
      add('First cadence visit', a.questPayouts?.fromVisit, b.questPayouts?.fromVisit);
    } else if (['plaza', 'offlineOffer', 'balloonOffer', 'offlineBalance', 'haykBalloonArrival'].includes(key)) {
      rows.push({ field: labels[key], before: a[key] ? 'Present' : '—', after: b[key] ? 'Restored' : 'Cleared' });
    } else add(labels[key], a[key], b[key]);
  }
  for (const id of fields.managers) {
    for (const key of ['level', 'cards'] as const) add(id + ' · ' + key, a.managers[id]?.[key], b.managers[id]?.[key]);
  }
  for (const { id, key } of fields.events) add(id + ' · ' + eventCurrencies[key], runner(before, id)[key], runner(after, id)[key]);
  return rows;
}
