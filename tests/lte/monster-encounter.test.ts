import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Vector3 } from 'three/webgpu';
import { World } from '../../src/game/World';
import { readSettings } from '../../src/game/settings';
import preferred from '../../src/game/preferred.json';
import { Encounter } from '../../src/lte/eventClass/godzilla-evacuation/Encounter';
import type { MonsterPerformance } from '../../src/lte/eventClass/godzilla-evacuation/MonsterPerformance';
import type { EventClassContext } from '../../src/lte/eventClass/EventClass';
import type { PackageAction } from '../../src/lte/eventClass/EventGameplay';

// Run the package clock against the host contract. Real walker ownership and fares are checked in event-scene.
test('Monster Evacuation resumes, escalates after thirty seconds of misses and grants a full second approach', () => {
  const world = new World(readSettings(preferred));
  const scene = world.eventScene();
  let cameraMix = 0;
  const frame = scene.frame;
  scene.frame = (...args) => { cameraMix = args[2]; frame(...args); };
  const span = () => (world.camera.top - world.camera.bottom) / world.camera.zoom;
  const normalSpan = span();
  const normalDirection = world.camera.getWorldDirection(new Vector3());
  const state: Record<string,number> = {};
  const landed: number[] = [];
  let finished = 0;
  let offered: PackageAction | undefined, purchased = false, survivors = 0, now = 0;
  const gameplay: EventClassContext['gameplay'] = {
    get infection(): never { throw Error('Monster encounter accessed Zombie Outbreak'); },
    state, offer(action) { offered=action; },
    takeAction() { const result=purchased; purchased=false; return result; },
    finishAction() { finished++; },
    spawnWalkers(_slot,count,fare) { assert.equal(fare,'1'); survivors+=count; return count; },
    targetWalker(out, _nearest, stationCrowds) { assert.equal(stationCrowds,true); out.x=3; out.z=6; return true; },
    hitWalkers(_ax,_az,bx,bz,radius,limit,stationCrowds) {
      assert.deepEqual([bx,bz,stationCrowds],[3,6,true]);
      assert.equal(radius,2.8);
      assert.equal(limit,100-state.victims);
      if (!state.serious) return 0;
      if (limit===100) landed.push(now);
      return 1;
    },
  };
  const context = {scene,gameplay,audio:{play:()=>true,cheer:()=>true}} as EventClassContext;
  const actor = {root:new Group(),groundHit:new Vector3(1,0,0),walkLength:2.8,breathLength:5.6,sample(){}} as MonsterPerformance;
  const hitTest = () => true;
  let encounter = new Encounter(context, hitTest);
  const step = (dt:number) => { now+=dt; encounter.update(dt,actor); };
  encounter.start();
  step(2.66);
  assert.equal(survivors,0);
  assert.equal(cameraMix,1);
  assert.ok(span() >= normalSpan);
  assert.ok(world.camera.getWorldDirection(new Vector3()).distanceTo(normalDirection)<1e-7);
  step(2.86-now);
  assert.equal(survivors,2);
  step(3.1-now);
  assert.equal(survivors,4);
  encounter = new Encounter(context, hitTest);
  encounter.restore();
  assert.equal(cameraMix,1);
  step(3.36-now);
  assert.equal(survivors,7);
  step(4.78-now);
  assert.equal(cameraMix,1);
  step(5.39-now);
  assert.ok(Math.abs(cameraMix-.5)<1e-6);
  step(6-now);
  assert.equal(cameraMix,0);
  assert.equal(span(),normalSpan);
  assert.equal(survivors,7);
  encounter = new Encounter(context, hitTest);
  encounter.restore();
  step(203.9);
  assert.equal(offered,undefined);
  step(.1);
  assert.equal(offered?.gemPrice,'19');
  assert.equal(offered?.hitTest, hitTest);
  for (let i=0;i<299;i++) step(.1);
  assert.equal(state.serious,0);
  // Escalate midway through a charge that began before the thirty-second threshold.
  state.breath=1;
  state.impacted=0;
  for (let i=0;i<280;i++) step(.1);
  assert.equal(state.serious,1);
  assert.ok(landed.length>=2);
  assert.ok(Math.abs(landed[1]-landed[0]-10)<.21);
  purchased=true;
  step(.1);
  assert.equal(offered,undefined);
  const priorYaw = actor.root.rotation.y;
  step(.1);
  assert.ok(Math.abs(actor.root.rotation.y-priorYaw) < .2);
  assert.ok(world.camera.getWorldDirection(new Vector3()).distanceTo(normalDirection)<1e-7);
  assert.ok(span() >= normalSpan);
  const savedYaw = actor.root.rotation.y;
  actor.root.rotation.y = 0;
  step(0);
  assert.equal(actor.root.rotation.y, savedYaw);
  assert.equal(finished,0);
  step(5.5);
  assert.equal(finished,1);
  step(209.9);
  assert.equal(offered,undefined);
  step(.11);
  assert.equal(offered?.title,'Call in a strike');
  assert.equal(survivors,7);
  scene.release(); world.dispose();
});
