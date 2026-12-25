import assert from 'node:assert/strict';
import test from 'node:test';
import { Gate } from '../../src/game/Gate';
import { World } from '../../src/game/World';
import { bladeNames } from '../../src/game/UpgradeCatalog';
import { DoorTraffic, type Walker } from '../../src/game/crowd/DoorTraffic';
import { advanceWalkPhase } from '../../src/game/crowd/bakedWalk';
import { levelForCity } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { ENTRY_ANGLE, EXIT_ANGLE, GateContact, wrapAngle } from '../../src/game/gate/GateContact';
import preferred from '../../src/game/preferred.json';
import { readSettings } from '../../src/game/settings';
import { PlazaQueue } from '../../src/game/stations/PlazaQueue';
import { stationLayout } from '../../src/game/stations/StationLayout';

const dt = 1/60;

test('Dubai Airport loads the compact six-compartment turbine in the scene and movement worker', () => {
  const def = levelForCity(6,60), state = new LevelRun(def).snapshot();
  for (const id of Object.keys(state.door) as (keyof typeof state.door)[]) state.door[id] = def.door[id].length;
  state.upgrades = def.upgrades.map(upgrade => upgrade.id);
  const run = new LevelRun(def,state), world = new World(readSettings(preferred));
  try {
    world.startRun({run, data:{stationCredit:def.stations.map(() => 0)}, away:{recordInput(){}},
      balloonOfferUntil:0, balloonOfferAmount:undefined, tick(){}, admit(){}});
    const gate = world.gate;
    assert.deepEqual(run.door,{gear:2,flywheel:1,motor:8,size:7,blade:5});
    assert.ok(Math.abs(gate.radius - 14.48176 * run.wheelParts.width) < .00001);
    assert.equal(gate.contact.compartments,6);
    const layout = gate.contact.movementLayout();
    assert.equal(layout.blades.filter(blade => blade.active).length,6);
    assert.equal(GateContact.fromMovementLayout(structuredClone(layout)).compartments,6);
    const rpm = () => (gate.angle - gate.previousAngle) * 60 / (2 * Math.PI * dt);
    gate.update(dt,0);
    assert.ok(Math.abs(rpm() - 14.66772) < .0001);
    for (let i = 0; i < 360; i++) {
      gate.crank(Math.PI * dt,dt);
      gate.update(dt,0);
    }
    assert.ok(Math.abs(rpm() - (14.66772 + 10 * run.wheelParts.gear)) < .0001);
  } finally { world.dispose(); }
});

for (const [venue, city] of [[1,1], [6,60]]) test(`saved parties return as individual walkers and pay at the physical exit in City ${city}`, () => {
  const def = levelForCity(venue,city), start = new LevelRun(def).snapshot();
  start.stations.fill(city === 1 ? 4 : def.maxStationLevel);
  const run = new LevelRun(def,start), world = new World(readSettings(preferred));
  assert.equal(run.denseTraffic, city > 1);
  const count = city === 1 ? 8 : 24, queued = start.stations.map((_,i) => i<2 ? count : 0);
  const paid = queued.map(()=>0);
  const conserved = () => {
    const pending = world.plazaSnapshot().queued;
    assert.deepEqual(pending.map((n,i)=>n+paid[i]),queued);
  };
  try {
    world.startRun({run, data:{stationCredit:queued,plaza:{queued,slotRemainders:queued.map(()=>0),
      wheelGroups:queued.map(n=>n ? [n] : [])}}, away:{recordInput(){}},
      balloonOfferUntil:0, balloonOfferAmount:undefined, tick(){},
      admit(x,z,_fling,p) {
        assert.equal(p.weight,1);
        assert.equal(p.state,'leaving');
        assert.ok(Math.abs(Math.hypot(x-world.gate.offsetX,z-world.gate.offsetZ)-world.gate.radius)<1e-6);
        assert.ok(Math.abs(wrapAngle(Math.atan2(z-world.gate.offsetZ,x-world.gate.offsetX)-EXIT_ANGLE))<=world.gate.exitHalfGap);
        paid[p.station]++;
        // Saves can be taken from inside one of several same-tick payment callbacks.
        conserved();
      }});
    world.stations!.tick = () => {};
    for (let i=0; i<3000; i++) world.update(dt);
    assert.deepEqual(paid,queued.map(()=>0));
    const traffic = world.crowd.traffic;
    assert.ok(traffic.people.some(p=>p.state==='drum'), 'the crowd can fill an open compartment while the rotor is stopped');
    assert.equal(world.liveWalkerCount(), 2*count, 'the stopped door retains every restored walker');
    conserved();
    for (let i=0; i<10800 && paid[0]+paid[1]<2*count; i++) {
      world.crank(3*dt,dt); world.update(dt);
      if (i%60===0) conserved();
    }
    assert.deepEqual(paid,queued);
    assert.equal(world.plaza!.held,0);
    assert.equal(world.plazaSnapshot().wheelGroups,undefined);
  } finally { world.dispose(); }
});

test('the dense-to-door transfer preserves the actual ground pose and one rendered owner', () => {
  const run = new LevelRun(levelForCity(6,60)), gate = new Gate(), settings = readSettings(preferred);
  gate.apply(settings); gate.setUpgrades(run.door,settings,true);
  const {places} = stationLayout(run.def);
  for (const place of places) place.place(gate.radius);
  const traffic = new DoorTraffic(), queue = new PlazaQueue(run,places);
  queue.bindWheel(gate,traffic);
  const lanes = queue.dense!;
  try {
    let crew = 16, checked = 0, walked = 0;
    const transferred = new WeakSet<Walker>();
    traffic.onAdmission = () => {};
    for (let frame=0; frame<4000 && checked<16; frame++) {
      crew -= lanes.unload(0,crew);
      lanes.prepareView(1);
      const before = new Map(lanes.people.map(p => {
        lanes.place(p);
        return [p, { x: p.body.x, z: p.body.z, phase: p.body.endPhase, drawnX: p.x, drawnZ: p.z }] as const;
      }));
      const existing = new Set(traffic.people);
      if (frame>1200) gate.crank(1.5*dt,dt);
      gate.update(dt,traffic.load); lanes.tick(dt);
      for (const p of traffic.people) {
        if (existing.has(p)) continue;
        const previous = [...before].find(([q,pose])=>!lanes.people.includes(q) &&
          Math.hypot(pose.x-p.x,pose.z-p.z)<1e-7);
        assert.ok(previous,'new door body belongs to the walker at this exact pavement position');
        assert.equal(p.phase,previous[1].phase);
        assert.equal(p.appearance,1);
        assert.equal(p.wheelMembers,0);
        transferred.add(p); checked++;
      }
      lanes.prepareView(0);
      for (const p of lanes.people) {
        const previous = before.get(p);
        if (!previous || p.stage===0) continue;
        lanes.place(p);
        assert.ok(Math.hypot(p.x-previous.drawnX,p.z-previous.drawnZ)<1e-7);
        if (p.stage===1) walked++;
      }
      const startingPhases = traffic.people.map(p=>p.phase);
      traffic.step(gate,dt,.55,20,queue.nearbyWalkers);
      for (let i=0; i<traffic.people.length; i++) {
        const p = traffic.people[i];
        if (!transferred.has(p) || p.tumble || p.state==='leaving') continue;
        const speed = Math.hypot(p.x-p.previousX,p.z-p.previousZ)/dt;
        assert.ok(Math.abs(p.phase-advanceWalkPhase(startingPhases[i],speed,dt))<1e-8);
      }
    }
    assert.equal(checked,16);
    assert.ok(walked > 0);
  } finally { gate.dispose(); }
});

const crossings = [
  ...bladeNames.map((name,blade)=>({name,blade,upgrade:undefined as number|undefined})),
  {name:'Impeller upgrading to Fork',blade:2,upgrade:3},
  {name:'Fork upgrading to Spiral',blade:3,upgrade:4},
  {name:'Spiral upgrading to Turbine',blade:4,upgrade:5},
];

for (const {name,blade,upgrade} of crossings) {
  test(`individual walkers ride, separate and leave through the opening with ${name}`, () => {
    const settings = readSettings(preferred), gate = new Gate(), traffic = new DoorTraffic();
    const levels = {size:4,blade,motor:0,gear:3,flywheel:0};
    gate.apply(settings); gate.setUpgrades(levels,settings,true);
    const admitted = new Set<number>(), arrivals = new WeakMap<Walker,number>();
    let released=0, rides=0, upgraded=false, flings=0, inside=0, outer=0, pairs=0, compressed=0, bladeContacts=0;
    const probe = {x:0,z:0};
    traffic.onAdmission = (x,z,fling,p) => {
      assert.equal(p.weight,1);
      const id = arrivals.get(p);
      assert.ok(id !== undefined, 'only a walker who reached the entrance can earn a fare');
      assert.ok(!admitted.has(id));
      admitted.add(id);
      assert.ok(Math.abs(Math.hypot(x-gate.offsetX,z-gate.offsetZ)-gate.radius)<1e-6);
      assert.ok(Math.abs(wrapAngle(Math.atan2(z-gate.offsetZ,x-gate.offsetX)-EXIT_ANGLE))<=gate.exitHalfGap);
      if (fling) flings++;
    };
    try {
      for (let frame=0; frame<9600 && admitted.size<90; frame++) {
        // Change shape after cranking begins and while riders still occupy the drum.
        if (!upgraded && upgrade!==undefined && frame>420 && traffic.people.some(p=>p.state==='drum')) {
          upgraded = true;
          gate.setUpgrades({...levels,size:5,blade:upgrade},settings,false);
        }
        if (frame>360 && (frame<450 || frame>480)) gate.crank(6*dt,dt);
        gate.update(dt,traffic.load);
        if (released<90) {
          traffic.prepareWheelIntake(gate);
          const r = gate.radius+gate.contact.wallHalfThickness+.22;
          const half = gate.entryHalfGap-Math.asin(.23/r), width = Math.max(1,Math.floor(2*half*r/.53));
          for (let c=0; c<width && released<90; c++) {
            const a=ENTRY_ANGLE+((c+.5)/width*2-1)*half;
            const p=traffic.tryEnterWheel(0,r*Math.cos(a),r*Math.sin(a),-Math.cos(a),-Math.sin(a),0,a);
            if (p) arrivals.set(p,released++);
          }
        }
        traffic.step(gate,dt,.55,40,120);
        if (frame%11) continue;
        const passengers = traffic.people.filter(p=>p.state==='drum');
        rides+=passengers.length;
        for (const p of passengers) {
          const r = Math.hypot(p.x,p.z);
          assert.ok(r<gate.radius+.02,'a rider stays inside until their physical exit');
          probe.x=p.x; probe.z=p.z;
          gate.contact.wallsAt(probe,.22);
          assert.ok(Math.hypot(probe.x-p.x,probe.z-p.z)<.01,'the wall retains each full-size body');
          probe.x=p.x; probe.z=p.z;
          if (gate.contact.bladesAt(probe,.22,gate.angle,0,0) && Math.hypot(probe.x-p.x,probe.z-p.z)>.035)
            bladeContacts++;
          if (r<gate.radius*.75) inside++;
          if (r>gate.radius*.85) outer++;
          let nearest=Infinity;
          for (const q of passengers) if (q!==p) nearest=Math.min(nearest,(p.x-q.x)**2+(p.z-q.z)**2);
          if (nearest!==Infinity) { pairs++; if (nearest<.35**2) compressed++; }
        }
      }
      if (upgrade!==undefined) assert.ok(upgraded,'shape changed while riders occupied the drum');
      if (blade===5 || upgrade===5) assert.equal(gate.contact.compartments,10);
      assert.equal(admitted.size,90);
      assert.ok(rides>90 && inside>0 && outer>0);
      assert.ok(bladeContacts/rides<.01,`blade penetrations: ${bladeContacts}/${rides}`);
      assert.ok(compressed/pairs<.035,`severely compressed riders: ${compressed}/${pairs}`);
      if (blade>=4 && upgrade===undefined) assert.ok(flings>0,'blade strikes fling real passengers at exit');
    } finally { gate.dispose(); }
  });
}
