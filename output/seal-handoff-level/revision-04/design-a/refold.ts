import fs from 'node:fs';
import {rescueLayout,validateRescueLayout,type RescueLayout} from '../../../../src/game/minigame/RescueLayout';
import {RescuePuzzle} from '../../../../src/game/minigame/RescuePuzzle';
import {playTimedRescueSolution,type RescueTimedStep} from '../../../../src/debug/RescueTimedPlayback';
import timed from '../../../../tools/puzzles/timed-solutions.json';
const d=structuredClone(rescueLayout(12));
const centers=[[0,-18],[7,-18],[0,-9],[0,0],[7,0]];
const h=.9735458557716263,e=2.3026524850072128;
const path=[
 [[0,-18+e],[0,-9-e]],
 [[e,-18],[7-e,-18]],
 [[7,-18+e],[7,-9],[e,-9]],
 [[-e,-9],[-3.8,-9],[-3.8,-3.3],[0,-3.3],[0,-e]],
 [[e,0],[7-e,0]],
 [[7,-e],[7,-5.7],[0,-5.7],[0,-9+e]],
 [[-e,0],[-7,0],[-7,-18],[-e,-18]],
];
for(let i=0;i<d.wheels.length;i++)d.wheels[i].center=centers[i];
function floor(points:number[][]){return points.slice(1).map((b,i)=>{const a=points[i],lo=i>0?h:0,hi=i<points.length-2?h:0;if(a[1]===b[1]){const sign=Math.sign(b[0]-a[0]);return[Math.min(a[0]-sign*lo,b[0]+sign*hi),a[1]-h,Math.max(a[0]-sign*lo,b[0]+sign*hi),a[1]+h];}if(a[0]!==b[0])throw Error('Nonorthogonal passage');const sign=Math.sign(b[1]-a[1]);return[a[0]-h,Math.min(a[1]-sign*lo,b[1]+sign*hi),a[0]+h,Math.max(a[1]-sign*lo,b[1]+sign*hi)];});}
for(let i=0;i<d.rooms.length;i++){const room=d.rooms[i];room.floor=floor(path[i]);room.corners=path[i].slice(1,-1);const c=centers[room.wheel],angle=room.port*Math.PI/2;room.spawn=[c[0]+Math.sin(angle)*3.8,c[1]-Math.cos(angle)*3.8];}
d.bounds=[-8.6,-21.1,10.1,7.8];d.exit=[7,5.5];
validateRescueLayout(d);
const source=timed.find(p=>p.id===12)!;
function run(steps:readonly RescueTimedStep[],speed=1.2,dt=1/60){const p=new RescuePuzzle(d);const elapsed=playTimedRescueSolution(p,steps,dt,speed);return{rescued:p.rescued,lost:p.lost,elapsed:+elapsed.toFixed(3),unfinished:p.survivors.filter(a=>a.state==='walking').map(a=>({area:a.area,wheel:a.wheel,room:a.room,motion:a.motion}))};}
const results=[];for(const wait of [3,5,8])for(const fps of [30,60,120])for(const speed of [.7,1.2,2.25]){const steps=source.solution.map(s=>'wait'in s?{wait:Math.max(wait,s.wait!)}:s) as RescueTimedStep[];results.push({wait,fps,speed,...run(steps,speed,1/fps)});}
const failures=Object.fromEntries(Object.entries(source.failures).map(([name,steps])=>[name,run(steps as RescueTimedStep[])]));
const p=new RescuePuzzle(d);playTimedRescueSolution(p,[{wait:120}]);
const proof={bounds:d.bounds,width:d.bounds[2]-d.bounds[0],height:d.bounds[3]-d.bounds[1],rotations:[0,0,0,0,0],centers,paths:path,results,failures,idle120:{rescued:p.rescued,lost:p.lost}};
fs.writeFileSync(new URL('./candidate.json',import.meta.url),JSON.stringify(d,null,2));fs.writeFileSync(new URL('./proof.json',import.meta.url),JSON.stringify(proof,null,2));fs.writeFileSync(new URL('./plans.json',import.meta.url),JSON.stringify(source,null,2));
console.log(JSON.stringify({byWait:[3,5,8].map(wait=>({wait,passes:results.filter(r=>r.wait===wait&&r.rescued===12&&!r.lost).length})),failures,idle120:proof.idle120,failed:results.filter(r=>r.rescued!==12||r.lost)},null,2));
