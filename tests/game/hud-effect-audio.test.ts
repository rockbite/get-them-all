import assert from 'node:assert/strict';
import test from 'node:test';
import { playHudEffectAccent } from '../../src/audio/HudEffectAudio';
import { cues } from '../../src/audio/CueCatalog';
import { synthAudioFixture } from './synthAudioFixture';

test('upgrade icon reveal and readiness animations play their own short procedural cues', async t => {
  const f = synthAudioFixture(t);
  await f.sound.previewCue('button'); f.endVoices();
  for (const [effect, cue] of [['slot-reveal', 'slotReveal'], ['slot-ready', 'slotReady']] as const) {
    const before = f.context.sources.length;
    playHudEffectAccent(effect);
    assert.equal(f.context.sources.length - before, cues[cue].tones.length);
    assert.ok(f.context.sources.slice(before).every(source => source.stops[0]! - source.startTime! <= .15));
    playHudEffectAccent(effect);
    assert.equal(f.context.sources.length - before, cues[cue].tones.length, 'simultaneous icons share the cue cooldown');
    f.endVoices(); f.context.currentTime += 1;
  }
});

test('staggered reveals stay synchronized and existing upgrade sparkle is not double-triggered', async t => {
  const f = synthAudioFixture(t);
  await f.sound.previewCue('button'); f.endVoices();
  const count = () => f.context.sources.length + f.context.bufferSources.length;
  let before = count();
  for (let i = 0; i < 5; i++) { f.context.currentTime = i * .06; playHudEffectAccent('slot-reveal'); }
  assert.equal(count() - before, 5 * cues.slotReveal.tones.length);
  f.endVoices(); f.context.currentTime = 1; before = count();
  playHudEffectAccent('upgrade-general');
  assert.equal(count() - before, cues.confetti.tones.length);
  playHudEffectAccent('button-tap');
  assert.equal(count() - before, cues.confetti.tones.length, 'ordinary clicks keep their shared input owner');
});
