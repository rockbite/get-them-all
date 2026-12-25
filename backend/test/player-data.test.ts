import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { digest, newToken } from '../src/admin/auth';
import { purgeExpired } from '../src/players/data/actions';
import type { Save } from '../src/players/data/save';
import { createHarness } from './harness';

function hidden(html: string, name: string) {
  const value = html.match(new RegExp('name="' + name + '" value="([^"]+)"'))?.[1];
  assert.ok(value, 'Missing ' + name);
  return value;
}

async function fixture(t: TestContext) {
  const user = 'operator@example.invalid', csrf = newToken(), token = newToken();
  const { app, ctx, clock, close } = await createHarness(undefined, { playerDataOperators: [user] });
  t.after(close);
  await ctx.db.query('INSERT INTO admin_users(username,email,created_at) VALUES($1,$1,$2)', [user, clock.now()]);
  await ctx.db.query("INSERT INTO admin_sessions(token_hash,username,csrf_token,created_at,expires_at) VALUES($1,$2,$3,$4,'infinity')",
    [digest(token), user, csrf, clock.now()]);
  const client = { 'x-game-client-id': ctx.config.gameClientId, 'x-client-version': '0.2.1', 'x-client-platform': 'web' };
  const { playerId, secret } = (await app.inject({ method: 'POST', url: '/v1/players', headers: client,
    payload: { installationId: randomUUID() } })).json();
  const headers = { ...client, authorization: 'Bearer ' + playerId + '.' + secret };
  const url = '/v1/account/backup';
  const write = (snapshot: Save, revision: number, sourceRevision?: number) => app.inject({
    method: 'PUT', url, headers, payload: { playerId, snapshot, revision, sourceRevision },
  });
  const read = async () => (await app.inject({ url, headers })).json<{ revision: number; snapshot: Save }>();
  async function sync(change: (snapshot: Save) => void) {
    const { snapshot, revision } = await read();
    change(snapshot);
    assert.equal((await write(snapshot, revision, revision)).statusCode, 200);
  }
  const initial: Save = {
    version: 1, profile: { name: 'Pilot', avatar: 'pilot' }, events: [],
    campaign: {
      version: 3, wheelCatalog: 1, venueLayout: 'itinerary', location: 0, levelIndex: 1,
      run: { stations: [1, 0], door: { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 }, upgrades: [] },
      rings: '1e2', cash: '5e1', gems: '1e4', adTickets: '0', levelPeakRings: '1e2', levelSpentRings: '0',
      levelAdmitted: 0, savedAt: +clock.now(), stationCreditUnit: 'passengers', stationCredit: [1, 0],
      managers: {}, tutorials: { revealed: [], dismissed: [] }, revealedDoorSlots: [], questsClaimed: [],
      questCashFirst: false, questPayouts: { fromVisit: 4, position: 0 },
    },
  };
  assert.equal((await write(initial, 0)).statusCode, 200);
  const cookies = { lte_admin: token }, base = '/admin/players/' + playerId + '/data';
  const history = async () => (await app.inject({ url: base + '/history', cookies })).body;
  const post = (path: string, form: Record<string, string>) =>
    app.inject({ method: 'POST', url: base + path, cookies, payload: { csrf, ...form } });
  const preview = async (form: Record<string, string>, status = 200) => {
    const undo = !!form.source;
    const response = await post(undo ? '/restore/preview' : '/preview', {
      reason: 'Fixture correction', revision: String((await read()).revision),
      ...(!undo && { city: '1', venue: '2' }), ...form,
    });
    assert.equal(response.statusCode, status, response.body.match(/<pre>(.*?)<\/pre>/)?.[1]);
    if (status !== 200) assert.doesNotMatch(response.body, /name="confirm"/);
    return response.body;
  };
  const confirm = (html: string) => post('/confirm', {
    id: hidden(html, 'id'), requestHash: hidden(html, 'requestHash'), confirm: 'yes',
  });
  async function edit(form: Record<string, string>) {
    assert.equal((await confirm(await preview(form))).statusCode, 200);
    return hidden(await history(), 'source');
  }
  return { app, ctx, clock, read, write, sync, history, preview, confirm, edit, playerId };
}

test('undo subtracts only the support grant after the player buys 250 cash for 50 gems', async t => {
  const h = await fixture(t);
  const source = await h.edit({ cash: '100' });
  await h.sync(({ campaign }) => {
    assert.equal(campaign.cash, '1e2');
    campaign.cash = '3.5e2';
    campaign.gems = '9.95e3';
  });
  const preview = await h.preview({ source });
  assert.match(preview, /Cash<\/th><td>3\.5e2<\/td><td>3e2/);
  assert.equal((await h.confirm(preview)).statusCode, 200);
  const { campaign } = (await h.read()).snapshot;
  assert.equal(campaign.cash, '3e2');
  assert.equal(campaign.gems, '9.95e3');
  assert.match(await h.history(), /restore from #/);
  assert.match(await h.preview({ source }, 409), /later support action changed cash/);
  assert.equal((await h.ctx.db.query('SELECT count(*)::int n FROM player_data_backups')).rows[0].n, 2);
});

test('preview refuses to remove a manager upgraded with cash and gems after a grant', async t => {
  const h = await fixture(t);
  const source = await h.edit({ 'manager.rail-conductor.level': '1', 'manager.rail-conductor.cards': '3' });
  await h.sync(({ campaign }) => {
    campaign.managers['rail-conductor'] = { level: 2, cards: 0 };
    campaign.cash = '0';
    campaign.gems = '9.95e3';
  });
  const paid = await h.read();
  assert.match(await h.preview({ source }, 409), /Manager rail-conductor changed/);
  assert.deepEqual(await h.read(), paid);
});

test('undo of A preserves the later purchase of B, its passengers and the ring spend', async t => {
  const h = await fixture(t);
  const source = await h.edit({ 'station.0': '2' });
  await h.sync(({ campaign }) => {
    campaign.run.stations[1] = 1;
    campaign.stationCredit[1] = 2;
    campaign.rings = '5e1';
    campaign.levelSpentRings = '5e1';
  });
  const preview = await h.preview({ source });
  assert.match(preview, /Station A/);
  assert.doesNotMatch(preview, /Station B/);
  assert.equal((await h.confirm(preview)).statusCode, 200);
  const { campaign } = (await h.read()).snapshot;
  assert.deepEqual(campaign.run.stations, [1, 1]);
  assert.deepEqual(campaign.stationCredit, [1, 2]);
  assert.equal(campaign.rings, '5e1');
  assert.equal(campaign.levelSpentRings, '5e1');
});

test('overlapping station upgrades and spent cash block restore before confirmation', async t => {
  const h = await fixture(t);
  const station = await h.edit({ 'station.0': '2' });
  const cash = await h.edit({ cash: '100' });
  await h.sync(({ campaign }) => {
    campaign.run.stations[0] = 3;
    campaign.cash = '1e1';
  });
  assert.match(await h.preview({ source: station }, 409), /Station A changed/);
  assert.match(await h.preview({ source: cash }, 409), /Cash changed/);
});

test('a legacy backup without post-edit values can undo immediately but never overwrite a later sync', async t => {
  const h = await fixture(t);
  const source = await h.edit({ cash: '100' });
  await h.ctx.db.query("UPDATE player_data_backups SET changed_fields=changed_fields-'after' WHERE action_id=$1", [source]);
  assert.match(await h.preview({ source }), /Confirm restore/);
  await h.sync(save => { save.campaign.cash = '3.5e2'; });
  assert.match(await h.preview({ source }, 409), /older backup cannot distinguish later purchases/);
});

test('a later cash change beyond exact arithmetic is refused without rounding the save', async t => {
  const h = await fixture(t);
  const source = await h.edit({ cash: '100' });
  await h.sync(save => { save.campaign.cash = '1.23456789012345e35'; });
  assert.match(await h.preview({ source }, 409), /Cash changed/);
  assert.equal((await h.read()).snapshot.campaign.cash, '1.23456789012345e35');
});

test('noncanonical event scores block even a campaign-only preview', async t => {
  const h = await fixture(t);
  for (const key of ['localScore', 'acceptedScore']) {
    await h.sync(save => {
      save.events = [{ version: 1, lifecycle: 'settled', playerId: h.playerId, occurrenceId: 'event-one',
        endsAtMs: +h.clock.now(), final: { localScore: '0', acceptedScore: '0', [key]: '00' } }];
    });
    assert.match(await h.preview({ cash: '100' }, 400), /Invalid event save/);
  }
  await h.sync(save => { save.events[0].final!.acceptedScore = '0'; });
  assert.match(await h.preview({ cash: '100' }), /Confirm changes/);
});

test('concurrent duplicate confirmations write once and invalidate competing previews', async t => {
  const h = await fixture(t);
  const first = await h.preview({ cash: '100' }), competing = await h.preview({ cash: '200' });
  const responses = await Promise.all([h.confirm(first), h.confirm(first)]);
  for (const r of responses) {
    assert.equal(r.statusCode, 200);
    assert.match(r.body, /Revision 2/);
  }
  assert.equal((await h.confirm(competing)).statusCode, 409);
  assert.equal((await h.read()).revision, 2);
  assert.equal((await h.ctx.db.query('SELECT count(*)::int n FROM player_data_actions')).rows[0].n, 1);
  assert.equal((await h.ctx.db.query('SELECT count(*)::int n FROM player_data_backups')).rows[0].n, 1);
  const restore = await h.preview({ source: hidden(await h.history(), 'source') });
  await h.sync(save => { save.campaign.cash = '2e2'; });
  assert.equal((await h.confirm(restore)).statusCode, 409);
  assert.equal((await h.read()).snapshot.campaign.cash, '2e2');
});

test('current revision alone cannot bypass a correction or restore on a stale device', async t => {
  const h = await fixture(t);
  const source = await h.edit({ cash: '100' });
  for (const revision of [2, 3]) {
    if (revision === 3) await h.edit({ source });
    const head = await h.read();
    assert.equal(head.revision, revision);
    for (const base of [undefined, revision - 1]) {
      const response = await h.write(head.snapshot, revision, base);
      assert.equal(response.statusCode, 409);
      assert.equal(response.json().error.code, 'progress_reset');
    }
  }
  await h.sync(() => {});
});

test('a backup expires exactly at day 90, including previews opened just before expiry', async t => {
  const h = await fixture(t);
  const source = await h.edit({ cash: '100' });
  const expiry = +h.clock.now() + 90 * 86400000;
  h.clock.set(new Date(expiry - 1));
  assert.equal((await purgeExpired(h.ctx.db, h.clock.now())).rowCount, 0);
  const preview = await h.preview({ source });
  h.clock.set(new Date(expiry));
  assert.equal((await h.confirm(preview)).statusCode, 410);
  assert.match(await h.preview({ source }, 410), /expired/);
  assert.match(await h.history(), /Expired/);
  assert.equal((await purgeExpired(h.ctx.db, h.clock.now())).rowCount, 1);
  assert.match(await h.history(), /Expired/);
  assert.doesNotMatch(await h.history(), /Preview restore/);
  assert.equal((await h.read()).revision, 2);
});

test('the served dashboard CSS includes the player data grid, spacing and preview table', async t => {
  const h = await fixture(t);
  const css = await h.app.inject({ url: '/admin/assets/admin.css' });
  assert.equal(css.statusCode, 200);
  assert.match(css.body, /\.data-fields\s*\{\s*display: grid/);
  assert.match(css.body, /\.data-submit\s*\{[^}]*gap:/);
  assert.match(css.body, /\.data-table td:last-child/);
});
