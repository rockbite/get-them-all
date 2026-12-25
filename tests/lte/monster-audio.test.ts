import assert from 'node:assert/strict';
import test from 'node:test';
import { OrthographicCamera, Vector3 } from 'three/webgpu';
import { MonsterAudio } from '../../src/lte/eventClass/godzilla-evacuation/MonsterAudio';
import type { EventClassContext } from '../../src/lte/eventClass/EventClass';
import type { SynthTone } from '../../src/audio/CueCatalog';

function fixture() {
  const calls: { cue?: string; tones: readonly SynthTone[]; pan?: number }[] = [];
  const camera = new OrthographicCamera(-10,10,10,-10,.1,100);
  camera.position.set(0,10,10); camera.lookAt(0,0,0); camera.updateMatrixWorld();
  const audio = new MonsterAudio({ scene:{camera}, audio:{play(tones, pan, cue) { calls.push({ tones, pan, cue }); return true; }} } as EventClassContext);
  let time = 0, walk = 0;
  const step = (breath: number, phase = 0, dt = .016, phaseTime?: number) => {
    time = phaseTime ?? time+dt; walk = (walk+dt)%2.8;
    audio.update(dt,breath,phase,time,walk,2.8,new Vector3(-4,0,0),new Vector3(6,0,0));
  };
  return {calls,step};
}

test('monster sounds cross animation markers once; restore and seek are silent', () => {
  const f = fixture();
  f.step(-1,0,0); f.step(.05);
  assert.equal(f.calls.length,1); assert.equal(f.calls[0].cue,'roar');
  f.step(.05,0,0); assert.equal(f.calls.length,1);
  f.step(2.64);
  assert.equal(f.calls.at(-1)!.cue,'beam');
  assert.ok(f.calls.at(-1)!.pan! < 0, 'the stream originates at the monster');
  const beam = f.calls.at(-1)!.tones;
  assert.ok(beam.every(t => t.linearRelease && Math.abs((t.attackMs ?? 0) + (t.holdMs ?? 0)
    + t.decayMs - (4.73 - 2.64 - (2.79 - 2.64) / 2) * 1000) < 1e-6));
  f.step(2.8); assert.equal(f.calls.at(-1)!.cue,'impact');
  assert.ok(f.calls.at(-1)!.pan! > 0, 'debris sounds at the target');
  const count = f.calls.length;
  f.step(-1,1,210); f.step(3,1,0); f.step(3.016,1);
  assert.equal(f.calls.length,count,'resume in an existing beam does not replay its start or impact');
});

test('fighter flight, three staggered impacts and retreat reaction follow the strike clock', () => {
  const f = fixture(); f.step(-1,1,0);
  f.step(-1,2,.016,.016);
  assert.equal(f.calls[0].cue,'fanfare');
  for (let time = .032; time < 5.5; time += .016) f.step(-1,2,.016,time);
  for (const [cue, count] of Object.entries({ jets:3, fanfare:1, bomb:3, retreat:1 }))
    assert.equal(f.calls.filter(c => c.cue === cue).length, count, cue);
});

test('the walking loop emits one footfall at each half-cycle and wrap', () => {
  const f = fixture(); f.step(-1,1,0);
  for (let i=0;i<177;i++) f.step(-1,1);
  assert.equal(f.calls.length,2);
  assert.ok(f.calls.every(c=>c.cue === 'step'));
});
