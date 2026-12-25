import assert from 'node:assert/strict';
import test from 'node:test';
import { backupWrite } from '../src/players/backupContract';
import { startingCampaign } from '../src/players/accountOperations';
import { openingCampaign } from '../src/players/openingCampaign';
import { mapCampaign } from '../src/players/data/copyCampaign';
import { campaignScope, resetSave, restoreCampaign } from '../src/players/data/reset';
import { readSave } from '../src/players/data/save';
import { restore, scope } from '../src/players/data/undo';

const now = 1_800_000_000_000, player = 'p-puzzle-rewards';
function snapshot(gems = '8e0', puzzleRewards: Record<string, string> = { 1: '8e0' }, puzzlesAccepted = [1]) {
  return readSave({ version: 1, profile: { name: 'Pilot', avatar: 'pilot' }, events: [],
    campaign: { ...openingCampaign(now), gems, puzzleRewards, puzzlesAccepted } }, player);
}

test('cloud backup and account Start over retain puzzle claims with the gem wallet', () => {
  const saved = snapshot();
  const cloud = backupWrite.parse({ playerId: player, revision: 1, snapshot: saved });
  assert.deepEqual(cloud.snapshot.campaign.puzzleRewards, { 1: '8e0' });
  assert.deepEqual(cloud.snapshot.campaign.puzzlesAccepted, [1]);
  const restored = readSave(cloud.snapshot, player);
  const restarted = startingCampaign(restored.campaign, restored.campaign.run, now + 1);
  assert.equal(restarted.gems, '8e0');
  assert.deepEqual(restarted.puzzleRewards, { 1: '8e0' });
  assert.deepEqual(restarted.puzzlesAccepted, [1]);
});

test('support reset and its restore retain claims and refuse to rewind newly earned puzzle gems', () => {
  const saved = snapshot(), restarted = resetSave(saved, player, now + 1);
  assert.equal(restarted.campaign.gems, '8e0');
  assert.deepEqual(restarted.campaign.puzzleRewards, { 1: '8e0' });
  assert.deepEqual(restarted.campaign.puzzlesAccepted, [1]);
  const expected = JSON.parse(JSON.stringify(campaignScope(restarted).replacement));
  const restored = restoreCampaign(restarted, saved, expected, player, now + 2);
  assert.deepEqual(restored.campaign.puzzleRewards, { 1: '8e0' });
  assert.deepEqual(restored.campaign.puzzlesAccepted, [1]);
  restarted.campaign.puzzleRewards = { 1: '1.2e1' };
  restarted.campaign.gems = '1.2e1';
  assert.throws(() => restoreCampaign(restarted, saved, expected, player, now + 3), /claims, purchases/);
});

test('support balance undo cannot erase a later puzzle reward', () => {
  const prior = snapshot(), corrected = snapshot('1e1');
  const fields = scope(prior, corrected);
  const live = snapshot('1.4e1', { 1: '1.2e1' });
  assert.throws(() => restore(live, prior, fields, player, now + 1, true), /purchase, reward or claim changed/);
});

test('support copies keep the destination account puzzle claims and acceptance history', () => {
  const source = snapshot('1.2e1', { 1: '1.2e1' }, [1, 2, 3]), current = snapshot();
  const mapped = mapCampaign(source.campaign, current.campaign, now + 1);
  assert.deepEqual(mapped.puzzleRewards, { 1: '8e0' });
  assert.deepEqual(mapped.puzzlesAccepted, [1]);
  assert.equal(mapCampaign(source.campaign, undefined, now + 1).puzzleRewards, undefined);
  assert.equal(mapCampaign(source.campaign, undefined, now + 1).puzzlesAccepted, undefined);
});

test('a zero-reward acceptance survives Start over and prevents restoring over newer progress', () => {
  const prior = snapshot('0', {}, []), current = snapshot('0', {}, [1]);
  const restarted = resetSave(current, player, now + 1);
  assert.deepEqual(restarted.campaign.puzzlesAccepted, [1]);
  const expected = JSON.parse(JSON.stringify(campaignScope(restarted).replacement));
  restarted.campaign.puzzlesAccepted = [1, 2];
  assert.throws(() => restoreCampaign(restarted, prior, expected, player, now + 2), /claims, purchases/);
  const corrected = snapshot('1e0', {}, []), fields = scope(prior, corrected);
  assert.throws(() => restore(current, prior, fields, player, now + 3, true), /purchase, reward or claim changed/);
});
