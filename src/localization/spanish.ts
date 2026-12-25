import build from './es/build';
import park from './es/park';
import home from './es/home';
import minigame from './es/minigame';
import dailyQuests from './es/dailyQuests';
import cityStops from './es/cityStops';
import eventCards from './es/eventCards';
import eventOffers from './es/eventOffers';
import eventQuests from './es/eventQuests';
import events from './es/events';
import game from './es/game';
import offers from './es/offers';
import platform from './es/platform';
import player from './es/player';
import quests from './es/quests';
import shop from './es/shop';
import stations from './es/stations';
import vault from './es/vault';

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
