import assert from 'node:assert/strict';
import test from 'node:test';
import { maxDrawnVoices, newDrawnVoice, type VoiceLibrary } from '../../src/audio/VoiceDrawing';
import { storeVoiceDraft } from '../../src/audio/VoiceLibraryEditing';

test('renaming and repeatedly saving a loaded voice updates its stable ID without adding an entry', () => {
  const library = { voices: [newDrawnVoice(7), newDrawnVoice(12)] };
  let draft = structuredClone(library.voices[0]);
  draft.name = 'Woohoo'; draft.fadeIn = .2; draft.fadeOut = .3;
  for (let i = 0; i < 3; i++) draft = storeVoiceDraft(library, draft, 7);
  assert.equal(library.voices.length, 2);
  assert.deepEqual(library.voices.map(voice => voice.id), [7, 12]);
  assert.equal(library.voices[0].name, 'Woohoo');
  assert.equal(library.voices[0].fadeIn, .2); assert.equal(library.voices[0].fadeOut, .3);
  draft.pitch[0] = 900; assert.equal(library.voices[0].pitch[0], 425, 'the draft stays independent of the applied library entry');
});

test('names never determine identity and only an explicit new draft creates a new voice', () => {
  const library: VoiceLibrary = { voices: [newDrawnVoice(5)] };
  const draft = newDrawnVoice(5); draft.name = library.voices[0].name;
  const added = storeVoiceDraft(library, draft);
  assert.equal(added.id, 6); assert.equal(library.voices.length, 2);
  draft.name = 'Renamed'; draft.id = 99;
  assert.equal(storeVoiceDraft(library, draft, 5).id, 5, 'a loaded entry keeps its selected ID even after undoing an older draft');
  assert.deepEqual(library.voices.map(voice => voice.id), [5, 6]);
});

test('stale or invalid edits cannot silently become new sounds or change the live library', () => {
  const library = { voices: [newDrawnVoice(3)] }, before = structuredClone(library);
  assert.throws(() => storeVoiceDraft(library, newDrawnVoice(8), 8), /removed/);
  assert.throws(() => storeVoiceDraft(library, { ...newDrawnVoice(3), name: ' ' }, 3), /Name/);
  assert.deepEqual(library, before);
});

test('a full library still allows edits and renames while rejecting new entries', () => {
  const library = { voices: Array.from({ length: maxDrawnVoices }, (_, i) => newDrawnVoice(i + 1)) };
  const draft = newDrawnVoice(48); draft.name = 'Updated last voice';
  storeVoiceDraft(library, draft, 48);
  assert.equal(library.voices[47].name, draft.name);
  assert.throws(() => storeVoiceDraft(library, newDrawnVoice(49)), /full/);
  assert.equal(library.voices.length, maxDrawnVoices);
});
