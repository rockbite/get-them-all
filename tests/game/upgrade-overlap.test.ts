import assert from 'node:assert/strict';
import test from 'node:test';
import { cues } from '../../src/audio/CueCatalog';
import { synthAudioFixture } from './synthAudioFixture';

test('a new upgrade layers over previous voices without restarting their envelopes or cutting their tails', async t => {
  const f = synthAudioFixture(t);
  await f.sound.previewCue('button'); f.endVoices();
  assert.equal(f.sound.play('upgrade'), true);
  const previous = f.context.sources.slice(1);
  const stops = previous.map(source => [...source.stops]);
  const envelopes = previous.map(source => [...source.level!.gain.events]);
  f.context.currentTime = .03;
  assert.equal(f.sound.play('upgrade'), true);
  previous.forEach((source, i) => {
    assert.deepEqual(source.stops, stops[i]);
    assert.deepEqual(source.level!.gain.events, envelopes[i]);
    assert.ok(source.stops[0]! > f.context.currentTime);
    assert.equal(source.disconnected, false);
  });
  assert.equal(f.context.sources.length, 1 + 2 * cues.upgrade.tones.length);
});

test('upgrade sequences keep overlapping through confetti and a busy SFX mix, including the maximum cue', async t => {
  const f = synthAudioFixture(t);
  await f.sound.previewCue('button'); f.endVoices();
  for (let i = 0; i < 8; i++) assert.equal(f.sound.play('questClaim'), true); // Fill the ordinary 16-voice budget.
  assert.equal(f.sound.play('confetti'), false);
  assert.equal(f.sound.play('upgrade'), true);
  assert.equal(f.sound.play('maxUpgrade'), true, 'a busy mix cannot steal the upgrade resolution');
  f.endVoices();
  for (let tick = 1; tick <= 100; tick++) {
    f.context.currentTime = tick * .03;
    for (const source of f.context.sources)
      if (!source.disconnected && source.stops[0]! <= f.context.currentTime) source.end();
    f.sound.play('confetti');
    assert.equal(f.sound.play('upgrade'), true);
    if (tick % 10 === 0) assert.equal(f.sound.play('maxUpgrade'), true);
    assert.ok([...f.context.sources, ...f.context.bufferSources].filter(source => !source.disconnected).length <= 32, 'both voice groups remain bounded');
  }
  assert.ok([...f.context.sources, ...f.context.bufferSources].every(source => source.stops.length === 1), 'natural note endings are never replaced by a voice steal');
  f.lifetime.abort();
  assert.ok(f.context.sources.filter(source => !source.disconnected).every(source => source.stops.at(-1) === undefined));
});
