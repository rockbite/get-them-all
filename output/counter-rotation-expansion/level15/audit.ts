import {readFileSync,writeFileSync} from 'node:fs';
import {Model,type Move} from './model';
import {replay,timed} from './replay';
const layout=JSON.parse(readFileSync(new URL('./candidate.json',import.meta.url),'utf8'));
const proof=JSON.parse(readFileSync(new URL('./proof.json',import.meta.url),'utf8'));
const solution:Move[]=proof.proof.solution;
const controls=layout.wheels.map((_:unknown,i:number)=>i).filter((i:number)=>!layout.counterRotationPairs.some((p:number[])=>p[1]===i));
function explore(blocked:number|undefined,first=false){
 const m=new Model(layout),start=m.initial()!;const states=[start],depths=[0],parents=[-1],moves:Move[]=[[-1,0]],seen=new Set([m.key(start)]);let firstDepth:number|undefined;
 for(let at=0;at<states.length&&states.length<500000;at++){
  const s=states[at];if(s[m.exit]>0&&firstDepth===undefined)firstDepth=depths[at];
  if((first&&s[m.exit]>0)||m.won(s)){const path:Move[]=[];for(let j=at;parents[j]!==-1;j=parents[j])path.push(moves[j]);return{won:m.won(s),depth:depths[at],firstDepth,path:path.reverse(),states:states.length,capped:false};}
  for(const w of controls)if(w!==blocked)for(const d of [-1,1]){const n=m.move(s,[w,d]);if(!n)continue;const key=m.key(n);if(seen.has(key))continue;seen.add(key);states.push(n);depths.push(depths[at]+1);parents.push(at);moves.push([w,d]);}
 }
 return{won:false,firstDepth,states:states.length,capped:states.length>=500000};
}
const first=explore(undefined,true),without=controls.map((control:number)=>({control,...explore(control)}));
console.log('model',JSON.stringify({first,without}));
const matrix=[];for(const hz of [30,60,120])for(const speed of [.7,1.2,2.25]){const r=replay(layout,solution,1/hz,6,speed);matrix.push({hz,speed,...r});console.log('matrix',hz,speed,r.passed);}
const waits=[];for(const pause of [4,8,60]){const r=replay(layout,solution,1/60,pause,1.2,120);waits.push({pause,...r});console.log('pause',pause,r.passed);}
const mirrored:Move[]=solution.map(([w,d])=>{const pair=layout.counterRotationPairs.find((p:number[])=>p.includes(w));return pair?[pair.find((i:number)=>i!==w),-d]:[w,d];});
const mirrorResult=replay(layout,mirrored);
const failures=[];
for(let at=0;at<solution.length;at++)for(const kind of ['omit','reverse']){
 const wrong=solution.map(m=>[...m] as [number,number]);if(kind==='omit')wrong.splice(at,1);else wrong[at][1]*=-1;
 const r=replay(layout,wrong);if(!r.lost)continue;const lossAt=r.steps.findIndex(x=>x.lost>0);failures.push({at,kind,delay:lossAt-at,lossAt,safePrefixTurns:lossAt,solution:wrong,...r});
}
failures.sort((a,b)=>b.delay-a.delay);
const chosen=failures.filter(f=>f.delay>=2).slice(0,2);
const named=Object.fromEntries(chosen.map((f,i)=>[`delayed-${f.kind}-${f.at+1}`,timed(f.solution)]));
writeFileSync(new URL('./audit.json',import.meta.url),JSON.stringify({model:{first,without},matrix,waits,mirrorResult,failures},null,2)+'\n');
writeFileSync(new URL('./timed-proof.json',import.meta.url),JSON.stringify({id:15,speed:1.2,solution:timed(solution),mirrored:timed(mirrored),failures:named},null,2)+'\n');
writeFileSync(new URL('./failure-prefixes.json',import.meta.url),JSON.stringify(chosen.map(f=>({name:`delayed-${f.kind}-${f.at+1}`,safePrefixTurns:f.safePrefixTurns,editTurn:f.at+1,firstLossTurn:f.lossAt+1})),null,2)+'\n');
console.log('failures',JSON.stringify(chosen.map(f=>({at:f.at,kind:f.kind,delay:f.delay,lossAt:f.lossAt,lost:f.lost}))));
if(matrix.some(r=>!r.passed)||waits.some(r=>!r.passed)||!mirrorResult.passed||chosen.length<2)process.exitCode=1;
