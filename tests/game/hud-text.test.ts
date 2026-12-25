import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levels } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { QuestLog } from '../../src/game/economy/Quests';
import { doorUpgradeIds, type LevelDef, type StationDef, type UpgradeDef } from '../../src/game/economy/types';
import { upgradeRow } from '../../src/ui/GeneralUpgradesDialog';
import { WorldPopulationFormat } from '../../src/ui/WorldPopulationFormat';
import { twoLines } from '../../src/ui/QuestTrack';
import { ringIcons } from '../../src/ui/RingFlyout';

/** What the HUD font can draw: printable ASCII and the extra glyphs HudKit installs. */
const drawable = /^[\x20-\x7e·×→\n]+$/;

const station = (id: string): StationDef => ({ id, firstCost: 1, value: 1, interval: 1, stars: [] });
const stations = [station('stand'), station('truck')];
const upgrade = (effect: Partial<UpgradeDef>): UpgradeDef => ({ id: 'entry', price: 10, ...effect });

/** Every quest title the level can show, read by playing its run to the end. */
function questTitles(level: LevelDef) {
  const run = new LevelRun(level), peak = BigNumber.fromSaveString('1e400'), log = new QuestLog(run, () => 10, () => peak, []);
  for (const id of doorUpgradeIds) while (run.upgradeDoor(id));
  level.stations.forEach((_, i) => { while (run.upgradeStation(i)); });
  const titles = new Set<string>();
  while (true) {
    const row = log.active();
    for (const quest of row) titles.add(quest.title);
    if (!row.some(quest => log.claim(quest, () => {}))) break;
  }
  return [...titles];
}

test('an upgrade row names the station and says what the entry multiplies', () => {
  assert.deepEqual(upgradeRow(upgrade({ station: 'stand', walkers: 2 }), stations),
    { title: 'Station A arrivals', detail: 'Trips arrive 2× as often', icon: 'upgrade-departures', station: 0 });
  assert.deepEqual(upgradeRow(upgrade({ station: 'truck', value: 3 }), stations),
    { title: 'Station B rescue bonus', detail: 'Walkers earn 3× the rings', icon: 'upgrade-earnings', station: 1 });
});

test('campaign upgrade rows use the vehicle assigned to the saved station slot', () => {
  const level = levels[6];
  const row = (id: string) => upgradeRow(upgrade({ station: id, walkers: 2 }), level.stations, level);
  assert.equal(row('c').icon, 'evac-ambulance');
  assert.equal(row('f').icon, 'evac-train');
  assert.equal(row('j').icon, 'evac-zeppelin');
  assert.equal(row('j').badge, 'tag-time');
});

test('an upgrade without a station is for all stations and has no station colour', () => {
  const value = upgradeRow(upgrade({ value: 5 }), stations);
  assert.deepEqual(value, { title: 'Overdrive', detail: 'All profit x5', icon: 'upgrade-overdrive' });
  assert.equal('station' in value, false);
  assert.deepEqual(upgradeRow(upgrade({ walkers: 1.5 }), stations),
    { title: 'More frequent arrivals', detail: 'Trips arrive 50% more often', icon: 'upgrade-departures' });
});

test('a walk speed upgrade reads as a percentage faster', () => {
  assert.deepEqual(upgradeRow(upgrade({ walkSpeed: 1.25 }), stations),
    { title: 'Faster walkers', detail: 'Everyone walks 25% faster', icon: 'upgrade-pace' });
  assert.equal(upgradeRow(upgrade({ walkSpeed: 1.1 }), stations).detail, 'Everyone walks 10% faster');
  assert.equal(upgradeRow(upgrade({ walkSpeed: 2 }), stations).detail, 'Everyone walks 100% faster');
});

test('an upgrade row refuses an entry it cannot describe', () => {
  assert.throws(() => upgradeRow(upgrade({ station: 'kiosk', value: 2 }), stations), /"kiosk", which is not a station of this level/);
  assert.throws(() => upgradeRow(upgrade({}), stations), /"entry" has no effect/);
});

test('every upgrade of every level makes a row the HUD font can draw', () => {
  for (const level of levels) {
    for (const entry of level.upgrades) {
      const row = upgradeRow(entry, level.stations, level);
      assert.match(row.title, drawable, `${level.id} ${entry.id}`);
      assert.match(row.detail, drawable, `${level.id} ${entry.id}`);
      assert.equal(row.station === undefined, entry.station === undefined, `${level.id} ${entry.id}`);
    }
  }
});

test('a quest title breaks at the space nearest its middle', () => {
  assert.equal(twoLines('Station A to level 10'), 'Station A\nto level 10');
  assert.equal(twoLines('Admit 10 people'), 'Admit 10\npeople');
  assert.equal(twoLines('Open Station B'), 'Open\nStation B');
  assert.equal(twoLines('Finish the level'), 'Finish\nthe level');
  assert.equal(twoLines('Motor'), 'Motor');
});

test('narrow Japanese and Chinese cards wrap unspaced text without separating level numbers or closing punctuation', () => {
  for (const title of ['地下鉄をLv.120にしよう', '「新宿駅」で乗客を集めよう。', '请开启下一座地铁站！']) {
    const lines = twoLines(title).split('\n');
    assert.equal(lines.length, 2);
    assert.equal(lines.join(''), title);
    assert.doesNotMatch(lines[1], /^[」。！]/u);
    if (title.includes('Lv.120')) assert(lines.some(line => line.includes('Lv.120')));
  }
});

test('German compounds can wrap after the visible hyphen', () => {
  assert.equal(twoLines('Monster-Evakuierung'), 'Monster-\nEvakuierung');
});

test('every quest title of every level fits a card: two lines of glyphs the font has', () => {
  levels.forEach(level => {
    const titles = questTitles(level);
    assert(titles.includes(level.stations.length === 1 ? `Subway to level ${level.maxStationLevel}` : 'Max all stations'), `${level.id} never showed its finish quest`);
    for (const title of titles) {
      const lines = twoLines(title).split('\n');
      assert(lines.length <= 2, `${level.id}: "${title}" takes ${lines.length} lines`);
      assert.equal(lines.join(' '), title);
      for (const line of lines) assert.match(line, drawable, `${level.id}: "${title}"`);
    }
  });
});

test('one ring icon flies for each whole ring, and never more than eight', () => {
  const amount = (value: number) => new BigNumber().set(value);
  const expected: [number, number][] = [[0, 0], [.5, 0], [1, 1], [3, 3], [7.9, 7], [8, 8], [9, 8], [1e6, 8], [1e30, 8]];
  for (const [rings, icons] of expected) assert.equal(ringIcons(amount(rings)), icons, `${rings} rings`);
  // 1.5e400, which no JS number can hold.
  assert.equal(ringIcons(amount(1.5).mul(amount(1e200)).mul(amount(1e200))), 8);
});

test('the map shows even the first passenger and keeps counting beyond one world population', () => {
  const format = new WorldPopulationFormat();
  const passages = new BigNumber();
  assert.equal(format.row(passages), '0 people · 0%');
  assert.equal(format.row(passages.set(1)), '1 person · 0.0000000125%');
  const pool = BigNumber.poolStats();
  assert.equal(format.row(passages.set(7_999_999_999)), '7,999,999,999 people · 99.99%');
  assert.equal(format.row(passages.setString('8b')), '8,000,000,000 people · 100%');
  assert.equal(format.row(passages.setString('10b')), '10,000,000,000 people · 125%');
  assert.equal(passages.toIntegerString(), '10000000000');
  assert.deepEqual(BigNumber.poolStats(), pool);
});
