import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { PackageFiles, chunkSize, type ByteRange } from '../../src/lte/content/PackageFiles';

function fixture() {
  const data = Uint8Array.from({length: 2 * chunkSize + 13}, (_, i) => i % 251);
  const stamp = { bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') };
  const map = new Map<string, Uint8Array>();
  const store = {
    get: async (key: string) => map.get(key),
    put: async (key: string, bytes: Uint8Array) => { map.set(key, bytes.slice()); },
    delete: async (key: string) => { map.delete(key); },
    keys: async () => [...map.keys()],
  };
  return {data, stamp, store, map, key:'skin/test@1/actor.glb#' + stamp.sha256,
    read: (r?: ByteRange) => Promise.resolve(r ? data.slice(r.start, r.end + 1) : data)};
}

test('resume after process loss, repair damaged completed files and reopen offline', async () => {
  const {data, stamp, key, store, map, read} = fixture();
  const first = new PackageFiles(store);
  await assert.rejects(first.get(key, stamp, r => {
    if (r!.start) throw Error('disconnect');
    return read(r);
  }), /disconnect/);
  assert.ok(!map.has(key));
  const starts: number[] = [];
  const progress: number[] = [];
  await new PackageFiles(store).get(key, stamp, r => {
    starts.push(r!.start);
    return read(r);
  }, (_, delta) => progress.push(delta));
  assert.deepEqual(starts, [chunkSize, 2 * chunkSize]);
  assert.equal(progress.reduce((a,b) => a+b), data.length - chunkSize);
  assert.deepEqual([...map.keys()], [key]);
  const offline = async () => { throw Error('offline'); };
  assert.deepEqual(await new PackageFiles(store).get(key, stamp, offline), data);
  map.get(key)![0] ^= 1;
  await assert.rejects(new PackageFiles(store).get(key, stamp, offline), /offline/);
  assert.deepEqual(await new PackageFiles(store).get(key, stamp, read), data);
});

test('a bad checkpoint cannot install and retry discards the bad range', async () => {
  const {data, stamp, key, store, map, read} = fixture();
  map.set(key + '/part/0', new Uint8Array(chunkSize));
  const files = new PackageFiles(store);
  await assert.rejects(files.get(key, stamp, read), /Hash mismatch/);
  assert.equal(map.size, 0);
  assert.deepEqual(await files.get(key, stamp, read), data);
});

test('shared transfers preserve independent cancellation and accept verified full-body fallback', async () => {
  const {data, stamp, key, store, map} = fixture();
  const files = new PackageFiles(store), abort = new AbortController();
  let calls = 0;
  const read = async () => { calls++; return data; };
  const first = files.get(key, stamp, read, undefined, abort.signal);
  const second = files.get(key, stamp, read);
  abort.abort();
  assert.deepEqual(await second, data);
  await first;
  assert.equal(calls, 1);
  assert.deepEqual([...map.keys()], [key]);
});

test('Flash Freeze installs as a data-only package and verifies every dependency offline', async () => {
  const { readFile } = await import('node:fs/promises');
  const { EventContentLoader } = await import('../../src/lte/content/EventContentLoader');
  const { clientCatalog } = await import('../../src/lte/content/clientCatalog');
  const root = new URL('../../backend/lte/', import.meta.url);
  const ledger: {entries: import('../../src/lte/content/types').PublishedEntry[]} =
    JSON.parse(await readFile(new URL('published.json',root),'utf8'));
  const ref = (id: string, version: number) => ledger.entries.find(e=>e.id === id && e.version === version)!;
  const refs = {skin:ref('flash-freeze',1),balance:ref('tpb-b2',2),rewardPack:ref('gems-and-boxes-a',1)};
  let requests = 0, offline = false;
  async function file(path: string, range?: ByteRange) {
    if (offline) throw Error('offline');
    requests++;
    const bytes = await readFile(new URL(path,root));
    return range ? bytes.subarray(range.start, range.end + 1) : bytes;
  }
  const source = {
    doc: (_kind: string, id: string, v: number, range?: ByteRange) => file(ref(id,v).file, range),
    asset: (id: string, v: number, name: string, range?: ByteRange) => file('skins/' + id + '/' + v + '/' + name, range),
  };
  const {store,map} = fixture();
  const loader = () => new EventContentLoader(source,store,clientCatalog,200);
  let ready = 0, total = 0;
  const first = await loader().install(refs, p => {ready=p.received; total=p.total;});
  assert.equal(first.skin.name, 'Flash Freeze');
  assert.equal(first.installed.factory, undefined);
  assert.ok(total > refs.balance.bytes && ready === total);
  assert.equal(map.size, 5);
  const before = requests;
  offline = true;
  const second = await loader().install(refs,p=>assert.equal(p.bytesPerSecond,0));
  assert.deepEqual(second.stages,first.stages);
  assert.equal(requests,before);
});

test('Flood selects a playable skin with the same balance and falls back only before a variant is pinned', async () => {
  const { EventContentLoader, ContentLoadError } = await import('../../src/lte/content/EventContentLoader');
  const { parseOccurrence } = await import('../../src/lte/contract/calendar');
  const { clientCatalog } = await import('../../src/lte/content/clientCatalog');
  const { store } = fixture();
  const root = new URL('../../backend/lte/', import.meta.url);
  const { readFile } = await import('node:fs/promises');
  const { entries } = JSON.parse(await readFile(new URL('published.json', root), 'utf8'));
  const ref = (id: string, version: number) => entries.find((row: {id:string;version:number}) => row.id === id && row.version === version);
  const base = ref('the-great-flood', 1);
  // A compatible data-only alternate exercises the same generic loader without a browser's module runtime.
  const raw = JSON.parse(await readFile(new URL(base.file, root), 'utf8'));
  const document = Buffer.from(JSON.stringify({...raw, version:99}));
  const playableSkin = {id:base.id, version:99, bytes:document.length, sha256:createHash('sha256').update(document).digest('hex')};
  const source = {
    async doc(_kind:string, id:string, version:number) {
      return version === 99 ? document : readFile(new URL(ref(id,version).file, root));
    },
    async asset(id:string, version:number, file:string) {
      return readFile(new URL('skins/' + id + '/' + (version === 99 ? 1 : version) + '/' + file, root));
    },
  };
  const loader = new EventContentLoader(source, store, clientCatalog, 200);
  const run = parseOccurrence({id:'occ-0032', revision:2, startsAt:'2026-12-08T18:55:00.000Z', endsAt:'2026-12-11T18:55:00.000Z',
    minClientVersion:'0.1.17', skin:base, balance:ref('idle-outpost-b3',2), rewardPack:ref('the-great-flood-managers',4)});
  const install = (occ:typeof run, pinned?: typeof run.skin) => loader.installPlayable(occ, pinned, () => {}, new AbortController().signal);
  const classic = await install(run);
  const selected = await install(parseOccurrence({...run, playableSkin}));
  assert.equal(selected.skin.version, 99);
  assert.deepEqual(selected.stages, classic.stages);
  assert.equal(selected.stages.length, 50);
  assert.deepEqual(selected.venue.stations, classic.venue.stations);
  assert.equal((await install(run, playableSkin)).skin.version, 99);
  assert.equal((await install(parseOccurrence({...run,playableSkin:{}}))).skin.version, 1);
  const incompatible = {...run, playableSkin:ref('the-great-flood',4)};
  assert.equal((await install(incompatible)).skin.version, 1);
  await assert.rejects(install(incompatible, incompatible.playableSkin), ContentLoadError);
});
