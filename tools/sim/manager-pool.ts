/** Runs the account model used by manager-pool.py with the campaign's actual draws, prices and upgrades. */
import { BigNumber } from '../../src/game-data/BigNumber';
import config from '../../src/game/data/managers.json';
import { boxCards, cardsForLevel, grantCards, levelManager, managerBonuses, managerBoxPrices, managerCard, managerRoster,
  managerEventReward, venueCards, venueReward, type ManagerAccount } from '../../src/game/managers/ManagerEconomy';
import { levelForCity, levels } from '../../src/game/economy/Balance';
import { campaignQuestCash, firstCadenceVisit, questGemInterval } from '../../src/game/economy/CampaignQuestPayouts';

const accounts = Number(process.argv[2]);
const questCash = process.argv[3] === 'default' ? campaignQuestCash : new BigNumber(process.argv[3]);
const daysPerCity = Number(process.argv[4]), events = process.argv[5] === '1';
const snapshotCity = process.argv[6] === undefined ? undefined : Number(process.argv[6]);
const cities = 161, seconds = [112.51, 639.58, 2221.44, 6313.47, 8920.39, 20862.54, 27150.61];
const durations = seconds.map(value => value / seconds.reduce((a, b) => a + b));
const rarities = ['common', 'rare', 'epic', 'legendary'] as const;
const pool = managerRoster.filter(manager => manager.scope !== 'event' && !manager.premiumExclusive);
let introClaims = 0, rewardPosition = 0;
const visitRewards = Array.from({ length: cities }, (_, city) => levels.map((_, i) => {
  const level = levelForCity(i, city + 1);
  const stars = level.stations.length * level.starLevels.length;
  const quests = level.quests?.length ?? stars + level.stations.length - 1;
  const intro = city * levels.length + i + 1 < firstCadenceVisit;
  let cashClaims: number;
  if (intro) {
    cashClaims = Math.floor((quests + introClaims % 2) / 2);
    introClaims += quests;
  } else {
    const progress = rewardPosition + quests;
    cashClaims = quests - Math.floor(progress / questGemInterval);
    rewardPosition = progress % questGemInterval;
  }
  const cash = (intro ? new BigNumber(config.questCash) : new BigNumber().set(questCash))
    .mul(new BigNumber().set(cashClaims));
  const gems = new BigNumber().set(stars).add(new BigNumber().set(quests - cashClaims));
  return { cash, gems };
}));
const venues = levels.map((_, index) => venueReward(2, index));
const eventExpensePerDay = new BigNumber().setString(config.eventProgression.cashPerCard)
  .mul(managerEventReward.cards).sub(managerEventReward.cash).div(3);
let seed = 1555;
const random = () => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 4294967296;
};

function simulate() {
  const account: ManagerAccount = { cash: new BigNumber(), managers: {} }, gems = new BigNumber();
  const rhythm = venues.map(() => [0, 0]), rows = [], firstCity = [];
  const waiting = () => pool.filter(({ id, rarity }) => {
    const row = account.managers[id];
    return row && row.level < config.rarities[rarity].cap && row.cards >= cardsForLevel(row.level + 1);
  });
  function spend() {
    while (true) {
      let best: string | undefined, cost: BigNumber | undefined;
      for (const { id } of waiting()) {
        const { cashCost, canUpgrade } = managerCard(account, id);
        if (canUpgrade && (!cost || cashCost.lessThen(cost))) { best = id; cost = cashCost; }
      }
      if (!best) return;
      levelManager(account, best);
    }
  }
  for (let city = 1; city <= cities; city++) {
    if (snapshotCity === city) return { city, managers: account.managers, bonus: managerBonuses(account.managers).circleBonus };
    const mean = Object.fromEntries(rarities.map(rarity => {
      const group = pool.filter(m => m.rarity === rarity);
      return [rarity, group.reduce((sum, m) => sum + (account.managers[m.id]?.level ?? 0), 0) / group.length];
    }));
    rows.push({ bonus: managerBonuses(account.managers).circleBonus, short_of_cash: waiting().length > 0,
      levels: Object.values(account.managers).reduce((sum, m) => sum + m.level, 0), mean_level: mean });
    for (let i = 0; i < venues.length; i++) {
      if (city === 1) firstCity.push(1 + managerBonuses(account.managers).circleBonus);
      const sample = city >= 10 && city <= 60;
      if (sample && waiting().length) rhythm[i][0]++;
      const reward = visitRewards[city - 1][i];
      account.cash.add(reward.cash);
      gems.add(reward.gems);
      const days = daysPerCity * durations[i];
      account.cash.add(new BigNumber().set(days * 86400).div(config.away.secondsPerCash));
      if (events) account.cash.sub(new BigNumber().set(eventExpensePerDay).mul(days));
      spend();
      if (sample && !waiting().length) rhythm[i][1]++;
      account.cash.add(venues[i].cash);
      for (const id of venueCards(city, i, random)) grantCards(account, id, 1);
      while (Object.keys(account.managers).length && !gems.lessThen(managerBoxPrices.big)) {
        gems.sub(managerBoxPrices.big);
        for (const id of boxCards('big', 1, city, i + 1, undefined, [], random)) grantCards(account, id, 1);
      }
      spend();
    }
  }
  return [rows, rhythm, firstCity];
}
if (!Number.isSafeInteger(accounts) || accounts < 1 || !Number.isFinite(daysPerCity) || daysPerCity < 0) throw new Error('Invalid account model arguments');
if (snapshotCity !== undefined && (!Number.isSafeInteger(snapshotCity) || snapshotCity < 1 || snapshotCity > cities)) throw new Error('Invalid roster snapshot city');
for (let i = 0; i < accounts; i++) process.stdout.write(JSON.stringify(simulate()) + '\n');
