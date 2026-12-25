import { BigNumber } from '../../game-data/BigNumber';
import type { OfflineBalanceTerms } from '../../storage/offlineBalanceTerms';
import type { GameSession } from '../GameSession';
import { LevelRun } from '../economy/LevelRun';
import type { RunSnapshot } from '../economy/types';
import { PassengerFares } from '../economy/PassengerFares';
import { balance } from '../UpgradeCatalog';
import { awayHoursCap, secondsPerAwayCash } from '../managers/ManagerEconomy';
import { platformFare } from './settleAway';
import { savedCampaignLevel } from './beginVenue';

/** Cold save boundary: also handles a purchased run staged before the live run commits. */
export function captureOfflineBalance(game: GameSession, snapshot: RunSnapshot, capBonus: number): OfflineBalanceTerms {
  const run = new LevelRun(savedCampaignLevel(game.data), snapshot, game.effects);
  const { stationCredit: credits, plaza } = game.data;
  const queued = plaza?.queued ?? credits.map(() => 0);
  const fares = new PassengerFares(run, queued, plaza?.fares);
  const cadence = { ...run.guestFares }, waiting = new BigNumber(), part = new BigNumber();
  for (let i = 0; i < credits.length; i++) {
    if (queued[i]) waiting.add(fares.settle(i, queued[i], 1, part, cadence));
    waiting.add(platformFare(run, plaza?.stationDispatch, i, Math.floor(credits[i]) - queued[i], part, cadence));
  }
  const multiplier = new BigNumber().set(game.ringShop.permanentMultiplier);
  waiting.mul(new BigNumber('0.5')).mul(multiplier);
  const factor = new BigNumber().set(balance.offlineProductionFraction * game.vault.effect('knife'));
  const rate = run.offlineProductionPerSecond(new BigNumber()).mul(factor);
  return { rate: rate.toSaveString(), waitingRings: waiting.toSaveString(), capSeconds: game.offlineCapSeconds,
    minimumSeconds: balance.offlineMinimumSeconds, cashCapSeconds: awayHoursCap * 3600 * (1 + capBonus),
    cashPeriodSeconds: secondsPerAwayCash, adMultiplier: balance.awayAdMultiplier };
}
