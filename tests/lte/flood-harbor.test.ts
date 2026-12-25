import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import published from '../../backend/lte/published.json';
import preferred from '../../src/game/preferred.json';
import { BigNumber } from '../../src/game-data/BigNumber';
import { managerClearanceRadius } from '../../src/game/managers/ManagerClearance';
import { walkerDiameter } from '../../src/game/crowd/PavementBodies';
import { PackedApproach, type PackedPassenger } from '../../src/game/crowd/PackedApproach';
import { PavementBody } from '../../src/game/crowd/PavementBodies';
import { EntrancePavement } from '../../src/game/crowd/EntranceWalk';
import layouts from '../../src/game/data/station-layouts.json';
import { HarborGround, wadingHeight } from '../../src/game/layouts/HarborGround';
import { gateAxis } from '../../src/game/gate/GateContact';
import { stationColor, stationLayout, stationName } from '../../src/game/stations/StationLayout';
import { eventVenueLevel } from '../../src/lte/content/eventVenue';
import { eventManagerBadge } from '../../src/ui/lte/eventManagerBadge';
import { HarborChannels } from '../../src/game/layouts/HarborChannels';
import { World } from '../../src/game/World';
import { readSettings } from '../../src/game/settings';
import { EventSession } from '../../src/lte/EventSession';
import { EventEconomy } from '../../src/lte/economy/EventEconomy';
import { clientCatalog } from '../../src/lte/content/clientCatalog';
import { applyEventSceneLayout } from '../../src/lte/content/eventSceneLayout';
import { readSkin } from '../../src/lte/content/readSkin';
import { readRewardPack } from '../../src/lte/content/readRewardPack';
import { resolveEventContent } from '../../src/lte/content/resolveEventContent';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime/balance';

function publishedDoc(id: string, version: number) {
  const ref = published.entries.find((row) => row.id === id && row.version === version)!;
  return {
    ref,
    body: JSON.parse(readFileSync(new URL('../../backend/lte/' + ref.file, import.meta.url), 'utf8')),
  };
}

const skin = publishedDoc('the-great-flood', 3);
const balance = publishedDoc('tpb-wobble', 1);
const pack = publishedDoc('the-great-flood-managers', 3);
const original = resolveEventContent(
  { skin: skin.ref, balance: balance.ref, rewardPack: pack.ref },
  readSkin(skin.body),
  loadLteBalance(balance.body),
  readRewardPack(pack.body),
  () => clientCatalog,
  200,
);
const content = applyEventSceneLayout(original, {});

test('a visual venue preserves Flood sheet order, cast and wheel calibration', () => {
  assert.equal(applyEventSceneLayout(original), original);
  assert.throws(() => applyEventSceneLayout(original, { layoutId: 'subway' }), /same station IDs/);
  assert.equal(content.venue.layoutId, original.venue.layoutId);
  assert.deepEqual(
    content.venue.stations.map((s) => [s.stationId, s.businessId]),
    original.venue.stations.map((s) => [s.stationId, s.businessId]),
  );
  assert.equal(content.managers, original.managers);
});

test('Flood station cards and manager assignments use the color of the bound rescue boat', () => {
  const venue = eventVenueLevel(content);
  const names = ['Coral Harbor', 'Yellow Harbor', 'Blue Harbor', 'Green Harbor', 'Purple Harbor', 'Red Harbor', 'Turquoise Harbor'];
  for (const station of content.venue.stations) {
    const { slot, stationId } = station;
    assert.equal(stationName(venue, slot), names[slot]);
    const paint = venue.sceneLayout!.stations[stationId].paint!;
    assert.equal(stationColor(venue, slot), parseInt(paint.slice(1), 16));
    for (const character of content.balance.characters.filter(c => c.upgradeBusinessId === station.businessId)) {
      const binding = content.managers.get(character.id)!;
      assert.equal(eventManagerBadge(venue, binding, character).title, names[slot]);
    }
  }
  assert.equal(stationName(eventVenueLevel(original), 4), 'Ferry Slip');
});

test('Flood gangways and managers land on the quay, and a real manual load pays at the wheel', (t) => {
  const world = new World(readSettings(preferred));
  const economy = new EventEconomy({
    content,
    gems: { gems: new BigNumber(), onChange: () => () => {} },
    commit() {},
  });
  const session = new EventSession({
    economy,
    content,
    scene: world,
    timekeeper: {
      step: () => 1 / 60,
      simulationPaused: false,
      away: { recordInput() {} },
    },
  });
  t.after(() => {
    session.dispose();
    economy.dispose();
    world.dispose();
  });
  world.startRun(session);
  for (const place of world.plaza!.places) {
    const { ground, managerPosition } = place;
    assert.ok(ground!.isDry(managerPosition.x, managerPosition.z));
    assert.ok(!ground!.isDry(place.center.x, place.center.z));
    for (const path of place.boardingExits![0].paths) assert.ok(ground!.isDry(path.v3.x, path.v3.z));
  }
  assert.ok(economy.buyStation(economy.stationIds[0], 1));
  const tick = () => world.update(1 / 60);
  const load = economy.walkers(0);
  for (let n = 0; n < 600 && !economy.readyToWake(0); n++) tick();
  const sleepers = world.plaza!.dense!.sleepers!;
  for (let n = 0; n < 900 && sleepers.parkedCount < load; n++) tick();
  assert.equal(sleepers.parkedCount, load);
  assert.ok(sleepers.parked[0].every(p => !p.restSpot!.shore && p.body.y === 0));
  assert.ok(economy.sendManualTrip(0));
  for (let n = 0; n < 3600 && world.unpaidWalkers([])[0]; n++) tick();
  tick();
  assert.equal(economy.doorPassages.toIntegerString(), String(load));
  assert.ok(new BigNumber(economy.score).compareTo(new BigNumber()) > 0);
});

test('the complete Flood wall-manager lineup has dry footing throughout wheel growth', () => {
  const settings = readSettings(preferred), world = new World(settings);
  const row = [...content.managers.values()].filter(m => m.role === 'global' || m.role === 'collector');
  assert.ok(row.length > 1);
  const ground = new HarborGround(layouts['flood-harbor'].terrain);
  ground.tide = 1;
  try {
    for (let size=0; size<=10; size++) {
      world.gate.setUpgrades({gear:0, motor:1, blade:0, flywheel:0, size},settings,true);
      ground.radius = world.gate.radius;
      for (const [i,spot] of world.gate.setWallManagerCount(row.length).entries()) {
        for (let j=0; j<32; j++) {
          const a = j*Math.PI/16;
          const x=spot.x+managerClearanceRadius*Math.cos(a), z=spot.z+managerClearanceRadius*Math.sin(a);
          assert.ok(ground.isDry(x,z) && !ground.floodedAt(x,z),
            'dry footing for manager '+i+' at wheel size '+size);
        }
      }
    }
  } finally { world.dispose(); }
});

test('sleeping and active Flood arrivals swim from crowded boats and rejoin the street ashore', (t) => {
  const world = new World(readSettings(preferred));
  const economy = new EventEconomy({
    content,
    gems: { gems: new BigNumber(), onChange: () => () => {} },
    commit() {},
  });
  const session = new EventSession({
    economy,
    content,
    scene: world,
    timekeeper: {
      step: () => 1 / 60,
      simulationPaused: false,
      away: { recordInput() {} },
    },
  });
  t.after(() => {
    session.dispose();
    economy.dispose();
    world.dispose();
  });
  world.startRun(session);
  economy.runtime.setCash('1e500');
  for (const id of economy.stationIds) {
    const max = economy.runtime.getBusinessStats(id).maxLevel;
    assert.ok(economy.buyStation(id, max));
    assert.equal(economy.runtime.getBusinessProgress(id).level, max);
  }
  const total = economy.restingLoads.reduce((a, b) => a + b, 0);
  const sleepers = world.plaza!.dense!.sleepers!;
  const dense = world.plaza!.dense!;
  for (let i = 0; i < 300 && !dense.people.some(p => p.swim && p.body.y < -.25); i++) world.update(1/60);
  const overboard = dense.people.find(p => p.swim && p.body.y < -.25)!;
  assert.ok(overboard?.restSpot, 'a sleeping passenger has left the boat directly into the water');
  assert.ok(!world.plaza!.places[overboard.station].ground!.isDry(overboard.body.x,overboard.body.z));
  for (let i = 0; i < 7200 && sleepers.parkedCount < total; i++) world.update(1 / 60);
  t.diagnostic('Maximum station loads: ' + economy.restingLoads.join(', ') + '; parked: ' + sleepers.parkedCount);
  assert.equal(sleepers.parkedCount, total);
  const ground = world.plaza!.places[0].ground!;
  const occupied = new Set<string>();
  const xs = new Set<string>(), zs = new Set<string>();
  let wet = 0;
  for (const group of sleepers.parked) {
    for (const p of group) {
      const { x, y, z } = p.body;
      if (p.restSpot!.shore) {
        wet++;
        assert.ok(!ground.isDry(x,z));
        assert.ok(Math.abs(y-wadingHeight) < 1e-5);
        assert.ok(ground.canWait(p.restSpot!.shore.x,p.restSpot!.shore.z));
      } else {
        assert.equal(y, 0);
        assert.ok(ground.canWait(x,z));
      }
      xs.add(x.toFixed(4)); zs.add(z.toFixed(4));
      occupied.add(x.toFixed(3) + '/' + z.toFixed(3));
    }
  }
  assert.ok(wet > 0 && wet < total / 2);
  assert.equal(occupied.size, total);
  // World-axis snapping collapses thousands of people onto a handful of rows and columns.
  assert.ok(xs.size > total / 2 && zs.size > total / 2);
  // Independently probe the length and both edges of the authored island for body-sized holes.
  const pavement = new EntrancePavement(world.plaza!.places);
  const lip = world.gate.radius+world.gate.contact.wallHalfThickness+walkerDiameter/2;
  pavement.clear(lip,world.crowd.traffic.managerClearance);
  const dry = new Map<number,{x:number;z:number}[]>();
  const key = (i:number,j:number) => i*65536+j;
  for (const group of sleepers.parked) for (const p of group) {
    if (p.restSpot!.shore) continue;
    const spot = p.restSpot!, k = key(Math.floor(spot.x),Math.floor(spot.z));
    const bin = dry.get(k) ?? [];
    if (!bin.length) dry.set(k,bin);
    bin.push(spot);
  }
  for (let d=.2; d<ground.spec.shore.at(-1)!.depth; d+=.45) for (let side=-31; side<25; side+=.45) {
    const {x,z} = ground.point(side,d);
    if (Math.hypot(x,z)<lip+.6 || !ground.canWait(x,z) || !pavement.canStand(x,z)) continue;
    let nearest = Infinity;
    for (let i=Math.floor(x)-1; i<=Math.floor(x)+1; i++) for (let j=Math.floor(z)-1; j<=Math.floor(z)+1; j++) {
      for (const p of dry.get(key(i,j)) ?? []) nearest = Math.min(nearest,Math.hypot(p.x-x,p.z-z));
    }
    assert.ok(nearest < walkerDiameter+.14,'unfilled dry ground at '+x+', '+z);
  }
  // A large mixed load frees enough pavement to test reuse while the other six boats keep arriving.
  const mixed = sleepers.parked.map((group,index)=>({index,wet:group.some(p=>p.restSpot?.shore),
    dry:group.filter(p=>!p.restSpot?.shore).length})).filter(p=>p.wet);
  const slot = mixed.sort((a,b)=>b.dry-a.dry)[0].index;
  const rider = sleepers.parked[slot].find(p => p.restSpot?.shore)!;
  const { x, y, z } = rider.body, shore = rider.restSpot!.shore!;
  assert.ok(economy.sendManualTrip(slot));
  assert.deepEqual([rider.body.x,rider.body.y,rider.body.z], [x,y,z]);
  // An unclaimed crowd still occupies the next berth as the newly woken bodies clear their places.
  const busy = sleepers.parked.findIndex(group => group.some(p => p.restSpot?.shore));
  const before = dense.people.length;
  dense.unload(busy,6);
  const active = dense.people.slice(before).find(p => p.swim);
  assert.ok(active && !active.restSpot);
  const bank = active.swim!.shore;
  assert.ok(rider.wadingAshore);
  world.update(1 / 60);
  assert.ok(rider.body.y >= y && rider.body.y < 0);
  assert.ok(Math.hypot(rider.body.x-x,rider.body.z-z) > 0);
  for (let i = 0; i < 900 && rider.wadingAshore; i++) world.update(1 / 60);
  assert.ok(!rider.wadingAshore && !rider.restSpot);
  assert.ok(Math.hypot(rider.body.x-shore.x,rider.body.z-shore.z) < .1);
  assert.ok(Math.abs(rider.body.y) < 1e-5);
  for (let i=0; i<1800 && (active.swim || active.wadingAshore); i++) world.update(1/60);
  assert.ok(!active.swim && !active.wadingAshore && !active.restSpot);
  assert.ok(Math.hypot(active.body.x-bank.x,active.body.z-bank.z) < .1);
  // Dispatch releases the reservation immediately. Its owner must also physically clear the spot.
  for (let i=0;i<900 && !sleepers.dryPlace(world.plaza!.places[busy],pavement,lip);i++) world.update(1/60);
  const reopened = sleepers.reserve(world.plaza!.places[busy],undefined,pavement,lip);
  assert.ok(reopened && !reopened.shore,'another berth can use the ground freed by dispatch');
  // The station and door solvers own different queues. Check the actual bodies after handoff.
  assert.ok(economy.sendManualTrip(busy));
  let arrivals = 0;
  for (let tick=0; tick<1800; tick++) {
    world.update(1/60);
    if (tick % 60) continue;
    const queue = world.crowd.traffic.people.filter(p => p.state === 'arrival' && !p.tumble);
    arrivals = Math.max(arrivals, queue.length);
    for (const p of queue) assert.ok(ground.isDry(p.x,p.z), 'wheel queue crossed the shoreline at '+p.x+', '+p.z);
  }
  assert.ok(arrivals > 50, 'exercised a crowded wheel entrance');
});

test('the Flood pump drains a rising tide once per rewarded round and only submerged fares can be lost', async t => {
  const {createEvent} = await import('../../src/lte/eventClass/the-great-flood');
  const {eventGameplay} = await import('../../src/lte/eventClass/EventGameplay');
  const flood = publishedDoc('the-great-flood',4);
  const skin = readSkin(flood.body);
  const current = applyEventSceneLayout({...original,skin});
  const world = new World(readSettings(preferred));
  const economy = new EventEconomy({content:current,gems:{gems:new BigNumber(),onChange:()=>()=>{}},commit(){}});
  const session = new EventSession({economy,content:current,scene:world,
    timekeeper:{step:()=>1/60,simulationPaused:false,away:{recordInput(){}}}});
  world.startRun(session);
  const gameplay = eventGameplay(world,economy);
  const behavior = createEvent({skin,gameplay,asset:(key:string)=>readFileSync(
    new URL('../../backend/lte/skins/the-great-flood/4/'+skin.assets[key].file,import.meta.url))} as Parameters<typeof createEvent>[0]);
  t.after(()=>{behavior.dispose();session.dispose();economy.dispose();world.dispose();});
  await behavior.ready;
  behavior.onStart();
  const dense = world.plaza!.dense!, ground = dense.harbor!;
  assert.equal(ground.tide,0);
  economy.runtime.setCash('1e300');
  const slot = 4;
  economy.buyStation(economy.stationIds[slot],600);
  const ready = () => dense.sleepers!.parked[slot];
  for (let tick=0; tick<3600 && ready().length<50; tick++) world.update(1/60);
  behavior.update(120);
  assert.equal(ground.tide,0);
  assert.equal(economy.packageAction,undefined);
  behavior.update(30);
  assert.ok(ground.tide>0 && ground.tide<1);
  assert.equal(economy.packageAction,undefined);
  behavior.update(30);
  assert.equal(economy.packageProgress.price,'19');
  behavior.update(120);
  assert.equal(ground.tide,1);
  for (const p of world.gate.wallManagerSpots) assert.equal(ground.floodedAt(p.x,p.z),false);
  const submerged = ready().find(p=>ground.floodedAt(p.body.x,p.body.z));
  assert.ok(submerged);
  const roll = t.mock.method(Math,'random',()=>(submerged.index+.5)/dense.people.length);
  const waiting = economy.restingLoads[slot];
  assert.equal(gameplay.harbor!.tryDrown(),true);
  assert.equal(economy.restingLoads[slot],waiting-1);
  assert.ok(!dense.people.includes(submerged));
  roll.mock.restore();
  assert.ok(economy.sendManualTrip(slot));
  for(let tick=0;tick<600 && !dense.people.some(p=>p.stage===1 && ground.floodedAt(p.body.x,p.body.z));tick++) world.update(1/60);
  const walking = dense.people.find(p=>p.stage===1 && ground.floodedAt(p.body.x,p.body.z));
  assert.ok(walking);
  const inTransit = economy.transit.unpaid(slot);
  t.mock.method(Math,'random',()=>(walking.index+.5)/dense.people.length);
  assert.equal(gameplay.harbor!.tryDrown(),true);
  assert.equal(economy.transit.unpaid(slot),inTransit-1);
  assert.ok(economy.reservePackageAction(1));
  assert.ok(economy.grantPackageAction('test-flood-video',undefined,1));
  behavior.update(1);
  assert.ok(ground.tide<1 && ground.tide>0);
  behavior.update(2);
  assert.equal(ground.tide,0);
  assert.equal(gameplay.harbor!.tryDrown(),false);
  behavior.update(180);
  assert.equal(economy.packageAction?.instance,2);
  assert.equal(economy.grantPackageAction('stale-video',undefined,1),false);
});

test('drained Flood paving has equal clear treads across each deck and along the far end', () => {
  const ground = new HarborGround(layouts['flood-harbor'].terrain);
  const road = ground.spec.terraced!;
  const levels = road.profile.map(([level]) => level);
  const equal = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);
  for (const depth of [4, 16, 33]) {
    const left = levels.map(level => ground.contour(depth, 'left', level));
    const right = levels.map(level => ground.contour(depth, 'right', level));
    const center = right[4] - left[4];
    assert.ok(center > 0);
    equal(left[1] - left[0], center);
    equal(left[3] - left[2], center);
    equal(right[0] - right[1], center);
    equal(right[2] - right[3], center);
  }
  const ends = levels.map(level => ground.frontAt(level));
  equal(ends[0] - ends[1], ends[2] - ends[3]);
  equal(ends[2] - ends[3], ends[4] - ends[5]);
});

test('the road terraces retreat on both sides and at the end, with water staying below the bridge crown', () => {
  const ground = new HarborGround(layouts['flood-harbor'].terrain);
  const wet = (side:number, depth:number) => {
    const p = ground.point(side,depth);
    return ground.floodedAt(p.x,p.z);
  };
  for (const side of [-1,1]) {
    ground.tide = 0;
    assert.equal(wet(side*4.4,16),false);
    ground.tide = .56;
    assert.equal(wet(side*4.4,16),true);
    assert.equal(wet(side*2.3,16),false);
    assert.equal(wet(0,58),true);
    assert.equal(wet(0,41),false);
    ground.tide = 1;
    assert.equal(wet(side*2.3,16),true);
    assert.equal(wet(0,41),true);
    assert.equal(wet(0,16),false);
    assert.ok(ground.waterY < 0);
  }
});

test('the Flood berths straddle the pan rail and only open boat lanes hold water before the rise', () => {
  const layout = layouts['flood-harbor'];
  const { places } = stationLayout({ id: 'flood-harbor', stations: Object.keys(layout.stations).map(id => ({id})) }, layout);
  for (const p of places) p.place(3);
  const ground = places[0].ground!;
  const channels = new HarborChannels();
  ground.channels = channels;
  ground.tide = .001;
  const wet = (side: number, depth: number) => {
    const p = ground.point(side, depth);
    return ground.floodedAt(p.x, p.z);
  };
  for (const depth of [4, 9, 18, 26, 43]) for (const contour of [.42, .73]) {
    const center = (ground.contour(depth, 'left', contour) + ground.contour(depth, 'right', contour)) / 2;
    const p = ground.point(center, depth);
    assert.ok(Math.abs(p.x * gateAxis.z - p.z * gateAxis.x) < 1e-6);
  }
  for (const [right, left] of [[0, 1], [2, 3], [4, 5]]) {
    assert.equal(layout.slots[right].side, -layout.slots[left].side);
    assert.ok(layout.slots[left].depth > layout.slots[right].depth);
  }
  for (const mask of [0, 1 << 2, 1 << 3, 127]) {
    channels.rebuild(places, mask, 3);
    assert.equal(wet(14, layout.slots[2].depth - .72), !!(mask & (1 << 2)));
    assert.equal(wet(-14, layout.slots[3].depth + .72), !!(mask & (1 << 3)));
    assert.equal(wet(14, 12), false);
  }
  ground.tide = .5;
  assert.ok(wet(14, 12));
  assert.equal(wet(0, 12), false);
});

test('released passengers at the far corners and sides swim toward the wheel with a clear route', () => {
  const layout = layouts['flood-harbor'];
  const { places } = stationLayout({id: 'flood-harbor', stations: Object.keys(layout.stations).map(id=>({id}))}, layout);
  const ground = places[0].ground!;
  for (const place of places) place.place(3);
  ground.tide=1;
  const streets=new EntrancePavement(places), packed=new PackedApproach<PackedPassenger>();
  const lip=3.5;
  streets.clear(lip);
  const gate={x:lip*gateAxis.x,z:lip*gateAxis.z};
  packed.layout(streets,[gate]);
  try {
    const riders = [[-21.43,62.23],[-8.9,30.87],[5.06,24.47],[-1.72,62.99]].map(([side,depth])=>{
      const start=ground.point(side,depth), localBody=new PavementBody();
      Object.assign(localBody,start);
      assert.ok(ground.isDry(start.x,start.z) && ground.floodedAt(start.x,start.z));
      const rider={packedSlot:-1,station:0,localBody,phase:0,lane:0,speed:2,appearedAt:-1};
      packed.add(rider);
      return {rider,start};
    });
    for (let tick=0;tick<600;tick++) packed.tick(1/60,lip,1,1,()=>{},()=>{});
    for (const {rider,start} of riders) {
      const b=packed.read(rider);
      assert.ok(Math.hypot(start.x,start.z)-Math.hypot(b.x,b.z)>5, 'open water route advances toward the gate');
    }
  } finally { packed.dispose(); }
});
