import { t } from '../localization';

const crates = {
  GoalBronze: ['small', 'Bronze box'],
  Breakpoint: ['small', 'Star box'],
  Timer: ['small', 'Free box'],
  GoalSilver: ['big', 'Silver box'],
  StoreSilver: ['big', 'Silver box'],
  GoalGold: ['event', 'Gold box'],
  StoreGold: ['event', 'Premium box'],
  StoreLegendary: ['event', 'Premium box'],
  'None:6': ['small', 'Star box'],
} as const;
/** Quest, station and shop crate types supported by content catalog version 1. */
export const crateArtKeys = Object.keys(crates);
export function crateArt(key: string) {
  // All timed offers use the event carton, including captures without an authored display type.
  if (key === 'Promo') return { carton: 'event' as const, title: t('Event pack'), icon: 'box-event-mini' };
  if (!Object.hasOwn(crates, key)) throw Error('Unknown event box art ' + key);
  const [carton, title] = crates[key as keyof typeof crates];
  return { carton, title: t(title), icon: 'box-' + carton + '-mini' };
}
