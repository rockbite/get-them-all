import { doorPrerequisites, validateRun } from './RunRules';
import { stationKind } from '../stations/StationLayout';
import { campaignRouteReady, orderUpgrades } from './UpgradeOrder';
import { retainMutationUpgrades } from './MutationUpgrades';
import { retainCampaignLevelBalance } from './CampaignLevelBalance';
export { campaignRouteReady, smallestFirst } from './UpgradeOrder';
import { keepInstalledDoor } from './WheelSteps';
import { CampaignService } from './CampaignService';
import { EvacuationEffects } from './EvacuationEffects';
import { BigNumber } from '../../game-data/BigNumber';
import wheelTuning from '../data/wheel-flow.json';
import { grammar } from './Balance';
import { calibratedCrowdStep, capForOpenStations, crowdAtStep, crowdBalance } from './CrowdProgression';
import { referenceDishValue, referencePrepSeconds, referenceRankPrice } from './EconomicReference';
import { StationSchedule } from './StationSchedule';
import { baseOutingCount, finalGroupSize, referenceOutingCount, starFactor } from './LevelDef';
import { stockWheel, doorUpgradeIds, type DoorLevels, type DoorUpgrade, type LevelDef, type RunSnapshot, type StarKind, type UpgradeDef } from './types';

interface Star { level: number; kind: StarKind }

/**
 * One level in progress, and every price and rate that follows from it.
 *
 * The BigNumbers it returns belong to the run. It rewrites a station's cost and
 * value and a door upgrade's price in place after each mutation, so read them
 * freely, and copy one first to keep it across a mutation or to do arithmetic on it.
 */
export class LevelRun {
  readonly dispatch = 'clock' as const;
  /** Level of each station. 0 means locked. */
  readonly stationLevels: readonly number[];
  readonly door: Readonly<DoorLevels>;
  readonly finishPrice: BigNumber;
  /** Goes up by one on every successful mutation. */
  revision = 0;

  readonly transportKinds: readonly string[];
  private readonly levels: number[];
  private readonly triageRemaining: number[];
  readonly guestFares = { progress: 0 };
  private outbreakCount = 0;
  private readonly outbreakHighest = new BigNumber();
  private readonly stationCrowd?: StationSchedule;
  private pacePurchases = 0;
  private readonly service?: CampaignService;
  readonly stationWalkSpeeds: number[];
  private step = 1;
  denseTraffic = false;
  private openStations = 0;
  /** Native bound for the scene's finite body pool, recomputed only on a purchase. */
  private liveCapacity = Infinity;
  get liveWalkerLimit() { return this.liveCapacity; }
  private readonly doorLevels: DoorLevels = { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 };
  private readonly bought = new Set<string>();
  /** Ring prices ascending, with gem offers inserted at their authored positions. */
  readonly upgradeOrder: readonly UpgradeDef[];
  private readonly unbought: UpgradeDef[];
  private readonly allUpgrades: readonly UpgradeDef[];
  private readonly offered: UpgradeDef[] = [];
  private readonly stars: Star[][];
  // The level's amounts, turned into BigNumbers once. Nothing below reads a currency number from `def`.
  private readonly firstCosts: BigNumber[];
  private readonly baseValues: BigNumber[];
  private readonly upgradePrices = new Map<string, BigNumber>();
  private readonly gemUpgradeIds = new Set<string>();
  private readonly doorPrices: Record<DoorUpgrade, BigNumber[]>;
  /** What the next level of each door upgrade costs. */
  private readonly doorNext: Record<DoorUpgrade, BigNumber> = {
    gear: new BigNumber(), flywheel: new BigNumber(), motor: new BigNumber(), size: new BigNumber(), blade: new BigNumber(),
  };
  private readonly costs: BigNumber[];
  private readonly values: BigNumber[];
  private readonly slotSizes: number[];
  private readonly walkers: number[];
  private readonly groups: number[];
  /** People one walker stands for at max station level. */
  private readonly finalGroup: number;
  /** Product of the bought multipliers that reach each station. */
  private readonly frequencyMultiplier: number[];
  private readonly valueBoost: number[];
  private readonly cookSpeed: number[];
  private readonly referenceFrequency: number[];
  private readonly partyMultiplier: number[];
  private readonly extraWalkerPercent: number[];
  private readonly counts: number[];
  private readonly periods: number[];
  readonly wheelParts = { ...stockWheel };
  motorMultiplier = 1;
  private readonly intervalMultiplier: number[];
  private speed = 1;
  private plaza = 1;
  private flung = 1;

  constructor(readonly def: LevelDef, saved?: RunSnapshot, readonly effects = new EvacuationEffects()) {
    this.def = def = retainMutationUpgrades(retainCampaignLevelBalance(def, saved), saved);
    this.levels = def.stations.map((_, i) => i === 0 ? 1 : 0);
    this.triageRemaining = def.stations.map(() => 0);
    this.stationLevels = this.levels;
    this.service = CampaignService.forStations(def, this.levels);
    this.stationWalkSpeeds = def.stations.map(() => 1);
    this.transportKinds = def.stations.map((_, i) => stationKind(def, i));
    this.stationCrowd = def.campaign ? new StationSchedule(def) : undefined;
    this.door = this.doorLevels;
    const amount = (value: number | BigNumber) => new BigNumber().set(value);
    this.finishPrice = amount(def.finishPrice);
    this.firstCosts = def.stations.map(station => amount(station.firstCost));
    this.baseValues = def.stations.map(station => amount(station.value));
    this.allUpgrades = [...def.upgrades, ...(def.retiredUpgrades ?? [])];
    for (const upgrade of this.allUpgrades) {
      this.upgradePrices.set(upgrade.id, amount(upgrade.price));
      if (upgrade.gemOffer) this.gemUpgradeIds.add(upgrade.id);
    }
    const { door } = def;
    this.doorPrices = {
      gear: door.gear.map(amount), flywheel: door.flywheel.map(amount), motor: door.motor.map(amount),
      size: door.size.map(amount), blade: door.blade.map(amount),
    };
    this.stars = def.stations.map(station => def.starLevels.map((level, k) => ({ level, kind: station.stars[k] })));
    this.costs = def.stations.map(() => new BigNumber());
    this.values = def.stations.map(() => new BigNumber());
    this.slotSizes = def.stations.map(() => 1);
    this.walkers = def.stations.map(() => 0);
    this.groups = def.stations.map(() => 1);
    this.finalGroup = this.stationCrowd ? 1 : finalGroupSize(def);
    this.counts = def.stations.map(() => 1);
    this.periods = def.stations.map(s => s.interval);
    this.partyMultiplier = def.stations.map(() => 1);
    this.extraWalkerPercent = def.stations.map(() => 0);
    this.intervalMultiplier = def.stations.map(() => 1);
    this.frequencyMultiplier = def.stations.map(() => 1);
    this.valueBoost = def.stations.map(() => 1);
    this.cookSpeed = def.stations.map(() => 1);
    this.referenceFrequency = def.stations.map(() => 1);
    if (saved) this.restore(saved);
    this.upgradeOrder = orderUpgrades(def, id => this.upgradePrice(id));
    this.unbought = this.upgradeOrder.filter(upgrade => !this.bought.has(upgrade.id));
    this.refresh();
  }

  // Stations

  /** The next unlock or level. Undefined at max level. */
  stationCost(i: number): BigNumber | undefined {
    return this.levels[i] < this.def.maxStationLevel ? this.costs[i] : undefined;
  }

  /** Rings per walker now. Zero while locked. */
  stationValue(i: number): BigNumber {
    return this.values[i];
  }

  private incomeBoost(i: number) {
    return this.valueBoost[i] * this.partyMultiplier[i] * this.cookSpeed[i] * this.referenceFrequency[i];
  }

  /** Seconds between trips: the reference preparation time, shortened by speed purchases. */
  private timetable(i: number) {
    const base = this.def.stations[i].interval;
    if (this.service || (this.def.campaign && this.def.stations.length > 1)) {
      // Some native cook upgrades retain an older transport speed effect on the same row.
      // Their additive cook bonus already pays for that shorter trip.
      return base / (this.referenceFrequency[i] * this.cookSpeed[i] * (this.service?.dispatchShare(i) ?? 1));
    }
    return base * this.intervalMultiplier[i] / this.frequencyMultiplier[i];
  }

  private extraPassengers(i: number) {
    // Legacy party purchases can survive after their shop rows retire.
    return this.partyMultiplier[i] - 1;
  }

  private campaignQuote(i: number, rank: number) {
    return this.def.stations.length > 1 ? this.stationCrowd?.quote(i, rank, this.timetable(i),
      this.extraPassengers(i), this.extraWalkerPercent[i], this.service?.slotsPerTrip(i), this.partyMultiplier[i]) : undefined;
  }

  /** Rings per walker at another level, with the upgrades bought so far. */
  stationValueAt(i: number, level: number, out: BigNumber): BigNumber {
    if (level < 1) return out.set(0);
    if (this.stationCrowd) {
      const quote = this.campaignQuote(i, level);
      if (quote) {
        // Speed purchases shorten the trip; only value purchases multiply the fare.
        out.set(quote.fare).mul(this.valueBoost[i]).round();
      } else {
        this.stationCrowd.fare(i, level, this.timetable(i), this.extraPassengers(i), this.extraWalkerPercent[i], this.incomeBoost(i), out, this.service?.slotsPerTrip(i));
      }
      const load = this.outingCountAt(i, level);
      const premium = this.effects.overflowFareMultiplier(this.transportKinds[i], load, this.outingCapacity(i));
      const multiplier = (1 + this.effects.circleBonus) * premium;
      return multiplier === 1 ? out : out.mul(multiplier).round();
    }
    // Each earned star doubles Eatventure's item value. Count-only purchases put
    // their entire profit increase into extra passengers sharing the outing.
    const count = this.outingCountAt(i, level);
    return out.set(grammar.valueGrowth).pow(level - 1).mul(this.baseValues[i])
      .mul(this.starBoost(i, level, 'value') * this.starBoost(i, level, 'walkers'))
      .mul(this.valueBoost[i]).mul(this.partyMultiplier[i]).div(count).mul(1 + this.effects.circleBonus);
  }

  outingCountAt(i: number, level: number): number {
    if (!this.stationCrowd) return baseOutingCount(this.def.stations[i], level, this.def) * this.partyMultiplier[i];
    if (level < 1) return 0;
    return this.campaignQuote(i, level)?.walkers ?? this.stationCrowd.load(i, level, this.timetable(i), this.extraPassengers(i), this.extraWalkerPercent[i]);
  }

  /** An independently owned offer for a station card or a balance inspection. */
  stationQuoteAt(i: number, rank: number) {
    return { walkers: this.outingCountAt(i, rank), seconds: this.outingSeconds(i),
      ringsPerWalker: this.stationValueAt(i, rank, new BigNumber()) };
  }

  outingCount(i: number) {
    return this.counts[i];
  }

  outingCapacity(i: number) {
    return this.stationCrowd?.capacity(i, this.outingSeconds(i)) ?? Infinity;
  }

  outingSeconds(i: number) {
    return this.periods[i];
  }

  /** Scheduled sale capacity before walking, vehicle service and the wheel. */
  referenceSalesPerSecond(i: number, rank = this.levels[i]) {
    if (!rank) return 0;
    const prep = this.def.campaign ? referencePrepSeconds(i) : this.def.stations[i].interval;
    return (this.service?.slotsAt(i, rank) ?? 1) * this.partyMultiplier[i] * this.cookSpeed[i] * this.referenceFrequency[i] / prep;
  }

  referenceIncomeAt(i: number, rank: number, out: BigNumber): BigNumber {
    if (!rank) return out.set(0);
    if (this.def.campaign) {
      return referenceDishValue(this.def.campaign.levelIndex, i, rank, out)
        .mul(this.valueBoost[i]).mul(this.referenceSalesPerSecond(i, rank));
    }
    return this.stationValueAt(i, rank, out).mul(this.walkersPerSecondAt(i, rank));
  }

  get crowdStep() {
    return this.step;
  }

  private stepAt(i: number, rank: number) {
    if (rank === this.levels[i]) return this.step;
    const bought = this.levels.reduce((sum, level) => sum + level, rank - this.levels[i] - 1);
    return calibratedCrowdStep(this.def.id, bought, this.levels.length * this.def.maxStationLevel - 1);
  }

  /** Global target once the free first dispatch starts. At entry the actual scene is empty. */
  crowdTargetAtProgress(out: BigNumber) {
    return this.stationCrowd ? capForOpenStations(out.set(crowdAtStep(this.stationCrowd.peak, this.crowdStep)), this.openStations) : out.set(0);
  }

  /** Mean elapsed seconds between a physical walker’s release and retirement. */
  walkerLifetime(i: number) {
    return this.stationCrowd?.lifetime(i, this.pacePurchases, this.denseTraffic) ?? 0;
  }

  stationPopulationAt(i: number, rank: number, out: BigNumber) {
    const crowd = this.stationCrowd;
    if (!crowd || !rank) return out.set(0);
    const step = this.stepAt(i, rank);
    const dense = rank === this.levels[i] ? this.denseTraffic : crowd.useDense(step, this.pacePurchases);
    return this.emissionRateAt(i, rank, out).mul(crowd.lifetime(i, this.pacePurchases, dense));
  }

  emissionRateAt(i: number, rank: number, out: BigNumber): BigNumber {
    if (!rank) return out.set(0);
    if (this.stationCrowd) {
      const count = this.outingCountAt(i, rank);
      out.set(count).div(this.outingSeconds(i));
      const multiplier = this.tripMultiplier(i, count);
      return multiplier === 1 ? out : out.mul(multiplier);
    }
    return out.set(this.walkersPerSecondAt(i, rank));
  }

  /** Average real passengers admitted by one measured door place. */
  passengersPerSlot(i: number) {
    return this.slotSizes[i];
  }

  get totalSlotsPerSecond() {
    let total = 0;
    for (let i = 0; i < this.walkers.length; i++) total += this.walkers[i] / this.slotSizes[i];
    return total;
  }

  /** Passengers produced per second. Zero while locked. */
  walkersPerSecond(i: number) {
    return this.walkers[i];
  }

  walkersPerSecondAt(i: number, level: number): number {
    const count = this.outingCountAt(i, level);
    return level < 1 ? 0 : count / this.outingSeconds(i) * this.tripMultiplier(i, count);
  }

  /**
   * People one walker of the station stands for now. 1 while locked. It sizes the crowd and
   * what the HUD shows; the door, income and prices never read it.
   */
  groupSize(i: number) {
    return this.groups[i];
  }

  /**
   * Group size at another level: 1 at level 1, growing by the same factor on each level up to the
   * level's final group size at max level. Every station of a level follows the same curve.
   */
  groupSizeAt(_i: number, level: number) {
    const { maxStationLevel } = this.def;
    if (level < 1) return 1;
    // The final size also covers a level whose stations never go past level 1.
    if (level >= maxStationLevel) return this.finalGroup;
    return this.finalGroup ** ((level - 1) / (maxStationLevel - 1));
  }

  /** People per second now: walkers per second times group size. 0 while locked. */
  peoplePerSecond(i: number) {
    return this.walkers[i] * this.groups[i];
  }

  starsEarned(i: number) {
    const stars = this.stars[i], level = this.levels[i];
    let earned = 0;
    while (earned < stars.length && stars[earned].level <= level) earned += 1;
    return earned;
  }

  /** The next star the station can earn. Undefined when it has them all. */
  nextStar(i: number): { level: number; kind: StarKind } | undefined {
    return this.stars[i][this.starsEarned(i)];
  }

  get totalWalkersPerSecond() {
    let total = 0;
    for (let i = 0; i < this.walkers.length; i++) total += this.walkers[i];
    return total;
  }

  /** People the plaza holds now when the door is the limit: `crowdSeconds` of every station's people. */
  get crowdCapacity() {
    let perSecond = 0;
    for (let i = 0; i < this.walkers.length; i++) perSecond += this.walkers[i] * this.groups[i];
    return this.crowdSeconds * perSecond;
  }

  /** Offline uses one base preparation slot per open station, independently of wheel throughput. */
  offlineProductionPerSecond(out: BigNumber) {
    const part = BigNumber.pool();
    out.set(0);
    for (const [i, rank] of this.levels.entries()) {
      if (!rank) continue;
      if (this.def.campaign) {
        referenceDishValue(this.def.campaign.levelIndex, i, rank, part).mul(this.valueBoost[i]).div(referencePrepSeconds(i));
      } else {
        part.set(this.values[i]).mul(this.counts[i]).div(this.def.stations[i].interval);
      }
      out.add(part);
    }
    if (this.def.campaign) {
      // Offline production uses base-quality fares. One in eight earns the guaranteed fare.
      out.mul(part.set(1 + this.effects.circleBonus)).mul(part.set(1 + Math.max(0, this.effects.eighthPassengerFare - 1) / 8));
    }
    part.free();
    return out;
  }

  /** Rings per second from every station, as if the door passed everyone. */
  productionPerSecond(out: BigNumber): BigNumber {
    const part = BigNumber.pool();
    out.set(0);
    for (let i = 0; i < this.walkers.length; i++) out.add(part.set(this.values[i]).mul(this.walkers[i]));
    out.mul(part.set(this.effects.expectedCampaignFareFactor));
    part.free();
    return out;
  }

  private tripMultiplier(i: number, load: number) {
    return this.def.campaign ? this.effects.expectedPassengers(this.transportKinds[i], this.outingSeconds(i), load, this.outingCapacity(i)) : 1;
  }

  refreshEffects() { this.changed(); }

  has(id: string) {
    return this.bought.has(id);
  }

  upgradeOffered(upgrade: UpgradeDef) {
    return !this.has(upgrade.id) && (!upgrade.requires || this.has(upgrade.requires))
      && (upgrade.motorSpeed === undefined || this.door.motor > 0)
      && (!this.def.campaign || campaignRouteReady(upgrade, this.def, this.levels, this.openStations));
  }

  /** Available upgrades in shop order. The array is reused: the next call overwrites it. */
  nextUpgrades(count: number): readonly UpgradeDef[] {
    this.offered.length = 0;
    for (const upgrade of this.unbought) {
      if (this.offered.length >= count || (this.service && this.offered.length >= 50)) break;
      if (this.upgradeOffered(upgrade)) this.offered.push(upgrade);
    }
    return this.offered;
  }

  upgradePrice(id: string): BigNumber {
    const price = this.upgradePrices.get(id);
    if (!price) throw new Error(`${this.def.id} has no upgrade "${id}"`);
    return price;
  }

  upgradeCurrency(id: string) { return this.gemUpgradeIds.has(id) ? 'gems' : 'rings'; }

  private motorRankFactor(rank: number) {
    if (!this.def.campaign) return 1;
    if (this.def.campaign.levelIndex === 0) return wheelTuning.firstRestaurantMotorFactors[rank] ?? 1;
    if (this.def.campaign.levelIndex === 2 && this.def.campaign.displayedCity === 1 && rank < wheelTuning.firstRestaurantMotorFactors.length) {
      return wheelTuning.firstRestaurantMotorFactors[rank];
    }
    return rank === wheelTuning.finalMotor.rank ? wheelTuning.finalMotor.factor : 1;
  }

  motorMultiplierAt(rank: number) {
    return this.motorMultiplier * this.motorRankFactor(rank) / this.motorRankFactor(this.door.motor);
  }

  get walkSpeed() {
    return this.speed;
  }

  /** Seconds of its own production a station holds when the door is full, with the plaza upgrades bought. */
  get crowdSeconds() {
    return this.def.crowdSeconds * this.plaza;
  }

  /** What a walker's pay is multiplied by when the blades fling it through. */
  get flingPay() {
    return this.flung;
  }

  // Door

  doorCap(id: DoorUpgrade) {
    return Math.max(this.doorLevels[id], this.doorPrices[id].length);
  }

  /** The next level of the upgrade. Undefined at the cap. */
  doorPrice(id: DoorUpgrade): BigNumber | undefined {
    return this.doorLevels[id] < this.doorCap(id) ? this.doorNext[id] : undefined;
  }

  /** The level has this upgrade and the door's unlock chain has reached it. */
  doorOffered(id: DoorUpgrade) {
    const required = doorPrerequisites[id];
    return this.doorCap(id) > 0 && (!required.length || required.some(key => this.doorLevels[key] > 0));
  }

  /** The requested slot, or the cheapest available step toward unlocking it. */
  nextDoorStep(id: DoorUpgrade): DoorUpgrade | undefined {
    if (!this.doorPrice(id)) return;
    if (this.doorOffered(id)) return id;
    let best: DoorUpgrade | undefined;
    for (const prerequisite of doorPrerequisites[id]) {
      const step = this.nextDoorStep(prerequisite);
      if (step && (!best || this.doorPrice(step)!.lessThen(this.doorPrice(best)!))) best = step;
    }
    return best;
  }

  // Finishing

  get stationsMaxed() {
    for (let i = 0; i < this.levels.length; i++) if (this.levels[i] < this.def.maxStationLevel) return false;
    return true;
  }

  // Mutations. They change levels only; charging the wallet is the caller's job.
  // Each returns false and changes nothing when the step is not available.

  /** Unlocks the station, or raises it one level. */
  upgradeStation(i: number) {
    if (!(this.levels[i] < this.def.maxStationLevel)) return false;
    if (this.grantsTriage(i)) this.triageRemaining[i] = 10;
    this.levels[i] += 1;
    return this.changed();
  }

  private grantsTriage(i: number) {
    return this.def.campaign && this.levels[i] > 0 && this.effects.postUpgradeFareBonus > 0;
  }

  stationPurchaseSnapshot(i: number) {
    const next = this.snapshot();
    next.stations[i]++;
    if (this.grantsTriage(i)) (next.triageRemaining ??= [...this.triageRemaining])[i] = 10;
    return next;
  }

  /** Add the bonus earned by a contiguous group of equal, fully priced door fares. */
  addOutbreakBonus(people: number, unitFare: BigNumber, settlement: BigNumber) {
    const factor = this.effects.outbreakBonus;
    if (!factor || !this.def.campaign) return;
    if (this.outbreakHighest.lessThen(unitFare)) this.outbreakHighest.set(unitFare);
    const untilBonus = 10 - this.outbreakCount;
    if (people < untilBonus) {
      this.outbreakCount += people;
      return;
    }
    const remaining = people - untilBonus;
    const extra = BigNumber.pool(this.outbreakHighest).mul(factor);
    settlement.add(extra);
    // Each further full batch consists entirely of the same fare.
    if (remaining >= 10) settlement.add(extra.set(unitFare).mul(factor).mul(Math.floor(remaining / 10)));
    extra.free();
    this.outbreakCount = remaining % 10;
    this.outbreakHighest.set(this.outbreakCount ? unitFare : BigNumber.ZERO);
  }

  triageRemainingAt(i: number) { return this.triageRemaining[i]; }

  consumeTriagePassengers(i: number, count: number) {
    const used = Math.min(count, this.triageRemaining[i]);
    this.triageRemaining[i] -= used;
    return used;
  }

  buyUpgrade(id: string) {
    const at = this.unbought.findIndex(upgrade => upgrade.id === id);
    if (at < 0 || !this.upgradeOffered(this.unbought[at])) return false;
    this.unbought.splice(at, 1);
    this.bought.add(id);
    return this.changed();
  }

  upgradeDoor(id: DoorUpgrade) {
    if (!this.doorOffered(id) || this.doorLevels[id] >= this.doorCap(id)) return false;
    this.doorLevels[id] += 1;
    return this.changed();
  }

  snapshot(): RunSnapshot {
    const mutationUpgrades = this.allUpgrades.filter(row => row.gemOffer && this.bought.has(row.id)).map(row => ({ ...row.gemOffer! }));
    return keepInstalledDoor(this.def, { stations: [...this.levels], upgrades: [...this.bought], door: { ...this.doorLevels },
      ...(this.def.campaignBalance && { campaignBalance: structuredClone(this.def.campaignBalance) }),
      ...(mutationUpgrades.length && { mutationUpgrades }),
      ...(this.guestFares.progress > 0 && { guestFareProgress: this.guestFares.progress }),
      ...(this.outbreakCount > 0 && { outbreak: { count: this.outbreakCount, highestFare: this.outbreakHighest.toSaveString() } }),
      ...(this.triageRemaining.some(n => n > 0) && { triageRemaining: [...this.triageRemaining] }) });
  }

  /** Takes a saved run as it is, or throws. A save that does not fit the level is never repaired. */
  private restore(saved: RunSnapshot) {
    const { def } = this;
    validateRun(def, saved);
    saved.stations.forEach((level, i) => { this.levels[i] = level; });
    saved.triageRemaining?.forEach((n, i) => { this.triageRemaining[i] = n; });
    this.guestFares.progress = saved.guestFareProgress ?? 0;
    if (saved.outbreak) {
      this.outbreakHighest.set(BigNumber.fromSaveString(saved.outbreak.highestFare));
      this.outbreakCount = saved.outbreak.count;
    }
    for (const id of saved.upgrades) this.bought.add(id);
    for (const id of doorUpgradeIds) this.doorLevels[id] = saved.door[id];
  }

  private changed() {
    this.refresh();
    this.revision += 1;
    return true;
  }

  private starBoost(i: number, level: number, kind: StarKind) {
    const stars = this.stars[i];
    let boost = 1;
    for (let k = 0; k < stars.length; k++) if (stars[k].kind === kind && stars[k].level <= level) boost *= starFactor;
    return boost;
  }

  /** Rewrites every station amount and rate and every door price from the levels and the bought upgrades. */
  private refresh() {
    const { def } = this, { stations } = def;
    this.openStations = this.levels.reduce((count, rank) => count + Number(rank > 0), 0);
    this.partyMultiplier.fill(1);
    this.extraWalkerPercent.fill(0);
    this.motorMultiplier = 1;
    Object.assign(this.wheelParts, stockWheel);
    this.intervalMultiplier.fill(1);
    this.speed = def.baseWalkSpeed ?? 1;
    this.service?.reset();
    this.plaza = 1;
    this.flung = 1;
    this.pacePurchases = 0;
    this.frequencyMultiplier.fill(1);
    this.valueBoost.fill(1);
    this.cookSpeed.fill(1);
    this.referenceFrequency.fill(1);
    this.slotSizes.fill(1);
    for (const upgrade of this.allUpgrades) {
      if (!this.bought.has(upgrade.id)) continue;
      if (upgrade.walkSpeedIncrease) this.service?.apply(upgrade);
      const part = upgrade.wheelPart;
      if (part?.stat === 'coast') this.wheelParts.coast += part.amount;
      else if (part) this.wheelParts[part.stat] *= part.amount;
      if (upgrade.walkSpeedIncrease && upgrade.workerArea === this.def.referenceService?.workerAreas[0]) this.pacePurchases++;
      this.motorMultiplier *= upgrade.motorSpeed ?? 1;
      if (upgrade.walkSpeed !== undefined) {
        this.speed *= upgrade.walkSpeed;
        this.pacePurchases++;
      }
      if (upgrade.crowd !== undefined) this.plaza *= upgrade.crowd;
      if (upgrade.fling !== undefined) this.flung *= upgrade.fling;
      for (let i = 0; i < stations.length; i++) {
        if (upgrade.station !== undefined && upgrade.station !== stations[i].id) continue;
        if (upgrade.cookSpeedIncrease !== undefined) this.cookSpeed[i] += upgrade.cookSpeedIncrease;
        else this.referenceFrequency[i] *= (upgrade.walkers ?? 1) / (upgrade.arrivalInterval ?? 1);
        this.extraWalkerPercent[i] += upgrade.extraWalkerPercent ?? 0;
        this.partyMultiplier[i] = Math.max(this.partyMultiplier[i], upgrade.arrivalParty ?? 1);
        this.intervalMultiplier[i] *= upgrade.arrivalInterval ?? 1;
        if (upgrade.walkers !== undefined) this.frequencyMultiplier[i] *= upgrade.walkers;
        if (upgrade.value !== undefined) this.valueBoost[i] *= upgrade.value;
        if (!this.stationCrowd && upgrade.slotLoadMultiplier !== undefined) this.slotSizes[i] /= upgrade.slotLoadMultiplier;
      }
    }
    this.service?.refresh();
    for (let i = 0; i < stations.length; i++) this.stationWalkSpeeds[i] = this.speed * (this.service?.routePace(i) ?? 1);
    this.speed *= this.service?.frontPace ?? 1;
    this.motorMultiplier *= this.motorRankFactor(this.door.motor);
    if (this.stationCrowd) {
      const bought = this.levels.reduce((sum, level) => sum + level, -1);
      this.step = calibratedCrowdStep(def.id, bought, this.levels.length * def.maxStationLevel - 1);
      // A slow wheel can retain several vehicle loads. Leave later loads at
      // their stations when the venue reaches its mapped maximum population.
      this.liveCapacity = this.openStations === 1 ? crowdBalance.singleStationCap : this.stationCrowd.peak.toNativeInt();
    }
    this.denseTraffic = this.stationCrowd?.useDense(this.crowdStep, this.pacePurchases) ?? false;
    for (let i = 0; i < stations.length; i++) {
      const level = this.levels[i];
      this.periods[i] = this.timetable(i);
      this.counts[i] = this.outingCountAt(i, level);
      const rate = level ? this.counts[i] / this.outingSeconds(i) : 0;
      this.walkers[i] = rate * this.tripMultiplier(i, this.counts[i]);
      this.groups[i] = this.groupSizeAt(i, level);
      this.stationValueAt(i, level, this.values[i]);
      // The measured door was balanced on the reference outing. A frequency purchase converted
      // to extra fare still consumes its paid share of wheel capacity.
      if (!this.stationCrowd) {
        const referenceCount = referenceOutingCount(stations[i], level, def) * this.partyMultiplier[i];
        this.slotSizes[i] *= this.counts[i] / referenceCount;
      }
      if (def.campaign) {
        const price = referenceRankPrice(def.campaign.levelIndex, i, level, def.campaign.displayedCity, this.costs[i],
          def.campaign.difficulty, def.campaignBalance?.rankGrowth[i]);
        if (level >= 24 && this.effects.deepLevelDiscount) {
          const factor = BigNumber.pool(1 - this.effects.deepLevelDiscount);
          price.mul(factor);
          factor.free();
        }
      }
      else if (level === 0) this.costs[i].set(this.firstCosts[i]).mul(grammar.unlockFactor);
      else this.costs[i].set(grammar.costGrowth).pow(level - 1).mul(this.firstCosts[i]);
    }
    for (const id of doorUpgradeIds) {
      const next = this.doorPrices[id][this.doorLevels[id]];
      if (next) this.doorNext[id].set(next);
    }
  }
}
