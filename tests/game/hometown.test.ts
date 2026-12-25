import assert from 'node:assert/strict';
import test from 'node:test';
import cities from '../../src/game/data/city-itinerary.json';
import { chooseOpeningCity, cityAtSlot, openingSlot } from '../../src/game/Hometown';
import { levelForCity } from '../../src/game/economy/Balance';
import { analyticsFixture, maxedRun } from './analyticsFixture';

test('country is required and a regional zone refines only a compatible country', () => {
  for (const [country, zone, expected] of [
    ['AM', 'Asia/Yerevan', 'yerevan'], ['ID', 'Asia/Jakarta', 'jakarta'],
    ['RU', 'Europe/Moscow', 'moscow'], ['PL', 'Europe/Warsaw', 'warsaw'],
    ['CH', 'Europe/Zurich', 'zurich'], ['IL', 'Asia/Jerusalem', 'tel-aviv'],
    ['SA', 'Asia/Riyadh', 'riyadh'], ['AE', 'Asia/Dubai', 'dubai'],
    ['CN', 'Asia/Shanghai', 'beijing'], ['IN', 'Asia/Calcutta', 'new-delhi'],
    ['US', 'America/Chicago', 'chicago'], ['US', 'America/Los_Angeles', 'los-angeles'],
    ['AU', 'Australia/West', 'perth'], ['CA', 'Canada/Pacific', 'vancouver'],
    ['US', 'UTC', 'new-york'], ['LI', undefined, 'zurich'],
    ['US', 'Europe/Paris', 'london'], [undefined, 'Europe/Paris', 'london'],
    ['GB', 'Europe/London', 'london'], ['ZZ', '', 'london'], ['BD', 'Asia/Dhaka', 'london'],
  ]) assert.equal(chooseOpeningCity(country, zone).id, expected, country + '/' + zone);
});

test('every personalized lap contains the 60 cities once and exchanges only London and the home slot', () => {
  assert.equal(new Set(cities.map(city => city.id)).size, 60);
  for (let i = 0; i < cities.length; i++) {
    const home = openingSlot({ id: cities[i].id, source: 'country' });
    const route = cities.map((_, j) => cityAtSlot(j + 1, home));
    assert.equal(new Set(route).size, 60);
    assert.equal(route[0], i + 1);
    assert.equal(route[i], 1);
    for (let j = 1; j < route.length; j++) if (j !== i) assert.equal(route[j], j + 1);
  }
});

test('finishing level one commits the country choice with the next level, and a restore and later laps retain it', () => {
  const def = levelForCity(0, 1);
  const f = analyticsFixture({ levelIndex: 0, run: maxedRun(0), rings: def.finishPrice.toSaveString() });
  try {
    assert.equal(f.game.landmarkCity, undefined);
    f.game.chooseOpeningCity = () => chooseOpeningCity('ID', 'Asia/Jakarta');
    f.controls.failingSave = true;
    assert.throws(() => f.game.finishLevel());
    assert.equal(f.game.data.openingCity, undefined);
    f.controls.failingSave = false;
    assert.ok(f.game.finishLevel());
    assert.deepEqual(f.persisted().openingCity, { id: 'jakarta', source: 'country' });
    f.game.continueToNextLevel();
    assert.equal(f.game.landmarkCity, 44);
    assert.equal(f.game.level, levelForCity(1, 1));
    assert.equal(f.events('level_start').at(-1)?.params.opening_city, 'jakarta');
    f.game.destroy();
    const restored = f.reload();
    restored.chooseOpeningCity = () => chooseOpeningCity('FR');
    assert.equal(restored.cityPosition().city, 44);
    assert.equal(restored.cityPosition(1).city, 2);
    assert.equal(restored.cityPosition(43).city, 1);
    assert.equal(restored.cityPosition(60).city, 44);
    restored.jumpToLevel(2);
    assert.equal(restored.data.openingCity?.id, 'jakarta');
  } finally { f.game.destroy(); }
});

test('unknown country locks London at reveal and older revealed saves retain the canonical route', () => {
  const fresh = analyticsFixture();
  try {
    fresh.game.jumpToLevel(1);
    assert.deepEqual(fresh.persisted().openingCity, { id: 'london', source: 'fallback' });
    fresh.game.chooseOpeningCity = () => chooseOpeningCity('FR');
    fresh.game.jumpToLevel(2);
    assert.equal(fresh.game.landmarkCity, 1);
  } finally { fresh.game.destroy(); }
  const old = analyticsFixture({ location: 6, levelIndex: 3 });
  try {
    assert.deepEqual(old.persisted().openingCity, { id: 'london', source: 'legacy' });
    assert.equal(old.game.cityPosition().city, 7);
  } finally { old.game.destroy(); }
});
