import assert from 'node:assert/strict';
import test from 'node:test';
import { Gate } from '../../src/game/Gate';
import { DoorTraffic, Walker } from '../../src/game/crowd/DoorTraffic';
import { WheelMovement } from '../../src/game/crowd/WheelMovement';
import { ENTRY_ANGLE, EXIT_ANGLE, wrapAngle } from '../../src/game/gate/GateContact';
import { Visitor } from '../../src/game/arrivals/Visitors';
import { stationCenter } from '../../src/game/stations/WalkerStations';
import { bladeNames } from '../../src/game/UpgradeCatalog';
import settings from '../../src/game/preferred.json';

const tick = 1 / 60;

test('a party takes the door color at each individual exit and clears it on reuse', () => {
  const gate = new Gate(), traffic = new DoorTraffic();
  let equipped = true;
  gate.goldenDoorEquipped = () => equipped;
  gate.apply(settings);
  gate.setUpgrades({ blade: 2, size: 4, motor: 9, gear: 9, flywheel: 5 }, settings, true);
  const r = gate.radius + .3, x = r * Math.cos(ENTRY_ANGLE), z = r * Math.sin(ENTRY_ANGLE);
  const party = () => [traffic.addAtWheel(0, 3, x, z, gate.radius), ...traffic.wheelPassengers.people];
  const first = party(), expected = new Map<object, boolean>();
  traffic.onAdmission = () => {};
  traffic.onExit = person => {
    expected.set(person, equipped);
    equipped = !equipped;
  };
  try {
    for (let frame = 0; frame < 7200 && expected.size < first.length; frame++) {
      gate.update(tick, traffic.load);
      traffic.step(gate, tick, .5, 20);
      for (const person of first) assert.equal(person.goldenExit, expected.get(person) ?? false);
    }
    assert.equal(expected.size, 3);
    traffic.resize(0, gate.radius);
    const reused = party();
    assert.ok(reused.every(person => first.includes(person) && !person.goldenExit));
  } finally { gate.dispose(); }
});

test('an exiting walker keeps its faded size while the next wheel tick is pending', t => {
  const gate = new Gate(), traffic = new DoorTraffic();
  gate.apply(settings);
  try {
    const radius = gate.radius + 10;
    const walker = traffic.addAtWheel(0, 1, radius * Math.cos(EXIT_ANGLE), radius * Math.sin(EXIT_ANGLE), gate.radius);
    walker.state = 'leaving';
    traffic.step(gate, tick, .5, 20);
    const faded = walker.appearance;
    assert.ok(faded > 0 && faded < 1);

    const movement = traffic.movement = new WheelMovement(() => {});
    let complete!: () => void;
    t.mock.method(movement, 'schedule', (_traffic, gate, dt, tip, pressure, reach, mask, finish) => {
      complete = () => {
        traffic.moveGround(gate, dt, tip, pressure, reach, mask);
        finish();
      };
      return true;
    });
    traffic.step(gate, tick, .5, 20);
    assert.equal(walker.appearance, faded);
    complete();
    assert.equal(walker.previousAppearance, faded);
    assert.ok(walker.appearance < faded);
  } finally { gate.dispose(); }
});

for (const moving of [false,true]) test(`approach bodies steer and separate at a ${moving ? 'moving' : 'stopped'} door`, () => {
  const gate = new Gate(), traffic = new DoorTraffic();
  gate.apply(settings);
  try {
    const r = gate.radius + gate.contact.wallHalfThickness + .22 + 3;
    const x = r*Math.cos(ENTRY_ANGLE), z = r*Math.sin(ENTRY_ANGLE);
    if (moving) gate.crank(.05,tick);
    gate.update(tick,0);
    traffic.prepareWheelApproach(gate);
    const enter = (px: number, pz: number) => traffic.tryEnterWheel(0,px,pz,0,-1,2,0,1,true);
    assert.equal(enter(-x,-z), undefined);
    const first = enter(x,z), second = enter(x+.1,z);
    assert.ok(first && second);
    assert.deepEqual([first.x,first.z,first.vz,first.phase], [x,z,-1,2]);
    for (let i=0; i<6; i++) traffic.step(gate,tick,.5,20);
    assert.ok(Math.hypot(first.x-second.x,first.z-second.z)>.42);
  } finally { gate.dispose(); }
});

test('alternating shoulder contacts in the drum keep an idle pose until the walker makes headway', () => {
  const person = new Walker(0, 1);
  person.state = 'drum';
  for (let frame = 0; frame < 180; frame++) {
    // About two millimetres each way, as seen against a stopped wing.
    person.vx = frame % 2 ? -.135 : .135;
    person.updateWalkPose(tick);
    assert.equal(person.yaw, 0);
    assert.equal(person.gaitSpeed, 0);
  }
  person.vx = .135;
  for (let frame = 0; frame < 30; frame++) person.updateWalkPose(tick);
  assert.ok(person.gaitSpeed > .13);
  assert.ok(Math.abs(person.yaw + Math.PI / 2) < .01);
});

test('a packed plaza makes the whole group hurry through an open entrance', () => {
  const gate = new Gate();
  gate.apply(settings);
  const sector = 2 * Math.PI / gate.contact.compartments;
  gate.angle = gate.previousAngle = sector / 2 - ENTRY_ANGLE + gate.contact.wingBend(gate.radius - .43);
  const distance = gate.radius + .3;
  const x = distance * Math.cos(ENTRY_ANGLE), z = distance * Math.sin(ENTRY_ANGLE);
  function entryStride(nearbyWalkers: number) {
    const traffic = new DoorTraffic();
    traffic.addAtWheel(0, 2, x, z, gate.radius, [{ x, z }, { x, z }]);
    traffic.step(gate, tick, .5, 20, nearbyWalkers);
    const [member] = traffic.wheelPassengers.people;
    return distance - Math.hypot(member.x, member.z);
  }
  try {
    const quiet = entryStride(0), packed = entryStride(500);
    assert.ok(quiet > 0);
    assert.ok(Math.abs(packed / quiet - 4) < 1e-5);
  } finally { gate.dispose(); }
});

for (const [blade, name] of bladeNames.entries()) {
  test(`${name} admits the entire group through the opening at maximum door size and motor`, () => {
    const gate = new Gate();
    gate.apply(settings);
    gate.setUpgrades({ blade, size: 10, motor: 9, gear: 9, flywheel: 5 }, settings, true);
    const traffic = new DoorTraffic();
    traffic.walkMultiplier = 1.28;
    traffic.terminalOpen = true;
    traffic.resize(60, gate.radius, gate.radius + .5);
    // A robot and ordinary walkers share the same fast blade contacts.
    traffic.people[0].kind = Visitor.Robot;
    const admitted = new Set<Walker>(), entered = new Set<Walker>();
    let ordinaryFlings = 0;
    traffic.onAdmission = (x, z, fling, person) => {
      assert.ok(!admitted.has(person));
      assert.ok(Math.abs(wrapAngle(Math.atan2(z, x) - EXIT_ANGLE)) < gate.exitHalfGap);
      if (person.kind === Visitor.Robot) assert.equal(fling, false);
      else if (fling) ordinaryFlings++;
      admitted.add(person);
    };
    for (let i = 0; i < 120 * 60 && admitted.size < 60; i++) {
      gate.update(tick, traffic.load);
      if (blade === 2) assert.ok((gate.angle - gate.previousAngle) / tick <= 28 * Math.PI / 30 + 1e-10);
      traffic.step(gate, tick, .5, gate.radius + 12);
      for (const p of traffic.people) {
        if (entered.has(p)) assert.notEqual(p.state, 'arrival');
        if (p.state === 'drum') entered.add(p);
      }
    }
    assert.equal(admitted.size, 60);
    if (blade === 2) assert.ok(ordinaryFlings > 0);
    gate.dispose();
  });
}

test('a swept walker stays on its side of each wall, and an entered walker stays inside at the entrance', () => {
  const gate = new Gate();
  gate.apply(settings);
  const r = gate.radius, walkerRadius = .22;
  for (const angle of [ENTRY_ANGLE + Math.PI / 2, ENTRY_ANGLE - Math.PI / 2]) {
    for (const side of [-1, 1]) {
      const x = Math.cos(angle), z = Math.sin(angle);
      const from = r + side * .5, to = r - side * .5;
      const p = { x: to * x, z: to * z };
      gate.contact.wallsAt(p, walkerRadius, from * x, from * z);
      assert.ok(side * (Math.hypot(p.x, p.z) - r) >= walkerRadius);
    }
  }
  const x = Math.cos(ENTRY_ANGLE), z = Math.sin(ENTRY_ANGLE);
  const p = { x: (r + .1) * x, z: (r + .1) * z };
  gate.contact.wallsAt(p, walkerRadius, (r - .1) * x, (r - .1) * z, 'drum');
  assert.ok(Math.hypot(p.x, p.z) < r);
  gate.dispose();
});

test('a walker entering the bottom opening settles at a stopped wing until the door turns', () => {
  const gate = new Gate();
  gate.apply(settings);
  gate.setUpgrades({ blade: 0, size: 0, motor: 0, gear: 0, flywheel: 0 }, settings, true);
  gate.previousAngle = gate.angle = 1.03;
  const traffic = new DoorTraffic();
  traffic.resize(1, gate.radius, gate.radius + 2);
  const [person] = traffic.people;
  const advance = () => {
    gate.update(tick, traffic.load);
    traffic.step(gate, tick, .5, 15);
  };
  for (let i = 0; i < 600; i++) advance();
  assert.equal(person.state, 'drum');
  const heading = person.yaw;
  let travel = 0;
  for (let i = 0; i < 180; i++) {
    advance();
    travel += Math.hypot(person.x - person.previousX, person.z - person.previousZ);
  }
  assert.ok(travel < .01, `blocked walker travelled ${travel} metres in three seconds`);
  assert.ok(Math.abs(wrapAngle(person.yaw - heading)) < .01);
  for (let i = 0; i < 1200 && person.state === 'drum'; i++) {
    gate.crank(tick, tick);
    advance();
  }
  assert.equal(person.state, 'leaving');
  gate.dispose();
});

test('walkers from both stations keep the subway colour through pooling, tumbles and exits', () => {
  const gate = new Gate();
  gate.apply(settings);
  gate.setUpgrades({ blade: 2, size: 10, motor: 9, gear: 9, flywheel: 5 }, settings, true);
  const traffic = new DoorTraffic();
  // The world lays out a door crowd with no station before a run starts. The run empties it into the pool.
  traffic.resize(40, gate.radius);
  assert.equal(traffic.liveWalkers, 40);
  assert.ok(traffic.people.every(p => p.station < 0 && p.kind === Visitor.Walker));
  traffic.resize(0, gate.radius);
  assert.equal(traffic.liveWalkers, 0);
  let admitted = 0, flung = 0;
  traffic.onAdmission = (_x, _z, fling) => {
    admitted++;
    if (fling) flung++;
  };
  const centers = [0, 1].map(station => stationCenter(station, gate.radius));
  for (let step = 0; step < 60 * 60; step++) {
    if (step % 8 === 0 && traffic.approaching < 60) {
      centers.forEach((center, station) => traffic.addFromStation(station, center, 2, 1, gate.radius));
    }
    gate.update(tick, traffic.load);
    traffic.step(gate, tick, .5, gate.radius + 12);
    assert.equal(traffic.liveWalkers, traffic.people.length);
    for (const p of traffic.people) {
      assert.equal(p.kind, Visitor.Walker);
    }
  }
  // More went through than the pool held, so its walkers were sent again, and the fast door flung some.
  assert.ok(admitted > 80, `the door admitted ${admitted} walkers`);
  assert.ok(flung > 0);
  gate.dispose();
});

test('compiled crowd sweeps match blade, wall and exit contacts across gate shapes', () => {
  const gate = new Gate();
  gate.apply(settings);
  let seed = 867425;
  const random = () => ((seed = (Math.imul(seed,1664525)+1013904223) >>> 0) / 4294967296);
  try {
    for (const blade of [0,1,2,4,5]) {
      gate.setUpgrades({blade,size:10,motor:9,gear:9,flywheel:5},settings,true);
      for (const turn of [0,.08,-.08]) {
        const previous=.37, sweep=gate.contact.beginSweep(previous,previous+turn,512)!;
        assert.ok(sweep);
        for (let n=0; n<240; n++) {
          const r=random()*(gate.radius+2),theta=random()*2*Math.PI,steps=1+n%31;
          const x=r*Math.cos(theta),z=r*Math.sin(theta),dx=(random()-.5)*.25,dz=(random()-.5)*.25;
          const a={x,z},b={x:x+dx,z:z+dz};
          const state=n%3===0?'arrival':n%3===1?'drum':'leaving';
          const travel=Math.abs(turn)*gate.contact.tipRadius/steps;
          let hit=0;
          for (let k=1; k<=steps; k++) {
            const px=a.x,pz=a.z;a.x+=dx/steps;a.z+=dz/steps;
            if (gate.contact.bladesAt(a,.22,previous+turn*k/steps,travel,tick/steps)) hit|=1;
            if (gate.contact.wallsAt(a,.22,px,pz,state) && state==='drum') {hit|=2;break;}
          }
          if (gate.contact.clearSweep(x,z,b.x,b.z,.22)) {
            assert.equal(hit,0);
            assert.ok(Math.hypot(a.x-b.x,a.z-b.z)<1e-7);
          }
          const flags=sweep.walk(b,x,z,.22,steps,travel,tick/steps,state);
          assert.equal(flags,hit);
          assert.ok(Math.hypot(a.x-b.x,a.z-b.z)<1e-7);
        }
      }
    }
  } finally {gate.dispose();}
});

test('growing the packed wheel preserves every walker across native memory growth', () => {
  const gate=new Gate();gate.apply(settings);
  gate.setUpgrades({blade:5,size:10,motor:9,gear:8,flywheel:5},settings,true);
  const traffic=new DoorTraffic();
  try {
    for (const count of [130,513,2050,8193]) {
      traffic.resize(count,gate.radius,gate.radius+4);
      traffic.step(gate,tick,.7,100);
      for (const p of traffic.people) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z));
    }
  } finally {gate.dispose();}
});
