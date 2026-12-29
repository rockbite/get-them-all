import{readFileSync,writeFileSync}from'node:fs';
import{solve}from'./model';
const base=JSON.parse(readFileSync(new URL('./base.json',import.meta.url),'utf8'));
let seed=17151;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
const slots=base.wheels.flatMap((w:any,i:number)=>[0,1,2,3].filter(p=>!w.outlets.some((o:any)=>o.port===p)).map(p=>[i,p]));
const candidates:any[]=[];let best=0,checked=0;
const pairs=[[2,3],[0,4],[1,4],[2,4],[0,2],[1,3]];
for(let trial=1;trial<=100;trial++){
 const order=slots.map((v:any)=>({v,r:rnd()})).sort((a:any,b:any)=>a.r-b.r).slice(0,8).map((p:any)=>p.v),l=structuredClone(base);
 l.delayedDrives=[{driver:pairs[(trial-1)%pairs.length][0],follower:pairs[(trial-1)%pairs.length][1],delay:2}];
 l.wheelPassengers=order.map(([wheel,pocket]:number[],i:number)=>({wheel,pocket,kind:i<3?'people':'zombies',count:4}));
 const proof=solve(l,180000,36);if(!proof||!('solution'in proof))continue;checked++;
 console.log(JSON.stringify({trial,moves:proof.solution.length,explored:proof.explored}));if(proof.solution.length<15)continue;const score=proof.solution.length+Math.log2(proof.explored)*.1;
 console.log(JSON.stringify({trial,pair:l.delayedDrives[0],moves:proof.solution.length,explored:proof.explored}));
 candidates.push({trial,layout:l,proof});candidates.sort((a,b)=>b.proof.solution.length-a.proof.solution.length);candidates.length=Math.min(12,candidates.length);
 writeFileSync(new URL('./return-candidates.json',import.meta.url),JSON.stringify(candidates,null,2)+'\n');
 if(score>best){best=score;writeFileSync(new URL('./return-best.json',import.meta.url),JSON.stringify(l,null,2)+'\n');writeFileSync(new URL('./return-proof.json',import.meta.url),JSON.stringify({trial,score,proof},null,2)+'\n');}
}
console.log({best,checked});
