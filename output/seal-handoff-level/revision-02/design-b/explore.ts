import {writeFileSync} from 'node:fs';
import {RescuePuzzle} from '../../../../src/game/minigame/RescuePuzzle';
import type {RescueLayout} from '../../../../src/game/minigame/RescueLayout';
type Step={wheel:number,degrees:number}|{wait:number};
export const layout:RescueLayout={id:11,bounds:[-10.2,-13.1,13.1,17.8],wheels:[
 {center:[0,-10],radius:2.5,ports:[2,3],nextRoom:0,outlets:[{port:2,room:0}]},
 {center:[0,0],radius:2.5,ports:[0,2,3],nextRoom:2,outlets:[{port:2,room:2},{port:3,room:1}],initialAngle:Math.PI/4},
 {center:[0,10],radius:2.5,ports:[0,2],nextRoom:-1,outlets:[{port:2,room:-1}],initialAngle:Math.PI/4},
],rooms:[
 {kind:'holding',floor:[[-.97355,-7.69735,.97355,-2.30265]],wheel:1,port:0,spawn:[0,-3.8],count:0,columns:2,wheelCount:0},
 {kind:'holding',floor:[[-8.97355,-.97355,-2.30265,.97355],[-8.97355,-10.97355,-7.02645,.97355],[-8.97355,-10.97355,-2.30265,-9.02645]],wheel:0,port:3,spawn:[-3.8,-10],count:0,columns:2,wheelCount:0,corners:[[-8,0],[-8,-10]]},
 {kind:'holding',floor:[[-.97355,2.30265,.97355,7.69735],[-.97355,4.02645,13,5.97355]],wheel:2,port:0,spawn:[0,6.2],count:0,columns:2,wheelCount:0,corners:[[0,5]]},
],wheelPassengers:[{wheel:0,pocket:0,kind:'people',count:4},{wheel:1,pocket:1,kind:'zombies',count:1},{wheel:1,pocket:3,kind:'zombies',count:1}],roomThreats:[{room:2,spawn:[12,5],count:1}],exit:[0,15.5],safeRadius:1.7,capacity:4,walkSpeed:2.4,maxAngularSpeed:2.25,rewardPerSurvivor:'1'};
export function run(plan:Step[], speed=1.2,dt=1/60,trace=false,custom=layout){const p=new RescuePuzzle(custom);let time=0;const snapshots:any[]=[];const update=(d:number)=>{p.update(d);time+=d;};for(const move of plan){if('wait'in move){for(let left=move.wait;left>1e-8&&!p.finished;left-=dt)update(Math.min(dt,left));}else{const w=move.wheel,target=p.wheels[w].angle+move.degrees*Math.PI/180;p.beginDrag(w);for(let i=0;i<5000&&Math.abs(target-p.wheels[w].angle)>1e-7&&!p.finished;i++){const delta=Math.sign(target-p.wheels[w].angle)*Math.min(speed*dt,Math.abs(target-p.wheels[w].angle));p.drag(delta*p.crank.gearRatio,dt);update(dt);}p.endDrag();}if(trace)snapshots.push({move,time,rescued:p.rescued,lost:p.lost,actors:p.actors.map(a=>({kind:a.zombie?'Z':'H',state:a.state,motion:a.motion,wheel:a.wheel,pocket:a.pocket,room:a.room,x:+a.x.toFixed(2),z:+a.z.toFixed(2)}))});}return {p,time,snapshots};}
const good:Step[]=[{wheel:2,degrees:-45},{wheel:1,degrees:-45},{wait:12},{wheel:1,degrees:-180},{wait:12},{wheel:0,degrees:180},{wait:3},{wheel:1,degrees:180},{wait:3},{wheel:2,degrees:180},{wait:10}];
const naive:Step[]=[{wheel:2,degrees:-45},{wheel:1,degrees:-45},{wheel:0,degrees:180},{wait:3},{wheel:1,degrees:180},{wait:3},{wheel:2,degrees:180},{wait:10}];
const results=Object.entries({good,naive}).map(([name,plan])=>{const r=run(plan,1.2,1/60,true);return{name,plan,time:r.time,rescued:r.p.rescued,lost:r.p.lost,snapshots:r.snapshots};});
writeFileSync(new URL('./candidate.json',import.meta.url),JSON.stringify(layout,null,2)+'\n');
writeFileSync(new URL('./results.json',import.meta.url),JSON.stringify(results,null,2)+'\n');
console.log(JSON.stringify(results.map(({snapshots,...r})=>r),null,2));
