import type { Trap } from './Trap';
import { rescueCaption } from './RescueCaption';
import type { SynthTone } from '../../../audio/CueCatalog';
import type { EventClassContext } from '../EventClass';
import type { PackageAction } from '../PackageGameplay';
import { restoreSites, sites, trapRadius } from './TrapSites';
import { collapse, reform, rubble, spill } from './Timing';

export const sounds = {
  reach: [{ waveform: 'triangle', fromHz: 114, toHz: 68, decayMs: 325, gain: 0.052, delayMs: 0, sweep: 'growl' }],
  toss: [{ waveform: 'sine', fromHz: 243, toHz: 793, decayMs: 325, gain: 0.033, delayMs: 0 }],
  gulp: [
    { waveform: 'sine', fromHz: 323, toHz: 77, decayMs: 226, gain: 0.057, delayMs: 0 },
    { waveform: 'sine', fromHz: 138, toHz: 261, decayMs: 165, gain: 0.037, delayMs: 109 },
  ],
  water: [
    { waveform: 'sine', noise: true, fromHz: 385, toHz: 1390, attackMs: 290, decayMs: 1590, gain: 0.034, delayMs: 0 },
    { waveform: 'sine', noise: true, fromHz: 2530, toHz: 790, attackMs: 156, decayMs: 1510, gain: 0.023, delayMs: 549 },
  ],
  tumble: [
    { waveform: 'triangle', fromHz: 159, toHz: 46, decayMs: 580, gain: 0.057, delayMs: 0 },
    { waveform: 'sine', noise: true, fromHz: 338, toHz: 120, decayMs: 601, gain: 0.048, delayMs: 97 },
    { waveform: 'triangle', fromHz: 194, toHz: 67, decayMs: 298, gain: 0.037, delayMs: 416 },
  ],
  rise: [
    {
      waveform: 'triangle',
      fromHz: 54,
      toHz: 149,
      attackMs: 530,
      decayMs: 920,
      gain: 0.058,
      delayMs: 0,
      sweep: 'growl',
    },
    { waveform: 'triangle', fromHz: 208, toHz: 76, decayMs: 465, gain: 0.066, delayMs: 1490 },
  ],
} as const satisfies Record<string, readonly SynthTone[]>;

type Tuning = { arrivalsPerGrab: number; restSeconds: number; protectionSeconds: number };
export function validateConfig(value: unknown): asserts value is Tuning {
  const data = value as Tuning;
  if (
    !Number.isSafeInteger(data?.arrivalsPerGrab) ||
    data.arrivalsPerGrab < 1 ||
    !Number.isFinite(data.restSeconds) ||
    data.restSeconds <= 0 ||
    data.protectionSeconds !== 300
  )
    throw Error('Volcano needs a positive capture interval, rest time and five minutes of protection');
}

const line = 'Free {count} passengers. Safe for 5 min.';
/** The most passengers one spill can trap. */
const handful = 3;
export function createEncounter(ctx: EventClassContext, frozen: Trap, hitTest: PackageAction['hitTest']) {
  const { gameplay, audio, scene, skin } = ctx;
  const tuning = skin.behaviorConfig;
  validateConfig(tuning);
  const config: Tuning = tuning;
  const s = gameplay.state;
  const { approachAxis: a, gate } = scene;
  const { onRoad } = frozen.road;
  const before = new Array<number>(sites[0].holds.length);
  const target = { x: 0, z: 0 };
  let scanIn = 0;

  const caption = rescueCaption(ctx);
  function offer() {
    gameplay.offer({
      instance: s.round,
      title: 'Send the helicopter',
      description: line,
      count: {
        singular: 'Free {count} passenger. Safe for 5 min.',
        other: line,
        value: caption,
        color: 0xc53e19,
        bold: true,
      },
      videoDismissed: 'Finish the video to send the helicopter.',
      useActionArt: true,
      icon: [],
      hitTest,
    });
  }

  function resume() {
    if (!s.round) {
      Object.assign(s, {
        round: 1,
        time: 0,
        spill: -1,
        rescue: -1,
        wake: rubble + config.protectionSeconds,
        arrivals: 0,
        quota: 0,
        wait: config.restSeconds,
        captured: 0,
        returned: 0,
        x: 0,
        z: 0,
      });
    }
    restoreSites(s);
    // New trips alone earn spills. Restored trips and rescue waves are excluded by the host.
    gameplay.passengers.onArrival(() => {
      if (s.rescue < 0 && ++s.arrivals >= config.arrivalsPerGrab) {
        s.arrivals = 0;
        s.quota = Math.min(handful, s.quota + 1);
      }
      return null;
    });
    if (s.captured && s.rescue < 0 && !s.pending) offer();
  }

  // Choose a real passenger using the host's random crowd sampler. Keep
  // the strike on the approach, clear of the wheel, crater and shelter.
  function aim() {
    const empty = sites.findIndex((site) => !s[site.total]);
    // Share a ledger for nearby impacts, while each strike follows an actual walker.
    for (let attempt = 0; attempt < 6; attempt++) {
      if (!gameplay.targetWalker(target)) return false;
      if (!onRoad(target.x, target.z)) continue;
      let closest = -1,
        distance = Infinity;
      for (let i = 0; i < sites.length; i++) {
        const site = sites[i];
        if (!s[site.total]) continue;
        const d = Math.hypot(target.x - s[site.x], target.z - s[site.z]);
        if (d < distance) {
          distance = d;
          closest = i;
        }
      }
      s.site = distance < trapRadius * 0.9 || empty < 0 ? closest : empty;
      s.x = target.x;
      s.z = target.z;
      return true;
    }
    // A long queue at the wheel can dominate the random samples.
    const start = Math.floor(Math.random() * sites.length);
    for (let i = 0; i < sites.length; i++) {
      const index = (start + i) % sites.length,
        site = sites[index];
      if (!s[site.total]) continue;
      target.x = s[site.x];
      target.z = s[site.z];
      if (gameplay.targetWalker(target, true) && Math.hypot(target.x - s[site.x], target.z - s[site.z]) < trapRadius) {
        s.site = index;
        s.x = s[site.x];
        s.z = s[site.z];
        return true;
      }
    }
    return false;
  }

  function track(dt: number) {
    if (s.spill >= spill.open - 0.34) return;
    scanIn -= dt;
    if (scanIn > 0) return;
    scanIn = 0.075;
    target.x = s.x;
    target.z = s.z;
    if (!gameplay.targetWalker(target, true) || !onRoad(target.x, target.z)) return;
    const dx = target.x - s.x,
      dz = target.z - s.z;
    const d = Math.hypot(dx, dz);
    if (d > 1.22) return;
    const step = Math.min(1, 0.34 / Math.max(0.001, d));
    s.x += dx * step;
    s.z += dz * step;
  }

  function trap() {
    const site = sites[s.site],
      holds = site.holds;
    const limit = Math.min(s.quota, handful - s.caught, gameplay.passengers.available - 2);
    if (limit <= 0) return;
    // As in Alien Pickup, the synchronous change in unpaid trips identifies
    // the station of every walker caught, even in a mixed crowd.
    const stations = ctx.read.stations;
    for (let i = 0; i < holds.length; i++) before[i] = stations[i].unpaidWalkers;
    let caught = 0;
    while (caught < limit) {
      target.x = s.x;
      target.z = s.z;
      if (!gameplay.targetWalker(target, true) || Math.hypot(target.x - s.x, target.z - s.z) > trapRadius) break;
      const { x, z } = target;
      if (!gameplay.hitWalkers(x, z, x, z, 0.01, 1)) break;
      frozen.freeze(s.site, x, z);
      caught++;
    }
    if (!caught) return;
    const after = ctx.read.stations;
    for (let i = 0; i < holds.length; i++) s[holds[i]] += before[i] - after[i].unpaidWalkers;
    if (!s[site.total]) {
      s[site.x] = s.x;
      s[site.z] = s.z;
    }
    s[site.total] += caught;
    s.caught += caught;
    const first = !s.captured;
    s.quota -= caught;
    s.captured += caught;
    audio.play(sounds.gulp);
    if (first && !s.pending) offer();
  }

  function erupt(dt: number) {
    s.wait = Math.max(0, s.wait - dt);
    if (s.wait || !s.quota || gameplay.passengers.available <= 2) return;
    scanIn -= dt;
    if (scanIn > 0) return;
    scanIn = 0.16;
    if (!aim()) return;
    // The shelter has a much shorter walk than the later routes. Land
    // before that group hands off to the wheel, keeping the long arc for
    // distant groups. Only the windup and flight clocks run faster.
    const depth = (s.x - gate.offsetX) * a.x + (s.z - gate.offsetZ) * a.z - gate.radius;
    s.flight = Math.min(spill.open, 0.61 + Math.max(0, depth - 5.8) * 0.16);
    s.spill = 0;
    s.caught = 0;
    audio.play(sounds.reach);
  }

  function flow(dt: number) {
    const t = s.spill;
    s.spill += t < spill.open ? Math.min(spill.open - t, (dt * spill.open) / s.flight) : dt;
    if (t < spill.launch && s.spill >= spill.launch) audio.play(sounds.toss);
    if (s.rescue < 0 && s.spill < spill.open) track(dt);
    if (t < spill.open && s.spill >= spill.open) {
      scanIn = 0;
      audio.play(sounds.tumble);
    }
    if (s.rescue < 0 && s.quota && s.caught < handful && s.spill >= spill.open && s.spill < spill.set) {
      scanIn -= dt;
      if (scanIn <= 0) {
        scanIn = 0.1;
        trap();
      }
    }
    if (s.spill >= spill.end + spill.open - s.flight) {
      s.spill = -1;
      s.wait = config.restSeconds;
    }
  }

  function release() {
    // Give the first few people room to run out in sequence, then let
    // large groups stream through.
    const elapsed = s.rescue - rubble;
    const due = 1 + Math.floor(5 * Math.min(1, elapsed) + 18 * Math.max(0, elapsed - 1));
    if (s.returned >= due) return;
    // Round-robin among the impact sites so the whole road comes to life.
    for (let i = 0; i < sites.length && !s[sites[s.nextSite].total]; i++) s.nextSite = (s.nextSite + 1) % sites.length;
    const index = s.nextSite;
    const site = sites[index],
      holds = site.holds;
    s.nextSite = (s.nextSite + 1) % sites.length;
    const stations = ctx.read.stations;
    for (let slot = 0; slot < holds.length; slot++) {
      const key = holds[slot];
      if (!s[key]) continue;
      const fare = stations[slot].ringsPerWalker;
      const unit = fare.compareToNumber(1) < 0 ? '1' : fare.toIntegerString();
      // Remove the frozen pose only once its walker has a place on the road.
      const pose = frozen.next(index);
      const sent = gameplay.spawnWalkers(slot, 1, unit, pose?.x ?? s[site.x], pose?.z ?? s[site.z]);
      // If the pavement is full, keep the unpaid remainder in the manifest.
      s[key] -= sent;
      s[site.total] -= sent;
      s.captured -= sent;
      s.returned += sent;
      if (sent) frozen.thaw(index);
      break;
    }
  }

  function rescue(dt: number) {
    const t = s.rescue;
    s.rescue += dt;
    if (t < 1.49 && s.rescue >= 1.49) audio.play(sounds.water);
    if (t < collapse && s.rescue >= collapse && s.captured) audio.play(sounds.tumble);
    if (t < rubble && s.rescue >= rubble && s.captured) audio.cheer();
    if (s.rescue >= rubble && s.captured) {
      release();
      if (s.captured) s.wake = Math.max(s.wake, s.rescue + 0.1);
    }
    if (t < s.wake && s.rescue >= s.wake) audio.play(sounds.rise);
    if (s.rescue >= s.wake + reform) {
      for (const site of sites) {
        delete s[site.x];
        delete s[site.z];
      }
      s.rescue = -1;
      s.round++;
      s.wait = config.restSeconds;
    }
  }

  return {
    resume,
    update(seconds: number) {
      while (seconds > 0) {
        // Close the offer as soon as the receipt arrives.
        if (s.rescue < 0 && gameplay.takeAction()) {
          s.pending = 1;
          gameplay.offer();
        }
        if (s.pending) {
          s.pending = 0;
          s.rescue = s.arrivals = s.returned = s.quota = 0;
          s.wake = rubble + config.protectionSeconds;
        }
        const dt = Math.min(0.05, seconds);
        s.time += dt;
        // An airborne shot may finish splashing but the receipt stops catches immediately.
        if (s.spill >= 0) flow(dt);
        if (s.rescue >= 0) rescue(dt);
        else if (s.spill < 0) erupt(dt);
        seconds -= dt;
      }
    },
  };
}
