/** Uncapped, event-driven reference buyer. See docs/eatventure-plan/crowd-pacing.md. */
import { pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import { BigNumber } from '../../src/game-data/BigNumber';
import settings from './crowd-pacing-settings.json';
import { CampaignService } from '../../src/game/economy/CampaignService';
import { campaignRouteReady } from '../../src/game/economy/LevelRun';
import { levelForCity, preCampaignLevels } from '../../src/game/economy/Balance';
import { cityPriceMultiplier, referenceDishValue, referencePrepSeconds, referenceRankPrice } from '../../src/game/economy/EconomicReference';
import type { DoorLevels, DoorUpgrade, LevelDef } from '../../src/game/economy/types';

export type Policy = 'even' | 'newest' | 'single';
export const amount = (value: number | BigNumber) => new BigNumber().set(value);
const zero = new BigNumber();
export const emptyDoor = (): DoorLevels => ({ gear: 0, flywheel: 0, motor: 0, blade: 0, size: 0 });
export interface PurchaseRow {
  time: number; bought: number; action: string; cost: string; walletBefore: string; walletAfter: string;
  ranks: number[]; shop: string[]; door: DoorLevels; sales: number[]; stationIncome: string[];
  generatedRate: string; paidRate: string;
}
interface Offer { action: string; price: BigNumber; buy: () => void }
export interface WheelPolicy {
  /** Scheduled fares and serviceable receipts at this purchase state. */
  revenue?(state: BuyerState): { generated: BigNumber; paid: BigNumber };
  /** Next intended upgrade and price, if the previous ranks and prerequisites allow it. */
  offer(state: BuyerState, bought: number, competingCost: BigNumber): { key: DoorUpgrade; price: BigNumber } | undefined;
}
export interface BuyerState {
  def: LevelDef; ranks: number[]; shop: Set<string>; door: DoorLevels;
}
export interface Scenario { definition?: LevelDef; previousShop?: boolean; city?: number; policy?: Policy; payout?: number; wheel?: WheelPolicy; carried?: DoorLevels }

/** Scheduled production from the open stations, installed service positions and timetable. */
function rates(state: BuyerState, levelIndex: number, payout: number, service?: CampaignService) {
  const { def, ranks, shop } = state;
  service?.refresh();
  const sales = ranks.map((rank, i) => {
    if (!rank) return 0;
    let party = 1, frequency = 1, cookSpeed = 1;
    for (const upgrade of def.upgrades) {
      if (!shop.has(upgrade.id) || (upgrade.station && upgrade.station !== def.stations[i].id)) continue;
      party = Math.max(party, upgrade.arrivalParty ?? 1);
      if (upgrade.cookSpeedIncrease !== undefined) cookSpeed += upgrade.cookSpeedIncrease;
      else frequency *= (upgrade.walkers ?? 1) / (upgrade.arrivalInterval ?? 1);
    }
    return (service?.slotsAt(i, rank) ?? 1) * cookSpeed * party * frequency / referencePrepSeconds(i);
  });
  const stationIncome = ranks.map((rank, i) => {
    if (!rank) return amount(0);
    const income = referenceDishValue(levelIndex, i, rank, new BigNumber()).mul(amount(sales[i])).mul(amount(payout));
    for (const upgrade of def.upgrades) {
      if (shop.has(upgrade.id) && upgrade.value && (!upgrade.station || upgrade.station === def.stations[i].id)) {
        income.mul(amount(upgrade.value));
      }
    }
    return income;
  });
  return { sales, stationIncome, total: stationIncome.reduce((sum, income) => sum.add(income), amount(0)) };
}

function rankOffer(state: BuyerState, levelIndex: number, city: number, policy: Policy): Offer | undefined {
  const { ranks, def } = state;
  const firstLocked = ranks.indexOf(0);
  const candidates = ranks.flatMap((rank, i) => {
    if (rank === def.maxStationLevel || (!rank && i !== firstLocked)) return [];
    return [{ i, rank, price: referenceRankPrice(levelIndex, i, rank, city, new BigNumber()) }];
  });
  if (!candidates.length) return;
  const cheapest = candidates.reduce((a, b) => b.price.lessThen(a.price) ? b : a);
  const ceiling = amount(cheapest.price).mul(amount(settings.rankSavingMultiple));
  // Save up to three cheap rank purchases for the lowest rank, including the next unlock.
  const inBudget = candidates.filter(x => !ceiling.lessThen(x.price));
  let pick = inBudget[0];
  if (policy === 'single') {
    pick = candidates[0];
  } else if (policy === 'newest') {
    const open = candidates.filter(x => x.rank > 0).at(-1);
    const next = candidates.find(x => !x.rank);
    pick = !open ? next! : next && !amount(open.price).mul(amount(settings.rankSavingMultiple)).lessThen(next.price) ? next : open;
  } else {
    for (const candidate of inBudget) {
      if (candidate.rank < pick.rank || (candidate.rank === pick.rank && candidate.price.lessThen(pick.price))) pick = candidate;
    }
  }
  return { action: 'rank/' + def.stations[pick.i].id, price: pick.price, buy: () => { ranks[pick.i]++; } };
}

function shopOffer({ def, shop, door, ranks }: BuyerState): Offer | undefined {
  let offer: Offer | undefined;
  const open = ranks.filter(rank => rank > 0).length;
  for (const u of def.upgrades) {
    if (def.campaign && !campaignRouteReady(u, def, ranks, open)) continue;
    if (shop.has(u.id) || (u.requires && !shop.has(u.requires)) || (u.motorSpeed && !door.motor)) continue;
    const price = amount(u.price);
    if (!offer || price.lessThen(offer.price)) offer = { action: 'shop/' + u.id, price, buy: () => { shop.add(u.id); } };
  }
  return offer;
}

export function runBuyer(levelIndex: number, config: Scenario = {}): PurchaseRow[] {
  const { city = 1, policy = 'even', payout = 1, wheel } = config;
  let def = config.definition ?? levelForCity(levelIndex, city);
  if (config.previousShop) {
    const multiplier = cityPriceMultiplier(city);
    def = { ...def, referenceService: undefined, upgrades: preCampaignLevels[levelIndex].upgrades.map(u => ({ ...u, price: amount(u.price).mul(multiplier) })) };
  }
  const state: BuyerState = { def, ranks: def.stations.map((_, i) => Number(i === 0)), shop: new Set(), door: { ...(config.carried ?? emptyDoor()) } };
  let time = 0, bought = 0;
  const wallet = amount(0);
  const rows: PurchaseRow[] = [];
  const service = CampaignService.forStations(def, state.ranks);
  let current = rates(state, levelIndex, payout, service);
  const revenue = () => wheel?.revenue?.(state) ?? { generated: current.total, paid: current.total };
  let proceeds = revenue();
  const record = (action: string, price: BigNumber, before: BigNumber) => rows.push({
    time, bought, action, cost: price.toSaveString(), walletBefore: before.toSaveString(), walletAfter: wallet.toSaveString(),
    ranks: [...state.ranks], shop: [...state.shop], door: { ...state.door }, sales: current.sales,
    stationIncome: current.stationIncome.map(x => x.toSaveString()), generatedRate: proceeds.generated.toSaveString(), paidRate: proceeds.paid.toSaveString(),
  });
  record('opening', zero, zero);
  for (;;) {
    const rank = rankOffer(state, levelIndex, city, policy);
    let target: Offer = rank ?? { action: 'renovate', price: amount(def.finishPrice), buy() {} };
    const shop = shopOffer(state);
    if (shop && !target.price.lessThen(shop.price)) target = shop;
    const upgrade = wheel?.offer(state, bought, target.price);
    if (upgrade) target = { action: 'wheel/' + upgrade.key, price: upgrade.price, buy: () => { state.door[upgrade.key]++; } };
    if (wallet.lessThen(target.price)) {
      const rate = proceeds.paid;
      if (!zero.lessThen(rate)) throw new Error(def.id + ' cannot fund ' + target.action + ' from its current wheel');
      // The quotient has units of seconds. Prices and income remain BigNumbers throughout.
      const seconds = Number(amount(target.price).sub(wallet).div(rate).toSaveString());
      if (!(seconds >= 0 && Number.isFinite(seconds))) throw new Error('Invalid time to ' + target.action);
      time += seconds;
      wallet.set(target.price);
    }
    const before = amount(wallet);
    wallet.sub(target.price);
    target.buy();
    if (target.action.startsWith('rank/')) bought++;
    current = rates(state, levelIndex, payout, service);
    proceeds = revenue();
    record(target.action, target.price, before);
    if (target.action === 'renovate') break;
  }
  return rows;
}

export function milestones(rows: PurchaseRow[]) {
  const ranks = rows.filter(row => row.action === 'opening' || row.action.startsWith('rank/'));
  const last = ranks.length - 1, duration = ranks[last].time;
  const steps = [ranks[0]];
  for (let j = 2; j <= 12; j++) {
    const firstAfter = ranks.findIndex(row => row.time >= duration * j / 13);
    // A single purchase can cross several equal-time marks. Keep all 12 steps reachable,
    // with one bought rank per step, and reserve enough ranks for the remaining marks.
    const bought = Math.max(steps.at(-1)!.bought + 1, Math.min(firstAfter, last - (12 - j)));
    steps.push(ranks[bought]);
  }
  return { steps, duration };
}
function formatted(data: object) {
  return '{\n' + Object.entries(data).map(([id, v]) => '  ' + JSON.stringify(id) + ': ' + JSON.stringify(v)).join(',\n') + '\n}\n';
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [mode, arg, cityText, policyText, payoutText] = process.argv.slice(2);
  if (mode === '--trace') {
    const level = Number(arg), city = Number(cityText ?? 1), policy = policyText ?? 'even', payout = Number(payoutText ?? 1);
    if (!(Number.isInteger(level) && level >= 1 && level <= 7 && Number.isSafeInteger(city) && city >= 1 &&
      ['even', 'newest', 'single'].includes(policy) && Number.isFinite(payout) && payout > 0)) throw new Error('Invalid scenario');
    for (const row of runBuyer(level - 1, { city, policy: policy as Policy, payout, previousShop: process.argv.includes('--previous-shop') })) console.log(JSON.stringify(row));
  } else if (mode === '--calibrate' || mode === '--check') {
    const clocks: Record<string, number[]> = {}, paths: Record<string, object[]> = {}, orders: Record<string, string> = {};
    for (let i = 0; i < 7; i++) {
      const key = 'level-' + (i + 1), rows = runBuyer(i), { steps, duration } = milestones(rows);
      clocks[key] = steps.map(x => x.bought);
      if (mode === '--check') {
        const { LevelRun } = await import('../../src/game/economy/LevelRun');
        const run = new LevelRun(levelForCity(i, 1));
        for (const row of rows) {
          const [kind, id] = row.action.split('/');
          if (kind === 'rank') {
            const index = run.def.stations.findIndex(station => station.id === id);
            if (run.stationCost(index)?.compareTo(BigNumber.fromSaveString(row.cost)) !== 0 || !run.upgradeStation(index)) {
              throw new Error(key + ' station price or rank mismatch at ' + row.bought);
            }
          } else if (kind === 'shop' && (!run.buyUpgrade(id) || run.upgradePrice(id).compareTo(BigNumber.fromSaveString(row.cost)) !== 0)) {
            throw new Error(key + ' shop purchase mismatch on ' + id);
          }
          for (const [index, earnings] of row.stationIncome.entries()) {
            const actual = run.referenceIncomeAt(index, run.stationLevels[index], new BigNumber());
            if (actual.compareTo(BigNumber.fromSaveString(earnings)) !== 0) throw new Error(key + ' income mismatch on ' + row.action);
          }
        }
        // A new rotation repeats this particular restaurant with higher prices.
        for (const city of [61, 121]) {
          const calibrated = milestones(runBuyer(i, { city })).steps.map(x => x.bought);
          if (calibrated.join() !== clocks[key].join()) throw new Error(key + ' time profile changed at city ' + city);
        }
      }
      orders[key] = rows.filter(x => x.action.startsWith('rank/')).map(x => x.action.slice(5)).join('');
      paths[key] = steps.map(x => ({ ranks: x.ranks, sales: x.sales, upgrades: x.shop }));
      console.log([key, duration.toFixed(2), rows.at(-1)!.time.toFixed(2), ...clocks[key]].join(','));
    }
    for (const [name, data] of Object.entries({ 'crowd-rank-clock': clocks, 'crowd-rank-path': paths, 'crowd-rank-order': orders })) {
      const path = new URL('../../src/game/data/' + name + '.json', import.meta.url), json = formatted(data);
      if (mode === '--calibrate') writeFileSync(path, json);
      else if (readFileSync(path, 'utf8') !== json) throw new Error('Stale ' + name);
    }
  } else {
    throw new Error('Use --calibrate, --check, or --trace LEVEL [CITY [even|newest|single [PAYOUT]]]');
  }
}
