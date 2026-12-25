/** Compare every purchase state against its global crowd target and reference earnings.
 * Run with node --import tsx tools/sim/station-fit-audit.ts; stdout is a CSV. */
import { BigNumber } from '../../src/game-data/BigNumber';
import { levelForCity, levels } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { runBuyer, type Policy } from './crowd-pacing';

const policies: Policy[] = ['even', 'newest', 'single'];
function percent(ratio: BigNumber) {
  // The bounded, dimensionless result is converted only for printing.
  return Number(new BigNumber().set(ratio).mul(100).toSaveString()).toFixed(3);
}

console.log('city,level,policy,states,worst_error_percent,bought,step,ranks,owned_upgrades,target_live,fitted_live,elapsed_at_worst_s,mean_absolute_error_percent,max_emission_share_error_pp,max_income_error_percent,median_venue_income_error_percent,p95_venue_income_error_percent');
for (const city of [1, 22, 23, 60, 61]) {
  for (const [levelIndex] of levels.entries()) {
    const def = levelForCity(levelIndex, city);
    for (const policy of policies) {
      const rows = runBuyer(levelIndex, { city, policy });
      const worst = new BigNumber(), signed = new BigNumber(), errors = new BigNumber();
      const shareError = new BigNumber(), incomeError = new BigNumber();
      let previousRun: LevelRun | undefined;
      const incomeErrors: number[] = [];
      let worstRow = rows[0], worstTarget = '0', worstActual = '0', worstStep = 0;
      for (const row of rows) {
        const run = new LevelRun(def, { stations: row.ranks, upgrades: row.shop, door: row.door });
        const visible = new BigNumber(), rate = new BigNumber(), total = new BigNumber();
        if (previousRun && row.action.startsWith('rank/')) {
          for (let i = 0; i < row.ranks.length; i++) {
            if (run.outingCount(i) < previousRun.outingCount(i) || run.stationValue(i).lessThen(previousRun.stationValue(i))
                || (row.ranks[i] === previousRun.stationLevels[i] && run.outingCount(i) !== previousRun.outingCount(i))) {
              throw new Error(`A rank purchase reduced station ${i} at city ${city} ${def.id} ${row.action}`);
            }
          }
        }
        previousRun = run;
        const target = run.crowdTargetAtProgress(new BigNumber());
        const sales = row.sales.reduce((sum, q) => sum + q, 0);
        for (let i = 0; i < row.ranks.length; i++) {
          total.add(run.emissionRateAt(i, row.ranks[i], rate));
          visible.add(rate.mul(run.walkerLifetime(i)));
        }
        const actualIncome = new BigNumber(), referenceIncome = new BigNumber();
        for (let i = 0; i < row.ranks.length; i++) {
          if (!row.ranks[i]) continue;
          const rank = row.ranks[i], load = run.outingCount(i), fare = run.stationValue(i);
          if (!Number.isSafeInteger(load) || load < 1 || fare.compareToNumber(1) < 0 ||
              fare.compareTo(new BigNumber().set(fare).round()) !== 0) throw new Error('Fractional station output');
          if (rank < def.maxStationLevel) {
            const nextLoad = run.outingCountAt(i, rank + 1), nextFare = run.stationValueAt(i, rank + 1, new BigNumber());
            if (nextLoad < load || nextFare.lessThen(fare) || (nextLoad === load && !fare.lessThen(nextFare))) {
              throw new Error(`Empty or decreasing station upgrade at city ${city} ${def.id} station ${i} rank ${rank}`);
            }
          }
          run.emissionRateAt(i, rank, rate);
          const share = new BigNumber().set(rate).div(total).sub(row.sales[i] / sales).abs();
          if (shareError.lessThen(share)) shareError.set(share);
          const reference = BigNumber.fromSaveString(row.stationIncome[i]);
          referenceIncome.add(reference);
          actualIncome.add(rate.mul(run.stationValue(i)));
          const ratio = rate.div(reference).sub(1).abs();
          if (incomeError.lessThen(ratio)) incomeError.set(ratio);
        }
        incomeErrors.push(Number(actualIncome.div(referenceIncome).sub(1).abs().mul(100).toSaveString()));
        const error = new BigNumber().set(visible).div(target).sub(1);
        const absolute = new BigNumber().set(error).abs();
        errors.add(absolute);
        if (!worstStep || worst.lessThen(absolute)) {
          worst.set(absolute); signed.set(error); worstRow = row;
          worstStep = run.crowdStep; worstTarget = target.toSaveString(); worstActual = visible.toSaveString();
        }
      }
      incomeErrors.sort((a, b) => a - b);
      console.log([city, levelIndex + 1, policy, rows.length, percent(signed), worstRow.bought, worstStep,
        worstRow.ranks.join('|'), worstRow.shop.join('|'), worstTarget, worstActual, worstRow.time.toFixed(3),
        percent(errors.div(rows.length)), percent(shareError), percent(incomeError),
        incomeErrors[Math.floor(rows.length * .5)].toFixed(3), incomeErrors[Math.floor(rows.length * .95)].toFixed(3)].join(','));
    }
  }
}
