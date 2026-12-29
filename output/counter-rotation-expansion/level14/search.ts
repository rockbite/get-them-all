import{readFileSync,writeFileSync}from'node:fs';
import{Model,solve}from'./model';import{replay}from'./replay';
const base=JSON.parse(readFileSync('output/counter-rotation-level/design-a/candidate.json','utf8'));
base.id=14;base.counterRotationPairs=[[0,1]];
let seed=1401;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
const slots=base.wheels.flatMap((w:any,i:number)=>[0,1,2,3].filter(p=>!w.outlets?.some((o:any)=>o.port===p)).map(p=>[i,p]));let best=0,checked=0;
for(let trial=0;trial<=60;trial++){
 const order=slots.map((v:any)=>({v,r:rnd()})).sort((a:any,b:any)=>a.r-b.r).slice(0,6).map((p:any)=>p.v),l=structuredClone(base);
 if(trial)l.wheelPassengers=order.map(([wheel,pocket]:number[],i:number)=>({wheel,pocket,kind:i<3?'people':'zombies',count:4}));
 const proof=solve(l,200000,30);if(!proof||!('solution'in proof)){console.log(JSON.stringify({trial,noSolution:proof}));continue;}checked++;
 if(proof.solution.length<14)continue;const first=solve(l,200000,20,undefined,true);const real=replay(l,proof.solution,1/30,6);const firstLength=first&&'solution'in first?first.solution.length:0;const score=proof.solution.length+firstLength*.2;
 console.log(JSON.stringify({trial,moves:proof.solution.length,first:firstLength,explored:proof.explored,passed:real.passed,rescued:real.rescued,lost:real.lost}));
 if(real.passed&&score>best){best=score;writeFileSync(new URL('./candidate.json',import.meta.url),JSON.stringify(l,null,2)+'\n');writeFileSync(new URL('./proof.json',import.meta.url),JSON.stringify({trial,score,proof,first,real},null,2)+'\n');console.log('BEST',trial,score);}
 if(best>=22)break;
}
console.log({best,checked});
