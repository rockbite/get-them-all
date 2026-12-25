/** Measure real dispatches on an empty plaza. Remove each passenger only after they have
 * cleared the physical station path, so a downstream wheel cannot set its own demand. */
import { TSL } from 'three/webgpu';
import { readFileSync, writeFileSync } from 'node:fs';
import { createSceneArt, artBatches } from '../../src/game/batch/SceneArt';
import { DensePassengers } from '../../src/game/crowd/DensePassengers';
import { DoorTraffic } from '../../src/game/crowd/DoorTraffic';
import { Gate } from '../../src/game/Gate';
import { readSettings } from '../../src/game/settings';
import { levelForLegacyRun, levels } from '../../src/game/economy/Balance';
import { crowdBalance, levelCrowdPeak } from '../../src/game/economy/CrowdProgression';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { campaignWheelRanksAt } from '../../src/game/economy/WheelSteps';
import { doorUpgradeIds } from '../../src/game/economy/types';
import { stationLayout, type StationPlace } from '../../src/game/stations/StationLayout';
import { StationMarkers } from '../../src/game/stations/StationMarkers';
import { WalkerStations } from '../../src/game/stations/WalkerStations';
import preferred from '../../src/game/preferred.json';

import { lastPaceBand, setProbePace } from './physical-pace';

const dt = 1/60, warmSeconds = 30, measuredSeconds = 120;

function clearOutlets(places: StationPlace[], run: LevelRun, gate: Gate, useApron: boolean) {
  const approach = new DensePassengers(run, places, gate, new DoorTraffic());
  const origins = new Map<typeof approach.people[number], { x: number; z: number }>();
  return {
    unload: (i: number, count: number) => approach.unload(i, count, useApron),
    tick() {
      approach.tick(dt);
      // A free downstream pavement takes the person once their entire body has
      // passed the handoff. During that last step their shoulders still block
      // the next person, including adjacent points used by a spreading group.
      for (let i = approach.people.length - 1; i >= 0; i--) {
        const p = approach.people[i], b = p.body;
        if (p.packedSlot < 0 && b.index < 0) continue;
        const start = origins.get(p);
        if (!start) { origins.set(p, { x: b.x, z: b.z }); continue; }
        if (Math.hypot(b.x - start.x, b.z - start.z) < .5) continue;
        approach['removeWalker'](p);
        origins.delete(p);
      }
    },
  };
}

function measure(venue: number, pace: number, narrow = false) {
  const def = levelForLegacyRun(venue, crowdBalance.peakCity), state = new LevelRun(def).snapshot();
  state.stations.fill(def.maxStationLevel);
  state.upgrades = def.upgrades.map(u => u.id);
  for (const k of doorUpgradeIds) state.door[k] = def.door[k].length;
  const run = new LevelRun(def, state), { places } = stationLayout(def);
  setProbePace(run, pace);
  const art = createSceneArt(TSL.output), markers = new StationMarkers(art, places);
  const gate = new Gate(), settings = readSettings(preferred);
  const ranks = campaignWheelRanksAt(levelCrowdPeak(crowdBalance.peakCity, venue + 1));
  gate.apply(settings); gate.setUpgrades(ranks, settings, true, run.motorMultiplier);
  markers.place(0, 0, gate.radius);
  markers.show(state.stations);
  const dispatcher = new WalkerStations(run, undefined, places.map(p => p.type === 'subway'));
  const outlets = clearOutlets(places, run, gate, !narrow);
  const released = places.map(() => 0);
  let frame = 0;
  const send = (i: number, count: number, weight: number) => {
    const vehicle = markers.services.get(i);
    const offered = vehicle ? vehicle.available(count, weight) : count;
    const sent = outlets.unload(i, offered);
    vehicle?.take(sent, weight);
    if (frame >= warmSeconds / dt) released[i] += sent;
    return sent;
  };
  try {
    for (; frame < (warmSeconds + measuredSeconds) / dt; frame++) {
      for (const [i, vehicle] of markers.services) vehicle.tick(dt, dispatcher.readyAt(i), run.outingSeconds(i));
      outlets.tick();
      dispatcher.tick(dt, () => Infinity, send, markers.services);
    }
    return released.map(count => count / measuredSeconds);
  } finally {
    gate.dispose();
    markers.dispose();
    for (const batch of artBatches(art)) batch.dispose();
  }
}

const venueArg = process.argv.indexOf('--venue');
if (venueArg >= 0) {
  const venue = Number(process.argv[venueArg + 1]) - 1;
  const paces = lastPaceBand(venue);
  console.log(JSON.stringify({ venue: venue + 1, rates: measure(venue, paces), individualPaths: measure(venue, paces, true) }));
} else {
  const venues = levels.map((_, venue) => Array.from({ length: 1 + lastPaceBand(venue) },
    (_, pace) => measure(venue, pace)));
  const individualPaths = venues.map((rows, venue) => rows.map((_, pace) => measure(venue, pace, true)));
  const file = new URL('./station-egress-rates.json', import.meta.url);
  const json = JSON.stringify({ warmSeconds, measuredSeconds, venues, individualPaths }) + '\n';
  if (process.argv.includes('--check')) {
    if (readFileSync(file, 'utf8') !== json) throw Error('Stale station egress measurements');
  } else writeFileSync(file, json);
}
