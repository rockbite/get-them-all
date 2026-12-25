import type { EventQuestView, EventStationView } from './economy/EventReadModel';
import type { EventContent } from './content/types';
import { eventVenueLevel } from './content/eventVenue';
import { stationName, stationQuestIcon } from '../game/stations/StationLayout';
import { formatPrice } from '../game-data/formatAmount';

import { t } from '../localization';
import { castName } from './content/skinText';
import { lines } from './questCopyLines';
export { questCopyTypes } from './questCopyLines';

export function questCopy(q: EventQuestView, content: EventContent, stations: readonly EventStationView[]) {
  if (!Object.hasOwn(lines, q.type)) throw Error('Unknown event quest ' + q.type + ' in ' + q.id);
  const [line, art, action, singular] = lines[q.type as keyof typeof lines];
  const requirements = content.balance.goals.find((g) => g.id === q.id)?.requirements;
  const stationId = q.subjectId ?? requirements?.businessToUpgradeId;
  const slot = content.venue.stations.findIndex((s) => s.businessId === stationId);
  const venue = eventVenueLevel(content);
  const manager = content.managers.get(q.subjectId ?? '');
  const name = slot >= 0 ? stationName(venue, slot) : manager ? castName(content.skin, manager) : '';
  const amount = formatPrice(q.target);
  const level = requirements?.businessLevelToReach ?? requirements?.characterCardLevelToReach
    ?? requirements?.businessCardLevelToReach;
  const title = t(singular && amount === '1' ? singular : line, { name, amount, level: level ?? amount });
  let guide: string = action;
  if (action === 'station' || action === 'manager') guide += ':' + q.subjectId;
  if (action === 'lowest' || action === 'cheapest') {
    const options = stations.filter((station) => station.next);
    options.sort((a, b) => (action === 'lowest' ? a.level - b.level : a.next!.price.compareTo(b.next!.price)));
    guide = options.length ? 'station:' + options[0].id : 'earn-rings';
  }
  return { title, guide, icon: art === 'station' ? stationQuestIcon(venue, slot).icon : art };
}
