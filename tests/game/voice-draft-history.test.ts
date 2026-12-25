import assert from 'node:assert/strict';
import test from 'node:test';
import { newDrawnVoice, smoothPitchCurve } from '../../src/audio/VoiceDrawing';
import { VoiceDraftHistory } from '../../src/debug/VoiceDraftHistory';
import { moveVoiceFade } from '../../src/audio/VoiceEnvelope';

test('a completed fade drag is one undoable edit and redo restores both fade handles', () => {
  let draft = newDrawnVoice(1);
  const original = structuredClone(draft), history = new VoiceDraftHistory(draft);
  for (const at of [.1, .2, .3]) moveVoiceFade(draft, 'in', at);
  history.record(draft);
  draft = history.undo(draft)!; assert.deepEqual(draft, original);
  draft = history.redo(draft)!; assert.equal(draft.fadeIn, .3); assert.equal(draft.fadeOut, .2);
  moveVoiceFade(draft, 'out', .3); history.record(draft);
  draft = history.undo(draft)!; assert.equal(draft.fadeOut, .2);
});

test('smoothing is one undoable edit and redo restores the smoothed curve exactly', () => {
  const draft = newDrawnVoice(1);
  draft.pitch = draft.pitch.map((hz, i) => hz * (i % 2 ? 1.1 : .9));
  const original = structuredClone(draft), history = new VoiceDraftHistory(draft);
  smoothPitchCurve(draft.pitch); history.record(draft);
  const smoothed = structuredClone(draft), undone = history.undo(draft)!;
  assert.deepEqual(undone, original);
  assert.deepEqual(history.redo(undone), smoothed);
});

test('undo restores complete drawing gestures and redo restores curve, vowel timing and randomizer together', () => {
  let draft = newDrawnVoice(1);
  const history = new VoiceDraftHistory(draft);
  draft.pitch.fill(700); history.record(draft);
  draft.endVowel = 'u'; draft.transition = .7; draft.randomizer = .8; draft.pitchSemitones = -7.5; history.record(draft);
  draft = history.undo(draft)!;
  assert.equal(draft.pitch[30], 700); assert.equal(draft.endVowel, 'i'); assert.equal(draft.randomizer, .25); assert.equal(draft.pitchSemitones, 0);
  draft = history.undo(draft)!; assert.equal(draft.pitch[30], 425);
  draft = history.redo(draft)!; draft = history.redo(draft)!;
  assert.equal(draft.pitch[30], 700); assert.equal(draft.endVowel, 'u'); assert.equal(draft.transition, .7); assert.equal(draft.randomizer, .8);
  assert.equal(draft.pitchSemitones, -7.5);
});

test('an unfinished stroke can be undone, new edits clear redo, and history snapshots never share pitch arrays', () => {
  let draft = newDrawnVoice(1);
  const history = new VoiceDraftHistory(draft);
  draft.pitch[0] = 900;
  draft = history.undo(draft)!; assert.equal(draft.pitch[0], 425);
  draft.pitch[0] = 300; history.record(draft);
  assert.equal(history.redo(draft), undefined);
  draft = history.undo(draft)!; assert.equal(draft.pitch[0], 425);
  history.reset(newDrawnVoice(2)); assert.equal(history.canUndo, false);
});

test('history is bounded to fifty completed gestures', () => {
  let draft = newDrawnVoice(1);
  const history = new VoiceDraftHistory(draft);
  for (let i = 0; i < 70; i++) { draft.durationMs++; history.record(draft); }
  let count = 0;
  for (;;) { const next = history.undo(draft); if (!next) break; draft = next; count++; }
  assert.equal(count, 50);
});
