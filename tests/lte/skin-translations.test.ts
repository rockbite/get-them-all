import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { parseOccurrence } from '../../src/lte/contract/calendar';
import { clientCatalog } from '../../src/lte/content/clientCatalog';
import { EventContentLoader } from '../../src/lte/content/EventContentLoader';
import type { ByteRange } from '../../src/lte/content/PackageFiles';
import { skinHeading } from '../../src/lte/content/skinCopy';
import { skinName, skinDescription, castName, packageText } from '../../src/lte/content/skinText';
import { eventPalette } from '../../src/lte/content/eventPalette';
import legacyColors from '../../src/lte/content/legacySleepingColors.json';
import published from '../../backend/lte/published.json';
import { readSkin } from '../../src/lte/content/readSkin';
import { validateSkin } from '../../src/lte/content/validate';
import { setLocale } from '../../src/localization';

const root = new URL('../../backend/lte/', import.meta.url);

test('localized skin headings reach the calendar; the installed documents resolve cast and action copy offline', async () => {
  const bytes = new Map<string, Uint8Array>();
  let offline = false;
  async function file(path: string, range?: ByteRange) {
    if (offline) throw Error('offline');
    const data = await readFile(new URL(path, root));
    return range ? data.subarray(range.start, range.end + 1) : data;
  }
  const source = {
    doc: (kind: 'balance' | 'skin' | 'reward-pack', id: string, version: number, range?: ByteRange) =>
      file(`${kind}s/${id}/${version}/${kind === 'reward-pack' ? 'pack' : kind}.json`, range),
    asset: (id: string, version: number, name: string, range?: ByteRange) => file(`skins/${id}/${version}/${name}`, range),
  };
  const store = { get: async (key: string) => bytes.get(key), put: async (key: string, data: Uint8Array) => { bytes.set(key, data); },
    keys: async () => [...bytes.keys()], delete: async (key: string) => { bytes.delete(key); } };
  const loader = (version: number) => new EventContentLoader(source, store, { ...clientCatalog, version }, 200);
  const ref = async (kind: Parameters<typeof source.doc>[0], id: string, version: number) => {
    const data = await source.doc(kind, id, version);
    return { id, version, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') };
  };
  const refs = {
    skin: await ref('skin', 'godzilla-evacuation', 16),
    balance: await ref('balance', 'tpb-b2', 2), rewardPack: await ref('reward-pack', 'main-managers-a', 1),
  };
  const metadata = {
    id: 'occ-1234', startsAt: '2026-12-01T00:00:00.000Z', endsAt: '2026-12-02T00:00:00.000Z',
    revision: 1, minClientVersion: null, ...refs,
  };
  assert.equal(parseOccurrence(metadata).heading, undefined);
  await assert.rejects(loader(6).load(refs), { reason: 'update-required' });
  const legacy = await loader(7).load({ ...refs, skin: await ref('skin', 'godzilla-evacuation', 15) });
  assert.equal(skinName(legacy.skin, 'es'), legacy.skin.name);
  await assert.rejects(loader(8).load(refs), { reason: 'update-required' });
  const modern = await loader(clientCatalog.version).load(refs);
  const heading = parseOccurrence({ ...metadata, heading: skinHeading(modern.skin) }).heading!;
  assert.deepEqual(Object.keys(heading.translations!.es).sort(), ['description','name']);
  const loaded = await loader(clientCatalog.version).loadCard(refs.skin);
  assert.ok(loaded.icon.size);
  offline = true;
  const reopened = await loader(clientCatalog.version).load(refs);
  try {
    for (const [locale, title, lead, action] of [
      ['es', 'Evacuación por el monstruo', 'Maquinista', 'Pedir un ataque aéreo'],
      ['hy', 'Տարհանում հրեշի հարձակումից', 'Մեքենավար', 'Օդային հարված կանչել'],
      ['en', 'Monster Evacuation', 'Conductor', 'Call in a strike'],
    ]) {
      await setLocale(locale);
      assert.equal(skinName(heading), title);
      assert.equal(skinName(reopened.skin), title);
      assert.equal(skinDescription(heading), skinDescription(reopened.skin));
      assert.equal(castName(reopened.skin, reopened.skin.cast.leads.subway), lead);
      assert.equal(packageText(reopened.skin, 'Call in a strike'), action);
      assert.equal(packageText(reopened.skin, 'Untranslated copy'), 'Untranslated copy');
    }
  } finally { await setLocale('en'); }
  assert.equal(skinDescription({ name: 'Test', description: 'English', translations: { es: { name: 'Prueba' } } }, 'es'), 'English');
  const invalid = readSkin({ ...modern.skin, translations: { es: { cast: { absent: 'Unknown' } } } });
  assert.ok(validateSkin(invalid, clientCatalog).some(issue => issue.path === 'translations.es.cast.absent'));
});

test('published skins use their authored sleeping colors and older pins keep the historical fallback', async () => {
  const fallback: Readonly<Record<string, string>> = legacyColors;
  assert.equal(fallback['zombie-outbreak'], '#b2c599');
  const skins = published.entries.filter(entry => entry.kind === 'skin');
  for (const id of new Set(skins.map(entry => entry.id))) {
    const versions = skins.filter(entry => entry.id === id).sort((a, b) => b.version - a.version);
    const load = async (file: string) => readSkin(JSON.parse(await readFile(new URL(file, root), 'utf8')));
    const latest = await load(versions[0].file);
    const color = latest.scene.sleepingHumanColor;
    assert.match(color!, /^#[a-f0-9]{6}$/i, id);
    assert.notEqual(color, latest.scene.humanColor, id);
    for (const entry of versions.slice(1)) {
      const pinned = await load(entry.file);
      const expected = pinned.scene.sleepingHumanColor ?? fallback[id];
      assert.match(expected, /^#[a-f0-9]{6}$/i, id);
      assert.equal(eventPalette(pinned).sleepingHumanColor, expected, id + '@' + entry.version);
    }
  }
});
