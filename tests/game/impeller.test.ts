import assert from 'node:assert/strict';
import test from 'node:test';
import { Gate } from '../../src/game/Gate';
import { DoorTraffic } from '../../src/game/crowd/DoorTraffic';
import { EXIT_ANGLE, wrapAngle } from '../../src/game/gate/GateContact';
import settings from '../../src/game/preferred.json';

test('the motor-driven Impeller releases a full group through the exit', () => {
  const gate = new Gate();
  gate.apply(settings);
  gate.setUpgrades({ blade: 2, motor: 8, size: 8, gear: 9, flywheel: 5 }, settings, true);

  const traffic = new DoorTraffic();
  const group = 60;
  traffic.resize(group, gate.radius, gate.radius + .5);
  let admissions = 0;
  traffic.onAdmission = (x, z) => {
    assert.ok(Math.abs(wrapAngle(Math.atan2(z, x) - EXIT_ANGLE)) < gate.exitHalfGap);
    admissions++;
  };
  for (let tick = 0; tick < 60 * 60 && admissions < group; tick++) {
    gate.update(1 / 60, traffic.load);
    traffic.step(gate, 1 / 60, .5, gate.radius + 8);
  }
  assert.equal(admissions, group);
  gate.dispose();
});
