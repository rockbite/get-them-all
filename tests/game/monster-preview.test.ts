import assert from 'node:assert/strict';
import test from 'node:test';
import { monsterAudioPreviewSave } from '../../src/debug/MonsterAudioPreview';
import { beginVenue } from '../../src/game/session/beginVenue';

test('Godzilla playground restages its own save and leaves the campaign untouched', () => {
  const original = 'original campaign save';
  const rows = new Map([['get-them-out:player',original]]);
  const storage = { getItem:(key:string)=>rows.get(key)??null,
    setItem:(key:string,value:string)=>{rows.set(key,value);} } as Storage;
  const save = monsterAudioPreviewSave(storage), data = save.load();
  Object.assign(data,beginVenue(3,0));
  data.savedAt = Date.now()-3600000;
  data.rings = '1e10'; data.levelIndex = 3;
  save.write(data);
  const fresh = monsterAudioPreviewSave(storage).load();
  assert.equal(rows.get('get-them-out:player'),original);
  assert.equal(fresh.levelIndex,0); assert.equal(fresh.rings,'0');
  assert.ok(fresh.savedAt>Date.now()-1000);
  assert.equal(fresh.offlineOffer,undefined);
  assert.equal(fresh.managerIntroPending,false);
});
