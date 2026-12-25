import build from './hy/build';
import park from './hy/park';
import home from './hy/home';
import minigame from './hy/minigame';
import dailyQuests from './hy/dailyQuests';
import cityStops from './hy/cityStops';
import eventCards from './hy/eventCards';
import eventOffers from './hy/eventOffers';
import eventQuests from './hy/eventQuests';
import events from './hy/events';
import game from './hy/game';
import offers from './hy/offers';
import platform from './hy/platform';
import player from './hy/player';
import quests from './hy/quests';
import shop from './hy/shop';
import stations from './hy/stations';
import vault from './hy/vault';

export default {
  ...park,
  ...build,
  ...home,
  ...minigame,
  ...dailyQuests,
  ...cityStops,
  ...eventCards,
  ...eventOffers,
  ...eventQuests,
  ...events,
  ...game,
  ...offers,
  ...platform,
  ...player,
  ...quests,
  ...shop,
  ...stations,
  ...vault,
};
