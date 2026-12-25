import assert from 'node:assert/strict';
import test from 'node:test';
import { monsterPatches } from '../../src/lte/eventClass/godzilla-evacuation/MonsterAudio';
import { synthAudioFixture } from './synthAudioFixture';

test('event patches use bounded finite voices, reusable noise and silent envelope endpoints', async t => {
  const f = synthAudioFixture(t), lifetime = new AbortController();
  await f.sound.previewCue('button'); f.endVoices();
  for (const patch of Object.values(monsterPatches)) {
    const before = f.context.sources.length, noiseBefore = f.context.bufferSources.length;
    assert.equal(f.sound.eventSound(patch,.2,lifetime.signal),true);
    const sources = [...f.context.sources.slice(before),...f.context.bufferSources.slice(noiseBefore)];
    assert.equal(sources.length,patch.length);
    for (const source of sources) {
      const envelope = f.envelopeFor(source);
      assert.equal(envelope.gain.events[0].value,0);
      assert.equal(envelope.gain.events.at(-1)!.value,0);
      assert.ok(envelope.gain.events.every(e=>Number.isFinite(e.value)&&Number.isFinite(e.time)));
      assert.ok(source.stops[0]! > envelope.gain.events.at(-1)!.time);
      source.end();
      assert.equal(source.disconnected,true); assert.equal(envelope.disconnected,true);
    }
  }
  assert.equal(f.context.buffers.length,1);
});

test('event exit cancels the whole cue softly; mute/background block event audio', async t => {
  const f = synthAudioFixture(t), lifetime = new AbortController();
  await f.sound.previewCue('button'); f.endVoices();
  const before = f.context.sources.length;
  assert.equal(f.sound.eventSound(monsterPatches.roar,0,lifetime.signal),true);
  f.context.currentTime=.2; lifetime.abort();
  for (const source of [...f.context.sources.slice(before),...f.context.bufferSources]) {
    const events = f.envelopeFor(source).gain.events;
    assert.equal(events.at(-2)!.kind,'hold'); assert.equal(events.at(-1)!.value,0);
    assert.ok(source.stops.at(-1)! > events.at(-1)!.time);
  }
  assert.equal(f.sound.eventSound(monsterPatches.step,0,lifetime.signal),false);
  const active = new AbortController();
  f.mute(0); assert.equal(f.sound.eventSound(monsterPatches.step,0,active.signal),false);
  f.mute(1); f.document.hidden=true;
  assert.equal(f.sound.eventSound(monsterPatches.step,0,active.signal),false);
});

test('audio panels fade active event cues and keep explicit previews audible', async t => {
  const f = synthAudioFixture(t), lifetime = new AbortController();
  await f.sound.previewCue('button');
  f.endVoices();
  assert.equal(f.sound.eventSound(monsterPatches.step, 0, lifetime.signal), true);
  const voice = f.context.sources.at(-1)!;
  f.sound.eventSoundsSuppressed(true);
  assert.equal(f.envelopeFor(voice).gain.events.at(-1)?.value, 0);
  assert.equal(f.sound.eventSound(monsterPatches.step, 0, lifetime.signal), false);
  assert.equal(await f.sound.previewEventCue(monsterPatches.step, 'step', lifetime.signal), true);
  f.sound.eventSoundsSuppressed(false);
  assert.equal(f.sound.eventSound(monsterPatches.step, 0, lifetime.signal), true);
});
