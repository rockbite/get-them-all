import assert from 'node:assert/strict';
import test from 'node:test';
import { Gate } from '../../src/game/Gate';
import { DensePassengers } from '../../src/game/crowd/DensePassengers';
import { DoorTraffic } from '../../src/game/crowd/DoorTraffic';
import { PavementBodies, PavementBody } from '../../src/game/crowd/PavementBodies';
import { advanceWalkPhase } from '../../src/game/crowd/bakedWalk';
import { levelForCity } from '../../src/game/economy/Balance';
import { LevelRun } from '../../src/game/economy/LevelRun';
import { ManagerClearance } from '../../src/game/managers/ManagerClearance';
import preferred from '../../src/game/preferred.json';
import { readSettings } from '../../src/game/settings';
import { ENTRY_ANGLE } from '../../src/game/gate/GateContact';
import { stationLayout, subway } from '../../src/game/stations/StationLayout';

test('a large subway group uses the actual stairs and distinct clear spaces on its apron', () => {
  const run = new LevelRun(levelForCity(1,1)), settings = readSettings(preferred);
  const gate = new Gate(); gate.apply(settings); gate.setUpgrades(run.door,settings,true);
  try {
    const { places } = stationLayout(run.def);
    for (const place of places) place.place(gate.radius);
    const traffic = new DoorTraffic();
    const passengers = new DensePassengers(run,places,gate,traffic);
    assert.equal(passengers.unload(0,60),60);
    assert.equal(passengers.unpaidByStation[0],60);
    const stairs = passengers.people.filter(p => p.stage === 0);
    const apron = passengers.people.filter(p => p.stage === 1);
    assert.ok(stairs.length >= 2 && apron.length > stairs.length);
    for (const p of stairs) {
      const e = places[0].exit!;
      assert.ok(Math.abs((p.x-e.x)*e.acrossX + (p.z-e.z)*e.acrossZ) + .22 < subway.halfWidth-subway.rim);
    }
    for (const p of apron) {
      assert.equal(p.scale,0);
      assert.ok(places.every(place => !place.hit(p.x,p.z,.22)));
      for (const q of apron) if (p!==q) assert.ok(Math.hypot(p.x-q.x,p.z-q.z) >= .49-1e-8);
    }
    for (let t=0;t<55;t++) {
      passengers.tick(1/60); passengers.prepareView(1);
      for (const p of passengers.people) passengers.place(p);
      const floor=passengers.people.filter(p=>p.stage!==0);
      for (let i=0;i<floor.length;i++) {
        const b=floor[i].body;
        assert.ok(Math.hypot(b.x-b.previousX,b.z-b.previousZ)<=b.stride+1e-5);
        for (let j=0;j<i;j++) assert.ok(Math.hypot(b.x-floor[j].body.x,b.z-floor[j].body.z)>=.439);
      }
    }
    const pavement = apron.filter(p => passengers.people.includes(p));
    assert.ok(pavement.every(p => p.scale === 1));
    assert.ok(traffic.people.length >= apron.length - pavement.length);
    assert.ok(traffic.people.every(p => p.appearance === 1));
  } finally { gate.dispose(); }
});

test('all four columns can climb straight past the subway manager and hurry when the entrance fills', () => {
  const run = new LevelRun(levelForCity(1,1)), gate = new Gate(), settings = readSettings(preferred);
  gate.apply(settings); gate.setUpgrades(run.door,settings,true);
  try {
    const { places } = stationLayout(run.def);
    for (const place of places) place.place(gate.radius);
    const traffic = new DoorTraffic(), managers = new ManagerClearance();
    traffic.managerClearance = managers;
    managers.centers = places.map(p => p.managerPosition);
    function climb(requested: number) {
      const crowd = new DensePassengers(run,places,gate,traffic);
      assert.equal(crowd.unload(0,requested,false),4);
      const walkers = [...crowd.people];
      for (const p of walkers) assert.ok(!managers.contains(p.endX,p.endZ));
      const cleared = new Map<number,number>();
      for (let frame=1; frame<=240 && cleared.size<4; frame++) {
        crowd.tick(1/60);
        for (const p of walkers) {
          if (p.stage !== 0 && !cleared.has(p.serial)) cleared.set(p.serial,frame);
          if (p.stage === 0) assert.ok(Math.hypot(p.body.vx,p.body.vz) <= 1.401*p.speed*run.walkSpeed);
        }
      }
      assert.equal(cleared.size,4);
      return walkers.map(p => cleared.get(p.serial)!);
    }
    const walking = climb(4), busy = climb(5);
    assert.ok(busy.every((frames,i) => frames < walking[i]));
  } finally { gate.dispose(); }
});

test('bus passengers run their exit curves and carry their stride onto the pavement', () => {
  const run = new LevelRun(levelForCity(1,1)), settings = readSettings(preferred);
  const gate = new Gate();
  gate.apply(settings); gate.setUpgrades(run.door,settings,true);
  try {
    const { places } = stationLayout(run.def);
    for (const place of places) place.place(gate.radius);
    const passengers = new DensePassengers(run,places,gate,new DoorTraffic());
    const bus = places.findIndex(place => place.type === 'bus');
    assert.equal(passengers.unload(bus,2,false),2);
    const speeds = passengers.people.map(p => p.path!.getLength() / p.duration * run.walkSpeed);
    const landed = new Set<number>();
    for (let frame = 0; frame < 600 && landed.size < 2; frame++) {
      passengers.tick(1/60);
      for (const p of passengers.people) {
        if (landed.has(p.serial)) continue;
        const b = p.body;
        assert.ok(Math.abs(b.speed - speeds[p.serial]) < .1);
        assert.equal(b.endPhase,advanceWalkPhase(b.phase,b.speed,1/60));
        if (p.stage !== 0) landed.add(p.serial);
      }
    }
    assert.equal(landed.size,2);
  } finally { gate.dispose(); }
});

test('a momentary obstruction pauses the feet without snapping the walking pose to idle', () => {
  const body = new PavementBody(), dt = 1/60;
  for (let frame = 0; frame < 10; frame++) {
    body.previousX = body.x;
    body.x += 1.3 * dt;
    body.measureStep(dt);
  }
  const phase = body.endPhase, moving = body.gaitSpeed;
  body.previousX = body.x;
  body.measureStep(dt);
  assert.equal(body.endPhase,phase);
  assert.ok(body.gaitSpeed > moving * .75 && body.gaitSpeed < moving);
  for (let frame = 0; frame < 6; frame++) body.measureStep(dt);
  assert.equal(body.gaitSpeed,0);
  assert.equal(body.endPhase,phase);
});

test('a resting row wakes when the person ahead starts walking', () => {
  const floor=new PavementBodies(), back=new PavementBody(), front=new PavementBody();
  floor.add(back,0,8); floor.add(front,0,7.5);
  back.sleeping=true; back.quietSeconds=1;
  back.stride=front.stride=1.35/60; back.goalZ=front.goalZ=5;
  front.vz=-1.35; front.speed=1.35;
  for(let n=0;n<10;n++) floor.step(1/60,0,()=>{});
  assert.equal(back.sleeping,false);
  assert.ok(back.z<7.96);
  assert.ok(back.z-front.z>.44);
});

test('a walker in front of an open entrance walks into the nearby free space', () => {
  const run=new LevelRun(levelForCity(1,1)), settings=readSettings(preferred), gate=new Gate();
  gate.apply(settings); gate.setUpgrades(run.door,settings,true);
  try {
    const {places}=stationLayout(run.def);
    for(const place of places) place.place(gate.radius);
    const queue=new DensePassengers(run,places,gate,new DoorTraffic());
    queue.unload(0,45);
    const p=queue.people.find(p=>p.stage===1 && p.laneIndex<queue['lanes'].length/2)!;
    const angle=ENTRY_ANGLE+gate.entryHalfGap*.45, lip=queue['laneLip'];
    p.body.x=p.body.previousX=(lip+1.5)*Math.cos(angle);
    p.body.z=p.body.previousZ=(lip+1.5)*Math.sin(angle);
    queue.tick(1/60);
    assert.ok(Math.hypot(p.body.targetX-lip*Math.cos(angle),p.body.targetZ-lip*Math.sin(angle))<1e-5);
  } finally {gate.dispose();}
});

test('converging distant rows keep shoulder clearance and a continuous gait under sustained pressure', () => {
  const floor=new PavementBodies(), people:PavementBody[]=[];
  const lip=39.5;
  for(let row=0;row<42;row++) for(let col=0;col<30;col++) {
    const b=new PavementBody();
    floor.add(b,(col-15)*.46+(row%2)*.23,lip+.48+row*.408);
    b.goalX=0; b.goalZ=lip+7; b.stride=.041;
    people.push(b);
  }
  const before=new Float64Array(people.length*3);
  let steps=0;
  for(let frame=0;frame<240;frame++) {
    for(const [i,b] of people.entries()){
      before[i*3]=b.x; before[i*3+1]=b.z; before[i*3+2]=b.endPhase;
      b.sleeping=b.quietSeconds>.35 && (frame+i)%15>1 && Math.hypot(b.x,b.z)>lip+4;
    }
    floor.resetObstacles(); floor.step(1/60,lip,()=>{});
    const cells=new Map<number,PavementBody[]>();
    for(const [i,b] of people.entries()) {
      assert.ok(Math.hypot(b.previousX-before[i*3],b.previousZ-before[i*3+1])<1e-6);
      const step=Math.hypot(b.x-b.previousX,b.z-b.previousZ);
      assert.ok(step<=b.stride+1e-6);
      assert.ok(Math.abs(b.endPhase-advanceWalkPhase(before[i*3+2],step*60,1/60))<1e-6);
      if(step>.002) steps++;
      const x=Math.floor(b.x/.5), z=Math.floor(b.z/.5);
      for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){
        for(const q of cells.get((x+dx)*65536+z+dz)??[]) {
          assert.ok(Math.hypot(b.x-q.x,b.z-q.z)>=.439);
        }
      }
      const key=x*65536+z, list=cells.get(key);
      if(list) list.push(b); else cells.set(key,[b]);
    }
  }
  assert.ok(steps>10000);
});

test('pavement and stairs advance the baked gait only by the distance walked in a fixed tick', t => {
  const run = new LevelRun(levelForCity(1,1)), settings = readSettings(preferred);
  const gate = new Gate(); gate.apply(settings); gate.setUpgrades(run.door,settings,true);
  try {
    const { places } = stationLayout(run.def);
    for (const place of places) place.place(gate.radius);
    const traffic=new DoorTraffic();
    t.mock.method(traffic,'tryEnterWheel',()=>undefined);
    const passengers = new DensePassengers(run,places,gate,traffic);
    passengers.unload(0,15);
    // Sample the same display time on both sides of a tick, including the first
    // frame of the doorway run. Its gait follows the reserved simulation body.
    passengers.prepareView(1);
    for (const p of passengers.people) passengers.place(p);
    let steps=0, rests=0;
    for (let t=0; t<960; t++) {
      const before = passengers.people.map(p=>({p,x:p.x,y:p.y,z:p.z,phase:p.phase, bx:p.body.x, by:p.body.y, bz:p.body.z}));
      passengers.tick(1/60);
      passengers.prepareView(0);
      for (const {p,x,y,z,phase} of before) {
        if (!passengers.people.includes(p)) continue;
        passengers.place(p);
        assert.ok(Math.hypot(p.x-x,p.y-y,p.z-z)<1e-7);
        assert.ok(Math.abs(p.phase-phase)<1e-7);
      }
      passengers.prepareView(1);
      for (const {p,bx,by,bz,phase} of before) {
        if (!passengers.people.includes(p)) continue;
        passengers.place(p);
        const distance = Math.hypot(p.body.x-bx,p.body.y-by,p.body.z-bz);
        assert.ok(Math.abs(p.phase-advanceWalkPhase(phase,distance*60,1/60))<1e-6);
        if (distance > .01) steps++;
        if (distance < 1e-7 && p.stage===2) rests++;
      }
    }
    assert.ok(steps>100 && rests>100);
  } finally { gate.dispose(); }
});

test('a body recycled after boarding belongs to exactly one approach lane', () => {
  const run = new LevelRun(levelForCity(1,1)), settings = readSettings(preferred);
  const gate = new Gate(), traffic = new DoorTraffic();
  gate.apply(settings); gate.setUpgrades(run.door,settings,true);
  try {
    const { places } = stationLayout(run.def);
    for (const place of places) place.place(gate.radius);
    const passengers = new DensePassengers(run,places,gate,traffic);
    let released = 0;
    for (let frame=0; frame<660; frame++) {
      gate.crank(1/60,1/60); gate.update(1/60,0);
      passengers.tick(1/60);
      if (frame%15===0) released+=passengers.unload(frame%2,4);
      traffic.step(gate,1/60,.55,30);
      const lanes = passengers['lanes'];
      const onPavement = new Set(lanes.flatMap(lane=>lane.people));
      assert.equal(onPavement.size,lanes.reduce((count,lane)=>count+lane.people.length,0));
      assert.equal(onPavement.size,passengers.people.filter(p=>p.stage!==0).length);
      for (const p of onPavement) assert.equal(lanes[p.laneIndex].people[p.laneSlot],p);
    }
    assert.ok(released>passengers.people.length);
  } finally { gate.dispose(); }
});
