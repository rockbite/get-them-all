import { isDeepStrictEqual } from 'node:util';
import { BigNumber } from '../../../../src/game-data/BigNumber';
import { levels } from '../../../../src/game/economy/Balance';
import { doorUpgradeIds } from '../../../../src/game/economy/types';
import { jumpDoor, questStateAtDestination, venueEntry } from '../../../../src/game/economy/VenueEntry';
import { managerCard, managerRoster } from '../../../../src/game/managers/ManagerEconomy';
import { openingRings, readVaultRanks } from '../../../../src/game/vault/VaultCatalog';
import { AdminError, type Form } from '../../admin/occurrences';
import { amount, eventAmount } from './amount';
import { catalog, currencies, eventCurrencies, readSave, type Campaign, type Save } from './save';

export interface Field {
  key: string;
  label: string;
  value: string;
  min?: number;
  max?: number;
  options?: string[];
}
export interface Group { title: string; fields: Field[] }

function integer(text: string, min: number, max: number, label: string) {
  const n = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(n) || n < min || n > max)
    throw new AdminError(`${label} must be a whole number between ${min} and ${max}.`);
  return n;
}

function move(c: Campaign, city: number, venue: number, at: number) {
  const location = city - 1, index = venue - 1;
  if (c.location === location && c.levelIndex === index) return;
  if (!c.questPayouts || !c.venueLayout) throw new AdminError('This older save lacks the itinerary needed for a safe venue change.');
  const departure = { ...c, questPayouts: c.questPayouts };
  const rank = readVaultRanks(c.vaultRanks).check;
  const rings = rank && c.vaultTestMode !== 'off' ? openingRings(rank) : BigNumber.ZERO;
  const door = jumpDoor(departure, index, location);
  const entry = venueEntry(index, location, at, door, rings, c.run.guestFareProgress);
  const completed = location > 0 || index > 0;
  Object.assign(c, entry, questStateAtDestination(departure, location, index), {
    levelPeakRings: entry.levelPeakRings.toSaveString(), levelSpentRings: entry.levelSpentRings.toSaveString(),
    crankHintDone: completed, revealedDoorSlots: doorUpgradeIds.filter(key => entry.run.door[key] > 0),
    tutorials: { ...c.tutorials, revealed: completed ? ['upgrade-dock', 'station-hint', 'gems', 'general-upgrades'] : [],
      dismissed: completed ? ['station-hint'] : [] },
  });
}

// Build the form and interpret it from the same catalog. Only the named controls
// can write into the private working copy. Never merge browser objects into a save.
export function editor(current: Save, target: {city: string; venue: string}, at: number, values: Form = {}) {
  const next = structuredClone(current), c = next.campaign;
  const city = integer(target.city, 1, 1000000000, 'City');
  const venue = integer(target.venue, 1, levels.length, 'Venue');
  move(c, city, venue, at);
  const groups: Group[] = [];
  const remaining = new Set(Object.keys(values));
  function group(title: string) {
    const fields: Field[] = [];
    groups.push({ title, fields });
    return (field: Field) => {
      fields.push(field);
      if (!remaining.delete(field.key)) return field.value;
      const value = values[field.key];
      if (field.options && !field.options.includes(value)) throw new AdminError('Unknown choice for ' + field.label);
      return value;
    };
  }
  const wallets = group('Campaign balances');
  for (const key of Object.keys(currencies) as (keyof typeof currencies)[]) {
    const input = wallets({ key, label: currencies[key], value: c[key] });
    if (input !== c[key]) c[key] = amount(input, key !== 'rings').toSaveString();
  }
  if (c.venueLayout) progression(c, catalog(c), group);
  next.events.forEach((e, index) => {
    if (e.lifecycle === 'settled') return;
    const fields = group('Event · ' + e.occurrenceId + ' · ' + e.lifecycle);
    const runner = e.economy.runner;
    for (const key of Object.keys(eventCurrencies) as (keyof typeof eventCurrencies)[]) {
      const input = fields({ key: 'event.' + index + '.' + key, label: eventCurrencies[key], value: runner[key] });
      if (input !== runner[key]) runner[key] = eventAmount(input);
    }
  });
  if (remaining.size) throw new AdminError('Unknown field or incompatible venue. Reload the destination catalog.');
  if (!isDeepStrictEqual(c.run, current.campaign.run) || !isDeepStrictEqual(c.managers, current.campaign.managers))
    delete c.offlineBalance;
  return { groups: groups.filter(g => g.fields.length), next };
}

function progression(c: Campaign, level: ReturnType<typeof catalog>, group: (name: string) => (field: Field) => string) {
  const stations = group('Stations · 0 locks a station');
  const run = c.run;
  run.stations.forEach((rank, i) => {
    const label = 'Station ' + level.stations[i].id.toUpperCase();
    const min = i ? 0 : 1, max = level.maxStationLevel;
    const text = stations({ key: 'station.' + i, label, value: String(rank), min, max });
    run.stations[i] = integer(text, min, max, label);
    if (rank && !run.stations[i]) {
      c.stationCredit[i] = 0;
      if (run.triageRemaining) run.triageRemaining[i] = 0;
      delete c.plaza;
    }
  });
  const wheel = group('Door upgrades');
  for (const id of doorUpgradeIds) {
    const max = Math.max(run.door[id], level.door[id].length);
    if (!max) continue;
    const text = wheel({ key: 'door.' + id, label: id, value: String(run.door[id]), min: 0, max });
    if (text !== String(run.door[id])) {
      run.door[id] = integer(text, 0, level.door[id].length, id);
      if (run.retainedDoor) delete run.retainedDoor[id];
      if (run.door[id] && !c.revealedDoorSlots?.includes(id)) (c.revealedDoorSlots ??= []).push(id);
    }
  }
  const upgrades = group('Venue upgrades');
  for (const row of level.upgrades) {
    if (row.gemOffer) continue;
    const owned = run.upgrades.includes(row.id);
    const value = upgrades({ key: 'upgrade.' + row.id, label: row.title || row.id.replaceAll('-', ' '),
      value: owned ? 'Owned' : 'Available', options: ['Available', 'Owned'] });
    if (value === 'Owned' && !owned) run.upgrades.push(row.id);
    if (value === 'Available' && owned) run.upgrades.splice(run.upgrades.indexOf(row.id), 1);
  }
  const unlocks = group('Feature unlocks');
  for (const id of ['station-hint', 'gems', 'general-upgrades', 'income-boost', 'balloon-offer']) {
    const list = c.tutorials.revealed;
    const had = list.includes(id);
    const selected = unlocks({ key: 'unlock.' + id, label: id.replaceAll('-', ' '),
      value: had ? 'Revealed' : 'Hidden', options: ['Hidden', 'Revealed'] });
    if (selected === 'Revealed' && !had) list.push(id);
    if (selected === 'Hidden' && had) {
      list.splice(list.indexOf(id), 1);
      c.tutorials.dismissed = c.tutorials.dismissed.filter(key => key !== id);
    }
  }
  const managers = group('Managers · level 0 removes ownership');
  for (const row of managerRoster) {
    if (row.premiumExclusive) continue;
    const { level, cards, maxLevel } = managerCard({ managers: c.managers, cash: BigNumber.ZERO }, row.id);
    function stat(key: string, current: number, max: number) {
      const label = row.name + ' · ' + key;
      const input = managers({ key: 'manager.' + row.id + '.' + key, label, value: String(current), min: 0, max });
      return integer(input, 0, max, label);
    }
    const rank = stat('level', level, maxLevel);
    const count = stat('cards', cards, row.eventExclusive ? 0 : Number.MAX_SAFE_INTEGER);
    if (count && (!rank || rank === maxLevel)) throw new AdminError(row.name + ' needs zero cards when locked or at maximum level.');
    if (!rank) delete c.managers[row.id];
    else if (rank !== level || count !== cards) c.managers[row.id] = { ...c.managers[row.id], level: rank, cards: count };
  }
}

export function editSave(save: Save, player: string, form: Form, at: number) {
  const { city, venue, ...values } = form;
  return readSave(editor(save, { city, venue }, at, values).next, player);
}
