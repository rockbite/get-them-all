import {readFileSync,writeFileSync} from 'node:fs';
import {solve} from './model';
import {replay,timed} from './replay';
const base=JSON.parse(readFileSync(new URL('../../counter-rotation-level/design-a/candidate.json',import.meta.url),'utf8'));
base.id=15;base.counterRotationPairs=[[0,4],[1,3]];
let seed=1515;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
const slots=base.wheels.flatMap((w:any,i:number)=>[0,1,2,3].filter(p=>!w.outlets?.some((o:any)=>o.port===p)).map(p=>[i,p]));
let best=0,solved=0;
for(let trial=1;trial<=180;trial++){
 const l=structuredClone(base);const pick=slots.map((v:any)=>({v,r:rnd()})).sort((a:any,b:any)=>a.r-b.r).slice(0,6).map((p:any)=>p.v);
 l.wheelPassengers=pick.map(([wheel,pocket]:number[],i:number)=>({wheel,pocket,kind:i<3?'people':'zombies',count:4}));
 const proof=solve(l,120000,30);if(!proof||!('solution'in proof))continue;solved++;
 if(proof.solution.length<18)continue;
 const real=replay(l,proof.solution,1/30,6);
 console.log(JSON.stringify({trial,moves:proof.solution.length,states:proof.explored,passed:real.passed,rescued:real.rescued,lost:real.lost}));
 const score=proof.solution.length+Math.log2(proof.explored)*.1;
 if(real.passed&&score>best){best=score;writeFileSync(new URL('./candidate.json',import.meta.url),JSON.stringify(l,null,2)+'\n');writeFileSync(new URL('./proof.json',import.meta.url),JSON.stringify({trial,score,proof,real},null,2)+'\n');writeFileSync(new URL('./plan.json',import.meta.url),JSON.stringify({id:15,speed:1.2,solution:timed(proof.solution)},null,2)+'\n');console.log('BEST',trial,score);}
 if(best>=23)break;
}
console.log({best,solved});
