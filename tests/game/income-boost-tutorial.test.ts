import assert from 'node:assert/strict';
import test from 'node:test';
import { tutorialBoostSeconds, x2BoostConfigKey } from '../../src/game/session/CampaignIncomeBoost';
import { remoteConfig } from '../../src/remote-config/RemoteConfig';
import { analyticsFixture } from './analyticsFixture';

test('free boost configuration defaults each field independently', () => {
  for (const text of ['', 'invalid', '{}', '[]', 'null', 'true', '{"tutorialBoostMinutes":3}',
    '{"tutorialEnabled":"true"}', '{"tutorialEnabled":false,"tutorialBoostMinutes":3}'])
    assert.equal(tutorialBoostSeconds(text), 0);
  for (const minutes of [undefined, null, -1, 0, '3', 1.5, 1e90])
    assert.equal(tutorialBoostSeconds(JSON.stringify({tutorialEnabled:true, tutorialBoostMinutes:minutes})), 300);
  assert.equal(tutorialBoostSeconds('{"tutorialEnabled":true,"tutorialBoostMinutes":3}'), 180);
});

test('first activation commits only once, survives restart, and keeps tickets and ad receipts separate', t => {
  const value = '{"tutorialEnabled":true,"tutorialBoostMinutes":3}';
  let used = 0;
  remoteConfig.activate({entries:[{key:x2BoostConfigKey, kind:'string', test:1, value:'',
    groups:[{name:'free', percent:100, value}]}]}, 'player', () => used++);
  t.after(() => remoteConfig.activate({entries:[]}, ''));
  const f = analyticsFixture({adTickets:'1e0', lastAdGrant:'prior-ad'});
  const boost = f.game.incomeBoost;
  assert.equal(boost.activateTutorial(), false);
  assert.equal(used, 0);
  f.game.tutorial.reveal('income-boost');
  assert.equal(boost.tutorialSeconds, 180);
  assert.equal(used, 1);
  f.controls.failingSave = true;
  assert.throws(() => boost.activateTutorial(), /quota/);
  assert.equal(f.game.data.incomeBoostUntil, 0);
  f.controls.failingSave = false;
  const start = Date.now();
  assert.ok(boost.activateTutorial());
  const until = f.persisted().incomeBoostUntil;
  assert.ok(until >= start + 180_000 && until <= Date.now() + 180_000);
  assert.equal(f.game.doorIncomeMultiplier, 2);
  assert.equal(boost.activateTutorial(), false);
  const game = f.reload();
  assert.equal(game.incomeBoost.activateTutorial(), false);
  assert.equal(game.incomeBoost.durationSeconds, 180);
  assert.equal(game.data.adTickets.toIntegerString(), '1');
  assert.equal(game.data.lastAdGrant, 'prior-ad');
  assert.ok(game.grantIncomeBoostAd('next-ad'));
  assert.equal(game.data.incomeBoostUntil, until + 300_000);
  assert.equal(game.incomeBoost.durationSeconds, 300);
  assert.deepEqual(f.events('reward_claim').map(e => [e.params.source,e.params.duration_sec]),
    [['tutorial',180],['rewarded_ad',300]]);
  const old = analyticsFixture({levelIndex:1, incomeBoostUntil:1}, false);
  assert.equal(old.game.incomeBoost.tutorialSeconds, 0);
  assert.equal(old.game.incomeBoost.durationSeconds, 300);
});
