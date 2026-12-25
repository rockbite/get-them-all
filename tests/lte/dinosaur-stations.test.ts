import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import { Vector2, Vector3 } from 'three/webgpu';
import { BusStop } from '../../src/game/stations/BusStop';
import { ClayPart } from '../../src/game/batch/ClayBatch';
import type { EventClassContext } from '../../src/lte/eventClass/EventClass';
import { RangerStations } from '../../src/lte/eventClass/dinosaur-breakout/RangerStations';
import { openDinosaurVenue, rawSkin } from './dinosaurVenue';

const fleet = ['RangerJeep', 'FieldPickup', 'Medical4x4', 'SafariTransport', 'RecoveryWrecker'];

function loadFleet(t: TestContext) {
  const venue = openDinosaurVenue();
  const { world, economy, scene } = venue;
  world.resize(390, 844, 844);
  const skin = new RangerStations({
    asset: () => readFileSync(new URL(`../../backend/lte/skins/dinosaur-breakout/${rawSkin.version}/ranger-vehicles.glb`, import.meta.url)),
    scene, get read() { return economy.model; },
  } as EventClassContext);
  t.after(() => { skin.dispose(); venue.dispose(); });
  function frame() { world.update(1/60); skin.update(); }
  function vehicle(slot: number) {
    const model = scene.root.getObjectByName(fleet[slot]);
    assert.ok(model instanceof ClayPart, fleet[slot]);
    return model;
  }
  return { ...venue, skin, frame, vehicle, markers: world['stationMarkers']! };
}

test('tapping each parked ranger vehicle opens its own station and its doors start inside the body', async t => {
  const { world, scene, skin, markers, vehicle } = loadFleet(t);
  const signs = [...markers.services.values()].map(service =>
    service.motionObject.parent!.getObjectByName('Bus stop sign and bench') as ClayPart);
  const originalBounds = signs.map(sign => sign.geometry.boundingBox);
  await skin.ready;
  scene.root.parent!.updateMatrixWorld(true);
  world.camera.updateMatrixWorld();
  assert.equal(scene.root.parent!.getObjectByName('Station discs'), undefined);
  assert.equal(scene.root.children.length, fleet.length, 'the fleet adds only the five vehicle bodies');
  for (const [slot, place] of markers.places.entries()) {
    const car = vehicle(slot), bounds = car.geometry.boundingBox!;
    assert.equal(place.type, 'bus');
    assert.ok(car.visible && car.paint.color.r < 1);
    for (const x of [bounds.min.x * .66, 0, bounds.max.x * .66]) {
      const ndc = car.localToWorld(new Vector3(x, .77, 0)).project(world.camera);
      assert.equal(world.stationAt(new Vector2(ndc.x/2, -ndc.y/2), 18/390), slot, car.name);
    }
    for (const door of place.boardingExits!) {
      for (const path of door.paths) {
        const entry = car.worldToLocal(path.v0.clone().add(new Vector3(world.gate.offsetX, 0, world.gate.offsetZ)));
        assert.ok(bounds.containsPoint(entry), car.name + ' unloads outside the vehicle');
      }
    }
    const service = markers.services.get(slot);
    assert.ok(service instanceof BusStop);
    const road = service['road'];
    assert.equal(road.parent, service.root);
    assert.ok(road.visible && service.root.visible);
    assert.deepEqual(service.root.children.filter(part => part !== service.motionObject && part.visible), [road]);
    assert.ok(service.motionObject.children.every(part => !part.visible));
    assert.notEqual(signs[slot].geometry.boundingBox, originalBounds[slot]);
  }
  skin.dispose();
  for (const [slot, service] of markers.services) {
    assert.ok(service.motionObject.children.every(part => part.visible));
    assert.ok(service.motionObject.parent!.children.every(part => part === service.motionObject || part.visible));
    assert.equal(vehicle(slot).visible, false);
    assert.equal(signs[slot].geometry.boundingBox, originalBounds[slot]);
  }
});

test('a manual jeep drops its first group, departs on tap, and delivers the next group after returning', async t => {
  const { world, skin, markers, economy, frame, vehicle } = loadFleet(t);
  await skin.ready;
  const jeep = vehicle(0), service = markers.services.get(0)!;
  const parked = jeep.getWorldPosition(new Vector3());
  assert.ok(economy.buyStation(economy.stationIds[0], 1));
  const restingCrew = () => world.plaza!.dense!.people.filter(p => p.station === 0 && p.restSpot).length;
  for (let f = 0; f < 900 && restingCrew() < economy.restingLoads[0]; f++) frame();
  assert.ok(economy.readyToWake(0));
  assert.equal(jeep.paint.color.r, 1);
  assert.ok(jeep.getWorldPosition(new Vector3()).distanceTo(parked) < .001);
  const firstLoad = economy.restingLoads[0];
  assert.ok(firstLoad > 0);
  assert.equal(restingCrew(), firstLoad);
  assert.ok(economy.sendManualTrip(0));
  assert.equal(economy.transit.unpaid(0), firstLoad);
  assert.equal(economy.sendManualTrip(0), false);
  let left = false, returned = false;
  for (let f = 0; f < 1200 && !returned; f++) {
    frame();
    const distance = jeep.getWorldPosition(new Vector3()).distanceTo(parked);
    if (jeep.visible && distance > 2) left = true;
    const resting = world.plaza!.dense!.people.some(p => p.station === 0 && p.restSpot && p.path);
    if (resting && left) {
      assert.ok(jeep.visible && distance < .001);
      assert.equal(service.phase, 'unloading');
      returned = true;
    }
  }
  assert.ok(left && returned);
});

test('the automated pickup follows each real service outing and releases passengers only while parked', async t => {
  const { world, skin, markers, economy, frame, vehicle } = loadFleet(t);
  await skin.ready;
  const pickup = vehicle(1), service = markers.services.get(1)!;
  const parked = pickup.getWorldPosition(new Vector3());
  economy.runtime.setBusinessLevel(economy.stationIds[1], 81);
  economy.runtime.setHostAutomation(economy.stationIds[1], true);
  assert.ok(economy.buyStation(economy.stationIds[0], 1));
  let previous = service.phase, trips = 0, deliveries = 0, previousSerial = -1;
  for (let f = 0; f < 110 * 60 && deliveries < 2; f++) {
    frame();
    const phase = service.phase;
    assert.equal(pickup.visible, service.motionObject.visible);
    if (pickup.visible) {
      assert.ok(pickup.getWorldPosition(new Vector3()).distanceTo(service.motionObject.getWorldPosition(new Vector3())) < .001);
      if (phase === 'arriving' && previous === 'away') trips++;
    }
    for (const person of world.plaza!.dense!.people) {
      if (person.station !== 1 || person.serial <= previousSerial) continue;
      previousSerial = person.serial;
      assert.equal(phase, 'unloading');
      assert.ok(pickup.visible && pickup.getWorldPosition(new Vector3()).distanceTo(parked) < .001);
      deliveries = trips;
    }
    previous = phase;
  }
  assert.ok(deliveries >= 2, 'two successive pickup trips must each bring a real load');
});

test('leaving before the GLB finishes loading leaves all original stops intact', async t => {
  const { skin, markers, scene } = loadFleet(t);
  skin.dispose();
  await skin.ready;
  assert.equal(scene.root.children.length, 0);
  for (const service of markers.services.values()) assert.equal(service.motionObject.parent!.visible, true);
});
