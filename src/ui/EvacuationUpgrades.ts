import { inlineNoun } from '../localization/inlineNoun';
import { currentLocale, percent as localizedPercent, t } from '../localization';
import { BigNumber } from '../game-data/BigNumber';
import { formatRings } from '../game-data/formatAmount';
import { balance } from '../game/UpgradeCatalog';
import { LevelRun } from '../game/economy/LevelRun';
import type { LevelDef, StationDef, UpgradeDef } from '#rules/economy/types';
import { stationKind, stationName } from '../game/stations/StationLayout';

const vehicles = {
  subway: 'Subway', bus: 'Bus', ambulance: 'Ambulance', 'local-train': 'Local train',
  ferry: 'Ferry', train: 'Bullet train', helipad: 'Helicopter', 'twin-prop': 'Twin-prop',
  jumbo: 'Jumbo jet', zeppelin: 'Zeppelin',
} as const;
export interface UpgradeRowText {
  title: string;
  detail: string;
  icon: string;
  badge?: 'tag-time' | 'tag-earnings' | 'upgrade-friend';
  station?: number;
}

const multiplier = (factor: number) => Number(factor.toFixed(2)).toLocaleString(currentLocale()) + '×';
const percent = (gain: number) => (Math.round(Math.abs(gain) * 100) || '<1') + '%';

function ringBenefit(before: BigNumber, after: BigNumber) {
  const direction = after.compareTo(before);
  if (direction === 0) return '';
  if (before.compareToNumber(0) === 0) return t('{value} rings per walker', { value: formatRings(after) });
  const ratio = new BigNumber().set(after).div(before);
  if (ratio.compareToNumber(2) >= 0) {
    const factor = ratio.mul(10).round().div(10).asString(5, false, true);
    return t('Walkers earn {factor}× the rings', { factor });
  }
  const gain = ratio.sub(1).abs().mul(100).round();
  const amount = gain.compareToNumber(0) === 0 ? '<1' : gain.toIntegerString();
  return t(direction > 0 ? '{amount}% more rings per walker' : '{amount}% fewer rings per walker', { amount });
}

type RowLevel = Pick<LevelDef, 'id' | 'layoutId' | 'campaign' | 'referenceService'>;

/** Quote new walkers with the same purchase and whole-ring rounding used by the live game. */
function tripPreview(run: LevelRun, upgrade: UpgradeDef, index: number) {
  const saved = run.snapshot();
  saved.upgrades.push(upgrade.id);
  const next = new LevelRun(run.def, saved, run.effects);
  const oldCount = run.outingCount(index), count = next.outingCount(index);
  const oldWait = run.outingSeconds(index), wait = next.outingSeconds(index);
  const rings = next.stationValue(index);
  const reward = ringBenefit(run.stationValue(index), rings);
  const benefits: string[] = [];

  if (wait !== oldWait) benefits.push(t(wait < oldWait ? '{amount} less time between trips' : '{amount} more time between trips',
    { amount: localizedPercent(Math.abs(wait / oldWait - 1)) }));
  if (count !== oldCount) {
    const factor = count / oldCount;
    benefits.push(factor >= 2 ? t('{factor} as many walkers per trip', { factor: multiplier(factor) })
      : t(factor > 1 ? '{amount} more walkers per trip' : '{amount} fewer walkers per trip', { amount: percent(factor - 1) }));
  }
  if (reward) benefits.push(reward);
  if (upgrade.extraWalkerPercent && count === oldCount && count < run.outingCapacity(index)) benefits.push(t('1 extra walker per {count}', { count: 100 / upgrade.extraWalkerPercent }));
  return benefits.join('\n') || t('{amount} rings per walker at this rank', { amount: formatRings(rings) });
}

export function upgradeRow(upgrade: UpgradeDef, stations: readonly StationDef[], level: RowLevel = { id: '' }, run?: LevelRun): UpgradeRowText {
  const { walkers, value, walkSpeed, crowd, fling, arrivalParty, cookSpeedIncrease, arrivalInterval } = upgrade;
  const part = upgrade.wheelPart;
  if (part?.stat === 'gear') return { title: t('Gear ratio'), icon: 'door-gear',
    detail: t('Turns {amount} farther per swipe', { amount: localizedPercent(part.amount - 1) }) };
  if (part?.stat === 'coast') return { title: t('Flywheel'), icon: 'door-flywheel',
    detail: t('Weight +{amount}', { amount: localizedPercent(part.amount / balance.venueWheelParts.maxCoastSeconds) }) };
  if (part?.stat === 'width') return { title: t('Door size'), icon: 'door-size',
    detail: t('Door width +{amount}', { amount: localizedPercent(part.amount - 1) }) };
  if (upgrade.walkSpeedIncrease) return { title: t('Faster walkers'),
    detail: t('Walking speed +{amount}%', { amount: Math.round(100 * upgrade.walkSpeedIncrease) }), icon: 'upgrade-pace' };
  if (upgrade.motorSpeed !== undefined) return { title: t('Faster gate motor'),
    detail: t('The gate spins {gain}% faster on its own', { gain: Math.round((upgrade.motorSpeed - 1) * 100) }), icon: 'upgrade-tune-up' };
  if (crowd !== undefined) return { title: t('More waiting room'), detail: t('The plaza holds {factor} as many walkers', { factor: multiplier(crowd) }), icon: 'upgrade-plaza' };
  if (fling !== undefined) return { title: t('Fling bonus'), detail: t('Flung walkers earn {factor} rings', { factor: multiplier(fling) }), icon: 'upgrade-fling' };
  if (walkSpeed !== undefined) return { title: t('Faster walkers'), detail: t('Everyone walks {gain}% faster', { gain: Math.round((walkSpeed - 1) * 100) }), icon: 'upgrade-pace' };

  let station: number | undefined;
  let vehicle = t('All routes'), vehicleIcon: string | undefined;
  if (upgrade.station !== undefined || (arrivalParty !== undefined && stations.length === 1)) {
    const index = upgrade.station === undefined ? 0 : stations.findIndex(s => s.id === upgrade.station);
    if (index < 0) throw new Error(`Upgrade "${upgrade.id}" names "${upgrade.station}", which is not a station of this level`);
    if (upgrade.station !== undefined) station = index;
    const layout = { ...level, stations }, kind = stationKind(layout, index);
    vehicle = stationName(layout, index);
    if (kind !== 'disc' && kind !== 'starship') {
      vehicle = t(vehicles[kind]);
      vehicleIcon = 'evac-' + kind;
    }
  }

  if (station === undefined && value !== undefined && walkers === undefined && arrivalParty === undefined && arrivalInterval === undefined) {
    return { title: t('Overdrive'), detail: t('All profit x{factor}', { factor: value }), icon: 'upgrade-overdrive' };
  }
  if (level.referenceService && cookSpeedIncrease !== undefined && station !== undefined) {
    return { title: vehicle, detail: t('Base trip speed +{amount}', { amount: localizedPercent(cookSpeedIncrease) }), icon: vehicleIcon ?? 'clock',
      ...(vehicleIcon && { badge: 'tag-time' as const }), station };
  }
  if (level.referenceService && value !== undefined) return {
    title: vehicle, detail: t('Profit x{factor}', { factor: value }), icon: vehicleIcon ?? 'upgrade-earnings',
    ...(vehicleIcon && { badge: 'tag-earnings' as const }), station,
  };

  const group = arrivalParty !== undefined || upgrade.extraWalkerPercent !== undefined;
  const timed = walkers !== undefined || arrivalInterval !== undefined;
  let title: string, detail: string;
  if (group) {
    title = t(arrivalParty === 2 ? 'More {vehicle} walkers' : 'Bigger {vehicle} groups', { vehicle: inlineNoun(vehicle) });
    detail = arrivalParty !== undefined ? t('More walkers arrive together') : t('+1 walker per group of {count}', { count: 100 / upgrade.extraWalkerPercent! });
  } else if (timed) {
    title = station === undefined ? t('More frequent arrivals') : t('{vehicle} arrivals', { vehicle });
    if (walkers === undefined) {
      detail = t(arrivalInterval! < 1 ? '{amount} less time between trips' : '{amount} more time between trips',
        { amount: Math.round(Math.abs(1 - arrivalInterval!) * 100) + '%' });
    } else if (walkers >= 2) {
      detail = t('Trips arrive {factor} as often', { factor: multiplier(walkers) });
    } else {
      detail = t(walkers >= 1 ? 'Trips arrive {amount} more often' : 'Trips arrive {amount} less often', { amount: percent(walkers - 1) });
    }
  } else if (value !== undefined || cookSpeedIncrease !== undefined) {
    title = station === undefined ? t('City rescue bonus') : t(value !== undefined ? '{vehicle} rescue bonus' : '{vehicle} rescue fund', { vehicle });
    detail = value === undefined ? t('Trips arrive {amount} more often', { amount: percent(cookSpeedIncrease!) }) : ringBenefit(new BigNumber().set(1), new BigNumber().set(value)) || t('Same rings per walker');
  } else throw new Error(`Upgrade "${upgrade.id}" has no effect`);

  const index = station ?? (stations.length === 1 ? 0 : undefined);
  if (run && index !== undefined && run.stationLevels[index] > 0) detail = tripPreview(run, upgrade, index);
  const full = group && run && index !== undefined && run.outingCount(index) === run.outingCapacity(index);
  if (full) title = t('Walker value · {vehicle}', { vehicle });
  const badge = full ? 'tag-earnings' : group ? 'upgrade-friend' : timed ? 'tag-time' : 'tag-earnings';
  const icon = vehicleIcon ?? (group ? 'upgrade-family' : timed ? 'upgrade-departures' : 'upgrade-earnings');
  return { title, detail, icon, ...(vehicleIcon && { badge }), ...(station !== undefined && { station }) };
}
