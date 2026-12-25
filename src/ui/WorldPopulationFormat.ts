import { BigNumber } from '../game-data/BigNumber';
import { currentLocale, plural } from '../localization';

const population = new BigNumber('8b');

function populationPercentFormat() {
  const locale = currentLocale();
  const options = { style: 'percent', maximumSignificantDigits: 4, roundingMode: 'trunc' } as const;
  const format = new Intl.NumberFormat(locale, options);
  // Older WebViews round to nearest. Keep their full precision so 100% starts at eight billion.
  return 'roundingMode' in format.resolvedOptions() ? format
    : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 10 });
}

export class WorldPopulationFormat {
  private readonly percent = populationPercentFormat();

  row(passages: BigNumber) {
    const fraction = BigNumber.pool(passages).div(population);
    const percent = this.percent.format(fraction.toNativeFloat());
    fraction.free();
    return plural('{count} person · {percent}', '{count} people · {percent}', Math.round(passages.toNativeFloat()), { percent });
  }
}
