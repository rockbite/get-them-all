import type { LteRuntime } from '../../../vendor/lte-runner/src/runtime';
import { BigNumber } from '../../game-data/BigNumber';
import { toGame } from './EventAmounts';
import type { EventReward } from './EventReadModel';

/** Reads the prepared inventory, then spends only the isolated simulator's wallet on this recipient. */
export function offerCardEffect(live: LteRuntime, sim: LteRuntime, reward: EventReward, rewardIndex: number) {
  const assetId = reward.id;
  if (!assetId || (reward.kind !== 'station-card' && reward.kind !== 'manager-card')) return [];
  const station = reward.kind === 'station-card';
  const status = (r: LteRuntime) =>
    station ? r.getBusinessUpgradeStatus(assetId) : r.getManagerUpgradeStatus(assetId);

  const before = status(live),
    after = status(sim);
  const bonuses = (station ? sim.businessById.get(assetId) : sim.characterById.get(assetId))!.cardBonuses;
  // Each projection spends from the same post-grant wallet. The player chooses the upgrade order.
  const upgrades = [];
  let step = after;
  while (step.canUpgrade) {
    upgrades.push({
      level: step.nextLevel!,
      cards: toGame(step.cardsRequired!, new BigNumber()),
      blueCash: toGame(step.softCurrencyRequired!, new BigNumber(), 'up'),
      bonus: bonuses.find((b) => b.level === step.nextLevel),
    });
    if (!(station ? sim.upgradeBusinessCard(assetId) : sim.upgradeCharacter(assetId)))
      throw new Error('Projected event upgrade could not be applied');
    step = status(sim);
  }
  return [
    {
      id: assetId,
      rewardIndex,
      nextLevel: after.nextLevel,
      nextBonus: bonuses.find((b) => b.level === after.nextLevel),
      kind: reward.kind,
      upgrades,
      currentBonus: bonuses.find((b) => b.level === before.currentLevel),
      level: after.currentLevel,
      currentLevel: before.currentLevel,
      cardsBefore: toGame(before.cardsOwned, new BigNumber()),
      cardsAfter: toGame(after.cardsOwned, new BigNumber()),
      cardsRequired: after.cardsRequired && toGame(after.cardsRequired, new BigNumber()),
      blueCashRequired: after.softCurrencyRequired && toGame(after.softCurrencyRequired, new BigNumber(), 'up'),
      canUpgrade: after.canUpgrade,
      blockedBy: after.blockedBy,
    },
  ];
}
