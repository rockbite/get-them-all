import {readFileSync,writeFileSync}from'node:fs';
import{Model,solve,type Move}from'./model';
import{replay}from'./replay';
const read=(n:string)=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const write=(n:string,v:unknown)=>writeFileSync(new URL(n,import.meta.url),JSON.stringify(v,null,2)+'\n');
const l=read('./candidate.json'), proof=read('./proof.json');
write('./searched-candidate.json',l);write('./searched-proof.json',proof);
const reflectPort=(p:number)=>(4-p)%4;
l.bounds=[-l.bounds[2],l.bounds[1],-l.bounds[0],l.bounds[3]];
for(const w of l.wheels){w.center[0]*=-1;w.ports=w.ports.map(reflectPort).sort();for(const o of w.outlets)o.port=reflectPort(o.port);if(w.initialAngle)w.initialAngle*=-1;}
for(const r of l.rooms){r.floor=r.floor.map(([a,b,c,d]:number[])=>[-c,b,-a,d]);r.spawn[0]*=-1;r.port=reflectPort(r.port);for(const p of r.corners??[])p[0]*=-1;}
for(const p of l.wheelPassengers)p.pocket=reflectPort(p.pocket);l.exit[0]*=-1;
const s=proof.proof.solution.map(([w,d]:number[])=>[w,-d]) as Move[];
write('./candidate.json',l);
const matrix=[];for(const hz of[30,60,120])for(const speed of[.7,1.2,2.25]){const r=replay(l,s,1/hz,6,speed);matrix.push({hz,speed,...r});console.log('matrix',hz,speed,r.passed,r.rescued,r.lost);}
const waits=[];for(const wait of[3,4,60]){const r=replay(l,s,1/60,wait,1.2,120);waits.push({wait,...r});console.log('pause',wait,r.passed,r.rescued,r.lost);}
const mirrored=s.map(([w,d])=>{const pair=l.counterRotationPairs.find((p:number[])=>p.includes(w));return pair?[pair.find((p:number)=>p!==w),-d]:[w,d];});const opposite=replay(l,mirrored,1/60,6);console.log('opposite',opposite.passed);
const failures=[];for(let at=0;at<s.length;at++)for(const type of['reverse','omit']){const wrong=s.map(m=>[...m]);if(type==='reverse')wrong[at][1]*=-1;else wrong.splice(at,1);const r=replay(l,wrong,1/60,6);if(r.lost){const lossAt=r.steps.findIndex(x=>x.lost>0);failures.push({at,type,delay:lossAt-at,lossAt,safeTurns:lossAt,solution:wrong,...r});}}
failures.sort((a,b)=>b.delay-a.delay);
write('./robustness.json',{matrix,waits,opposite});write('./failures.json',failures);
write('./proof.json',{search:proof,reflected:true,solution:s,real:matrix.find(m=>m.hz===60&&m.speed===1.2)});
write('./plan.json',{speed:1.2,initialWait:6,settleSeconds:6,solution:s.map(([wheel,d])=>({wheel,degrees:d*90}))});
const timed=(moves:readonly(readonly number[])[])=>[{wait:6},...moves.flatMap(([wheel,d])=>[{wheel,degrees:d*90},{wait:6}])];
const chosen=failures.filter(f=>f.delay>=2).slice(0,2);
write('./timed-proof.json',{id:16,speed:1.2,solution:timed(s),mirrored:timed(mirrored),failures:Object.fromEntries(chosen.map((f,i)=>[`${f.type}-transfer-${f.at+1}`,timed(f.solution)]))});
write('./failure-prefixes.json',chosen.map(f=>({name:`${f.type}-transfer-${f.at+1}`,safeTurns:f.safeTurns,mistakeTurn:f.at+1,lossTurn:f.lossAt+1,delay:f.delay})));
console.log('failures',chosen.map(({at,type,delay,lossAt,lost})=>({at,type,delay,lossAt,lost})));
if(matrix.some(r=>!r.passed)||waits.some(r=>!r.passed)||!opposite.passed)throw Error('Robustness failure');
