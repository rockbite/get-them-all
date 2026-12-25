import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { availableLocales, plural, setLocale, tContent } from '../../src/localization';
import type { Catalog, LocaleBundle } from '../../src/localization/LocaleService';
import { readSkin } from '../../src/lte/content/readSkin';
import { packagePluralParts } from '../../src/lte/content/skinText';
import cities from '../../src/game/data/city-itinerary.json';
import { levels } from '../../src/game/economy/Balance';
import managers from '../../src/game/data/managers.json';
import { hudGlyphs } from '../../src/localization/fontCoverage';

const base = new URL('../../src/localization/', import.meta.url);
const coverage = JSON.parse(await readFile(new URL('./fixtures/hud-font-coverage.json', import.meta.url), 'utf8')) as Record<string, string>;
function checkGlyphs(text: string, locale: string) {
  const fonts = hudGlyphs + coverage['noto-sans-armenian'] + coverage['noto-extended'] +
    coverage['noto-arabic'] + coverage['picker-han'] + coverage['picker-hangul'] + (coverage['noto-' + locale] ?? '');
  for (const char of text) {
    const cp = char.codePointAt(0)!;
    // Latin-1 and common punctuation are provided by the HUD's system sans-serif face.
    if (cp < 256 || (cp >= 0x2000 && cp <= 0x206f) || /\s/u.test(char)) continue;
    assert.ok(fonts.includes(char), locale + ' lacks ' + char + ' in ' + text);
  }
}

test('the Zombie briefing and live cure count are readable in every game language', async t => {
  const { default: raw } = await import('../../backend/lte/skins/zombie-outbreak/10/skin.json');
  const skin = readSkin(raw);
  const singular = 'Cure {count} infected survivor.';
  const other = 'Cure {count} infected survivors.';
  const locales = availableLocales.map(locale => locale.id).filter(id => id !== 'en');
  assert.deepEqual(Object.keys(raw.translations).sort(), locales.sort());
  t.after(() => setLocale('en'));
  await setLocale('en');
  assert.deepEqual(packagePluralParts(skin, singular, other, 1), { before: 'Cure ', number: '1', after: ' infected survivor.' });
  assert.deepEqual(packagePluralParts(skin, singular, other, 2), { before: 'Cure ', number: '2', after: ' infected survivors.' });
  for (const locale of locales) {
    await setLocale(locale);
    const copy = skin.translations![locale];
    assert.deepEqual(Object.keys(copy.messages!).sort(), ['Cure every infected survivor.', 'Cure the outbreak']);
    const forms = copy.plurals![other];
    for (const text of [copy.description!, ...Object.values(copy.messages!), ...Object.values(forms)])
      checkGlyphs(text, locale);
    for (const count of [0, 1, 2, 5, 11, 21, 22, 1234]) {
      const form = new Intl.PluralRules(locale).select(count);
      const template = forms[form] ?? forms.other;
      assert.deepEqual(placeholders(template), ['count']);
      const number = new Intl.NumberFormat(locale).format(count);
      const [before, after] = template.split('{count}');
      assert.deepEqual(packagePluralParts(skin, singular, other, count), { before, number, after }, locale);
    }
  }
});

function placeholders(message: string) {
  const names = [...message.matchAll(/\{([A-Za-z][A-Za-z0-9_]*)\}/g)].map(m => m[1]);
  return [...new Set(names)].sort();
}

async function sourceCatalog(locale: string) {
  const dir = new URL(locale + '/', base);
  const result = new Map<string, { translation: string; file: string }>();
  for (const file of (await readdir(dir)).filter(name => name.endsWith('.ts')).sort()) {
    const { default: domain }: { default: Catalog } = await import(new URL(file, dir).href);
    for (const [key, translation] of Object.entries(domain)) {
      const context = locale + '/' + file + ' — ' + key;
      assert.ok(translation.trim(), context + ' is empty');
      const previous = result.get(key);
      assert.ok(!previous, context + ' already belongs to ' + previous?.file);
      assert.deepEqual(placeholders(translation), placeholders(key), context + ' changed its placeholders');
      checkGlyphs(translation, locale);
      result.set(key, { translation, file });
    }
  }
  assert.ok(result.size, locale + ' has no messages');
  return result;
}

test('every selectable catalog covers the English source messages, placeholders and HUD glyphs', async () => {
  // The English messages are the keys of the Spanish source domains and are bundled inline at call sites.
  const spanish = await sourceCatalog('es');
  const stopNames = new Set<string>();
  for (const city of cities) {
    assert.ok(spanish.has(city.name), 'Missing city name: ' + city.name);
    assert.equal(city.stops.length, levels.length, city.name + ' route length');
    for (const stop of city.stops) {
      assert.ok(!stopNames.has(stop), 'Repeated stop: ' + stop);
      assert.ok(spanish.has(stop), 'Missing stop: ' + stop);
      checkGlyphs(stop, 'en');
      stopNames.add(stop);
    }
  }
  for (const { name, assignment, event } of managers.roster) {
    for (const text of [name, assignment, event]) {
      if (text) assert.ok(spanish.has(text), 'Missing manager copy: ' + text);
    }
  }
  const keys = [...spanish.keys()].sort();
  const marks = new Set(await readdir(new URL('../../assets/raw/hud/', import.meta.url)));
  try {
    for (const { id, name } of availableLocales) {
      assert.ok(marks.has('locale-' + id + '.png'), 'Missing language picker mark for ' + id);
      checkGlyphs(name, 'en');
      await setLocale(id);
      let messages: Catalog, forms: LocaleBundle['plurals'] = {};
      if (id === 'en' || id === 'es' || id === 'hy') {
        const entries = id === 'hy' ? await sourceCatalog('hy') : spanish;
        messages = Object.fromEntries([...entries].map(([key, value]) => [key, value.translation]));
      } else {
        const data: LocaleBundle = JSON.parse(await readFile(new URL('locales/' + id + '.json', base), 'utf8'));
        messages = data.messages;
        forms = data.plurals;
      }
      assert.deepEqual(Object.keys(messages).sort(), keys, id + ' key coverage');
      for (const [key, translation] of Object.entries(messages)) {
        assert.ok(translation.trim(), id + ': ' + key);
        assert.deepEqual(placeholders(translation), placeholders(key), id + ': ' + key);
        checkGlyphs(translation, id);
        assert.equal(tContent(key), id === 'en' ? key : translation, id + ': ' + key);
      }
      for (const [key, variants] of Object.entries(forms ?? {})) {
        assert.ok(key in messages, id + ': orphaned plural ' + key);
        for (const variant of Object.values(variants)) {
          assert.deepEqual(placeholders(variant), placeholders(key));
          checkGlyphs(variant, id);
        }
      }
      const singular = '{count} small box', other = '{count} small boxes';
      const rules = new Intl.PluralRules(id);
      for (const count of [0, 1, 2, 3, 5, 11, 21]) {
        const form = rules.select(count);
        const expected = forms?.[other]?.[form];
        const key = form === 'one' ? singular : other;
        const text = expected?.replaceAll('{count}', new Intl.NumberFormat(id).format(count)) ?? tContent(key, { count });
        assert.equal(plural(singular, other, count), text, id + ' plural at ' + count);
      }
    }
  } finally {
    await setLocale('en');
  }
});

test('event manager previews show dispatch bonuses and the Patient Zero payout at each displayed level', async () => {
  const { exclusivePowerCopy } = await import('../../src/ui/managers/ExclusivePowerCopy');
  const { exclusivePowerAt } = await import('../../src/game/managers/ManagerEconomy');
  try {
    for (const { id } of availableLocales) {
      await setLocale(id);
      const percent = new Intl.NumberFormat(id, { style: 'percent', maximumFractionDigits: 2 });
      for (const level of [1, 2, 10]) {
        const power = exclusivePowerAt('dispatch-automaton', level);
        const copy = exclusivePowerCopy('dispatch-automaton', level);
        assert.ok(copy.includes(percent.format(power.expressTripTimeReduction!)), id + ' trip time at level ' + level);
        assert.ok(copy.includes(percent.format(power.expressTripFareBonus!)), id + ' fare at level ' + level);
        const outbreak = exclusivePowerAt('barricade-marshal', level);
        assert.equal(outbreak.outbreakBonus, 1 + 0.25 * (level - 1));
        assert.ok(exclusivePowerCopy('barricade-marshal', level).includes(percent.format(outbreak.outbreakBonus)), id + ' outbreak payout at level ' + level);
      }
    }
  } finally {
    await setLocale('en');
  }
});
