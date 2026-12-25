import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three/webgpu';
import { EntranceWalk } from '../../src/game/crowd/EntranceWalk';
import { ManagerClearance } from '../../src/game/managers/ManagerClearance';
import { StandingPlaza } from '../../src/game/stations/StandingPlaza';

test('a packed lane bends continuously around an active manager and rejoins its route', () => {
  const managers = new ManagerClearance(), walk = new EntranceWalk();
  const center = { x: 7, z: 0 };
  managers.centers = [center];
  walk.set(11, 0, 3, 0);
  const point = { x: 11, z: 0 };
  for (let i = 0; i <= 800; i++) {
    const { x, z } = point;
    walk.at(walk.length * (1 - i / 800), 3, 0, point, managers);
    assert.ok(Math.hypot(point.x - center.x, point.z - center.z) > 1.14);
    assert.ok(Math.hypot(point.x - x, point.z - z) < .025);
  }
  assert.deepEqual(point, { x: 3, z: 0 });
  managers.centers = [];
  walk.at(walk.length / 2, 3, 0, point, managers);
  assert.deepEqual(point, center);
});

test('unlocking a manager clears an occupied spot and excludes it from future reservations', () => {
  const plaza = new StandingPlaza([]);
  const first = plaza.reserve(.5, -5, 20, 3)!;
  const center = plaza.point(first, 3, new Vector3()).clone();
  plaza.enter(0, first);
  plaza.setManagerCenters([center]);
  const displaced = plaza.point(first, 3, new Vector3());
  assert.ok(displaced.distanceTo(center) > 1.14);
  assert.equal(plaza.contact(displaced.x, displaced.z, .01), first);
  plaza.release(plaza.leave(first, false));
  const next = plaza.reserve(.5, -5, 20, 3)!;
  assert.ok(Math.hypot(next.x - center.x, next.z - center.z) > 1.14);
});
