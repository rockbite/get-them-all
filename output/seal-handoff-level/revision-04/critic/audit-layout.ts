import fs from 'node:fs';
import assert from 'node:assert/strict';
import { validateRescueLayout, type RescueLayout } from '../../../../src/game/minigame/RescueLayout';
import { rescueRoomMouths } from '../../../../src/game/minigame/RescueRoutes';
import { RescueRoomNavigation } from '../../../../src/game/minigame/RescueRoomNavigation';
import { rescueWallPaths } from '../../../../src/game/minigame/RescueWallPaths';
import { referenceSettings } from '../../../../src/game/settings';
import { RescuePuzzle } from '../../../../src/game/minigame/RescuePuzzle';
import { playTimedRescueSolution, type RescueTimedStep } from '../../../../src/debug/RescueTimedPlayback';

const read = (path: string) => JSON.parse(fs.readFileSync(new URL(path, import.meta.url), 'utf8'));
const layout = read('../design-a/candidate.json') as RescueLayout;
const previous = read('../../revision-03/design-b/final-candidate.json') as RescueLayout;
const proof = read('../../revision-03/design-b/final-plan.json');
validateRescueLayout(layout);
assert.deepEqual(layout.wheelPassengers, previous.wheelPassengers);
assert.deepEqual(layout.wheels.map(({center,...wheel})=>wheel), previous.wheels.map(({center,...wheel})=>wheel));
assert.deepEqual(layout.rooms.map(room=>[room.wheel,room.port,room.kind,room.count]),
  previous.rooms.map(room=>[room.wheel,room.port,room.kind,room.count]));

const overlaps = [];
let closestFloorGap = Infinity;
for(let a=0;a<layout.rooms.length;a++)for(let b=a+1;b<layout.rooms.length;b++)
  for(const r of layout.rooms[a].floor)for(const s of layout.rooms[b].floor){
    const dx=Math.min(r[2],s[2])-Math.max(r[0],s[0]);
    const dz=Math.min(r[3],s[3])-Math.max(r[1],s[1]);
    if(dx>1e-6&&dz>1e-6)overlaps.push({a,b,area:dx*dz});
    closestFloorGap=Math.min(closestFloorGap,Math.hypot(Math.max(0,-dx),Math.max(0,-dz)));
  }
assert.equal(overlaps.length,0,'Different logical rooms must not cross invisibly');

const wheelIntersections=[];
let smallestUnrelatedWheelGap=Infinity;
for(let room=0;room<layout.rooms.length;room++)for(let wheel=0;wheel<layout.wheels.length;wheel++){
  if(rescueRoomMouths(layout,room).some(mouth=>mouth.wheel===wheel))continue;
  const authored=layout.wheels[wheel];
  for(const box of layout.rooms[room].floor){
    const x=Math.max(box[0],Math.min(box[2],authored.center[0]));
    const z=Math.max(box[1],Math.min(box[3],authored.center[1]));
    const gap=Math.hypot(x-authored.center[0],z-authored.center[1])-authored.radius;
    smallestUnrelatedWheelGap=Math.min(smallestUnrelatedWheelGap,gap);
    if(gap<referenceSettings.wallThickness)wheelIntersections.push({room,wheel,gap});
  }
}
assert.equal(wheelIntersections.length,0,'Routes must clear unrelated wheel walls');

const endpointWallCrossings=[];
for(let room=0;room<layout.rooms.length;room++)for(const mouth of rescueRoomMouths(layout,room)){
  const wheel=layout.wheels[mouth.wheel];
  for(let sample=0;sample<1440;sample++){
    const angle=sample*Math.PI/720;
    const delta=Math.abs(Math.atan2(Math.sin(angle-mouth.port*Math.PI/2),Math.cos(angle-mouth.port*Math.PI/2)));
    if(delta<=.4+1e-6)continue;
    for(const radius of [wheel.radius-referenceSettings.wallThickness/2,wheel.radius,wheel.radius+referenceSettings.wallThickness/2]){
      const x=wheel.center[0]+Math.sin(angle)*radius,z=wheel.center[1]-Math.cos(angle)*radius;
      if(layout.rooms[room].floor.some(box=>x>box[0]+1e-6&&x<box[2]-1e-6&&z>box[1]+1e-6&&z<box[3]-1e-6))
        endpointWallCrossings.push({room,wheel:mouth.wheel,angle,radius,
          inBodyClearRegion:layout.rooms[room].floor.some(box=>x>box[0]+.24&&x<box[2]-.24&&z>box[1]+.24&&z<box[3]-.24)});
    }
  }
}
assert.equal(endpointWallCrossings.filter(sample=>sample.inBodyClearRegion).length,0,
  'A folded route must not cross its own endpoint wheel wall outside the authored mouth');

const connectivity=[];
for(let room=0;room<layout.rooms.length;room++){
  const mouths=rescueRoomMouths(layout,room);
  assert.equal(mouths.length,2);
  const nav=new RescueRoomNavigation(layout.rooms[room]);
  for(const lane of [-.12,.12]){
    const points=mouths.map(({wheel,port})=>{
      const authored=layout.wheels[wheel],angle=port*Math.PI/2+lane;
      return[authored.center[0]+Math.sin(angle)*(authored.radius+.6),authored.center[1]-Math.cos(angle)*(authored.radius+.6)];
    });
    points.push(...layout.rooms[room].corners??[]);
    const seen=new Set([0]),queue=[0];
    for(let at=0;at<queue.length;at++)for(let target=0;target<points.length;target++){
      if(seen.has(target))continue;
      const a=points[queue[at]],b=points[target];
      if(nav.clear(a[0],a[1],b[0],b[1])){seen.add(target);queue.push(target);}
    }
    assert.ok(seen.has(1),`Room${room},lane${lane} lacks a body-clear route between its real mouths`);
    connectivity.push({room,lane,connected:true});
  }
}

const walls=rescueWallPaths(layout,referenceSettings);
for(const path of walls)for(const point of path.points){
  assert.ok(point.x>=layout.bounds[0]&&point.x<=layout.bounds[2]);
  assert.ok(point.z>=layout.bounds[1]&&point.z<=layout.bounds[3]);
}
const cameraFit=[{height:844,top:0,bottom:0},{height:844,top:47,bottom:34},{height:700,top:0,bottom:0}]
  .map(view=>{
    const diameter=(candidate:RescueLayout)=>5*Math.min(390*.94/(candidate.bounds[2]-candidate.bounds[0]),
      (view.height-view.top-view.bottom-270)/((candidate.bounds[3]-candidate.bounds[1])*.815+1.2));
    const before=diameter(previous),after=diameter(layout);
    return{...view,oldDoorDiameter:before,newDoorDiameter:after,increasePercent:(after/before-1)*100};
  });

function run(steps:RescueTimedStep[],speed:number,dt:number){
  const puzzle=new RescuePuzzle(layout);
  const elapsed=playTimedRescueSolution(puzzle,steps,dt,speed);
  return{rescued:puzzle.rescued,lost:puzzle.lost,elapsed};
}
const gameplay=[{name:'slow30fps',...run(proof.solution,.7,1/30)},
  {name:'fast120fps',...run(proof.solution,2.25,1/120)},
  {name:'longSafePauses',...run([{wait:120},...proof.solution.map((step:RescueTimedStep)=>'wait'in step?{wait:60}:step)],1.2,1/60)}];
assert.ok(gameplay.every(result=>result.rescued===12&&result.lost===0));
const failures=Object.entries(proof.failures).map(([name,steps])=>({name,...run(steps as RescueTimedStep[],1.2,1/60)}));
assert.ok(failures.every(result=>result.lost>0));
const serialProof=read('../../revision-03/critic/b-seed53-orders.json').results.find((entry:any)=>entry.real?.passed);
const serialSteps=serialProof.proof.solution.flatMap(([wheel,direction]:number[])=>[{wheel,degrees:direction*90},{wait:12}]);
const serial=run(serialSteps,1.2,1/60);
assert.equal(serial.rescued,12);assert.equal(serial.lost,0);

const output={bounds:layout.bounds,width:layout.bounds[2]-layout.bounds[0],height:layout.bounds[3]-layout.bounds[1],
  logicalRulesUnchanged:true,roomOverlaps:overlaps,closestFloorGap,smallestUnrelatedWheelGap,
  endpointWallCrossings,mouthConnectivity:connectivity,wallPaths:walls.length,cameraFit,gameplay,failures,serial};
fs.writeFileSync(new URL('./audit.json',import.meta.url),JSON.stringify(output,null,2));
console.log(JSON.stringify({...output,mouthConnectivity:connectivity.length},null,2));
