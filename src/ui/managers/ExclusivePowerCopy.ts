import { exclusivePowerAt } from '../../game/managers/ManagerEconomy';
import { currentLocale, percent, t } from '../../localization';

/** Describe this card's own contribution, before the player's other campaign bonuses. */
export function exclusivePowerCopy(id: string, level: number): string {
  const power = exclusivePowerAt(id, level);
  const multiple = (n: number) => new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 2 }).format(n);
  const walkerValue = (chance: number, base: number, bonus = 0) => {
    const value = multiple(base * (1 + bonus));
    const description = t('At every station, each walker has a {chance} chance to be worth {multiple}× their normal value.', {
      chance: percent(chance), multiple: value,
    });
    return bonus ? description + '\n' + t('Also boosts walkers already worth {base}× from other managers.', { base }) : description;
  };
  switch (id) {
    case 'frost-medic':
    case 'deepwater-diver':
      return walkerValue(power.highValueChance!, 6, power.highValueBonus);
    case 'ufo-spotter':
    case 'kaiju-tracker':
      return walkerValue(power.highestValueChance!, 26, power.highestValueBonus);
    case 'barricade-marshal':
      return t('For every 10 walkers through the door, earn {bonus} of the highest walker value in that group as bonus rings.', { bonus: percent(power.outbreakBonus!) });
    case 'raptor-wrangler':
      return t('At each station, walkers on every fourth trip are worth {multiple}× as much.', { multiple: multiple(1 + power.fourthTripFareBonus!) });
    case 'blasting-engineer':
      return t('Station upgrades to level 25 and above cost {bonus} fewer rings.', { bonus: percent(power.deepLevelDiscount!) });
    case 'triage-captain':
      return t('After you upgrade a station, its next 10 walkers are worth {multiple}× as much.', { multiple: multiple(1 + power.postUpgradeFareBonus!) });
    case 'dispatch-automaton':
      return t('If the queue cannot fill half the seats in one wheel turn, trips take {bonus} less time and their walkers are worth {valueBonus} more.', {
        bonus: percent(power.expressTripTimeReduction!), valueBonus: percent(power.expressTripFareBonus!),
      });
    default: throw new RangeError('Unknown exclusive manager: ' + id);
  }
}
