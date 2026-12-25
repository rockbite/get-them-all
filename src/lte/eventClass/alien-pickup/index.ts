import type { SynthTone } from '../../../audio/CueCatalog';
import type { EventClassContext } from '../EventClass';
import type { PackageAction } from '../PackageGameplay';
import { LightPools } from './LightPools';
import { Airfield } from './Airfield';
import { approachSeconds, beamRadius, departureSeconds, flightOffset, liftSeconds, passSeconds } from './flight';
import { Saucer } from './Saucer';

const sounds = {
  lock: [
    { waveform: 'sine', fromHz: 360, toHz: 590, decayMs: 180, gain: 0.045, delayMs: 0 },
    { waveform: 'sine', fromHz: 490, toHz: 820, decayMs: 220, gain: 0.037, delayMs: 145 },
  ],
  lift: [{ waveform: 'triangle', fromHz: 215, toHz: 1240, attackMs: 70, decayMs: 520, gain: 0.033, delayMs: 0 }],
  decoy: [
    { waveform: 'sine', fromHz: 135, toHz: 580, decayMs: 510, gain: 0.031, delayMs: 0 },
    { waveform: 'triangle', fromHz: 360, toHz: 87, decayMs: 360, gain: 0.022, delayMs: 920 },
    { waveform: 'sine', fromHz: 95, toHz: 164, decayMs: 500, gain: 0.036, delayMs: 1050 },
    { waveform: 'sine', fromHz: 164, toHz: 72, decayMs: 450, gain: 0.036, delayMs: 1410 },
    { waveform: 'triangle', fromHz: 172, toHz: 1170, attackMs: 90, decayMs: 820, gain: 0.021, delayMs: 1980 },
  ],
} as const satisfies Record<string, readonly SynthTone[]>;

const passengersPerPickup = 8;
const holds = ['hold0', 'hold1', 'hold2', 'hold3', 'hold4'];
const rescueLine = 'Free {count} passengers. Safe for 5 min.';

function createEncounter(ctx: EventClassContext, hitTest: PackageAction['hitTest']) {
  const { gameplay, scene, audio } = ctx;
  const { state: s } = gameplay;
  const { gate, approachAxis: axis } = scene;
  const target = { x: 0, z: 0 };
  let scanIn = 0;

  function offer() {
    gameplay.offer({
      title: 'Launch the decoy',
      description: rescueLine,
      count: {
        singular: 'Free {count} passenger. Safe for 5 min.',
        other: rescueLine,
        value: () => s.captured,
        color: 0x613ebb,
        bold: true,
      },
      videoDismissed: 'Finish the video to launch the decoy.',
      instance: s.round,
      useActionArt: true,
      icon: [],
      hitTest,
    });
  }

  // Aim toward the open runway, even when the preceding pass ended near a station.
  function runway() {
    const depth = gate.radius + 7;
    target.x = gate.offsetX + axis.x * depth;
    target.z = gate.offsetZ + axis.z * depth;
  }

  function findTarget() {
    if (!gameplay.targetWalker(target, true)) return false;
    return (target.x - gate.offsetX) * axis.x + (target.z - gate.offsetZ) * axis.z >= gate.radius + .45;
  }

  function resume() {
    if (!s.round) {
      Object.assign(s, {
        round: 1,
        time: 0,
        lock: 0,
        depart: 0,
        recall: 0,
        wait: 6,
        protectedLeft: 0,
        escape: 0,
        arrivals: 0,
        quota: 0,
        captured: 0,
        rescued: 0,
        returned: 0,
        pickup0: -10,
        pickup1: -10,
        pickup2: -10,
      });
      runway();
      s.x = target.x;
      s.z = target.z;
    }
    // The host excludes reconstructed trips and our own rescue waves from this callback.
    gameplay.passengers.onArrival(() => {
      if (!s.protectedLeft && ++s.arrivals === passengersPerPickup) {
        s.arrivals = 0;
        s.quota++;
      }
      return null;
    });
    if (!s.protectedLeft && s.captured) offer();
  }

  function rescue() {
    // When the ship is away, the balloon lures it back to the clear runway.
    // Reverse an in-progress departure from its current point, without a jump.
    s.recall = flightOffset(s);
    if (s.recall === 1) {
      runway();
      s.x = target.x;
      s.z = target.z;
    }
    s.depart = 0;
    s.protectedLeft = 300;
    s.escape = 0;
    s.rescued = s.captured;
    s.returned = s.captured = s.lock = s.quota = s.arrivals = 0;
    gameplay.offer();
    audio.play(sounds.decoy);
  }

  function release() {
    // Return the whole manifest over a short burst. If the pavement is full, keep
    // the unsent riders in the save and retry as soon as there's space.
    if (s.returned >= s.rescued || s.escape < 1.67) return;
    const waves = Math.min(7, 1 + Math.floor((s.escape - 1.67) / 0.13));
    let due = Math.min(96, Math.ceil((s.rescued * waves) / 7) - s.returned);
    if (due <= 0) return;
    for (let slot = 0; slot < holds.length && due > 0; slot++) {
      const key = holds[slot];
      if (!s[key]) continue;
      const count = Math.min(s[key], due);
      // The original fare left the ledger on pickup. Rebook at this station's
      // current fare. As with a normal arrival, only the gate actually pays.
      const fare = ctx.read.stations[slot].ringsPerWalker;
      // A two-ring opening trip can contain six walkers. Never rescue a zero-fare rider.
      const unit = fare.compareToNumber(1) < 0 ? '1' : fare.toIntegerString();
      const spread = ((s.returned % 3) - 1) * 0.68;
      const sent = gameplay.spawnWalkers(
        slot,
        count,
        unit,
        s.x + axis.z * spread + axis.x * 0.55,
        s.z - axis.x * spread + axis.z * 0.55
      );
      s[key] -= sent;
      s.returned += sent;
      due -= sent;
      if (sent < count) break;
    }
  }

  function waitForPass(dt: number) {
    s.depart = Math.max(0, s.depart - dt);
    s.wait = Math.max(0, s.wait - dt);
    if (s.wait || !s.quota || gameplay.passengers.available <= 2) return;
    // Searching the crowd is linear. Stay offstage until a walking rider is eligible.
    scanIn -= dt;
    if (scanIn > 0) return;
    scanIn = .12;
    runway();
    if (!findTarget()) return;
    s.x = target.x;
    s.z = target.z;
    s.lock = passSeconds;
    s.next = approachSeconds + .12;
    s.attempt = 0;
    s.lastLift = -10;
    audio.play(sounds.lock);
  }

  function track(dt: number) {
    scanIn -= dt;
    if (scanIn <= 0) {
      scanIn = .1;
      target.x = s.x;
      target.z = s.z;
      if (!findTarget()) {
        target.x = s.x;
        target.z = s.z;
      }
    }
    const dx = target.x - s.x, dz = target.z - s.z;
    // Follow a running group during the fly-in without snapping to a distant exit.
    const step = Math.min(1, (7.6 * dt) / Math.max(.001, Math.hypot(dx, dz)));
    s.x += dx * step;
    s.z += dz * step;
  }

  const before = new Array<number>(holds.length);
  function abduct(dt: number) {
    s.lock = Math.max(0, s.lock - dt);
    if (s.lock > passSeconds - approachSeconds) track(dt);
    if (s.attempt < 3) s.next -= dt;
    if (s.attempt < 3 && s.next <= 0) {
      const i = s.attempt++;
      s.next += 0.54;
      const limit = Math.min(Math.ceil(s.quota / (3 - i)), gameplay.passengers.available - 2);
      if (limit > 0) {
        // hitWalkers is synchronous and only targets walking passengers. The
        // change in each station's unpaid headcount identifies its passengers.
        const stations = ctx.read.stations;
        for (let j = 0; j < holds.length; j++) before[j] = stations[j].unpaidWalkers;
        const hits = gameplay.hitWalkers(s.x, s.z, s.x, s.z, beamRadius, limit);
        if (hits) {
          const after = ctx.read.stations;
          for (let j = 0; j < holds.length; j++) {
            const key = holds[j];
            s[key] = (s[key] ?? 0) + before[j] - after[j].unpaidWalkers;
          }
          s['pickup' + i] = s.lastLift = s.time;
          s.quota -= hits;
          s.captured += hits;
          if (s.captured === hits) offer();
          audio.play(sounds.lift);
        }
      }
    }
    // Unused opportunities expire. A missed pass never taxes a later crowd.
    const done = !s.quota || s.attempt === 3 || gameplay.passengers.available <= 2;
    if (!s.lock || (done && s.lock <= passSeconds - approachSeconds && s.time - s.lastLift >= liftSeconds)) {
      s.wait = 4 + s.lock;
      s.depart = departureSeconds;
      s.lock = s.quota = 0;
    }
  }

  return {
    resume,
    update(seconds: number) {
      if (!s.protectedLeft && gameplay.takeAction()) rescue();
      while (seconds > 0) {
        if (s.protectedLeft > 0) {
          const dt = Math.min(seconds, s.protectedLeft);
          s.escape += dt;
          s.time += dt;
          seconds -= dt;
          s.protectedLeft -= dt;
          release();
          if (!s.protectedLeft && s.returned < s.rescued) {
            s.protectedLeft = 0.1;
            break;
          }
          if (!s.protectedLeft) {
            s.round++;
            s.time = 0;
            s.pickup0 = s.pickup1 = s.pickup2 = -10;
            s.wait = 6;
            runway();
            s.x = target.x;
            s.z = target.z;
          }
        } else {
          const dt = Math.min(0.1, seconds);
          s.time += dt;
          if (s.lock > 0) abduct(dt);
          else waitForPass(dt);
          seconds -= dt;
        }
      }
    },
  };
}

export function createEvent(ctx: EventClassContext) {
  const pools = new LightPools(ctx.scene);
  const { saucer, airfield } = ctx.scene.buildParts(() => ({
    saucer: new Saucer(ctx.scene, pools),
    airfield: new Airfield(ctx.scene, pools, (slot) => ctx.read.stations[slot].state === 'locked'),
  }));
  pools.build();
  const encounter = createEncounter(ctx, (ray) => saucer.hit(ray));
  function draw() {
    const { state } = ctx.gameplay;
    airfield.update(state.time);
    saucer.pose(state);
    pools.update();
  }
  function start() {
    encounter.resume();
    draw();
  }
  return {
    audioPreviews: sounds,
    onStart: start,
    onResume: start,
    update(dt: number) {
      encounter.update(dt);
      draw();
    },
    onEnd() {
      ctx.gameplay.passengers.onArrival(null);
      ctx.gameplay.offer();
    },
    dispose() {
      ctx.gameplay.passengers.onArrival(null);
      airfield.dispose();
    },
  };
}
