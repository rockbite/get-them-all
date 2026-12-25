import assert from 'node:assert/strict';
import test from 'node:test';
import { musicBlockSteps, musicTracks } from '../../src/audio/MusicBlocks';
import { monsterIntroSixteenth, monsterIntroStep, monsterMusicMix, monsterMusicStep } from '../../src/audio/MonsterScore';

function block(position: number, progress: number) {
  return Array.from({ length: musicBlockSteps }, (_, i) => monsterMusicStep(position * musicBlockSteps + i, progress));
}

test('Godzilla block order moves the entire arrangement and each block builds with progress', t => {
  const order = [...monsterMusicMix.order];
  t.after(() => { monsterMusicMix.order = order; });
  const complete = order.map((_, i) => block(i, 1));
  const hooks = new Set<string>();
  for (const [i, bars] of complete.entries()) {
    const sparse = block(i, 0);
    hooks.add(JSON.stringify(sparse.slice(0, 32).map(step => step.filter(note => note.track === 'melody'))));
    assert.deepEqual(new Set(bars.flat().map(note => note.track)), new Set(musicTracks));
    assert.ok(sparse.flat().length < bars.flat().length);
  }
  assert.equal(hooks.size, 8);
  monsterMusicMix.order.reverse();
  for (let i = 0; i < order.length; i++) assert.deepEqual(block(i, 1), complete[order.length - i - 1]);
});

test('the opening scores the destruction and rings across the live six-second handoff', () => {
  const hit = Math.round(2.67 / monsterIntroSixteenth);
  assert.deepEqual(monsterIntroStep(hit - 1), []);
  const attack = monsterIntroStep(hit);
  assert.ok(attack.some(note => note.part === 'kick') && attack.some(note => note.part === 'bass'));
  const steps = 6 / monsterIntroSixteenth;
  const bridges = Array.from({ length: steps }, (_, i) => monsterIntroStep(i).some(note =>
    note.part === 'pad' && i + note.beats * 4 > steps));
  assert.ok(bridges.some(Boolean));
  assert.ok(monsterMusicStep(0, 0).some(note => note.part === 'bass'));
});
