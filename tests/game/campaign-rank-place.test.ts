import assert from 'node:assert/strict';
import test from 'node:test';
import { CampaignRanks } from '../../src/accounts/CampaignRanks';
import type { LteHttp } from '../../src/lte/net/LteHttp';

Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
Object.assign(globalThis, { document: { hidden: false } });

function ranks(places: Record<string, number | undefined>, unlocked = () => true) {
  const reads: string[] = [];
  const http = {
    currentPlayerId: 'me',
    request: async () => ({ playerId: 'me', entries: [] }),
    account: async (method: string, path: string) => {
      if (method !== 'GET') return;
      const tab = new URLSearchParams(path.split('?')[1]).get('tab')!;
      reads.push(tab);
      const place = places[tab];
      return { entries: [], snapshot: 's', next: null, self: place === undefined ? undefined : { id: 'me', place, level: 4, name: 'Me', avatar: 'a' } };
    },
  } as unknown as LteHttp;
  const progress = { location: 0, levelIndex: 3, stations: [1], revision: 1 };
  return { board: new CampaignRanks(http, () => unlocked() ? progress : undefined, async () => {}), reads };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test('the HUD tile learns the place on the opening tab and rereads it only every ten minutes', async () => {
  const { board, reads } = ranks({ location: 12, global: 340 });
  assert.equal(board.place, undefined);
  board.refreshPlace(1000);
  board.refreshPlace(1000);
  await settle();
  assert.equal(board.place, 12);
  assert.deepEqual(reads, ['location'], 'one read, of the tab the leaderboard opens on');
  board.refreshPlace(Date.now() + 9 * 60_000);
  await settle();
  assert.equal(reads.length, 1);
  board.refreshPlace(Date.now() + 11 * 60_000);
  await settle();
  assert.equal(reads.length, 2);
});

test('opening the leaderboard updates the place, and other tabs or later pages leave it alone', async () => {
  const places: Record<string, number | undefined> = { location: 12, global: 340 };
  const { board } = ranks(places);
  await board.page(0, undefined, 'global');
  assert.equal(board.place, undefined);
  await board.page(0, undefined, 'location');
  assert.equal(board.place, 12);
  places.location = 9;
  await board.page(25, 's', 'location');
  assert.equal(board.place, 12);
  await board.page(0, undefined, 'location');
  assert.equal(board.place, 9);
  places.location = undefined;
  await board.page(0, undefined, 'location');
  assert.equal(board.place, undefined, 'the pill leaves when the player is no longer ranked');
});

test('no standings are read before the leaderboard unlocks, while offline or while the game is hidden', async () => {
  let unlocked = false;
  const { board, reads } = ranks({ location: 3 }, () => unlocked);
  board.refreshPlace(1000);
  unlocked = true;
  (globalThis.document as { hidden: boolean }).hidden = true;
  board.refreshPlace(1000);
  (globalThis.document as { hidden: boolean }).hidden = false;
  (globalThis.navigator as { onLine: boolean }).onLine = false;
  board.refreshPlace(1000);
  await settle();
  assert.deepEqual(reads, []);
  (globalThis.navigator as { onLine: boolean }).onLine = true;
  board.refreshPlace(1000);
  await settle();
  assert.equal(board.place, 3);
});

test('backup revisions alone do not publish progress, and changes use the latest revision', async () => {
  const reports: {revision:number; country?:string}[] = [];
  const progress = { location:0, levelIndex:0, stations:[1], revision:1, country:'AM' };
  let available = true, fail = false;
  const http = {
    currentPlayerId: 'first',
    async account(method:string, path:string, body:typeof progress) {
      if (method === 'GET') return { entries:[] };
      assert.equal(path,'/campaign-progress');
      reports.push({revision:body.revision,country:body.country});
      if (fail) throw Error('offline');
    },
  };
  const board = new CampaignRanks(http as unknown as LteHttp,()=>available ? progress : undefined,async()=>{});
  await board.page(0);
  progress.revision++;
  await board.page(0);
  assert.equal(reports.length,1);
  progress.stations[0]++;
  fail = true;
  await board.page(0);
  fail = false;
  progress.revision++;
  await board.page(0);
  assert.deepEqual(reports.map(r=>r.revision),[1,2,3]);
  progress.country = 'US';
  await board.page(0);
  assert.equal(reports.at(-1)?.country,'US');
  http.currentPlayerId = 'second';
  await board.page(0);
  available = false;
  await board.page(0);
  available = true;
  await board.page(0);
  assert.equal(reports.length,6);
});
