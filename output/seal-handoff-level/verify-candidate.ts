import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import { RescuePuzzle } from '../../src/game/minigame/RescuePuzzle';
import type { RescueLayout } from '../../src/game/minigame/RescueLayout';
const layout=JSON.parse(readFileSync(new URL('./candidate.json',import.meta.url),'utf8')) as RescueLayout;
type Move={wheel:number,degrees:number}|{wait:number};
const solution:Move[]=[{wheel:1,degrees:-45},{wheel:0,degrees:180},{wait:3},{wheel:1,degrees:180},{wait:8}];
const late:Move[]=[{wheel:1,degrees:-45},{wheel:0,degrees:180},{wait:6},{wheel:1,degrees:180},{wait:8}];
const closed:Move[]=[{wheel:0,degrees:180},{wait:6},{wheel:1,degrees:-45},{wait:3},{wheel:1,degrees:180},{wait:8}];
const early:Move[]=[{wheel:1,degrees:-45},{wheel:0,degrees:180},{wait:.5},{wheel:1,degrees:180},{wait:8}];
function run(plan:Move[],speed=1.2,dt=1/60){const p=new RescuePuzzle(layout);let time=0;const update=(t:number)=>{p.update(t);time+=t;};for(const move of plan){if('wait'in move){for(let left=move.wait;left>1e-8;left-=dt)update(Math.min(left,dt));continue;}const w=move.wheel,target=p.wheels[w].angle+move.degrees*Math.PI/180;if(!p.beginDrag(w))continue;for(let i=0;i<5000&&Math.abs(target-p.wheels[w].angle)>1e-7&&!p.finished;i++){const delta=Math.sign(target-p.wheels[w].angle)*Math.min(speed*dt,Math.abs(target-p.wheels[w].angle));p.drag(delta*p.crank.gearRatio,dt);update(dt);}p.endDrag();}return {p,time};}
const tests:any[]=[];
for(const dt of [1/30,1/60,1/120])for(const speed of [.7,1.2,2.25]){const {p,time}=run(solution,speed,dt);assert.equal(p.rescued,4);assert.equal(p.lost,0);tests.push({name:'correct',dt,speed,rescued:p.rescued,lost:p.lost,time});}
for(const dt of [1/30,1/60,1/120])for(const[name,plan]of Object.entries({late,closed,early})){const {p,time}=run(plan,1.2,dt);assert.ok(p.rescued<4);if(name!=='early')assert.equal(p.lost,4);tests.push({name,dt,speed:1.2,rescued:p.rescued,lost:p.lost,time});}
const {p:idle}=run([{wait:120}]);assert.equal(idle.lost,0);assert.equal(idle.rescued,0);assert.equal(idle.zombies[0].motion,'waiting');assert.equal(idle.zombies[0].x,-12);assert.equal(idle.zombies[0].z,-5.375);tests.push({name:'idle120s',lost:idle.lost,pursuerMotion:idle.zombies[0].motion});
const{p:resumed}=run([{wait:60},...solution]);assert.equal(resumed.rescued,4);assert.equal(resumed.lost,0);tests.push({name:'correctAfter60sIdle',rescued:resumed.rescued,lost:resumed.lost});
const {p:paused}=run(solution.slice(0,3));const snapshot=JSON.stringify({wheels:paused.wheels.map(w=>w.angle),actors:paused.actors});for(let i=0;i<120;i++)paused.update(0);assert.equal(JSON.stringify({wheels:paused.wheels.map(w=>w.angle),actors:paused.actors}),snapshot);tests.push({name:'zeroTimePausePreservesHandoff'});
const windows=[];
for(const speed of [.7,1,1.2,1.6,2.25]){const safe=[];for(let delay=0;delay<=7;delay+=.125){const plan:Move[]=[{wheel:1,degrees:-45},{wheel:0,degrees:180},{wait:delay},{wheel:1,degrees:180},{wait:8}];const{p}=run(plan,speed,1/60);if(p.rescued===4&&p.lost===0)safe.push(delay);}assert.ok(safe.length);const width=safe.at(-1)!-safe[0];assert.ok(width>=2);windows.push({speed,from:safe[0],to:safe.at(-1),width});}
const output={testedEngine:'Real RescuePuzzle; no state mutation or adapter',tests,windows};writeFileSync(new URL('./final-proof-results.json',import.meta.url),JSON.stringify(output,null,2)+'\n');console.log(JSON.stringify(output,null,2));
