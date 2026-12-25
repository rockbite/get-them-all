import assert from 'node:assert/strict';
import test from 'node:test';
import { analyticsFixture } from './analyticsFixture';
import { gameContext } from '../../src/analytics/GameContext';
import { managerUpgradeOffer } from '../../src/game/managers/ManagerEconomy';
import { starterPackProduct } from '../../src/platform/billing/StarterPackStore';
import { supplyRunProducts } from '../../src/platform/billing/GemPackStore';

const main = { game_context: 'main' };
type Fixture = ReturnType<typeof analyticsFixture>;

function movements(f: Fixture) {
  return f.events('gems').map(({ params: p }) => {
    assert.equal(p.transaction_count, 1);
    assert.equal(p.game_context, 'main');
    assert.equal(p.lte_id, undefined);
    assert.equal(p.lte_name, undefined);
    assert.equal(typeof p.value, 'number');
    return [p.trans_type, p.origin_type, p.origin, String(p.value), JSON.parse(String(p.balance)).gems];
  });
}

function recoverDuringLte(f: Fixture) {
  f.game.bindAnalytics({
    capture(name, params, eventClientId = 'recovery-' + ++f.controls.sequence) {
      return { name, eventClientId, time: Date.now(), params: { ...gameContext(f.game),
        game_context: 'lte', lte_id: 'later-run', lte_name: 'flash-freeze', ...params } };
    },
    deliver(event) { f.rows.set(event.eventClientId, event); return true; },
  });
}

test('manager top-ups, cash and boxes spend gems only on saved purchases, including the last gem', () => {
  const id = 'rail-conductor';
  const f = analyticsFixture({ levelIndex: 1, cash: '3.1e1', gems: '1e2', managers: { [id]: { level: 2, cards: 0 } } });
  const quote = managerUpgradeOffer(f.game.data, id)!;
  f.controls.failingSave = true;
  assert.throws(() => f.game.buyManagerUpgrade(quote), /quota/);
  f.controls.failingSave = false;
  assert(f.game.buyManagerUpgrade(quote));
  assert(!f.game.buyManagerUpgrade(quote));
  assert(f.game.buyManagerCash('cash-small'));
  assert(f.game.buyManagerBox('small'));
  assert(!f.game.buyManagerCash('cash-small'));
  assert(!f.game.buyManagerBox('small'));
  assert.deepEqual(movements(f), [
    ['sink', 'upgrade', 'manager:rail-conductor', '20', '80'],
    ['sink', 'shop', 'manager_cash:cash-small', '50', '30'],
    ['sink', 'shop', 'manager_box:small', '30', '0'],
  ]);
  f.game.destroy();
});

for (const premium of [false, true]) {
  test('a recovered ' + (premium ? 'premium' : 'classic') + ' starter pack credits its SKU once', async () => {
    const f = analyticsFixture({ levelIndex: 3, gems: '0', managers: { 'rail-conductor': { level: 1, cards: 0 } } });
    recoverDuringLte(f);
    const pack = starterPackProduct(f.game, premium);
    f.controls.failingSave = true;
    await assert.rejects(pack.grant('order', false, undefined, main), /quota/);
    f.controls.failingSave = false;
    await pack.grant('order', false, undefined, main);
    await starterPackProduct(f.reload(), premium).grant('restored', false, undefined, main);
    const amount = premium ? '22000' : '100';
    assert.deepEqual(movements(f), [['source', 'iap', pack.productId, amount, amount]]);
    f.game.destroy();
  });
}

test('Supply Run distinguishes free, paid and video gems across recovery, replay and weekly rollover', async t => {
  const start = Date.UTC(2026, 9, 30, 18);
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const f = analyticsFixture({ levelIndex: 4, gems: '0' });
  const run = f.game.inventory.supplyRun;
  run.refresh();
  const target = (step: string) => ({ start, step, watched: 0 });
  assert(run.claimFree(target('departure')));
  assert(!run.claimFree(target('departure')));
  assert(run.watch(target('crew_pay'), 'cash-ad'));
  assert(run.claimFree(target('packing_bonus')));
  const [first, second] = supplyRunProducts(f.game);
  const order = run.reserve(target('gem_pouch'), first.productId, 'player');
  f.controls.failingSave = true;
  await assert.rejects(first.grant('paid', true, order, main), /quota/);
  f.controls.failingSave = false;
  await first.grant('paid', true, order, main);
  await first.grant('paid', true, order, main);
  assert(run.claimFree(target('first_delivery')));
  assert(run.watch(target('overtime'), 'cash-ad-2'));
  assert(run.claimFree(target('crew_bonus')));
  recoverDuringLte(f);
  assert(run.watch(target('night_shift'), 'gem-ad', start, main));
  assert(run.watch(target('night_shift'), 'gem-ad', start, main));
  assert(run.claimFree(target('morning_delivery')));
  const late = run.reserve(target('gem_case'), second.productId, 'player');
  t.mock.timers.setTime(start + 7 * 86_400_000);
  f.reload();
  f.game.inventory.supplyRun.refresh();
  recoverDuringLte(f);
  const recovered = supplyRunProducts(f.game)[1];
  await recovered.grant('late', true, late, main);
  await recovered.grant('late', true, late, main);
  const callbacks = f.events('sandwich_offer').filter(({ params }) => params.step_id === 'night_shift' || params.action === 'pack_recovered');
  assert.deepEqual(callbacks.map(({ params: p }) => [p.action, p.game_context, p.lte_id, p.lte_name]), [
    ['ad_watched', 'main', undefined, undefined], ['step_claimed', 'main', undefined, undefined],
    ['pack_recovered', 'main', undefined, undefined],
  ]);
  assert.deepEqual(movements(f), [
    ['source', 'reward', 'sandwich_offer', '10', '10'],
    ['source', 'iap', 'sandwich_offer', '150', '160'],
    ['source', 'reward', 'sandwich_offer', '15', '175'],
    ['source', 'rv', 'sandwich_offer', '50', '225'],
    ['source', 'iap', 'sandwich_offer', '300', '525'],
  ]);
  f.game.destroy();
});
