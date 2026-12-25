/** Run from the repo root: node --import tsx tools/manager-cash-study/run.ts [odd sample count] */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { BigNumber } from '../../src/game-data/BigNumber';
import { cashPacks, managerBoxPrices } from '../../src/game/managers/ManagerEconomy';
import type { RewardItem } from '../../src/game/rewards/RewardItem';
import { campaignTimeline, mapCities, type CampaignVisit } from './campaign';
import { ManagerLedger } from './managers';
import { recurringRewards } from './recurring';
import live from './events.json';

const start = '2026-12-07';
const dayMs = 86_400_000;
const installedAt = Date.parse(start + 'T00:00:00+04:00');
const days = (Date.parse('2027-06-07T00:00:00+04:00') - installedAt) / dayMs;
const samples = Number(process.argv[2] ?? 401);
assert(Number.isSafeInteger(samples) && samples > 0 && samples % 2 === 1, 'Use a positive odd sample count');
type Scenario = {
  label: string;
  description: string;
  repeat?: false;
  events?: 'published' | 'none';
  ads?: true;
  spend?: 'cash' | 'big';
  mandatory?: true;
};
const scenarios: Record<string, Scenario> = {
  base: {
    label: 'Keep playing the map',
    description: 'Full quests, all LT wins, daily free cash, bank earned gems.',
  },
  stop: {
    label: 'Stop cities after one tour',
    description: 'Finish city 60 on day 119. Continue daily claims, away returns and LT wins.',
    repeat: false,
  },
  published: {
    label: 'Published LTs only',
    description: 'Play the seven remaining scheduled LTs, then continue the campaign without new events.',
    events: 'published',
  },
  noevents: {
    label: 'Campaign without LTs',
    description: 'Same city pace, free boxes and daily claims. Skip every event.',
    events: 'none',
  },
  mandatory: {
    label: 'Finish-track quests only',
    description:
      'Renovate after claiming just the quest column containing Finish. Same venues, stars and boxes.',
    mandatory: true,
  },
  ads: {
    label: 'Claim cash ads',
    description: 'Claim the daily cash ad and the first weekly Supply Run ad plus its follow-up cash gift.',
    ads: true,
  },
  cash: {
    label: 'Spend gems on cash',
    description: 'Save all modeled earned gems for 500-gem packs of 3,000 green cash.',
    spend: 'cash',
  },
  big: {
    label: 'Spend gems on Big Boxes',
    description: 'Spend all modeled earned gems on 150-gem Big Boxes.',
    spend: 'big',
  },
};
type Pack = { stages: { items: RewardItem[] }[]; ranks: { from: number; to: number; items: RewardItem[] }[] };
const packs = live.packs as Record<string, Pack>;
function winnerItems(pack: Pack) {
  const rank = pack.ranks.find((r) => r.from <= 1 && 1 <= r.to);
  assert(rank, 'Missing first-place reward');
  return [...pack.stages.flatMap((s) => s.items), ...rank.items];
}
type Action = { time: number; visit?: CampaignVisit; items?: RewardItem[] };
function calendar(config: Scenario): Action[] {
  if (config.events === 'none') return [];
  const occurrences = live.occurrences;
  const rotation = Date.parse(occurrences.at(-1)!.endsAt) - Date.parse(occurrences[0].startsAt);
  const actions: Action[] = [];
  for (let cycle = 0; ; cycle++) {
    if (cycle > 0 && config.events === 'published') break;
    if (Date.parse(occurrences[0].startsAt) + cycle * rotation >= installedAt + days * dayMs) break;
    for (const event of occurrences) {
      const time = (Date.parse(event.endsAt) + cycle * rotation - installedAt) / dayMs;
      if (time > 0 && time <= days) actions.push({ time, items: winnerItems(packs[event.pack]) });
    }
  }
  return actions;
}

function inputs(config: Scenario) {
  const visits = campaignTimeline({
    days,
    repeat: config.repeat !== false,
    claimPolicy: config.mandatory ? 'finish-column' : 'full',
  });
  const actions: Action[] = [
    ...visits.map((visit) => ({ time: visit.elapsedDays, visit })),
    ...calendar(config),
  ];
  actions.sort((a, b) => a.time - b.time);
  return Array.from({ length: days }, (_, i) => ({
    actions: actions.filter((a) => Math.ceil(a.time) === i + 1),
    rewards: recurringRewards(i + 1, { awayHours: 20, dailyClaim: true, rewardedAds: !!config.ads }),
  }));
}
type Snapshot = ReturnType<ManagerLedger['snapshot']>;
type Row = Omit<Snapshot, 'sources'> & {
  day: number;
  city: number;
  completedCities: number;
  wins: number;
  boxes: number;
  gemBalance: BigNumber;
};
function shop(ledger: ManagerLedger, config: Scenario, city: number, cleared: number) {
  const gems = ledger.account.gems;
  const pack = cashPacks['cash-large'];
  if (config.spend === 'cash')
    while (!gems.lessThen(pack.gems)) {
      gems.sub(pack.gems).round();
      ledger.creditCash(pack.cash, 'Cash bought with earned gems');
    }
  if (config.spend === 'big')
    while (!gems.lessThen(managerBoxPrices.big)) {
      gems.sub(managerBoxPrices.big).round();
      ledger.award({ kind: 'box', box: 'big', count: 1 }, city, cleared, 'Big Box purchase');
    }
}
function simulate(seed: number, config: Scenario, timeline: ReturnType<typeof inputs>) {
  const ledger = new ManagerLedger(seed);
  let city = 1,
    cleared = 0,
    completedCities = 0,
    wins = 0,
    boxes = 0;
  const opening: Row[] = [],
    rows: Row[] = [];
  let sources: Snapshot['sources'] = {};
  function read(day: number): Row {
    const { sources: cashSources, ...s } = ledger.snapshot();
    sources = cashSources;
    assert.equal(
      s.earned.toIntegerString(),
      new BigNumber().set(s.spent).add(s.wallet).round().toIntegerString(),
    );
    assert.equal(s.blockedUpgrades > 0, s.net.lessThen(BigNumber.ZERO));
    return {
      ...s,
      day,
      city,
      completedCities,
      wins,
      boxes,
      gemBalance: new BigNumber().set(ledger.account.gems),
    };
  }
  for (const [i, { actions, rewards }] of timeline.entries()) {
    if (i) ledger.creditCash(rewards.away, 'Away returns');
    for (const action of actions) {
      if (action.visit) {
        const v = action.visit;
        city = v.city;
        cleared = v.venue + 1;
        ledger.creditCash(v.questCash, 'Ordinary quests');
        ledger.creditCash(v.finishCash, 'Venue finishes');
        ledger.account.gems.add(v.gems).round();
        ledger.venue(city, v.venue);
        boxes += v.boxes;
        if (cleared === 7) completedCities = city;
        // The opening snapshot is immediately after each venue gift. Shop claims settle at day end.
      } else {
        assert(city > 1 || cleared >= 3, 'LT claimed before venue four');
        for (const item of action.items!) ledger.award(item, city, cleared, 'LT milestone and rank cash');
        wins++;
      }
      if (cleared > 0) shop(ledger, config, city, cleared);
      ledger.settle();
      if (action.visit?.city === 1) opening.push(read(1));
    }
    ledger.creditCash(rewards.daily, 'Daily free shop');
    ledger.creditCash(rewards.dailyAd, 'Daily cash ad');
    ledger.creditCash(rewards.supplyRun, 'Supply Run cash');
    ledger.account.gems.add(rewards.gems).round();
    shop(ledger, config, city, cleared);
    ledger.settle();
    rows.push(read(i + 1));
  }
  return { rows, opening, sources };
}
const moneyFields = ['earned', 'demand', 'net', 'spent', 'wallet', 'gemBalance'] as const;
const countFields = [
  'blockedManagers',
  'recruited',
  'eventLevels',
  'day',
  'city',
  'wins',
  'boxes',
  'completedCities',
] as const;
function orderedMoney(values: BigNumber[]) {
  return values.sort((a, b) => a.compareTo(b));
}
const qIndex = (n: number, q: number) => Math.round((n - 1) * q);
function summarize(rows: Row[]) {
  const q = qIndex(rows.length, 0.5);
  const median = (field: keyof Row) => rows.map((r) => r[field] as number).sort((a, b) => a - b)[q];
  const nets = orderedMoney(rows.map((r) => r.net));
  return {
    ...Object.fromEntries(
      moneyFields.map((k) => [k, orderedMoney(rows.map((r) => r[k]))[q].toIntegerString()]),
    ),
    ...Object.fromEntries(countFields.map((k) => [k, median(k)])),
    blocked: median('blockedUpgrades'),
    paid: median('paidUpgrades'),
    blockedPct: (100 * rows.filter((r) => r.blockedUpgrades > 0).length) / rows.length,
    lo: nets[qIndex(rows.length, 0.1)].toIntegerString(),
    hi: nets[qIndex(rows.length, 0.9)].toIntegerString(),
  };
}
function study(config: Scenario) {
  const timeline = inputs(config);
  const daily: Row[][] = timeline.map(() => []),
    intro: Row[][] = Array.from({ length: 7 }, () => []);
  const sourceRuns: Snapshot['sources'][] = [];
  for (let seed = 1; seed <= samples; seed++) {
    const result = simulate(seed, config, timeline);
    result.rows.forEach((r, i) => daily[i].push(r));
    result.opening.forEach((r, i) => intro[i].push(r));
    sourceRuns.push(result.sources);
  }
  const sourceNames = [...new Set(sourceRuns.flatMap(Object.keys))];
  const sources = Object.fromEntries(
    sourceNames.map((name) => [
      name,
      orderedMoney(sourceRuns.map((r) => r[name] ?? BigNumber.ZERO))[qIndex(samples, 0.5)].toIntegerString(),
    ]),
  );
  return {
    label: config.label,
    description: config.description,
    rows: daily.map(summarize),
    opening: intro.map((rows, i) => ({ ...summarize(rows), venue: i + 1 })),
    sources,
  };
}
const names: Record<string, string> = {
  'godzilla-evacuation': 'Monster Evacuation',
  'alien-pickup': 'Alien Pickup',
  'flash-freeze': 'Flash Freeze',
  'robot-uprising': 'Robot Uprising',
  'the-great-flood': 'The Great Flood',
  'zombie-outbreak': 'Zombie Outbreak',
  'dinosaur-breakout': 'Dinosaur Breakout',
  'volcano-evacuation': 'Volcano Evacuation',
  'pandemic-evacuation': 'Pandemic Evacuation',
};
const packTable = live.occurrences.map((e) => {
  const p = packs[e.pack],
    cash = new BigNumber(),
    gems = new BigNumber();
  let cards = 0,
    small = 0,
    big = 0,
    levels = 0;
  for (const item of winnerItems(p)) {
    if (item.kind === 'cash') cash.add(new BigNumber(item.amount)).round();
    if (item.kind === 'gems') gems.add(new BigNumber(item.amount)).round();
    if (item.kind === 'manager-cards') cards += item.count;
    if (item.kind === 'event-manager-level') levels++;
    if (item.kind === 'box' && item.box === 'big') big += item.count;
    if (item.kind === 'box' && item.box === 'small') small += item.count;
  }
  return {
    name: names[e.skin.split('@')[0]],
    stages: p.stages.length,
    cash: cash.toIntegerString(),
    gems: gems.toIntegerString(),
    cards,
    small,
    big,
    levels,
  };
});
assert.equal(campaignTimeline({ days, repeat: false }).length, mapCities * 7);
const results = {
  start,
  days,
  samples,
  packs: packTable,
  notes: [],
  scenarios: Object.fromEntries(Object.entries(scenarios).map(([k, v]) => [k, study(v)])),
};
const suppliedOutput = process.argv[3];
if (suppliedOutput) writeFileSync(suppliedOutput, JSON.stringify(results));
else {
  const tmp = mkdtempSync(join(tmpdir(), 'et-manager-cash-'));
  try {
    const input = join(tmp, 'results.json');
    writeFileSync(input, JSON.stringify(results));
    const dir = resolve('output/manager-cash-study');
    mkdirSync(dir, { recursive: true });
    execFileSync('python3', ['tools/manager-cash-study/report.py', input, join(dir, 'report.html')], {
      stdio: 'inherit',
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
