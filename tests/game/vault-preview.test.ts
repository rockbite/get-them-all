import assert from 'node:assert/strict';
import test from 'node:test';
import { vaultPreviewSave } from '../../src/debug/VaultPreview';
import { campaignVaultKey, vaultEnabled } from '../../src/game/vault/VaultFeature';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { SAVE_KEY } from '../../src/storage/playerSaveScope';

test('both Vault previews start at the unlock boundary and retain independent progress', () => {
  const rows = new Map([[SAVE_KEY, 'existing campaign']]);
  const storage = {
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, value: string) => rows.set(key, value),
  } as unknown as Storage;
  const treatment = vaultPreviewSave('on', storage);
  const player = treatment.load();
  const control = vaultPreviewSave('off', storage).load();
  assert.equal(player.levelIndex, 3);
  assert.equal(player.run.stations[1], 1);
  assert.deepEqual(player.run, control.run);
  assert.equal(vaultEnabled(player), true);
  assert.equal(vaultEnabled(control), false);
  player.gems.sub(30);
  treatment.write(player);
  assert.equal(vaultPreviewSave('on', storage).load().gems.toIntegerString(), '1470');
  assert.equal(vaultPreviewSave('off', storage).load().gems.toIntegerString(), '1500');
  assert.equal(rows.get(SAVE_KEY), 'existing campaign');
});

test('a local Vault override bypasses assignment reads and auto follows the assigned flag', t => {
  const seen: string[] = [];
  remoteConfig.activate({ entries: [{ key: campaignVaultKey, kind: 'flag', value: true, test: 1,
    groups: [{ name: 'control', percent: 100, value: false }] }] }, 'tester', x => seen.push(x.group));
  t.after(() => remoteConfig.activate({ entries: [] }, ''));
  assert.equal(vaultEnabled({ vaultTestMode: 'on' }), true);
  assert.deepEqual(seen, []);
  assert.equal(vaultEnabled({}), false);
  assert.equal(vaultEnabled({}), false);
  assert.deepEqual(seen, ['control']);
});
