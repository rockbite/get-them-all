import assert from 'node:assert/strict';
import test from 'node:test';
import { CollectReadyCue } from '../../src/audio/CollectReadyCue';
import { synthAudioFixture } from './synthAudioFixture';

test('Collect appearing chimes once per quest, including ready replacements, without repeating on redraw', () => {
  const cue = new CollectReadyCue(), run = {}, quests = [{ id: 'a' }, { id: 'b' }];
  assert.equal(cue.update(run, quests, 0, 3), false);
  assert.equal(cue.update(run, quests, 1, 3), true);
  assert.equal(cue.update(run, quests, 1, 3), false);
  assert.equal(cue.update(run, [{ id: 'a' }, { id: 'b' }], 1, 3), false, 'language and layout rebuilds retain quest identity');
  assert.equal(cue.update(run, quests, 3, 3), true);
  assert.equal(cue.update(run, [{ id: 'c' }, quests[1]], 3, 3), true, 'an already-ready replacement is a new Collect button');
  assert.equal(cue.update(run, [{ id: 'c' }, quests[1]], 3, 3), false);
});

test('restored rewards stay silent and new rewards wait until uncovered and revealed', () => {
  const cue = new CollectReadyCue(), run = {}, quests = [{ id: 'restored' }, { id: 'new' }];
  assert.equal(cue.update(run, quests, 1, 0), false);
  assert.equal(cue.update(run, quests, 1, 3), false);
  assert.equal(cue.update(run, quests, 3, 0), false, 'a covering panel defers the announcement');
  assert.equal(cue.update(run, quests, 3, 1), false, 'a replacement card must finish revealing before it chimes');
  assert.equal(cue.update(run, quests, 3, 3), true);
  assert.equal(cue.update({}, quests, 3, 3), false, 'a newly restored venue does not replay ready rewards');
});

test('simultaneous rewards produce one announcement and cancelled readiness does not leave a queued chime', () => {
  const cue = new CollectReadyCue(), run = {}, quests = [{ id: 'a' }, { id: 'b' }];
  cue.update(run, quests, 0, 0);
  assert.equal(cue.update(run, quests, 3, 0), false);
  assert.equal(cue.update(run, quests, 0, 3), false);
  assert.equal(cue.update(run, quests, 3, 3), true);
  assert.equal(cue.update(run, quests, 3, 3), false);
});

test('Collect readiness fits beside the Finish phrase even with full rewards and upgrades', async t => {
  const f = synthAudioFixture(t);
  await f.sound.previewCue('button'); f.endVoices();
  for (let i = 0; i < 8; i++) assert.equal(f.sound.play('questClaim'), true);
  for (let i = 0; i < 8; i++) assert.equal(f.sound.play('upgrade'), true);
  assert.equal(f.sound.play('slotReady'), true);
  assert.equal(f.sound.play('finish'), true, 'the short Collect chime leaves room for the full Finish announcement');
});
