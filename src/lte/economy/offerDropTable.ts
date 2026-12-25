import type { LteRuntime } from '../../../vendor/lte-runner/src/runtime';
import type { LteCrate, LteCrateContent } from '../../../vendor/lte-runner/src/runtime/types';
import { BigNumber } from '../../game-data/BigNumber';
import type { EventReward } from './EventReadModel';

const knownKinds = new Set([
  'CharacterCrateItemData',
  'CardCrateItemData',
  'SoftCurrencyTimedCrateItemData',
  'SoftCurrencyCrateItemData',
  'HardCurrencyCrateItemData',
  'IdleCurrencyCrateItemData',
]);

/** Same ownership filter as the runner. An undecoded row invalidates the whole table. */
export function offerDropTable(r: LteRuntime, crate: LteCrate | undefined) {
  if (crate?.sourcePayloads) {
    // A fixed recipient and count let the simulator reproduce every drop, including first-card unlocks.
    const fixed = !crate.sourceCardDraws && crate.sourcePayloads.every(p => p.type === 'uc' ||
      (p.type !== 'item' && !!p.target && p.count.min === p.count.max));
    return fixed ? { exact: true as const, drawCount: crate.sourcePayloads.length } : null;
  }
  if (
    !crate ||
    crate.numberOfRewards <= 0 ||
    crate.minimumIdleCurrencyReward ||
    crate.maximumIdleCurrencyReward ||
    crate.numberOfGuaranteedRarityRewards ||
    !crate.contents.every((i) => knownKinds.has(i.kind) && i.quantityMin !== null && i.quantityMin === i.quantityMax)
  )
    return null;
  const eligible = crate.contents.filter(
    (i) => i.kind !== 'CharacterCrateItemData' || (!!i.assetId && !r.getCharacterProgress(i.assetId).owned),
  );
  if (crate.numberOfRewards > eligible.length) return null;
  if (crate.numberOfRewards === eligible.length) return { exact: true as const, drawCount: crate.numberOfRewards };
  // The recovered conditional tables contain fixed integer quantities and positive constant weights.
  if (!eligible.every((i) => /^[1-9]\d*$/.test(i.quantityMin!) && (i.weight === null || /^[1-9]\d*$/.test(i.weight))))
    return null;
  return { exact: false as const, drawCount: crate.numberOfRewards, eligible };
}

export function possibleReward(r: LteRuntime, i: LteCrateContent): EventReward {
  const amount = new BigNumber(i.quantityMin!);
  switch (i.kind) {
    case 'CharacterCrateItemData':
      return { kind: 'manager', id: i.assetId!, amount };
    case 'CardCrateItemData':
      return { kind: r.businessById.has(i.assetId!) ? 'station-card' : 'manager-card', id: i.assetId!, amount };
    case 'HardCurrencyCrateItemData':
      return { kind: 'gems', amount };
    case 'IdleCurrencyCrateItemData':
      return { kind: 'event-rings', amount };
    default:
      return { kind: 'blue-cash', amount };
  }
}
