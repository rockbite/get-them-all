import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {validateRescueLayout,type RescueLayout} from '../../../src/game/minigame/RescueLayout';
import {RescuePuzzle} from '../../../src/game/minigame/RescuePuzzle';
import {rescueFlowPaths} from '../../../src/game/minigame/RescueFlowPaths';
import {playTimedRescueSolution} from '../../../src/debug/RescueTimedPlayback';
import {Model,solve,type Move} from './model';
const read=(p:string)=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const layout:RescueLayout=read('../level16/candidate.json'),before:RescueLayout=read('../level16/searched-candidate.json'),proof=read('../level16/timed-proof.json');
const port=(p:number)=>(4-p)%4,point=(p:readonly number[])=>[-p[0],p[1]],rect=(r:readonly number[])=>[-r[2],r[1],-r[0],r[3]];
const reflected={...before,bounds:rect(before.bounds),wheels:before.wheels.map(w=>({...w,center:point(w.center),ports:w.ports.map(port).sort((a,b)=>a-b),outlets:w.outlets!.map(o=>({...o,port:port(o.port)}))})),rooms:before.rooms.map(r=>({...r,port:port(r.port),spawn:point(r.spawn),floor:r.floor.map(rect),corners:r.corners?.map(point)})),exit:point(before.exit),wheelPassengers:before.wheelPassengers!.map(p=>({...p,pocket:port(p.pocket)}))};
assert.deepEqual(layout,JSON.parse(JSON.stringify(reflected)),'reflection must preserve route topology while flipping x/ports/pockets');
validateRescueLayout(layout);
const flows=rescueFlowPaths(layout),oldFlows=rescueFlowPaths(before);
const nearly=(a:number,b:number)=>Math.abs(a-b)<1e-8;
assert.equal(flows.length,oldFlows.length);
for(let i=0;i<flows.length;i++){
 const f=flows[i],old=oldFlows[i];assert.equal(f.fromWheel,old.fromWheel);assert.equal(f.toWheel,old.toWheel);assert.equal(f.points.length,old.points.length);
 f.points.forEach((p,j)=>{assert.ok(nearly(p[0],-old.points[j][0])&&nearly(p[1],old.points[j][1]));if(j)assert.ok(nearly(p[0],f.points[j-1][0])||nearly(p[1],f.points[j-1][1]));});
}
const playback=[];
for(const name of ['solution','mirrored']){const p=new RescuePuzzle(layout);playTimedRescueSolution(p,proof[name],1/60,proof.speed);assert.equal(p.rescued,16);assert.equal(p.lost,0);playback.push({name,rescued:p.rescued,lost:p.lost,turns:p.moveCount});}
const bfs=solve(layout,150000,30);assert.ok(bfs&&'solution'in bfs);assert.equal(bfs.solution.length,24);
function restricted(omit:number|undefined,pairSigns?:number[]){
 const m=new Model(layout),start=m.initial()!;const states=[start],seen=new Set([m.key(start)]);
 for(let at=0;at<states.length&&states.length<100000;at++){
  if(m.won(states[at]))return{won:true,states:states.length,capped:false};
  for(const w of [0,1,2])if(w!==omit)for(const d of [-1,1]){if(pairSigns&&w<2&&d!==pairSigns[w])continue;const n=m.move(states[at],[w,d]);if(!n)continue;const k=m.key(n);if(seen.has(k))continue;seen.add(k);states.push(n);}
 }
 return{won:false,states:states.length,capped:states.length>=100000};
}
const omitted=[0,1,2].map(control=>({control,...restricted(control)}));
const oneWay=[];for(const a of [-1,1])for(const b of [-1,1])oneWay.push({a,b,...restricted(undefined,[a,b])});
assert.ok([...omitted,...oneWay].every(r=>!r.won&&!r.capped));
const result={id:16,issues:[],reflectionMatches:true,flowPathsMirrorExactly:true,orthogonalPaths:true,compactColumns:[-7,0,7],playback,settledModel:{shortestFullRescue:bfs.solution.length,explored:bfs.explored,omitted,oneWay},limits:'A shortest full rescue is verified for settled quarter-turn occupancy; arbitrary continuous controls are not exhaustively searched. Early partial rescue is intentional, not a full-rescue shortcut.'};
writeFileSync(new URL('./level16-independent-review.json',import.meta.url),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
