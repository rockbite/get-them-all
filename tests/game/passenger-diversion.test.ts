import assert from 'node:assert/strict';
import test from 'node:test';
import { OrthographicCamera, Vector3 } from 'three/webgpu';
import { Gate } from '../../src/game/Gate';
import { contactTone, releaseTone, divertedTone } from '../../src/game/crowd/CrowdDiversion';
import { CrowdVisibility } from '../../src/game/crowd/CrowdVisibility';
import { DensePassengers } from '../../src/game/crowd/DensePassengers';
import { DoorTraffic } from '../../src/game/crowd/DoorTraffic';
import { PackedApproach, type PackedPassenger } from '../../src/game/crowd/PackedApproach';
import { PavementBody } from '../../src/game/crowd/PavementBodies';
import { levelForCity } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { ENTRY_ANGLE } from '../../src/game/gate/GateContact';
import preferred from '../../src/game/preferred.json';
import { readSettings } from '../../src/game/settings';
import { stationLayout } from '../../src/game/stations/StationLayout';

const effects = { contactColor: 0x123abc, contactMix: .4, contactSeconds: .1, releaseColor: 0xb98620, releaseSeconds: .36 };

test('tapping picks visible diverted riders on the station exit and street at the displayed zoom', t => {
  const run = new LevelRun(levelForCity(1, 1)), settings = readSettings(preferred);
  const gate = new Gate();
  t.after(() => gate.dispose());
  gate.apply(settings);
  gate.setUpgrades(run.door, settings, true);
  gate.root.position.set(4, 0, -3);
  const { places } = stationLayout(run.def);
  for (const place of places) place.place(gate.radius);
  const crowd = new DensePassengers(run, places, gate, new DoorTraffic());
  t.after(() => crowd.packed?.dispose());
  const camera = new OrthographicCamera(-5, 5, 10, -10, .1, 200);
  const point = new Vector3();
  const aim = (x: number, z: number) => {
    camera.position.set(x + gate.offsetX, 20, z + gate.offsetZ + 20);
    camera.lookAt(x + gate.offsetX, 0, z + gate.offsetZ);
    camera.updateMatrixWorld();
  };
  const hit = (x: number, y: number, z: number) => {
    point.set(x + gate.offsetX, y, z + gate.offsetZ).project(camera);
    return crowd.hitsDiverted(point.x / 2, -point.y / 2, 780, camera);
  };
  crowd.setArrivalDiversion(() => 0x54e637);
  assert.equal(crowd.unload(0, 1), 1);
  const rider = crowd.people[0];
  aim(rider.x, rider.z);
  assert.ok(hit(rider.x, rider.y + .9, rider.z), 'the diverted arrival is already selectable on its exit path');
  for (let n = 0; n < 600 && rider.wanderingIndex < 0; n++) crowd.tick(1/60);
  assert.ok(rider.wanderingIndex >= 0);
  crowd.setArrivalDiversion(null);
  crowd.unload(0, 1, false, { x: rider.x + 3, z: rider.z });
  const healthy = crowd.people[1];
  for (let n = 0; n < 40; n++) crowd.tick(1/60);
  crowd.prepareView(.25);
  crowd.place(rider);
  crowd.place(healthy);
  aim(rider.x, rider.z);
  for (const zoom of [.6, 2.5]) {
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    assert.ok(hit(rider.x + .18, rider.y + .88, rider.z), 'edge of the green head');
    assert.equal(hit(healthy.x, healthy.y + .6, healthy.z), false);
    assert.equal(hit(rider.x + 1, rider.y + .6, rider.z), false, 'empty ground near the diverted passenger');
  }
  // At this camera angle the healthy head covers the torso of the diverted passenger behind it.
  const front = healthy.body;
  front.previousX = front.x = rider.x;
  front.previousZ = front.z = rider.z + .4;
  assert.equal(hit(rider.x, rider.y + .46, rider.z), false);
  assert.ok(hit(rider.x, rider.y + 1.05, rider.z), 'the exposed head still selects the diverted passenger');
  crowd.unload(0, 768, false, { x: 100, z: 100 });
  assert.ok(crowd.packed);
  // Overflow riders still have a logical doorway path while the packed batch draws at their landing.
  healthy.emergeSeconds = 1.1;
  healthy.doorX = healthy.startX + 6;
  crowd.place(healthy);
  assert.ok(healthy.x > rider.x + 1);
  assert.equal(hit(rider.x, rider.y + .46, rider.z), false, 'the packed street also blocks a covered passenger');
  assert.ok(hit(rider.x, rider.y + 1.05, rider.z));
  crowd.highlightRelease();
  crowd.releaseDiverted();
  assert.equal(hit(rider.x, rider.y + 1.05, rider.z), false);
  assert.equal(rider.recovering, false, 'a diversion without a release effect keeps the original passenger color');
});

test('nearby diversion flashes both participants for the configured duration and preserves recycled walkers', t => {
  const run = new LevelRun(levelForCity(1, 1)), settings = readSettings(preferred);
  const gate = new Gate();
  t.after(() => gate.dispose());
  gate.apply(settings);
  gate.setUpgrades(run.door, settings, true);
  const { places } = stationLayout(run.def);
  for (const place of places) place.place(gate.radius);
  const crowd = new DensePassengers(run, places, gate, new DoorTraffic());
  t.mock.method(Math, 'random', () => 0);
  crowd.setDiversionEffects(effects);
  const color = 0x54e637;
  assert.equal(crowd.divertOne(color), false);
  const points = [[0, 0], [.62, 0], [0, .62], [-.62, 0], [0, -.62], [1.24, 0], [8, 3]];
  for (const [dx, dz] of points) assert.equal(crowd.unload(0, 1, false, { x: 30+dx, z: 30+dz }), 1);
  crowd.tick(.06);
  assert.ok(crowd.divertOne(color));
  assert.equal(crowd.divertedColor, color);
  assert.equal(crowd.people[0].diversionTone, divertedTone);
  assert.equal(crowd.divertNearby(.8, 4), 4);
  assert.deepEqual(crowd.people.map(p => p.diversionTone), [contactTone,contactTone,contactTone,contactTone,contactTone,0,0]);
  for (let i = 0; i < 7; i++) crowd.tick(1/60);
  assert.deepEqual(crowd.people.map(p => p.diversionTone), [divertedTone,divertedTone,divertedTone,divertedTone,divertedTone,0,0]);

  const first = crowd.people[0], at = first.body;
  assert.equal(crowd.removeInBeam(at.x,at.z,at.x,at.z,.01,1,()=>{}), 1);
  assert.equal(crowd.divertedCount, 4);
  crowd.unload(0, 1, false, { x: 27, z: 30 });
  assert.equal(crowd.people.at(-1), first);
  assert.equal(first.diversionTone, 0);
  const released = crowd.people.filter(p => p.diversionTone);
  crowd.highlightRelease();
  crowd.releaseDiverted();
  assert.equal(crowd.divertedCount, 0);
  assert.ok(crowd.people.every(p => !p.diversionTone));
  assert.deepEqual(crowd.people.filter(p => p.recovering), released);
  assert.equal(crowd.releaseFlashStrength, 1);
  assert.equal(crowd.divertNearby(.8, 4), 0);
  assert.equal(crowd.unpaidByStation[0], points.length);
  const leaving = released[0].body;
  assert.equal(crowd.removeInBeam(leaving.x, leaving.z, leaving.x, leaving.z, .01, 1, () => {}), 1);
  crowd.unload(0, 1, false, { x: 40, z: 30 });
  assert.equal(crowd.people.at(-1), released[0]);
  assert.equal(released[0].recovering, false, 'the next rider using a pooled body has its normal color');
  for (let i = 0; i < 15; i++) crowd.tick(1/60);
  assert.ok(crowd.releaseFlashStrength > 0 && crowd.releaseFlashStrength < 1);
  for (let i = 0; i < 8; i++) crowd.tick(1/60);
  assert.equal(crowd.releaseFlashStrength, 0);
  assert.ok(crowd.people.every(p => !p.recovering));
});

test('a diverted packed passenger recolors the existing instance and preserves its VIP role and retired row', t => {
  const street = new PackedApproach<PackedPassenger>();
  t.after(() => street.dispose());
  const view = new CrowdVisibility();
  const paths = new Float32Array(16), movement = paths.slice(), stride = paths.slice();
  const draw = () => street.draw(view,0,0,1,1,paths,movement,stride,[],false);
  const make = (role: number) => {
    const p: PackedPassenger = { fare:{role}, localBody:new PavementBody(), packedSlot:-1,
      station:0, phase:0, lane:0, speed:1, appearedAt:-1 };
    street.add(p);
    return p;
  };
  const old = make(0), vip = make(1);
  draw();
  assert.deepEqual([stride[3], stride[7]], [0, 2]);
  vip.diversionTone = divertedTone;
  street.appearanceChanged(vip);
  const contact = draw();
  assert.equal(contact.start, contact.count);
  assert.deepEqual(contact.appearanceRows, [1]);
  assert.equal(stride[7], 6);
  vip.diversionTone = 0;
  vip.recovering = true;
  street.appearanceChanged(vip);
  assert.deepEqual(draw().appearanceRows, [1]);
  assert.notEqual(stride[7], 6);
  assert.equal((stride[7] / 2) % 2, 1, 'the VIP keeps its scale throughout the release');
  street.remove(old);
  make(0);
  vip.recovering = false;
  street.appearanceChanged(vip);
  draw();
  assert.deepEqual([stride[3], stride[7], stride[11]], [1,2,0]);
  assert.deepEqual(draw().appearanceRows, []);
});

test('a hidden packed street resumes with the diverted riders released and both can board again', t => {
  const run = new LevelRun(levelForCity(1, 1)), settings = readSettings(preferred);
  const gate = new Gate(), traffic = new DoorTraffic();
  t.after(() => gate.dispose());
  gate.apply(settings);
  gate.setUpgrades(run.door, settings, true);
  const { places } = stationLayout(run.def);
  for (const place of places) place.place(gate.radius);
  const crowd = new DensePassengers(run, places, gate, traffic);
  t.after(() => crowd.packed?.dispose());
  crowd.setDiversionEffects(effects);
  const radius = gate.radius + 2, dt = 1 / 60;
  crowd.unload(0, 1, false, { x: radius * Math.cos(ENTRY_ANGLE), z: radius * Math.sin(ENTRY_ANGLE) });
  for (let n = 0; n < 767; n++) {
    crowd.unload(0, 1, false, { x: 100 + n % 32 * 2, z: 100 + Math.floor(n / 32) * 2 });
  }
  assert.ok(crowd.packed);
  for (let i = 0; i < 4; i++) crowd.tick(dt);
  t.mock.method(Math, 'random', () => 0);
  assert.ok(crowd.divertOne(0x54e637));
  const rider = crowd.people[0];
  assert.equal(rider.diversionTone, divertedTone);
  const start = { x: rider.body.x, z: rider.body.z };
  let farthest = 0;
  for (let i = 0; i < 300; i++) {
    crowd.tick(dt);
    assert.ok(crowd.people.includes(rider));
    assert.ok(Math.hypot(rider.body.x, rider.body.z) >= gate.radius);
    farthest = Math.max(farthest, Math.hypot(rider.body.x - start.x, rider.body.z - start.z));
  }
  assert.ok(farthest > .5);
  assert.equal(crowd.divertNearby(.8, 4), 0, 'the other 767 travellers are too far away');
  const arrivalPosition = { x: rider.body.x + .25, z: rider.body.z };
  crowd.unload(0, 1, false, arrivalPosition);
  const arriving = crowd.people.at(-1)!;
  assert.equal(arriving.diversionTone, 0);
  for (let i = 0; i < 4; i++) crowd.tick(dt);
  assert.ok(Math.hypot(rider.body.x - arriving.body.x, rider.body.z - arriving.body.z) <= .8);
  // Cover the rendered street, then contact and release before the renderer submits another frame.
  const packed = crowd.packed, view = new CrowdVisibility();
  const paths = new Float32Array(crowd.people.length * 4), motion = paths.slice(), stride = paths.slice();
  const draw = () => packed.draw(view, 0, 0, 1, crowd.renderTime, paths, motion, stride, [], false);
  assert.equal(draw().count, crowd.people.length - 1, 'the first diverted passenger has already left the street batch');
  crowd.skipDrawing(1);
  assert.equal(crowd.divertNearby(.8, 4), 1);
  assert.ok(arriving.diversionTone);
  assert.equal(crowd.divertedCount, 2);
  crowd.highlightRelease();
  crowd.releaseDiverted();
  assert.equal(crowd.divertedCount, 0);
  const resumed = draw();
  assert.equal(resumed.start, 0);
  assert.equal(resumed.count, crowd.people.length, 'each rider has one live street row on resume');
  const appearances = stride.filter((_, index) => index % 4 === 3);
  assert.ok(appearances.every(value => value % 2 !== 1), 'no retired rows remain');
  const palettes = appearances.map(value => Math.floor(value / 2));
  assert.equal(palettes.filter(tone => tone === releaseTone).length, 2);
  assert.ok(palettes.every(tone => tone === 0 || tone === releaseTone), 'no stale diverted rows remain');
  for (let i = 0; i < 1800 && (crowd.people.includes(rider) || crowd.people.includes(arriving)); i++) crowd.tick(dt);
  assert.ok(!crowd.people.includes(rider) && !crowd.people.includes(arriving));
  assert.ok(traffic.people.length >= 2);
});

test('the packed contact query bounds its result in a pile of 200,000 actual street slots', t => {
  const street = new PackedApproach<PackedPassenger>();
  t.after(() => street.dispose());
  // Every body belongs to the same worst-case hash cell. The kernel snapshots coordinates at add().
  const body = new PavementBody();
  for (let i = 0; i < 200_000; i++) street.add({ localBody:body, packedSlot:-1, station:0,
    phase:0, lane:0, speed:1, appearedAt:-1 });
  const nearby: PackedPassenger[] = [];
  for (let i = 0; i < 100; i++) {
    nearby.length = 0;
    street.neighbors(.1, .1, .8, nearby, 1);
    assert.equal(nearby.length, 32);
    nearby.length = 0;
    street.neighbors(.4, .4, .2, nearby, 1);
    assert.equal(nearby.length, 0);
  }
});

test('a diverted passenger changes heading independently of other people on either side of its path', t => {
  t.mock.method(Math, 'random', () => 0);
  const path = (side: number) => {
    const run = new LevelRun(levelForCity(1, 1)), settings = readSettings(preferred);
    const gate = new Gate(), { places } = stationLayout(run.def);
    t.after(() => gate.dispose());
    gate.apply(settings);
    gate.setUpgrades(run.door, settings, true);
    for (const place of places) place.place(gate.radius);
    const street = new DensePassengers(run, places, gate, new DoorTraffic());
    street.unload(0, 1, false, { x: 30, z: 30 });
    street.tick(.06);
    assert.ok(street.divertOne(0x54e637));
    const rider = street.people[0];
    street.unload(0, 1, false, { x: 30 + side * 6, z: 30 });
    const points = [{x: rider.body.x, z: rider.body.z}];
    for (let tick = 1; tick <= 1800; tick++) {
      street.tick(1/60);
      if (tick % 60 === 0) points.push({x: rider.body.x, z: rider.body.z});
    }
    return points;
  };
  const route = path(-1);
  assert.deepEqual(path(1), route);
  const headings: { x: number; z: number }[] = [];
  for (let i = 1; i < route.length; i++) {
    const dx = route[i].x - route[i-1].x, dz = route[i].z - route[i-1].z;
    const distance = Math.hypot(dx, dz);
    if (distance > .3) headings.push({ x: dx / distance, z: dz / distance });
  }
  assert.ok(headings.some(a => headings.some(b => a.x*b.x + a.z*b.z < .7)),
    'the walker follows visibly different headings over the course of its route');
});

test('passengers already inside the wheel cannot be diverted directly or by nearby passengers', t => {
  const run = new LevelRun(levelForCity(1, 1)), traffic = new DoorTraffic(), gate = new Gate();
  t.after(() => gate.dispose());
  const settings = readSettings(preferred), { places } = stationLayout(run.def);
  gate.apply(settings);
  gate.setUpgrades(run.door, settings, true);
  for (const place of places) place.place(gate.radius);
  const crowd = new DensePassengers(run, places, gate, traffic);
  traffic.resize(1, gate.radius);
  const wheelRider = traffic.people[0];
  const direction = { x: Math.cos(ENTRY_ANGLE), z: Math.sin(ENTRY_ANGLE) };
  wheelRider.station = 0;
  wheelRider.x = direction.x * (gate.radius - .05);
  wheelRider.z = direction.z * (gate.radius - .05);
  wheelRider.appearance = 1;
  assert.equal(crowd.divertOne(0x54e637), false);
  const outside = gate.radius + .65;
  crowd.unload(0, 1, false, { x: direction.x * outside, z: direction.z * outside });
  crowd.tick(.06);
  assert.ok(crowd.divertOne(0x54e637));
  const body = crowd.people[0].body;
  assert.ok(Math.hypot(body.x - wheelRider.x, body.z - wheelRider.z) <= .8);
  assert.equal(crowd.divertNearby(.8, 4), 0);
  assert.equal(crowd.divertedCount, 1);
});
