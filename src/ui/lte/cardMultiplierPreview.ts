import type { LteBonusLevel } from '../../../vendor/lte-runner/src/runtime/types';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { currentLocale } from '../../localization';

export const cardEffects = [
  ['payoutMultiplier', 'Payout', 'upgrade-earnings'],
  ['speedMultiplier', 'Speed', 'tag-time'],
  ['discountMultiplier', 'Discount', 'station-renovations'],
] as const;
type Multiplier = (typeof cardEffects)[number][0];

function formatMultiplier(total: BigNumber) {
  const text = total.compareToNumber(1000) >= 0 ? formatRings(total)
    : total.toNativeFloat().toLocaleString(currentLocale(), { maximumFractionDigits: 2 });
  return '×' + text;
}

/** The runner compounds each earned card row. Only this card contributes to the preview. */
export function cardMultiplierPreview(rows: readonly LteBonusLevel[], level: number, stat: Multiplier) {
  const total = BigNumber.pool(1);
  const factor = BigNumber.pool();
  try {
    for (const row of rows.slice(0, level)) total.mul(factor.set(Number(row[stat] ?? 1)));
    const current = formatMultiplier(total);
    const nextRow = rows[level];
    const next = nextRow && formatMultiplier(total.mul(factor.set(Number(nextRow[stat] ?? 1))));
    return { current, next };
  } finally {
    factor.free();
    total.free();
  }
}
