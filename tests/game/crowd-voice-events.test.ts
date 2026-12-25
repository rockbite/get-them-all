import assert from 'node:assert/strict';
import test from 'node:test';
import { Gate } from '../../src/game/Gate';
import { DoorTraffic, Walker } from '../../src/game/crowd/DoorTraffic';
import { Tumble } from '../../src/game/crowd/Tumble';
import { WheelMovement } from '../../src/game/crowd/WheelMovement';
import { ENTRY_ANGLE } from '../../src/game/gate/GateContact';
import { Visitor } from '../../src/game/arrivals/Visitors';
import settings from '../../src/game/preferred.json';

const tick = 1 / 60;

test('every visible member emits one physical exit event before a grouped admission settles', () => {
  const gate = new Gate(); gate.apply(settings);
  try {
    gate.setUpgrades({ blade: 2, size: 5, motor: 9, gear: 9, flywheel: 5 }, settings, true);
    const traffic = new DoorTraffic(), exited = new Set<object>();
    const radius = gate.radius + .3, x = radius * Math.cos(ENTRY_ANGLE), z = radius * Math.sin(ENTRY_ANGLE);
    traffic.addAtWheel(0, 4, x, z, gate.radius, Array.from({ length: 4 }, () => ({ x, z })));
    let settled = 0;
    traffic.onExit = (point, kind) => {
      assert.ok(!exited.has(point), 'exit sounds are not replayed during the leaving animation');
      assert.equal(kind, Visitor.Walker); exited.add(point);
    };
    traffic.onAdmission = () => { ++settled; assert.equal(exited.size, 4); };
    for (let i = 0; i < 60 * 60 && !settled; i++) {
      gate.update(tick, traffic.load); traffic.step(gate, tick, .5, gate.radius + 12);
    }
    assert.equal(settled, 1); assert.equal(exited.size, 4);
  } finally { gate.dispose(); }
});

test('a tumble emits a landing event only on its first impact, and pooling resets that event', () => {
  const gate = new Gate(); gate.apply(settings);
  try {
    const traffic = new DoorTraffic(), person = new Walker(0, 1);
    person.x = gate.radius + 3; person.z = 0; person.state = 'leaving';
    const fall = new Tumble(person, 2, -2, 0, 12, .5, 0, () => .5);
    traffic.people.push(person);
    let landings = 0;
    traffic.onLanding = p => { assert.equal(p, person); assert.equal(p.tumble!.landed, true); ++landings; };
    for (let attempt = 0; attempt < 2; attempt++) {
      fall.launch(person, 2, -2, 0, 12, .5, 0, () => .5);
      assert.equal(fall.landed, false);
      person.tumble = fall;
      for (let i = 0; i < 600 && person.tumble; i++) traffic.step(gate, tick, .5, gate.radius + 30);
      assert.equal(person.tumble, undefined, 'the person can recover without replaying the landing event');
      assert.equal(landings, attempt + 1);
    }
  } finally { gate.dispose(); }
});

test('a fast-door fling is presented once at takeoff, before admission and before its first impact', () => {
  const gate = new Gate(); gate.apply(settings);
  try {
    gate.setUpgrades({ blade: 2, size: 10, motor: 9, gear: 9, flywheel: 5 }, settings, true);
    const traffic = new DoorTraffic(); traffic.walkMultiplier = 1.28; traffic.terminalOpen = true;
    traffic.resize(60, gate.radius, gate.radius + .5);
    traffic.people[0].kind = Visitor.Robot;
    const exits = new Set<Walker>(), launches = new Set<Walker>(), landed = new Set<Walker>();
    let admitted = 0;
    traffic.onExit = (point, kind, flung) => {
      const person = point as Walker;
      assert.ok(!exits.has(person)); exits.add(person);
      assert.equal(flung, !!person.tumble);
      if (flung) {
        assert.notEqual(kind, Visitor.Robot); assert.equal(person.tumble!.state, 'flying');
        assert.equal(person.tumble!.landed, false); launches.add(person);
      }
    };
    traffic.onAdmission = (_x, _z, flung, person) => {
      assert.ok(exits.has(person), 'voice presentation precedes fare settlement');
      if (flung) assert.ok(launches.has(person));
      ++admitted;
    };
    traffic.onLanding = person => { assert.ok(launches.has(person)); landed.add(person); };
    for (let i = 0; i < 120 * 60 && (admitted < 60 || landed.size < launches.size); i++) {
      gate.update(tick, traffic.load); traffic.step(gate, tick, .5, gate.radius + 12);
    }
    assert.equal(admitted, 60); assert.equal(exits.size, 60);
    assert.ok(launches.size > 0); assert.equal(landed.size, launches.size);
  } finally { gate.dispose(); }
});

test('a first landing is presented once when falls advance during a worker tick', t => {
  const gate = new Gate(); gate.apply(settings);
  try {
    const traffic = new DoorTraffic(), person = new Walker(0, 1);
    person.x = gate.radius + 3; person.z = 0; person.state = 'leaving';
    const fall = person.tumble = new Tumble(person, 2, -2, 0, 12, .5, 0, () => .5);
    traffic.people.push(person);
    const movement = traffic.movement = new WheelMovement(() => {});
    let finish!: () => void, landings = 0, frames = 0;
    t.mock.method(movement, 'schedule', (_traffic, _gate, _dt, _tip, _pressure, _reach, _mask, done) => {
      finish = () => done(); return true;
    });
    const stepped = t.mock.method(fall, 'step');
    traffic.onLanding = p => { assert.equal(p, person); assert.equal(fall.landed, true); ++landings; };
    while (person.tumble && frames < 600) {
      traffic.step(gate, tick, .5, gate.radius + 30); finish(); ++frames;
    }
    assert.equal(person.tumble, undefined);
    assert.equal(stepped.mock.calls.length, frames, 'finishing a worker tick must not advance the fall twice');
    assert.equal(landings, 1, 'the worker path preserves the matching first-impact grunt event');
  } finally { gate.dispose(); }
});
