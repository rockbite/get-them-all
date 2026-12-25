import assert from 'node:assert/strict';
import test from 'node:test';
import { PackedApproach, type PackedPassenger } from '../../src/game/crowd/PackedApproach';
import { PavementBody } from '../../src/game/crowd/PavementBodies';
import type { EntrancePavement } from '../../src/game/crowd/EntranceWalk';
import { ENTRY_ANGLE } from '../../src/game/gate/GateContact';

test('walkers keep their positions and identities through a pending plan, removal and gate resize', () => {
  const floor = new PackedApproach<PackedPassenger>();
  const ground = { walkingField: () => ({ left:0,top:0,width:1,height:1,cells:new Uint8Array(1) }) } as EntrancePavement;
  const ux = Math.cos(ENTRY_ANGLE), uz = Math.sin(ENTRY_ANGLE);
  const layout = (lip: number) => floor.layout(ground,[{x:ux*lip,z:uz*lip}]);
  const add = (distance: number) => {
    const localBody = new PavementBody();
    localBody.x=ux*distance; localBody.z=uz*distance;
    const p = {packedSlot:-1,station:0,localBody,phase:0,lane:0,speed:2,appearedAt:0};
    floor.add(p);
    return p;
  };
  const step = () => floor.tick(1/60,4,1,1,()=>{},()=>{});
  const distance = (p: PackedPassenger) => {const b=floor.read(p);return Math.hypot(b.x,b.z);};
  try {
    layout(4);
    const first=add(20), last=add(30);
    step();
    floor.remove(first);
    const newborn=add(40);
    for (let i=0;i<12;i++) step();
    assert.ok(distance(last)<30 && distance(last)>29);
    assert.ok(distance(newborn)>39 && distance(newborn)<=40.00001);
    assert.equal(last.packedSlot,0);
    assert.equal(newborn.packedSlot,1);
    const before=distance(last);
    layout(4.5);
    assert.ok(Math.abs(distance(last)-before)<.00001);
    assert.equal(floor.roomAt(last.localBody.x,last.localBody.z),false);
    for (let i=0;i<18;i++) step();
    assert.ok(distance(last)<before);
    assert.ok(distance(newborn)<40);
  } finally { floor.dispose(); }
});

test('a moving row of touching shoulders can advance together into a clear entrance', () => {
  const floor = new PackedApproach<PackedPassenger>();
  const ground = { walkingField: () => ({ left:0,top:0,width:1,height:1,cells:new Uint8Array(1) }) } as EntrancePavement;
  const lip = 14, spacing = .45, ux = Math.cos(ENTRY_ANGLE), uz = Math.sin(ENTRY_ANGLE);
  try {
    floor.layout(ground,[{x:lip*ux,z:lip*uz}]);
    const row = Array.from({length:4}, (_, i) => {
      const radius = lip + 2 + i*spacing, localBody = new PavementBody();
      localBody.x = radius*ux; localBody.z = radius*uz;
      const walker = {packedSlot:-1,station:0,localBody,phase:0,lane:0,speed:2.35,appearedAt:-1};
      floor.add(walker);
      return walker;
    });
    for (let i=0; i<18; i++) floor.tick(1/60,lip,1,1,()=>{},()=>{},4);
    const distances = row.map(walker => {
      const body = floor.read(walker);
      return Math.hypot(body.x,body.z);
    });
    for (const [i,distance] of distances.entries()) {
      assert.ok(lip+2+i*spacing-distance > 1, 'each walker follows the row into free space');
      if (i) assert.ok(Math.abs(distance-distances[i-1]-spacing)<.001, 'shoulder spacing is preserved');
    }
  } finally { floor.dispose(); }
});

test('rendering a handoff hides its old row while a new arrival inherits the freed simulation slot', async () => {
  const { CrowdVisibility } = await import('../../src/game/crowd/CrowdVisibility');
  const floor = new PackedApproach<PackedPassenger>();
  const view = new CrowdVisibility();
  const positions = new Float32Array(16), motion = new Float32Array(16), gait = new Float32Array(16);
  const counts: number[] = [];
  const add = (station: number) => {
    const localBody = new PavementBody();
    localBody.x = station * 2;
    const p: PackedPassenger = {packedSlot:-1, station, localBody, phase:0, lane:0, speed:1, appearedAt:0};
    floor.add(p);
    return p;
  };
  const owners: PackedPassenger[] = [];
  const draw = (refresh = false) => floor.draw(view, 0, 0, 1, 1, positions, motion, gait, counts, refresh, owners);
  try {
    const old = add(0);
    const staying = add(1);
    staying.fare = { role: 0 };
    assert.equal(draw(true).visible, 2);
    assert.equal(gait[7], 0);
    const incoming = add(2);
    incoming.fare = { role: 1 };
    floor.remove(old);
    const next = draw();
    assert.equal(incoming.packedSlot, 0);
    assert.equal(next.visible, 2);
    assert.deepEqual(counts, [0,1,1]);
    assert.equal(gait[3], 1);
    assert.equal(positions[8], incoming.localBody.x);
    assert.equal(gait[11], 2);
    assert.equal(owners[1], staying);
    assert.equal(owners[2], incoming);
    assert.equal(draw().start, next.count);
    assert.equal(draw(true).count, 2);
    assert.deepEqual(owners, [incoming, staying]);
    assert.equal(gait[3], 2);
    assert.equal(gait[7], 0);
    assert.deepEqual(counts, [0,1,1]);
    floor.suspendDrawing();
    floor.remove(staying);
    add(3);
    const resumed = draw();
    assert.equal(resumed.start, 0);
    assert.equal(resumed.visible, 2);
    assert.deepEqual(counts, [0,0,1,1]);
    assert.equal(positions[0], incoming.localBody.x);
  } finally { floor.dispose(); }
});
