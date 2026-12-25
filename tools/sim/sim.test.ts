import assert from 'node:assert/strict';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { levels } from '../../src/game/economy/Balance';
import { steadyFlow } from '../../src/game/economy/Flow';
import { readLevel } from '../../src/game/economy/LevelDef';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { config, players, type Player } from './config';
import { duration, plainAmount, rings } from './format';
import { Hands, serviceCapacity } from './Hands';
import { choose, type Income } from './policy';
import { buy, describe, type BeatSize, type Purchase } from './purchases';
import { levelCsv, reportHtml } from './report';
import { playLevel, type Bought, type Moment, type Played } from './simulate';
import { measure, summaryText } from './summary';

const big = (value: number) => new BigNumber().set(value);
const player = (id: Player['id']) => players.find(candidate => candidate.id === id)!;

// Station A at max level sends 2 walkers a second worth 2.33 each; station B sends 2 worth 23.3 each.
// With the walkers upgrade that is 6 walkers a second, 180 held in 30 seconds: a target of 540 people makes the final group 3.
const tiny = readLevel({
  id: 'tiny', maxStationLevel: 3, starLevels: [2, 3], crowdSeconds: 30, crowdTarget: 540,
  stations: [
    { id: 'a', firstCost: 10, value: 1, interval: 1, stars: ['walkers', 'value'] },
    { id: 'b', firstCost: 100, value: 10, interval: 1, stars: ['value', 'walkers'] },
  ],
  upgrades: [
    { id: 'a-walkers', price: 50, station: 'a', walkers: 2 },
    { id: 'all-value', price: 80, value: 3 },
    { id: 'walk', price: 5, walkSpeed: 1.2 },
  ],
  door: { gear: [5], flywheel: [7], motor: [20, 40], size: [300], blade: [] },
  finishPrice: 500,
  questsShown: 3,
}, 'tiny test level');

/** Income with no door in the way. */
const production: Income = (run, out) => run.productionPerSecond(out);
/** Income through a door that passes ten walkers a second for each motor level, and nobody without a motor. */
const byMotor: Income = (run, out) => {
  steadyFlow(run, run.door.motor * 10, { admitted: [], walkers: 0, doorLimited: false }, out);
  return out;
};

function maxed(run: LevelRun) {
  for (let station = 0; station < run.stationLevels.length; station++) while (run.upgradeStation(station));
  return run;
}

test('gear is bought for the motor it opens', () => {
  const run = new LevelRun(tiny);
  assert.deepEqual(choose(run, byMotor, big(0)), { kind: 'door', id: 'gear' });
  run.upgradeDoor('gear');
  assert.deepEqual(choose(run, byMotor, big(0)), { kind: 'door', id: 'motor' });
});

test('when nothing adds income the cheapest station step is bought, and then the finish', () => {
  const flat: Income = (_, out) => out.set(1);
  const run = new LevelRun(tiny);
  // A's next level costs 10. Opening B costs 100 x 5/3.
  assert.deepEqual(choose(run, flat, big(0)), { kind: 'station', station: 0 });
  while (run.upgradeStation(0));
  assert.deepEqual(choose(run, flat, big(0)), { kind: 'station', station: 1 });
  assert.deepEqual(choose(maxed(run), flat, big(0)), { kind: 'finish' });
});

test('with every station at max level, an upgrade is bought only when the level then ends sooner', () => {
  const run = maxed(new LevelRun(tiny));
  // Income is 51.3. Value x3 for 80 gets to the finish price of 500 in 4.8 s instead of 9.7 s.
  assert.deepEqual(choose(run, production, big(0)), { kind: 'upgrade', id: 'all-value' });
  // With the finish price in the wallet there is nothing left to wait for.
  assert.deepEqual(choose(run, production, big(500)), { kind: 'finish' });
  run.buyUpgrade('all-value');
  // Walkers x2 on A for 50 would add 14 to an income of 154: 3.30 s to the finish instead of 3.25 s.
  assert.deepEqual(choose(run, production, big(0)), { kind: 'finish' });
});

test('on the way to the best-value purchase, the player buys what pays for itself before then', () => {
  const level = readLevel({
    id: 'saving', maxStationLevel: 30, starLevels: [], crowdSeconds: 30, crowdTarget: 30,
    stations: [{ id: 'a', firstCost: 10, value: 1, interval: 1, stars: [] }],
    upgrades: [{ id: 'big', price: 1000, value: 10 }],
    door: { gear: [], flywheel: [], motor: [], size: [], blade: [] },
    finishPrice: 5000,
    questsShown: 3,
  }, 'saving test level');
  const run = new LevelRun(level);
  // Value x10 adds 9 for 1000: 0.009 a ring, the best value. A's next level adds 0.08 for 10: 0.008 a ring.
  // Going by way of that level takes 10 s + 1000 / 1.08 = 936 s, against 1000 s straight.
  assert.deepEqual(choose(run, production, big(0)), { kind: 'station', station: 0 });
  config.buysOnTheWay = false;
  try {
    assert.deepEqual(choose(run, production, big(0)), { kind: 'upgrade', id: 'big' });
  } finally {
    config.buysOnTheWay = true;
  }
});

test('a player who lets the motor take over never cranks again; an engaged player cranks whenever the hand beats the motor', () => {
  const run = new LevelRun(levels[0]), free = new Hands(player('free')), engaged = new Hands(player('engaged'));
  const hand = () => serviceCapacity(run, config.handTurnsPerSecond), motor = () => serviceCapacity(run);
  assert(motor() < run.totalWalkersPerSecond && motor() < hand(), 'the test needs a level that opens with a door too slow to be left alone');
  assert.equal(free.capacity(run), hand());
  assert.equal(free.cranking, true);
  // Judged by the motor alone even while cranking.
  assert.equal(free.planned(run), motor());

  run.upgradeDoor('gear');
  while (motor() < run.totalWalkersPerSecond) assert(run.upgradeDoor('motor'), 'no motor of level 1 passes its first station');
  assert.equal(free.capacity(run), motor());
  assert.equal(free.cranking, false);

  // More walkers than the motor passes do not bring the hand back.
  while (run.totalWalkersPerSecond <= motor()) assert(run.upgradeStation(0) || run.buyUpgrade('a-people-1'), 'level 1 never outgrows its motor');
  assert.equal(free.capacity(run), motor());
  assert.equal(free.cranking, false);

  assert.equal(engaged.capacity(run), Math.max(hand(), motor()));
  assert.equal(engaged.cranking, hand() > motor());
  assert.equal(engaged.planned(run), Math.max(hand(), motor()));
});

test('each purchase gives the beat size of pacing.md', () => {
  const run = new LevelRun(tiny);
  const beat = (purchase: Purchase) => describe(run, purchase).beat;
  const expected: [Purchase, BeatSize, string][] = [
    [{ kind: 'station', station: 1 }, 'large', 'Open Station B'],
    [{ kind: 'station', station: 0 }, 'medium', 'Station A level 2: walkers star'],
    [{ kind: 'upgrade', id: 'a-walkers' }, 'medium', 'Station A: x2 outing frequency'],
    [{ kind: 'upgrade', id: 'all-value' }, 'small', 'All stations: x3 value'],
    [{ kind: 'upgrade', id: 'walk' }, 'small', 'Walking speed x1.2'],
    [{ kind: 'door', id: 'gear' }, 'small', 'Gear level 1'],
    [{ kind: 'door', id: 'flywheel' }, 'small', 'Flywheel level 1'],
    [{ kind: 'door', id: 'motor' }, 'medium', 'Motor level 1'],
    [{ kind: 'door', id: 'size' }, 'large', 'Door size level 1'],
    [{ kind: 'finish' }, 'level', 'Finish the level'],
  ];
  for (const [purchase, size, label] of expected) assert.deepEqual(describe(run, purchase), { label, beat: size });
  run.upgradeStation(0);
  assert.equal(beat({ kind: 'station', station: 0 }), 'small', 'a value star');
  run.upgradeStation(1);
  assert.equal(beat({ kind: 'station', station: 1 }), 'small', 'a value star');
  const plain = new LevelRun(readLevel({ ...tiny, id: 'plain', starLevels: [3], stations: tiny.stations.map(station => ({ ...station, stars: ['value'] })) }, 'plain'));
  assert.deepEqual(describe(plain, { kind: 'station', station: 0 }), { label: 'Station A level 2', beat: 'tick' });
  assert.throws(() => buy(run, { kind: 'finish' }), /refused/);
});

test('a level is played to its finish, and the log adds up', () => {
  for (const who of players) {
    const played = playLevel(tiny, 2, who);
    assert.equal(played.finished, true, `${who.name}: ${played.stopped}`);
    const last = played.bought[played.bought.length - 1];
    assert.deepEqual([last.label, last.beat, last.time], ['Finish the level', 'level', played.seconds]);
    // Station A starts at level 1 and goes to 3. Station B is opened and goes to 3.
    assert.equal(played.bought.filter(bought => /^(Open Station|Station \w level)/.test(bought.label)).length, 5);
    let time = 0;
    for (const bought of played.bought) {
      assert(bought.time >= time && Math.abs(bought.time - time - bought.waited) < 1e-9, 'each wait runs from the purchase before');
      time = bought.time;
    }
    assert(played.walkersPassed <= played.walkersSent * (1 + 1e-12));
    assert(played.doorLimitedSeconds <= played.seconds && played.crankingSeconds <= played.seconds);
  }
});

test('the plaza is full while the door is the limit, and otherwise holds only the people on their way', () => {
  const close = (actual: number, expected: number) => assert(Math.abs(actual - expected) <= 1e-9 * expected, `${actual} is not ${expected}`);
  const level = players.map(who => measure(playLevel(tiny, 2, who)));
  let full = 0, passing = 0;
  for (const { played, end } of level) {
    let largest = 0;
    [played.start, ...played.bought].forEach((moment, i) => {
      // A walker stands for at least one person, and the plaza holds crowdSeconds of what the stations send.
      assert(moment.people >= moment.sent);
      close(moment.crowdCapacity, tiny.crowdSeconds * moment.people);
      assert.equal(moment.crowd, moment.doorLimited ? moment.crowdCapacity : config.secondsOnTheWay * moment.people);
      if (moment.doorLimited) full++;
      else passing++;
      // Only a crowd that lasted counts toward the largest.
      const from = i ? played.bought[i - 1].time : 0, until = played.bought[i]?.time ?? played.seconds;
      if (until > from) largest = Math.max(largest, moment.crowd);
    });
    assert.equal(played.largestCrowd, largest);
    assert(largest <= tiny.crowdTarget * (1 + 1e-9), `${played.player.name} saw ${largest} people where the target is ${tiny.crowdTarget}`);
    // One walker a second from a level 1 station is one person a second.
    assert.equal(played.start.crowd, config.secondsOnTheWay);
    // Every station ends at max level, where a walker stands for the level's final group.
    close(end.people / end.sent, 3);
  }
  assert(full > 0 && passing > 0, 'the test needs the door to be the limit for part of a level');

  const text = summaryText([level], players);
  assert.match(text, /Group size at the end, people per walker +3 +3 +3\n/);
  assert.match(text, /Crowd target of the level, people +540 +540 +540\n/);
  assert.match(text, /Largest crowd on screen, people +\d+ +\d+ +\d+\n/);
});

test('a bigger crowd target changes the crowd and nothing else', () => {
  const crowded = readLevel({ ...tiny, id: 'crowded', crowdTarget: 10 * tiny.crowdTarget }, 'crowded');
  const economy = (played: Played) => played.bought.map(step =>
    [step.label, step.time, step.price.toSaveString(), step.ringsPerSecond.toSaveString(), step.sent, step.passed, step.doorCapacity, step.doorLimited]);
  for (const who of players) {
    const few = playLevel(tiny, 2, who), many = playLevel(crowded, 2, who);
    assert.deepEqual(economy(many), economy(few));
    assert.equal(many.seconds, few.seconds);
    assert(many.largestCrowd > few.largestCrowd, `${who.name}: ${many.largestCrowd} people against ${few.largestCrowd}`);
  }
});

test('the boost halves every wait once ads have started, and changes nothing before', () => {
  const free = player('free'), boost = player('boost');
  assert.equal(playLevel(tiny, config.adsFromLevel - 1, boost).seconds, playLevel(tiny, config.adsFromLevel - 1, free).seconds);
  const slow = playLevel(tiny, config.adsFromLevel, free), fast = playLevel(tiny, config.adsFromLevel, boost);
  assert.deepEqual(fast.bought.map(bought => bought.label), slow.bought.map(bought => bought.label));
  assert(Math.abs(slow.seconds / fast.seconds - config.boostMultiplier) < 1e-6, `${slow.seconds} against ${fast.seconds}`);
});

test('a level that cannot be paid for in time is reported as not finished', () => {
  const endless = readLevel({ ...tiny, id: 'endless', finishPrice: 1e30 }, 'endless');
  const level = players.map(who => measure(playLevel(endless, 1, who)));
  for (const { played } of level) {
    assert.equal(played.finished, false);
    assert.equal(played.seconds, config.giveUpAfter);
    assert.match(played.stopped ?? '', /Still saving for "Finish the level"/);
  }
  const text = summaryText([level], players);
  assert.match(text, /not finished after 14 days/);
  assert.match(text, /Boost did not finish\. Still saving/);
});

test('the longest gap for a beat size counts beats of that size or bigger', () => {
  const still: Moment = {
    ringsPerSecond: big(1), sent: 1, passed: 1, doorCapacity: 2, doorLimited: false, cranking: false, people: 1, crowdCapacity: 30, crowd: 8,
  };
  let before = 0;
  const bought = ([[10, 'tick'], [20, 'small'], [30, 'tick'], [50, 'large'], [55, 'tick'], [60, 'level']] as [number, BeatSize][]).map(([time, beat]): Bought => {
    const step = { ...still, time, waited: time - before, label: beat, beat, price: big(time) };
    before = time;
    return step;
  });
  const played: Played = {
    level: 1, def: tiny, player: player('boost'), start: still, bought, finished: true, seconds: 60,
    doorLimitedSeconds: 15, crankingSeconds: 6, walkersSent: 60, walkersPassed: 45, largestCrowd: 8, unbought: [],
  };
  const stats = measure(played);
  assert.deepEqual(stats.longestWithout.tick, { seconds: 20, from: 30, to: 50 });
  assert.deepEqual(stats.longestWithout.small, { seconds: 30, from: 20, to: 50 });
  assert.deepEqual(stats.longestWithout.medium, { seconds: 50, from: 0, to: 50 });
  assert.deepEqual(stats.longestWithout.large, { seconds: 50, from: 0, to: 50 });
  assert.equal(stats.medianWait, 10);
  assert.deepEqual([stats.doorLimitedShare, stats.heldBackShare, stats.crankingShare], [.25, .25, .1]);
  assert.equal(rings(stats.topPrice!), '60');
});

test('times and amounts are written in plain words', () => {
  assert.deepEqual([0.44, 9.96, 59.6, 90, 3599.7, 6720, 14 * 86400].map(duration), ['0.4 s', '10 s', '1 min', '1 min 30 s', '1 h', '1 h 52 min', '14 days']);
  assert.deepEqual([big(0), big(0.128), big(999.4), big(1650000)].map(rings), ['0', '0.128', '999', '1.65M']);
  assert.deepEqual([big(0), big(3.3), new BigNumber().set(1.2).pow(24).mul(3.3), big(6.57e9)].map(plainAmount), ['0', '3.3', '262.34', '6570000000']);
});

/** Every tag closes in order, and no text holds a bare `&`. */
function assertWellFormed(svg: string) {
  const open: string[] = [];
  for (const [, closing, name, , selfClosing] of svg.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|[^">])*?)(\/?)>/g)) {
    if (closing) assert.equal(open.pop(), name, `</${name}> closes the wrong tag`);
    else if (!selfClosing) open.push(name);
  }
  assert.deepEqual(open, []);
  assert(!/&(?!amp;|lt;|gt;|quot;)/.test(svg), 'a bare & in the chart');
}

test('every level of the game is finished by every player, and the report holds its charts', () => {
  const results = levels.map((def, i) => players.map(who => measure(playLevel(def, i + 1, who))));
  for (const level of results) for (const { played } of level) assert.equal(played.finished, true, `level ${played.level}, ${played.player.name}: ${played.stopped}`);

  const html = reportHtml(results, '2026-01-01');
  const charts = html.match(/<svg\b[\s\S]*?<\/svg>/g) ?? [];
  assert.equal(charts.length, levels.length * 5);
  for (const chart of charts) {
    assertWellFormed(chart);
    assert(/<(path|rect) /.test(chart), 'a chart with nothing drawn');
    assert(!/NaN|Infinity|undefined/.test(chart), 'a chart with a broken number');
  }
  // One file, nothing fetched: the only link is to the CSV beside it.
  assert(!/<link|@import|url\(|src=|https?:/.test(html));
  for (const data of html.match(/<script type="application\/json">[\s\S]*?<\/script>/g) ?? []) {
    assert.doesNotThrow(() => JSON.parse(data.replace(/<\/?script[^>]*>/g, '')));
  }

  results.forEach(level => {
    const lines = levelCsv(level).trimEnd().split('\n');
    assert.equal(lines.length, 1 + level.reduce((count, { played }) => count + played.bought.length, 0));
    for (const line of lines) assert.equal(line.split(',').length, 11, line);
  });
});
