import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { LocaleService, matchLanguage, type LocaleBundle } from '../../src/localization/LocaleService';

function preferences() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

const spanish: LocaleBundle = { messages: { 'One box': 'Una caja', '{count} boxes': '{count} cajas', 'Pay {amount}': 'Paga {amount}' } };
test('matches ordered regional device languages; a successful manual choice survives relaunch', async () => {
  const store = preferences();
  const game = new LocaleService(async () => spanish);
  assert.equal(matchLanguage(['nl', 'es-MX', 'en-GB']), 'es');
  assert.equal(matchLanguage(['de-AT']), 'de');
  assert.equal(matchLanguage(['ar-AE']), 'ar');
  assert.equal(matchLanguage(['pt_br']), 'pt-BR');
  assert.equal(matchLanguage(['pt']), 'pt-BR');
  assert.equal(matchLanguage(['zh-Hans-SG']), 'zh');
  assert.equal(matchLanguage(['zh-Hant-TW', 'ja-JP']), 'ja');
  assert.equal(matchLanguage(['nl-NL']), 'en');
  await game.start(store, ['es-MX']);
  assert.equal(store.getItem('get-them-out:language'), null);
  assert.equal(game.translate('One box'), 'Una caja');
  assert.equal(game.translate('Missing from this catalog'), 'Missing from this catalog');
  assert.equal(game.translate('Pay {amount}', { amount: '24.8aa' }), 'Paga 24.8aa');
  assert.equal(game.plural('One box', '{count} boxes', 0), '0 cajas');
  assert.equal(game.plural('One box', '{count} boxes', 1), 'Una caja');
  await game.switchTo('en');
  const reopened = new LocaleService(async () => spanish);
  await reopened.start(store, ['es-MX']);
  assert.equal(reopened.locale, 'en');
});

test('failed and superseded switches never publish stale state or overwrite the device choice', async () => {
  const store = preferences();
  let finish!: (catalog: LocaleBundle) => void;
  let reject!: (reason: Error) => void;
  const game = new LocaleService(() => new Promise((resolve, fail) => { finish = resolve; reject = fail; }));
  await game.start(store, ['en']);
  const seen: string[] = [];
  const off = game.onChange(() => seen.push(game.locale));
  const slow = game.switchTo('es');
  await game.switchTo('en');
  finish(spanish);
  await slow;
  assert.deepEqual(seen, []);
  assert.equal(store.getItem('get-them-out:language'), 'en');
  const failure = game.switchTo('es');
  reject(new Error('missing catalog'));
  await assert.rejects(failure);
  assert.equal(game.locale, 'en');
  const retry = game.switchTo('es');
  finish(spanish);
  await retry;
  assert.deepEqual(seen, ['es']);
  assert.equal(game.revision, 1);
  off();
  await game.switchTo('es');
  assert.equal(game.revision, 1);
});

test('storage-restricted playables can follow the device and switch for the session', async () => {
  const denied = () => { throw new Error('Storage unavailable'); };
  const game = new LocaleService(async () => spanish);
  await game.start({ getItem: denied, setItem: denied }, ['es-ES']);
  assert.equal(game.locale, 'es');
  await game.switchTo('en');
  assert.equal(game.locale, 'en');
  await game.start({ getItem: () => null, setItem: denied }, ['en']);
  await game.switchTo('es');
  assert.equal(game.locale, 'es');
});
