import type { TrainQuestKey } from '../../game/build/TrainQuests';

/** Short story copy belongs to the presentation; prices and ordering live in the quest catalog. */
export const buildQuestCopy: Record<TrainQuestKey, { situation: string; prompt: string; action: string }> = {
  engine: { situation: 'The engine is cold. Bring it back to life.', prompt: 'Tap the starter to wake the engine.', action: 'Start engine' },
  radio: { situation: 'A signal is hidden in the static.', prompt: 'Turn the dial to hear the message.', action: 'Tune radio' },
  carriage: { situation: 'The carriage needs a fresh start.', prompt: 'Connect the carriage to the engine.', action: 'Connect carriage' },
  railway: { situation: 'The railway switch is blocking the route.', prompt: 'Pull the lever to open the railway.', action: 'Pull lever' },
  crane: { situation: 'A broken bridge lies ahead. We need a crane.', prompt: 'Unfold the crane above the track.', action: 'Raise crane' },
  bridge: { situation: 'One missing span stands between us and the station.', prompt: 'Lower the bridge section into place.', action: 'Lower bridge' },
  tunnel: { situation: 'The tunnel is dark. Light the way through.', prompt: 'Switch on the searchlight.', action: 'Light the way' },
  station: { situation: 'The station is silent. Restore its power.', prompt: 'Turn on the station lights.', action: 'Restore power' },
};
