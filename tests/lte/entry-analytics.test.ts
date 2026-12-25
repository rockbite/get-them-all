import assert from 'node:assert/strict';
import { register } from 'node:module';
import test, { type TestContext } from 'node:test';
import { CanvasTextMetrics, Container, Sprite, Texture } from 'pixi.js';
import 'pixi.js/events';
import { LteVisitAnalytics } from '../../src/analytics/LteAnalytics';
import type { CalendarResponse, OccurrenceDescriptor } from '../../src/lte/contract/calendar';
import { EventEntryFlow } from '../../src/lte/EventEntryFlow';
import type { EventEntryState } from '../../src/lte/eventEntry';
import type { CampaignEventOptions } from '../../src/ui/lte/EventUiTypes';
import { HudModal, hudNavigation } from '../../src/ui/HudModal';
import { rvFunnelFixture } from '../platform/rvFunnelFixture';

const ref = { id: 'flash-freeze', version: 2, sha256: 'a'.repeat(64), bytes: 1 };
const occurrence: OccurrenceDescriptor = {
  id: 'occ-0019', revision: 1, startsAt: '2026-11-29T18:55:00.000Z', endsAt: '2026-12-02T18:55:00.000Z',
  skin: ref, balance: ref, rewardPack: ref, minClientVersion: null,
};

function fixture(t: TestContext) {
  const transport = rvFunnelFixture(t);
  const saved = new Map<string, string>();
  const analytics = new LteVisitAnalytics({
    playerId: () => 'player', accountCurrent: () => true, canObserve: () => true,
    activeOccurrence: () => occurrence, hasSave: () => false, events: transport.analytics,
    storage: { getItem: key => saved.get(key) ?? null, setItem: (key, value) => { saved.set(key, value); } },
  });
  return { analytics, async rows() {
    await transport.analytics.flush();
    return transport.rows.map(event => {
      assert.equal(event.name, 'lte');
      assert.equal(event.params.lte_id, occurrence.id);
      assert.equal(event.params.lte_name, occurrence.skin.id);
      return event.params;
    });
  } };
}

test('LTE entry requires an accessible active tile and reports each actual briefing opening', async t => {
  // Treat Vite asset URLs as strings. Exercise the real HUD, Pixi navigation and modal stack without a canvas.
  register('data:text/javascript,' + encodeURIComponent(`
    export function load(url, context, nextLoad) {
      return url.endsWith('?url')
        ? { format: 'module', shortCircuit: true, source: 'export default import.meta.url' }
        : nextLoad(url, context);
    }
  `), import.meta.url);
  const { CampaignEventEntry } = await import('../../src/ui/lte/CampaignEventEntry');
  const matchMedia = () => ({ matches: true });
  const document = Object.assign(new EventTarget(), { hidden: false });
  Object.assign(globalThis, { window: Object.assign(new EventTarget(), { matchMedia }), document, matchMedia });
  t.mock.method(CanvasTextMetrics, 'measureText', () => ({ width: 50, height: 15 }));
  const art = (parent: Container) => parent.addChild(new Sprite(Texture.WHITE));
  const button = (parent: Container) => ({ face: parent.addChild(new Container()), press() {} });
  const kit = {
    art, panel: art, rule: art, icon: art, dialogPanel: art, dialogButton: button, finishButton: button,
    label: (parent: Container, text: string) => Object.assign(art(parent), { text, style: {} }),
  };
  let state: EventEntryState = { kind: 'upcoming', occurrence, seconds: 600 };
  const { analytics, rows } = fixture(t);
  const entry = new CampaignEventEntry({
    kit, analytics, inbox: { outstanding: () => 0 }, entry: () => state, stale: () => false,
    details: () => undefined, phase: () => ({ kind: 'idle' }), prepareEntry() {},
  } as unknown as CampaignEventOptions);
  const stage = new Container({ eventMode: 'passive' });
  stage.addChild(entry.entries, entry.root);
  const dialog = new HudModal(stage.addChild(new Container()), () => {});
  t.after(() => {
    dialog.destroy();
    entry.destroy();
    stage.destroy({ children: true });
    for (const key of ['window', 'document', 'matchMedia']) Reflect.deleteProperty(globalThis, key);
  });
  const update = (blocked = false) => entry.update(0, 820, 0, 0, 100, blocked);
  const open = () => {
    assert.ok(hudNavigation.tab(false));
    assert.equal(hudNavigation.focus?.node.label, 'lte-entry');
    hudNavigation.focus!.release(true);
    assert.ok(entry.busy);
    update();
    update();
    entry.close();
  };
  update();
  open();
  state = { kind: 'active', occurrence, joined: false, updateRequired: true, seconds: 600 };
  update();
  open();
  state = { ...state, updateRequired: false };
  update(true);
  stage.visible = false;
  update();
  stage.visible = true;
  stage.renderable = false;
  update();
  stage.renderable = true;
  document.hidden = true;
  update();
  document.hidden = false;
  dialog.showModal(false);
  update();
  dialog.close(false);
  assert.deepEqual((await rows()).map(p => [p.action, p.briefing_state]), [
    ['briefing_open', 'upcoming'], ['briefing_open', 'update-required'],
  ]);
  update();
  update();
  open();
  update();
  open();
  const active = (await rows()).slice(2);
  assert.deepEqual(active.map(p => [p.action, p.briefing_state]), [
    ['available', undefined], ['briefing_open', 'active'], ['briefing_open', 'active'],
  ]);
  assert.notEqual(active[1].briefing_id, active[2].briefing_id);
});

test('preparation and retries remain distinct from requests to play, with failures attributed to the right phase', async t => {
  const snapshot: CalendarResponse = {
    serverTime: occurrence.startsAt, refreshAfterSeconds: 60, next: null, previous: null, awards: { outstanding: 0 },
    active: { occurrence, joined: false, eligibility: { eligible: true, reason: null } },
  };
  let offline = false, missing = true, pending = false;
  const { analytics, rows } = fixture(t);
  const flow = new EventEntryFlow({
    analytics,
    calendar: { snapshot, serverNow: () => Date.parse(occurrence.startsAt),
      async refresh() { if (offline) throw new TypeError('offline'); return snapshot; } },
    modes: { joined: new Set(), enter: () => assert.fail('no visit was admitted') },
    rewardsBeforeEntry: () => pending,
    async loadContent() { if (missing) throw Error('missing package'); return {}; },
    async join() { throw Error('server'); },
  } as unknown as ConstructorParameters<typeof EventEntryFlow>[0]);
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const id = occurrence.id;
  analytics.briefingOpen(occurrence, 'active');
  flow.prepare(id);
  await tick();
  missing = false;
  flow.retry();
  await tick();
  flow.enter(id);
  flow.enter(id);
  await tick();
  offline = true;
  flow.retry();
  await tick();
  offline = false;
  pending = true;
  flow.enter(id, 'notification');
  await tick();
  const events = await rows();
  assert.deepEqual(events.map(p => [p.action, p.entry_source, p.failure_phase, p.failure_reason]), [
    ['briefing_open', undefined, undefined, undefined],
    ['enter_failed', 'prepare', 'downloading', 'download'],
    ['enter_attempt', 'briefing', undefined, undefined], ['enter_failed', 'briefing', 'joining', 'server'],
    ['enter_attempt', 'retry', undefined, undefined], ['enter_failed', 'retry', 'calendar', 'offline'],
    ['enter_attempt', 'notification', undefined, undefined], ['enter_failed', 'notification', 'calendar', 'rewards-pending'],
  ]);
  assert.equal(events[1].entry_flow_id, undefined);
  assert.ok(events[0].briefing_id);
  assert.ok(events.slice(0, 6).every(p => p.briefing_id === events[0].briefing_id));
  assert.ok(events.slice(6).every(p => p.briefing_id === undefined));
  assert.equal(new Set([events[2], events[4], events[6]].map(p => p.entry_flow_id)).size, 3);
  for (const i of [2, 4, 6]) assert.equal(events[i].entry_flow_id, events[i + 1].entry_flow_id);
});

test('a cancelled download cannot report a late failure against the replacement entry request', async t => {
  const { analytics, rows } = fixture(t);
  const snapshot = { active: { occurrence, eligibility: { eligible: true } } };
  const first = Promise.withResolvers<never>();
  let downloads = 0, pending = false;
  const flow = new EventEntryFlow({
    analytics,
    calendar: { snapshot, serverNow: () => Date.parse(occurrence.startsAt), refresh: async () => snapshot },
    modes: { joined: new Set(), enter: () => assert.fail('no visit was admitted') },
    rewardsBeforeEntry: () => pending,
    async loadContent() {
      if (++downloads === 1) return first.promise;
      pending = true;
      return {};
    },
    join: () => assert.fail('no registration was attempted'),
  } as unknown as ConstructorParameters<typeof EventEntryFlow>[0]);
  flow.enter(occurrence.id);
  await Promise.resolve();
  flow.cancel();
  flow.enter(occurrence.id);
  first.reject(Error('cancelled transfer'));
  await new Promise(resolve => setImmediate(resolve));
  const events = await rows();
  assert.deepEqual(events.map(p => p.action), ['enter_attempt', 'enter_attempt', 'enter_failed']);
  assert.notEqual(events[0].entry_flow_id, events[1].entry_flow_id);
  assert.equal(events[2].entry_flow_id, events[1].entry_flow_id);
  assert.equal(events[2].failure_reason, 'rewards-pending');
  assert.equal(events[2].failure_phase, 'downloading');
});
