import { availableLocales } from '../../src/localization/LocaleService';
import { setLocale } from '../../src/localization';
import { eventVenueLevel } from '../../src/lte/content/eventVenue';
import { castName } from '../../src/lte/content/skinText';
import { stationName, stationQuestIcon } from '../../src/game/stations/StationLayout';
import { Mesh, Vector2 } from 'three/webgpu';
import { airfieldModels } from '../../src/lte/eventClass/alien-pickup/Airfield';
import { decoy, spacecraft } from '../../src/lte/eventClass/alien-pickup/Saucer';
import occlusion from '../../src/lte/eventClass/alien-pickup/occlusion.json';
import { fieldCenterY } from '../../src/game/managers/FieldManagers';
import { eventFieldManagers } from '../../src/ui/lte/eventFieldManagers';
import { Walker } from '../../src/game/crowd/DoorTraffic';
import { createEvent } from '../../src/lte/eventClass/alien-pickup';
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import rawBalance from '../../backend/lte/balances/idle-outpost-b3/2/balance.json';
import published from '../../backend/lte/published.json';
import rawRewards from '../../backend/lte/reward-packs/alien-pickup-managers/3/pack.json';
import { decoyGuide } from '../../src/lte/content/eventCastArt';
import { exclusiveRotation } from '../../src/lte/content/exclusiveRotation';
import classicSkin from '../../backend/lte/skins/alien-pickup/8/skin.json';
import catalog18 from '../../backend/lte/client-catalogs/18.json';
import rawSkin from '../../backend/lte/skins/alien-pickup/9/skin.json';
import previousSkin from '../../backend/lte/skins/alien-pickup/6/skin.json';
import { bindEventAdRewards, type RewardedAds } from '../../src/app/RewardedAds';
import { BigNumber } from '../../src/game-data/BigNumber';
import preferred from '../../src/game/preferred.json';
import { readSettings } from '../../src/game/settings';
import { World } from '../../src/game/World';
import { EventSession } from '../../src/lte/EventSession';
import { clientCatalog } from '../../src/lte/content/clientCatalog';
import { readRewardPack } from '../../src/lte/content/readRewardPack';
import { readSkin } from '../../src/lte/content/readSkin';
import { applyEventSceneLayout } from '../../src/lte/content/eventSceneLayout';
import { resolveEventContent } from '../../src/lte/content/resolveEventContent';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import type { EventEconomySave } from '../../src/lte/economy/EventEconomyState';
import type { EventClassContext } from '../../src/lte/eventClass/EventClass';
import { eventGameplay } from '../../src/lte/eventClass/EventGameplay';
import { watchPackageAction } from '../../src/ui/lte/watchPackageAction';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime/balance';

function pin(id: string, version: number) {
  const entry = published.entries.find((row) => row.id === id && row.version === version);
  assert.ok(entry, `Missing published content ${id}@${version}`);
  return entry;
}

const refs = {
  skin: pin(rawSkin.id, rawSkin.version),
  balance: pin('idle-outpost-b3', 2),
  rewardPack: pin('alien-pickup-managers', 3),
};
const content = applyEventSceneLayout(
  resolveEventContent(
    refs,
    readSkin(rawSkin),
    loadLteBalance(rawBalance),
    readRewardPack(rawRewards),
    () => clientCatalog,
    200
  )
);

test('classic and Area 51 share the Outpost progression and exclusive prize', () => {
  const classic = resolveEventContent(
    { ...refs, skin: pin(classicSkin.id, classicSkin.version) },
    readSkin(classicSkin),
    loadLteBalance(rawBalance),
    readRewardPack(rawRewards),
    () => catalog18,
    200
  );
  assert.deepEqual(classic.stages, content.stages);
  assert.deepEqual(classic.venue.stations, content.venue.stations);
  assert.deepEqual([...classic.managers.keys()], [...content.managers.keys()]);
  assert.equal(classic.skin.eventClass, 'none');
  assert.equal(content.skin.requiresCatalog, 20);
  assert.equal(content.managers.get('currency')?.art, 'echo-radio');
  assert.equal(content.managers.get('global1')?.art, 'orion-agent');
  assert.deepEqual(content.stages.at(-1)?.items, [{ kind: 'event-manager-level', managerId: 'ufo-spotter' }]);
  assert.deepEqual(exclusiveRotation.find(row => row.skin === rawSkin.id), {
    skin: rawSkin.id, skinVersion: rawSkin.version, manager: 'ufo-spotter',
    balance: 'idle-outpost-b3@2', pack: refs.rewardPack.id, packVersion: refs.rewardPack.version,
  });
});

function visit(t: TestContext, saved?: EventEconomySave) {
  const economy = new EventEconomy({
    content,
    saved,
    gems: { gems: new BigNumber(), onChange: () => () => {} },
    commit() {},
  });
  const world = new World(readSettings(preferred));
  const session = new EventSession({
    content,
    economy,
    scene: world,
    timekeeper: { simulationPaused: false, step: () => 1 / 60, away: { recordInput() {} } },
  });
  world.startRun(session);
  const clay = world.art.clay;
  const before = clay.mesh.geometry.index!.count;
  const gameplay = eventGameplay(world, economy),
    scene = world.eventScene();
  let arrive: (() => number | null) | null = null;
  const install = gameplay.passengers.onArrival;
  gameplay.passengers.onArrival = (handler) => {
    arrive = handler;
    install(handler);
  };
  function arrivals(n: number) {
    for (let i = 0; i < n; i++) assert.equal(arrive?.(), null);
  }
  const event = createEvent({
    gameplay,
    scene,
    get read() {
      return economy.model;
    },
    audio: {
      play(tones) {
        assert.ok(tones.reduce((v, tone) => v + tone.gain, 0) <= 0.15);
        return true;
      },
    },
  } as EventClassContext);
  if (saved) event.onResume();
  else event.onStart();
  t.after(() => {
    event.onEnd();
    event.dispose();
    scene.release();
    assert.equal(clay.mesh.geometry.index!.count, before, 'restore original solids exactly once');
    session.dispose();
    economy.dispose();
    world.dispose();
  });
  return { world, gameplay, event, economy, arrivals, session, state: gameplay.state, scene, clay };
}

test('Area 51 has eight event outfits, localized cast names and five modeled stations', async (t) => {
  const level = eventVenueLevel(content);
  const crew = [...content.managers.values(), decoyGuide(content.skin)!];
  assert.deepEqual(Object.fromEntries(crew.map((m) => [m.sourceArt, m.art])), {
    'ufo-spotter': 'pip-alien',
    pilot: 'jet-test-pilot',
    medic: 'nova-researcher',
    'rail-conductor': 'bolt-mechanic',
    'ferry-captain': 'skipper-sheriff',
    dispatcher: 'echo-radio',
    executive: 'orion-agent',
    explorer: 'scout-witness',
  });
  for (const m of crew) {
    assert.ok(clientCatalog.managerArt.includes(m.sourceArt!));
    assert.ok(!clientCatalog.managerArt.includes(m.art));
  }
  assert.equal(level.sceneLayout?.openingView.elevation, 42);
  assert.deepEqual(
    level.stations.map((_, i) => stationQuestIcon(level, i).icon),
    ['quest-radar', 'quest-rocket', 'quest-pod', 'quest-moon', 'quest-hover']
  );
  t.after(() => setLocale('en'));
  for (const { id } of availableLocales) {
    await setLocale(id);
    const messages = content.skin.translations![id].messages!;
    assert.deepEqual(
      level.stations.map((_, i) => stationName(level, i)),
      ['Subway', 'Bus Stop', 'Ambulance Bay', 'Local Train', 'Ferry Slip'].map((key) => messages[key])
    );
    for (const member of crew) {
      assert.equal(
        castName(content.skin, member),
        id === 'en' ? member.name : content.skin.translations![id].cast![member.sourceArt!]
      );
    }
  }
});

test('the staggered runway extends past the opening view without changing its camera', (t) => {
  const { world } = visit(t);
  const layout = rawSkin.venues[0].presentation.layout;
  assert.deepEqual(layout.openingView, previousSkin.venues[0].presentation.layout.openingView);
  assert.equal(rawSkin.behaviorConfig.elevation, previousSkin.behaviorConfig.elevation);
  for (let i = 1; i < layout.slots.length; i++) {
    const previous = layout.slots[i - 1], current = layout.slots[i];
    assert.ok(current.depth - previous.depth > 8);
    assert.ok(current.side * previous.side < 0);
  }
  world.resize(390, 844, 844);
  world.camera.updateMatrixWorld();
  for (const i of [0, 1]) assert.ok(Math.abs(world.stationScreenPosition(i)!.y) < .8);
  for (const i of [3, 4]) assert.ok(world.stationScreenPosition(i)!.y < -1);
  assert.equal(world.stationAt(new Vector2(330 / 390 - .5, 351 / 844 - .5), 0), 0, 'upper dish rim is tappable');
  for (const i of [0, 2]) {
    const p = world.plaza!.places[i], mark = p.appearance!.landmark!;
    const x = p.center.x + mark.x * Math.cos(p.angle) + mark.z * Math.sin(p.angle);
    const z = p.center.z - mark.x * Math.sin(p.angle) + mark.z * Math.cos(p.angle);
    assert.ok(p.hit(x, z, .27), 'solid landmarks block pedestrians');
  }
});

test('all seven managers stay tappable as the player scrolls down the airfield', (t) => {
  const { world, economy } = visit(t);
  const members = [...content.managers.values()];
  for (const id of economy.stationIds) economy.runtime.setBusinessLevel(id, 10);
  for (const member of members) economy.runtime.setCharacter(member.characterId, true, 1);
  world.resize(390, 844, 844);
  world.camera.updateMatrixWorld();
  const field = eventFieldManagers(world, economy);
  const draw = t.mock.method(world.fieldManagers, 'set');
  field.refresh();
  const cards = draw.mock.calls[0].arguments[0];
  assert.equal(cards.length, 7);
  // Check the gate team before leaving the opening view.
  members.sort((a, b) => Number(a.role === 'lead') - Number(b.role === 'lead'));
  for (const member of members) {
    if (member.role === 'lead') {
      world.panToStation(member.stationSlot!);
      world.camera.updateMatrixWorld();
    }
    const point = cards.find((card) => card.id === member.art)!.position.clone();
    point.y += fieldCenterY;
    point.project(world.camera);
    assert.ok(Math.abs(point.x) < .89 && Math.abs(point.y) < .9, member.art);
    const hit = field.at(point.x / 2, -point.y / 2, 844);
    assert.deepEqual(hit, member.role === 'lead'
      ? { location: 'station', id: economy.model.stations[member.stationSlot!].id }
      : { location: 'wall', id: member.characterId });
  }
  field.destroy();
});

test('baked models fit the shared solid draw and a single translucent effects draw', (t) => {
  const models = { ...airfieldModels, decoy, saucer: spacecraft };
  for (const key of Object.keys(models) as (keyof typeof models)[]) {
    const data = models[key]().surfaceData();
    assert.equal(occlusion[key].length * 3, data.positions.length, 'rebake ' + key);
    assert.ok(data.normals.every(Number.isFinite));
  }
  const { scene, clay } = visit(t);
  const effects: Mesh[] = [];
  scene.root.traverse((n) => {
    if (n instanceof Mesh) effects.push(n);
  });
  assert.equal(effects.length, 1);
  assert.ok(effects[0].geometry.index!.count / 3 < 1500);
  assert.ok(clay.mesh.geometry.index!.count / 3 < 55000);
});

test('the saucer only visits for an eligible pickup or a decoy rescue', (t) => {
  const { gameplay, scene, event, economy, state, arrivals } = visit(t);
  const ship = scene.root.getObjectByName('Pickup saucer')!;
  const beam = scene.root.getObjectByName('Tractor beam')!;
  const ring = scene.root.getObjectByName('Pickup warning')!;
  const visible = () => [ship.visible, beam.visible, ring.visible];
  const hidden = [false, false, false];
  assert.deepEqual(visible(), hidden);
  economy.runtime.setBusinessLevel(economy.stationIds[0], 1);
  arrivals(8);
  event.update(15);
  assert.deepEqual(visible(), hidden, 'no target on an empty runway');
  for (let i = 0; i < 4; i++) gameplay.spawnWalkers(0, 1, '7', state.x, state.z);
  event.update(.35);
  assert.deepEqual(visible(), [true, false, true], 'approach and warning');
  assert.equal(state.captured, 0);
  event.update(.82);
  assert.deepEqual(visible(), [true, true, true]);
  assert.equal(state.captured, 1);
  event.update(1.55);
  assert.deepEqual(visible(), [true, false, false], 'depart after the rider reaches the ship');
  event.update(12);
  assert.deepEqual(visible(), hidden, 'no more quota despite the remaining crowd');
  assert.ok(economy.grantPackageAction('recall', undefined, 1));
  event.update(1.1);
  assert.deepEqual(visible(), [true, true, true]);
  event.update(3);
  assert.equal(state.returned, 1);
  assert.deepEqual(visible(), hidden);
  arrivals(80);
  event.update(30);
  assert.deepEqual(visible(), hidden, 'no passes while protected');
});

test('Alien Pickup limits each abduction and never takes the final two passengers', (t) => {
  const { gameplay, event, economy, state, arrivals } = visit(t);
  assert.equal(content.venue.stations.length, 5);
  assert.equal(content.stages.length, 50);
  economy.runtime.setBusinessLevel(economy.stationIds[0], 1);
  event.update(6);
  for (let i = 0; i < 4; i++) assert.equal(gameplay.spawnWalkers(0, 1, '7', state.x, state.z), 1);
  arrivals(7);
  event.update(1);
  assert.equal(state.captured, 0);
  assert.equal(economy.packageAction, undefined);
  arrivals(1);
  event.update(5);
  assert.equal(state.captured, 1);
  arrivals(32);
  event.update(12);
  assert.equal(state.captured, 2);
  assert.equal(gameplay.passengers.available, 2);
  event.update(40);
  assert.equal(gameplay.passengers.available, 2);
});

test('the video releases each captured rider once and protects five minutes across visits', async (t) => {
  let v = visit(t);
  v.economy.runtime.setBusinessLevel(v.economy.stationIds[0], 1);
  v.event.update(6);
  for (let i = 0; i < 10; i++) v.gameplay.spawnWalkers(0, 1, '7', v.state.x, v.state.z);
  v.arrivals(24);
  v.event.update(4.5);
  assert.equal(v.state.captured, 3);
  assert.equal(v.gameplay.passengers.available, 7);
  for (const { id } of availableLocales) {
    if (id === 'en') continue;
    const action = v.economy.packageAction!;
    const copy = content.skin.translations![id];
    assert.ok(copy.messages![action.title] && copy.messages![action.videoDismissed!]);
    assert.match(copy.plurals![action.count!.other].other, /\{count\}/);
  }
  let outcome: 'dismissed' | 'unavailable' | 'rewarded' = 'dismissed';
  const ads: RewardedAds = {
    isReady: () => true,
    async show() {
      return outcome;
    },
  };
  let receipt = '';
  t.after(
    bindEventAdRewards((_, placement, id, target) => {
      assert.equal(placement, 'event-package-action');
      assert.deepEqual(target, { skinHash: refs.skin.sha256, instance: 1 });
      receipt = id;
      return v.economy.grantPackageAction(id, undefined, 1);
    })
  );
  const watch = () =>
    watchPackageAction(ads, 'occ-0023', 1, (n) => v.economy.reservePackageAction(n), false, refs.skin.sha256);
  assert.equal(await watch(), 'dismissed');
  outcome = 'unavailable';
  assert.equal(await watch(), 'unavailable');
  assert.equal(v.economy.packageAction?.instance, 1);
  outcome = 'rewarded';
  assert.equal(await watch(), 'granted');
  v = visit(t, v.economy.save(1000));
  v.event.update(1.75);
  assert.equal(v.state.returned, 1);
  assert.equal(v.economy.packageAction, undefined);
  v = visit(t, v.economy.save(2750));
  v.event.update(1);
  assert.equal(v.state.returned, 3);
  assert.ok(v.economy.grantPackageAction(receipt, undefined, 1));
  v.event.update(297);
  assert.equal(v.state.protectedLeft, 0.25);
  assert.equal(v.state.returned, 3);
  v.event.update(0.25);
  assert.equal(v.economy.packageAction, undefined);
  assert.equal(v.state.round, 2);
  assert.equal(v.state.quota, 0);
  assert.equal(v.economy.grantPackageAction('stale', undefined, 1), false);
});

test('the manifest grows beyond three and rebooks the entire wave to its original stations', (t) => {
  const v = visit(t);
  v.event.update(6);
  for (const [slot, id] of v.economy.stationIds.entries()) {
    v.economy.runtime.setBusinessLevel(id, 31);
    for (let i = 0; i < 16; i++) v.gameplay.spawnWalkers(slot, 1, '7', v.state.x, v.state.z);
  }
  v.arrivals(80);
  v.event.update(4);
  assert.equal(v.state.captured, 10);
  assert.equal(v.gameplay.passengers.available, 70);
  v.arrivals(80);
  v.event.update(9);
  assert.equal(v.economy.packageAction?.count?.value(), 20);
  assert.equal(v.gameplay.passengers.available, 60);
  assert.ok(v.economy.grantPackageAction('wave', undefined, 1));
  v.event.update(1);
  v.arrivals(160);
  assert.equal(v.state.quota, 0);
  v.event.update(2);
  assert.equal(v.state.returned, 20);
  assert.equal(v.gameplay.passengers.available, 80);
  for (let slot = 0; slot < 5; slot++) {
    assert.equal(v.economy.transit.unpaid(slot), 16);
    assert.equal(v.state['hold' + slot], 0);
  }
});

test('the five-seat opening subway pays one ring per rescue only at the gate', (t) => {
  const { economy, gameplay, event, session, arrivals, state } = visit(t);
  economy.runtime.setBusinessLevel(economy.stationIds[0], 1);
  assert.equal(economy.model.stations[0].ringsPerWalker.toIntegerString(), '1');
  event.update(6);
  arrivals(8);
  for (let i = 0; i < 3; i++) gameplay.spawnWalkers(0, 1, '1', state.x, state.z);
  event.update(4);
  assert.equal(state.captured, 1);
  assert.ok(economy.grantPackageAction('opening', undefined, 1));
  event.update(3);
  assert.equal(state.returned, 1);
  assert.equal(economy.score, '0');
  const rider = new Walker(0, 1);
  rider.station = 0;
  rider.weight = 1;
  for (let i = 0; i < 3; i++) session.admit(0, 0, false, rider);
  economy.transit.flush();
  assert.equal(economy.score, '3');
});
