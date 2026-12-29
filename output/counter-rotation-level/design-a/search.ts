import{readFileSync,writeFileSync}from'node:fs';
import{Model,solve,PAIRS}from'./model';import{replay}from'./replay';
const base=JSON.parse(readFileSync(new URL('./base.json',import.meta.url),'utf8'));
let seed=1;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
const slots=base.wheels.flatMap((w:any,i:number)=>[0,1,2,3].filter(p=>!w.outlets?.some((o:any)=>o.port===p)).map(p=>[i,p]));let best=0;let checked=0;
for(let trial=1;trial<=500;trial++){
 const order=slots.map((v:any)=>({v,r:rnd()})).sort((a:any,b:any)=>a.r-b.r).slice(0,6).map((p:any)=>p.v),l=structuredClone(base);l.id=13;
 l.wheelPassengers=order.map(([wheel,pocket]:number[],i:number)=>({wheel,pocket,kind:i<3?'people':'zombies',count:4}));
 const proof=solve(l,150000,35);if(!proof||!('solution'in proof))continue;checked++;
 if(proof.solution.length<18)continue;const real=replay(l,proof.solution,1/30,6);const score=proof.solution.length+Math.log2(proof.explored)*.1;
 console.log(JSON.stringify({trial,moves:proof.solution.length,explored:proof.explored,passed:real.passed,rescued:real.rescued,lost:real.lost}));
 if(real.passed&&score>best){best=score;writeFileSync(new URL('./candidate.json',import.meta.url),JSON.stringify(l,null,2)+'\n');writeFileSync(new URL('./proof.json',import.meta.url),JSON.stringify({trial,score,couplings:PAIRS,proof,real},null,2)+'\n');console.log('BEST',trial,score);}
 if(best>=24)break;
}
console.log({best,checked});
