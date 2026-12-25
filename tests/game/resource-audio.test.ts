import assert from 'node:assert/strict';
import test from 'node:test';
import { Container, Sprite } from 'pixi.js';
import { cues, type Cue } from '../../src/audio/CueCatalog';
import { cueMix } from '../../src/audio/CueMix';
import { eventResource, resourceCues, type ResourceKind } from '../../src/audio/ResourceSound';
import { BigNumber } from '../../src/game-data/BigNumber';
import { RewardFlight } from '../../src/ui/rewards/RewardFlight';
import { QuestClaimMotion } from '../../src/ui/QuestClaimMotion';
import { RingFlyout } from '../../src/ui/RingFlyout';
import { BoxRewardGrid } from '../../src/ui/boxes/BoxRewardGrid';
import { UpgradeHold } from '../../src/ui/UpgradeHold';
import type { HudKit } from '../../src/ui/HudKit';
import { synthAudioFixture } from './synthAudioFixture';

const resources = Object.keys(resourceCues) as ResourceKind[];
function browser(t: Parameters<typeof synthAudioFixture>[0], reduced = false) {
  const f = synthAudioFixture(t);
  t.mock.method(Math, 'random', () => 0);
  const match = () => ({ matches: reduced });
  Object.assign(window, { matchMedia: match });
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
  Object.defineProperty(globalThis, 'matchMedia', { configurable: true, value: match });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'matchMedia', descriptor);
    else Reflect.deleteProperty(globalThis, 'matchMedia');
  });
  return f;
}
function assertCue(f: ReturnType<typeof synthAudioFixture>, before: number, cue: Cue) {
  const tones = cues[cue].tones, sources = f.context.sources.slice(before);
  assert.equal(sources.length, tones.length, cue);
  sources.forEach((source, i) => {
    assert.equal(source.type, tones[i].waveform);
    assert.equal(source.frequency.events[0].value, tones[i].fromHz * 2 ** (cueMix[cue].semitones / 12));
  });
}
const kit = {
  panel: (parent: Container) => parent.addChild(new Sprite()),
  icon: (parent: Container) => parent.addChild(new Sprite()),
} as unknown as HudKit;

test('every resource has its own timbre and a matching but distinct collection cue', () => {
  for (const phase of ['drop', 'collect'] as const) {
    const timbres = resources.map(kind => JSON.stringify(cues[resourceCues[kind][phase]].tones));
    assert.equal(new Set(timbres).size, resources.length);
    for (const kind of resources) assert.ok(cues[resourceCues[kind][phase]].intervalMs! >= 60);
  }
  assert.equal(eventResource('event-rings'), 'rings');
  assert.equal(eventResource('blue-cash'), 'blueCash');
  assert.equal(eventResource('gems'), 'gems');
  assert.equal(eventResource('manager-card'), 'managerCards');
  assert.equal(eventResource('manager'), 'managerCards');
  assert.equal(eventResource('station-card'), 'stationCards');
});

test('pooled flights sound once at the ground contact and once at HUD arrival for every resource', async t => {
  const f = browser(t);
  await f.sound.previewCue('button'); f.endVoices();
  const root = new Container(), flight = new RewardFlight(root.addChild(new Sprite()));
  for (const kind of resources) {
    f.context.currentTime += 2;
    let before = f.context.sources.length;
    flight.start(195, 400, 0, 1, 1, kind === 'rings', .2, kind);
    flight.update(.79, 30, 30);
    assert.equal(f.context.sources.length, before, 'no sound during launch or stagger');
    f.context.currentTime += .02;
    flight.update(.02, 30, 30);
    assertCue(f, before, resourceCues[kind].drop);
    before = f.context.sources.length;
    flight.update(.1, 30, 30);
    assert.equal(f.context.sources.length, before, 'second bounce does not double the sound');
    f.endVoices(); f.context.currentTime += 1;
    assert.equal(flight.update(1, 30, 30), true);
    assertCue(f, before, resourceCues[kind].collect);
    before = f.context.sources.length;
    assert.equal(flight.update(2, 30, 30), false);
    assert.equal(f.context.sources.length, before, 'retired flights cannot collect twice');
    f.endVoices();
  }
});

test('hidden, cancelled and skipped reward animations do not replay landing sounds', async t => {
  const f = browser(t);
  await f.sound.previewCue('button'); f.endVoices();
  const hud = new Container(), root = hud.addChild(new Container());
  const flight = new RewardFlight(root.addChild(new Sprite()));
  let before = f.context.sources.length;
  flight.start(195, 400, 0, 1, 1, true);
  flight.clear();
  flight.update(2, 30, 30);
  assert.equal(f.context.sources.length, before);
  for (const property of ['visible', 'renderable'] as const) {
    hud[property] = false;
    flight.start(195, 400, 0, 1, 1, true);
    flight.update(.61, 30, 30);
    flight.update(1.1, 30, 30);
    assert.equal(f.context.sources.length, before);
    hud[property] = true;
  }
  flight.start(195, 400, 0, 1, 1, true);
  flight.update(5, 30, 30);
  assertCue(f, before, 'coins'); // A skipped frame cannot play an old drop and collection together.
});

test('a large icon burst is bounded, with independent drop and collection throttles', async t => {
  const f = browser(t);
  await f.sound.previewCue('button'); f.endVoices();
  const root = new Container();
  const flights = Array.from({ length: 64 }, () => new RewardFlight(root.addChild(new Sprite())));
  for (const flight of flights) flight.start(195, 400, 0, 1, 1, true);
  let before = f.context.sources.length;
  for (const flight of flights) flight.update(.61, 30, 30);
  assertCue(f, before, 'ringFlyout');
  f.endVoices(); f.context.currentTime += 1;
  before = f.context.sources.length;
  for (const flight of flights) flight.update(1.1, 30, 30);
  assertCue(f, before, 'coins');
});

test('quest gems sound at release and counter arrival, while clearing a flight stays quiet', async t => {
  const f = browser(t);
  await f.sound.previewCue('button'); f.endVoices();
  const root = new Container(), counter = root.addChild(new Sprite());
  let landed = 0;
  const motion = new QuestClaimMotion(counter, () => landed++);
  root.addChild(motion.root);
  const claim = () => {
    const card = root.addChild(new Container()), gem = card.addChild(new Sprite());
    motion.play(0, card, gem, '100');
  };
  let before = f.context.sources.length;
  claim();
  assertCue(f, before, 'gemDrop');
  before = f.context.sources.length;
  motion.update(.50);
  assert.equal(f.context.sources.length, before);
  f.context.currentTime += .51; f.endVoices();
  motion.update(.02);
  assertCue(f, before, 'gemCollect');
  assert.equal(landed, 1);
  f.context.currentTime += 1; f.endVoices();
  claim();
  before = f.context.sources.length;
  motion.clear(); motion.update(10);
  assert.equal(f.context.sources.length, before);
  assert.equal(landed, 1);
});

test('reduced motion confirms resource collection immediately with no delayed audio', async t => {
  const f = browser(t, true);
  await f.sound.previewCue('button'); f.endVoices();
  const root = new Container(), target = root.addChild(new Sprite());
  const flyout = new RingFlyout(kit, target);
  root.addChild(flyout.root);
  let before = f.context.sources.length;
  flyout.play(target, new BigNumber('100'));
  assertCue(f, before, 'coins');
  before = f.context.sources.length;
  flyout.update(10);
  assert.equal(f.context.sources.length, before);
  const motion = new QuestClaimMotion(target, () => assert.fail('no flight when motion is reduced'));
  root.addChild(motion.root);
  motion.play(0, root.addChild(new Container()), root.addChild(new Sprite()), '10');
  assertCue(f, before, 'gemCollect');
  before = f.context.sources.length;
  motion.update(10);
  assert.equal(f.context.sources.length, before);
});

test('card grid landing callbacks follow stagger and skip controls once, without replay after completion', t => {
  browser(t);
  const landed: number[] = [];
  const grid = new BoxRewardGrid(kit, 3, () => 'Card', index => landed.push(index));
  grid.update(.2);
  assert.deepEqual(landed, []);
  grid.update(.02);
  assert.deepEqual(landed, [0]);
  grid.advance();
  assert.deepEqual(landed, [0, 1]);
  grid.revealAll();
  assert.deepEqual(landed, [0, 1, 2]);
  grid.update(20); grid.revealAll();
  assert.deepEqual(landed, [0, 1, 2]);
});

test('each successful purchase in a sustained 30 ms upgrade sequence has an immediate bounded sound', async t => {
  const f = browser(t);
  await f.sound.previewCue('button'); f.endVoices();
  const abort = new AbortController(), hold = new UpgradeHold(abort.signal);
  t.after(() => abort.abort());
  let purchases = 0;
  hold.start(() => {
    purchases++;
    assert.equal(f.sound.play('upgrade'), true, 'each accepted purchase stays audible');
    return true;
  });
  let fastest = 0, previousPurchase = 0, previousAt = 0;
  for (let tick = 1; tick <= 120; tick++) {
    f.context.currentTime = tick * .03;
    for (const source of f.context.sources) if (source.stops[0]! <= f.context.currentTime && !source.disconnected) source.end();
    hold.update(.03);
    if (purchases !== previousPurchase) {
      if (Math.abs(f.context.currentTime - previousAt - .03) < 1e-6) fastest++;
      previousPurchase = purchases; previousAt = f.context.currentTime;
    }
    assert.ok(f.context.sources.filter(source => !source.disconnected).length <= 16);
  }
  assert.ok(fastest > 80, 'test reached and sustained the fastest upgrade cadence');
  assert.equal(f.context.sources.length - 1, purchases * cues.upgrade.tones.length);
  const before = f.context.sources.length;
  hold.cancel(); hold.update(1); hold.release();
  assert.equal(f.context.sources.length, before, 'release cannot make another purchase sound');
});
