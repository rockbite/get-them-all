import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BigNumber } from '../../src/game-data/BigNumber';
import { openingRings, rankEffect, readVaultRanks, vaultCards, vaultPrice, type VaultId } from '../../src/game/vault/VaultCatalog';
import { analyticsFixture } from './analyticsFixture';

test('all nine Vault cards retain the 292 reference effects and rank-up prices with compact unlock slots', () => {
  const names: Record<string, VaultId> = {
    'Tip Jar': 'vip', Remote: 'remote', Pickaxe: 'pickaxe', Hourglass: 'hourglass', TV: 'tv',
    Piggy: 'piggy', Knife: 'knife', Suitcase: 'suitcase', Check: 'check',
  };
  const rows = readFileSync(new URL('./fixtures/vault-ranks.csv', import.meta.url), 'utf8')
    .trim().split(/\r?\n/).slice(1);
  const unlocks = ['0', '30', '60', '90', '120', '150', '180', '210', '240'];
  const counts = new Map<VaultId, number>();
  for (const row of rows) {
    const [, name, level, cap, , price, , , , effect] = row.split(',');
    const id = names[name];
    if (!id) continue;
    const slot = vaultCards.findIndex(card => card.id === id);
    const rank = Number(level);
    assert.equal(vaultCards[slot].maxRank, Number(cap));
    assert.equal(vaultPrice(id, rank - 1)?.compareTo(new BigNumber(rank === 1 ? unlocks[slot] : price)), 0);
    if (id === 'check') {
      const rings = effect.includes('e') ? BigNumber.fromSaveString(effect.replace('e+', 'e')) : new BigNumber(effect);
      assert.equal(openingRings(rank).compareTo(rings), 0);
    } else assert.equal(rankEffect(id, rank), Number(effect));
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  assert.deepEqual([...counts], vaultCards.map(({ id, maxRank }) => [id, maxRank]));
  assert.equal([...counts.values()].reduce((sum, count) => sum + count, 0), 292);
  assert.equal(openingRings(0).compareTo(BigNumber.ZERO), 0);
  for (const card of vaultCards) assert.equal(vaultPrice(card.id, card.maxRank), undefined);
});

test('the fourth venue reveals the Vault at its second open station and every later venue has access', () => {
  for (const levelIndex of [0, 1, 2, 3]) {
    const f = analyticsFixture({ levelIndex, vaultTestMode: 'on' }, false);
    assert.equal(f.game.vault.buy('vip'), false);
    assert.equal(f.game.vault.available, false);
    if (levelIndex === 3) {
      f.game.wallet.earn(f.game.run.stationCost(1)!);
      assert.ok(f.game.buyStation(1));
      assert.equal(f.game.vault.available, true);
      assert.ok(f.game.vault.buy('vip'));
      assert.equal(f.reload(false).vault.effect('vip'), .12);
    }
    f.game.destroy();
  }
  for (const later of [{ levelIndex: 4 }, { location: 1, levelIndex: 0 }]) {
    const f = analyticsFixture({ ...later, vaultTestMode: 'on' }, false);
    assert.equal(f.game.vault.available, true);
    assert.ok(f.game.vault.buy('vip'));
    f.game.suspend();
    assert.equal(f.game.vault.available, false);
    assert.equal(f.game.vault.buy('remote'), false);
    f.game.destroy();
  }
});

test('Vault unlocks and upgrades persist with the charged gems and their telemetry in one transaction', () => {
  const f = analyticsFixture({ levelIndex: 4, gems: '4e1', vaultTestMode: 'on' });
  const { vault } = f.game;
  assert.deepEqual(f.game.data.vaultRanks, {});
  assert.equal(vault.next, 'vip');
  assert.equal(vault.price('remote'), undefined);
  assert.equal(vault.buy('remote'), false);
  assert.ok(vault.buy('vip'));
  assert.equal(vault.next, 'remote');
  assert.equal(vault.price('vip')?.toIntegerString(), '10');
  f.controls.failingSave = true;
  assert.throws(() => vault.buy('remote'), /quota/);
  assert.equal(vault.rank('remote'), 0);
  assert.equal(f.game.data.gems.toIntegerString(), '40');
  assert.equal(f.game.data.analytics.pending.length, 0);
  assert.equal(f.events('vault_purchase').length, 1);
  f.controls.failingSave = false;
  f.controls.accepting = false;
  assert.ok(vault.buy('remote'));
  assert.ok(vault.buy('vip'));
  assert.equal(vault.buy('vip'), false);
  assert.equal(vault.price('vip')?.toIntegerString(), '20');
  assert.deepEqual(f.persisted().vaultRanks, { vip: 2, remote: 1 });
  assert.equal(f.persisted().gems, '0');
  f.game.destroy();
  f.controls.accepting = true;
  assert.equal(f.reload().vault.rank('vip'), 2);
  assert.deepEqual(f.events('vault_purchase').map(row => [row.params.action, row.params.item_id, row.params.rank, row.params.price]),
    [['unlock', 'vip', 1, '0'], ['unlock', 'remote', 1, '3e1'], ['upgrade', 'vip', 2, '1e1']]);
  f.game.destroy();
});

test('a balance listener failing after the save cannot undo a committed Vault purchase', t => {
  const f = analyticsFixture({ levelIndex: 4, gems: '3e1', vaultRanks: { vip: 1 }, vaultTestMode: 'on' });
  t.mock.method(console, 'warn', () => {});
  f.game.gemJournal.onChange(() => { throw Error('view detached'); });
  let refreshed = false;
  f.game.gemJournal.onChange(() => { refreshed = true; });
  assert.ok(f.game.vault.buy('remote'));
  assert.equal(f.game.vault.rank('remote'), 1);
  assert.equal(f.persisted().vaultRanks.remote, 1);
  assert.equal(f.game.data.gems.toSaveString(), '0');
  assert.equal(f.persisted().gems, '0');
  assert.equal(refreshed, true);
  f.game.destroy();
});

test('a disabled Vault keeps owned ranks while exposing only the base game effects', () => {
  const f = analyticsFixture({ levelIndex: 4, vaultRanks: { vip: 20, remote: 50 }, vaultTestMode: 'off' }, false);
  assert.equal(f.game.vault.available, false);
  assert.equal(f.game.vault.effect('vip'), 0);
  assert.equal(f.game.vault.effect('remote'), 1);
  assert.equal(f.game.vault.buy('pickaxe'), false);
  assert.equal(f.game.vault.rank('vip'), 20);
  f.game.data.vaultTestMode = 'on';
  assert.equal(f.game.vault.effect('remote'), 6);
  assert.equal(f.game.vault.price('vip'), undefined);
  assert.equal(f.game.vault.buy('vip'), false);
  f.game.flush();
  assert.equal(f.reload(false).vault.enabled, true);
  f.game.destroy();
  assert.deepEqual(readVaultRanks({ vip: 100, remote: 1.2, removed: 3, tv: -1, knife: '2' }), { vip: 20 });
});
