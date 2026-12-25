import { maxDrawnVoices, readDrawnVoice, type DrawnVoice, type VoiceLibrary } from './VoiceDrawing';

/** A loaded voice keeps its identity through renames, undo and repeated saves. */
export function storeVoiceDraft(library: VoiceLibrary, draft: DrawnVoice, editingId?: number) {
  const voice = readDrawnVoice(draft);
  if (editingId !== undefined) {
    const index = library.voices.findIndex(entry => entry.id === editingId);
    if (index < 0) throw Error('This voice was removed. Select a library voice or choose New.');
    voice.id = editingId;
    library.voices[index] = voice;
  } else {
    if (library.voices.length >= maxDrawnVoices) throw Error('Library full (48). Delete a voice first.');
    voice.id = Math.max(voice.id, ...library.voices.map(entry => entry.id + 1));
    library.voices.push(voice);
  }
  return readDrawnVoice(voice);
}
