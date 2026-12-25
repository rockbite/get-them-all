import assert from 'node:assert/strict';
import test from 'node:test';
import { Gate } from '../../src/game/Gate';
import { EntrancePavement } from '../../src/game/crowd/EntranceWalk';
import { PavementBodies } from '../../src/game/crowd/PavementBodies';
import { StationEgress } from '../../src/game/crowd/StationEgress';
import { Passenger } from '../../src/game/crowd/StationPassenger';
import { StationSleepers } from '../../src/game/crowd/StationSleepers';
import { gateAxis } from '../../src/game/gate/GateContact';
import preferred from '../../src/game/preferred.json';
import { readSettings } from '../../src/game/settings';
import { stationLayout } from '../../src/game/stations/StationLayout';

test('a cured Subway rider walks around station art to their original spot and can be woken on the way', t => {
  const gate = new Gate(), settings = readSettings(preferred);
  t.after(() => gate.dispose());
  gate.apply(settings);
  gate.setUpgrades({ gear: 0, flywheel: 0, motor: 1, blade: 0, size: 0 }, settings, true);
  const { places } = stationLayout({ layoutId: 'ferry-terminal', stations: [...'abcde'].map(id => ({id})) });
  for (const p of places) p.place(gate.radius);
  const lip = gate.radius + gate.contact.wallHalfThickness + .22;
  const ground = new EntrancePavement(places);
  ground.clear(lip);
  const reserved = new StationSleepers(places).reserve(places[0], undefined, ground, lip)!;
  const start = { x: gateAxis.x*(gate.radius+20) - gateAxis.z*5, z: gateAxis.z*(gate.radius+20) + gateAxis.x*5 };
  assert.ok(ground.canStand(start.x, start.z));
  assert.ok(Array.from({length: 100}, (_, i) => i/100).some(f =>
    ground.blocked(start.x + (reserved.x-start.x)*f, start.z + (reserved.z-start.z)*f)),
  'the direct line from the ferry side to the Subway crosses a station');

  for (const interrupt of ['none', 'wake', 'reinfect']) {
    const p = new Passenger(), egress = new StationEgress<Passenger>(places), pavement = new PavementBodies();
    p.speed = 1.35; p.restSpot = reserved;
    const body = p.body;
    body.x = start.x; body.z = start.z;
    egress.returnToRest(p, ground);
    let arrived = 0;
    for (let i = 0; !arrived && i < 3000; i++) {
      const x = body.x, z = body.z;
      if (interrupt === 'wake' && i === 60) p.restSpot = undefined;
      if (interrupt === 'reinfect' && i === 60) {
        egress.remove(p);
        egress.refreshReturns(() => assert.fail('the interrupted return must release its navigation route'));
        for (let tick = 0; tick < 20; tick++) egress.step(1/60, 1/60, pavement, () => assert.fail());
        assert.deepEqual([body.x, body.z], [x, z]);
        egress.returnToRest(p, ground);
      }
      egress.step(1/60, 1/60, pavement, rider => { assert.equal(rider, p); arrived++; });
      assert.equal(ground.blocked(body.x, body.z), false);
      assert.ok(Math.hypot(body.x, body.z) >= lip);
      assert.ok(Math.hypot(body.x-x, body.z-z) <= p.speed/60 + 1e-8);
      if (interrupt === 'wake' && i === 60) {
        assert.equal(arrived, 1);
        assert.deepEqual([body.x, body.z], [x, z]);
        assert.ok(Math.hypot(body.x-reserved.x, body.z-reserved.z) > 4);
      }
    }
    assert.equal(arrived, 1);
    if (interrupt !== 'wake') assert.deepEqual([body.x, body.z], [reserved.x, reserved.z]);
  }
});

test('wheel growth keeps clear reservations and rebooks buried ones at distinct walkable places', () => {
  const { places } = stationLayout({ layoutId: 'ferry-terminal', stations: [...'abcde'].map(id => ({id})) });
  for (const p of places) p.place(3.6);
  const ground = new EntrancePavement(places), sleepers = new StationSleepers(places);
  ground.clear(3.935);
  const train = places[3], path = train.boardingExits![0].paths[0];
  const old = Array.from({length: 32}, () => sleepers.reserve(train, path, ground, 3.935)!);
  const egress = new StationEgress<Passenger>(places), pavement = new PavementBodies(), rider = new Passenger();
  rider.station = train.index; rider.speed = 1.35; rider.restSpot = old[0];
  rider.body.x = 0; rider.body.z = 13;
  egress.returnToRest(rider, ground);
  egress.step(1/60, 1/60, pavement, () => assert.fail('the distant passenger is still on the way'));
  for (const p of places) p.place(4.4);
  const lip = 4.735;
  ground.clear(lip);
  const usable = old.map(spot => Math.hypot(spot.x, spot.z) >= lip + .6 && ground.canStand(spot.x, spot.z));
  assert.ok(usable.includes(true) && usable.includes(false));

  // Follow an actually displaced rider after the wheel changes size.
  const displaced = usable.indexOf(false);
  if (displaced !== 0) {
    egress.remove(rider);
    rider.restSpot = old[displaced];
    egress.returnToRest(rider,ground);
  }
  egress.refreshReturns(p => sleepers.returnSpot(train, p.restSpot!, ground, lip));
  const booked = old.map((spot, i) => i === displaced ? rider.restSpot! : sleepers.returnSpot(train, spot, ground, lip));
  assert.equal(new Set(booked.map(p => p.x + ',' + p.z)).size, booked.length);
  for (const [i, spot] of booked.entries()) {
    assert.equal(spot === old[i], usable[i]);
    assert.ok(ground.canStand(spot.x, spot.z) && Math.hypot(spot.x, spot.z) >= lip + .6);
  }
  const next = sleepers.reserve(train, path, ground, lip)!;
  assert.ok(!booked.some(spot => spot.x === next.x && spot.z === next.z));
  let parked = false;
  for (let tick = 0; tick < 3000 && !parked; tick++) {
    egress.step(1/60, 1/60, pavement, () => { parked = true; });
    assert.equal(ground.blocked(rider.body.x, rider.body.z), false);
  }
  assert.ok(parked);
  assert.deepEqual([rider.body.x, rider.body.z], [booked[displaced].x, booked[displaced].z]);
});
