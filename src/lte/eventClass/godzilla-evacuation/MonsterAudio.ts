import { Vector3 } from 'three/webgpu';
import type { EventClassContext } from '../EventClass';
import type { SynthTone } from '../../../audio/CueCatalog';
import { beamFadeEnd, beamRelease, fireStart, impactTime } from './BreathEffects';

import { fighterFormation, fighterImpactTime } from './FighterStrike';

import { monsterBeam, monsterCharge, monsterPatches } from './MonsterPatches';
export { monsterPatches } from './MonsterPatches';

/** Follow sampled animation time. Restores and debug fast-forwards never replay a backlog. */
export class MonsterAudio {
  private nextRoar = 8;
  private previous?: { breath: number; phase: number; time: number; walk: number };
  private readonly screen = new Vector3();
  constructor(private readonly ctx: EventClassContext) {}

  private panAt(point: Vector3, spread = 0) {
    this.screen.copy(point).project(this.ctx.scene.camera);
    return Math.max(-.75, Math.min(.75, this.screen.x * .65 + spread));
  }

  flee(count: number, building: Vector3) {
    if (count > 0) this.ctx.audio.cheer(this.panAt(building, (Math.random() - .5) * .24));
  }

  update(dt: number, breath: number, phase: number, time: number, walk: number, walkLength: number, position: Vector3, target: Vector3) {
    const before = this.previous;
    this.previous = { breath, phase, time, walk };
    if (!before || dt <= 0 || dt > .25) return;
    const pan = this.panAt(position);
    const play = (patch: readonly SynthTone[], atPan = pan, vary = true, cue = Object.keys(monsterPatches).find(key => monsterPatches[key as keyof typeof monsterPatches] === patch)) => {
      const pitch = vary ? 2 ** ((Math.random()-.5)*.6/12) : 1;
      this.ctx.audio.play(patch.map(t => ({ ...t, fromHz: t.fromHz*pitch, toHz: t.toHz*pitch })), atPan, cue);
    };
    if (breath >= 0) {
      const crossed = (marker: number) => before.breath < marker && breath >= marker;
      if (phase === 0 && crossed(.04)) play(monsterPatches.roar);
      if (phase === 1 && crossed(.04) && time >= this.nextRoar) {
        play(monsterPatches.roar);
        this.nextRoar = time + 12 + Math.random()*9;
      }
      // Short overlapping pulses follow even the opening's stretched charge hold.
      for (const marker of [.3,.65,1,1.35,1.65,1.85,2.1,2.35,2.55]) {
        if (!crossed(marker)) continue;
        const hz = 170 + marker*235;
        play(monsterCharge(hz), pan, false, 'charge');
      }
      if (crossed(fireStart) && breath < beamFadeEnd) {
        // The opening runs twice as fast until impact; the rest is at clip speed.
        const remaining = (marker: number) => Math.max(0, marker - breath
          - (phase === 0 ? Math.max(0, impactTime - breath) * .5 : 0));
        const releaseMs = remaining(beamRelease) * 1000;
        const endMs = remaining(beamFadeEnd) * 1000;
        play(monsterBeam(releaseMs, endMs), pan, false, 'beam');
      }
      if (crossed(impactTime)) play(monsterPatches.impact, this.panAt(target));
    }
    if (phase === 1 && before.phase !== 1) this.nextRoar = 3 + Math.random()*7;
    if (phase === 2) {
      const previousTime = before.phase === phase ? before.time : -1;
      if (previousTime < 0) play(monsterPatches.fanfare, 0, false);
      for (const { side, lag } of fighterFormation) {
        // Each engine swells toward the camera and falls in pitch on the way out.
        if (previousTime < lag && time >= lag) play(monsterPatches.jets, -.28 + side*.23);
        const hit = fighterImpactTime + lag;
        if (previousTime < hit && time >= hit)
          play(monsterPatches.bomb, Math.max(-.75, Math.min(.75, pan + side*.24)));
      }
      if (previousTime < 2.45 && time >= 2.45) play(monsterPatches.retreat);
    }
    if (breath < .15 && before.phase === phase) {
      const a = before.walk/walkLength, b = walk/walkLength;
      // Measured from Heavy walk's foot heights: right at half-cycle, left at the wrap.
      for (const plant of [0,.5]) {
        const crossed = b >= a ? a < plant && b >= plant : a < plant || b >= plant;
        if (crossed) play(monsterPatches.step);
      }
    }
  }
}
