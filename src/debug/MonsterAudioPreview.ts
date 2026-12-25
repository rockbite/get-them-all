import type { GameSession } from '../game/GameSession';
import type { EventEconomy } from '../lte/economy/EventEconomy';
import type { EventClassHost } from '../lte/eventClass/EventClassHost';
import { PlayerSave } from '../storage/PlayerSave';
import { playerSaveKey } from '../storage/playerSaveScope';
import { beginVenue } from '../game/session/beginVenue';
import { tutorialFeatures } from '../tutorial/FirstVisitTutorial';

export function monsterAudioPreviewSave(storage: Storage = sessionStorage) {
  const save = new PlayerSave(storage, playerSaveKey('godzilla-audio-preview'));
  const data = save.load();
  Object.assign(data, beginVenue(0,0));
  data.crankHintDone = true;
  data.managerIntroPending = false;
  data.tutorials = { revealed:[...tutorialFeatures], dismissed:['station-hint'] };
  save.write(data);
  return save;
}

/** Session-storage fixture: watch the intro, play the crowd attacks, then buy repeatable strikes. */
export function monsterAudioPreview(economy: EventEconomy, game: GameSession, classes: EventClassHost) {
  for (const [i, id] of economy.stationIds.slice(0,2).entries()) {
    economy.runtime.setBusinessLevel(id, [61,41][i]);
    economy.runtime.setHostAutomation(id, true);
  }
  economy.runtime.setCash('1000000');
  game.data.gems.setString('250');
  game.gemJournal.announce();
  const state = economy.packageProgress.state;
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, { phase:0, time:0, intro:1, released:0 });
  let armed = false;
  const input = new AbortController();
  const start = () => { armed = true; input.abort(); };
  window.addEventListener('pointerdown', start, { capture:true, signal:input.signal });
  window.addEventListener('keydown', start, { capture:true, signal:input.signal });
  return { dispose: () => input.abort(), update() {
    // Wait for the same gesture that unlocks Web Audio, so the opening can be heard.
    if (!armed) { state.time = 0; return; }
    // Preserve the complete opening animation, then skip the otherwise 210-second walk.
    // The package treats this as a seek and does not play sounds from skipped animation.
    if (state.phase === 0 && state.time >= (state.intro ? 8 : .2)) classes.update(210);
  } };
}
