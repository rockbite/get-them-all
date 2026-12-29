import { writeFileSync } from 'node:fs';
import { base } from './design';
import { solve } from './model';
import { replay } from './replay';
let seed=141403;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
const slots=base.wheels.flatMap((w,i)=>[0,1,2,3].filter(p=>!w.outlets!.some(o=>o.port===p)).map(p=>[i,p]));
let best=0,solved=0;
for(let trial=0;trial<360;trial++){
 const selected=slots.map(v=>({v,r:random()})).sort((a,b)=>a.r-b.r).slice(0,6).map(p=>p.v);
 const candidate=structuredClone(base);
 candidate.wheelPassengers=selected.map(([wheel,pocket],i)=>({wheel,pocket,kind:i<3?'people':'zombies',count:4}));
 const proof=solve(candidate,150000,36);
 if(!proof||!('solution' in proof))continue;
 solved++;
 const length=proof.solution.length;
 if(length<Math.max(14,best))continue;
 const real=replay(candidate,proof.solution,1/30,8,1.2,8);
 console.log(JSON.stringify({trial,length,states:proof.explored,passed:real.passed,rescued:real.rescued,lost:real.lost}));
 if(!real.passed||length<=best)continue;
 best=length;
 writeFileSync(new URL('./candidate.json',import.meta.url),JSON.stringify(candidate,null,2)+'\n');
 writeFileSync(new URL('./proof.json',import.meta.url),JSON.stringify({trial,proof,real},null,2)+'\n');
 if(best>=22)break;
}
console.log({best,solved});
