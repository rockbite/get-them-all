import{readFileSync,writeFileSync}from'node:fs';
import type{RescueLayout}from'../../../../src/game/minigame/RescueLayout';
import{replaySolution}from'../../../../tools/puzzles/replay';
import{randomSource}from'../../../../tools/puzzles/topology';
import{solve}from'./loop-model';
const base=JSON.parse(readFileSync(new URL('./loop-candidate.json',import.meta.url),'utf8')) as RescueLayout;
const slots=base.wheels.flatMap((w,i)=>[0,1,2,3].filter(p=>!w.outlets?.some(o=>o.port===p)).map(p=>[i,p]));
let best=0;const start=Date.now();const trials=[];
for(let seed=1;seed<=80;seed++){const rnd=randomSource(seed),order=slots.map(v=>({v,r:rnd()})).sort((a,b)=>a.r-b.r).slice(0,6).map(p=>p.v);const l=structuredClone(base);l.rooms=l.rooms.map(r=>({...r,count:0,wheelCount:0}));l.wheelPassengers=order.map(([wheel,pocket],i)=>({wheel,pocket,kind:i<3?'people':'zombies',count:4}));const proof=solve(l,100000,28);if(!proof||!('solution'in proof))continue;if(proof.solution.length<16)continue;const real=replaySolution(l,proof.solution,1/30,12);const score=proof.solution.length+Math.log2(proof.explored)*.5;trials.push({seed,score,proof,real,groups:l.wheelPassengers});console.log(JSON.stringify({seed,moves:proof.solution.length,explored:proof.explored,score,real}));if(real.passed&&score>best){best=score;writeFileSync(new URL(`./seed-${seed}.json`,import.meta.url),JSON.stringify({layout:l,seed,score,proof,real},null,2)+'\n');writeFileSync(new URL('./searched-candidate.json',import.meta.url),JSON.stringify(l,null,2)+'\n');writeFileSync(new URL('./searched-proof.json',import.meta.url),JSON.stringify({seed,score,proof,real},null,2)+'\n');}if(Date.now()-start>60000)break;}
writeFileSync(new URL('./occupancy-results.json',import.meta.url),JSON.stringify(trials,null,2)+'\n');
