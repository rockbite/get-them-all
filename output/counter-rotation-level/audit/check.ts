import { readFileSync, writeFileSync } from 'node:fs';
import { Model, type Move } from '../design-a/model';
import { replay } from '../design-a/replay';
const layout=JSON.parse(readFileSync(new URL('../design-a/candidate.json',import.meta.url),'utf8'));
const selected=JSON.parse(readFileSync(new URL('../design-a/proof.json',import.meta.url),'utf8')).proof.solution as Move[];
function search(allowed:Move[], goal:'full'|'first'='full', cap=150000){
 const m=new Model(layout),start=m.initial()!;const states=[start],parents=[-1],moves:Move[]=[[-1,0]],depths=[0],seen=new Set([m.key(start)]);
 for(let cursor=0;cursor<states.length&&states.length<cap;cursor++){
  if(goal==='full'?m.won(states[cursor]):states[cursor][m.exit]>0){const solution:Move[]=[];for(let i=cursor;parents[i]!==-1;i=parents[i])solution.push(moves[i]);return{found:true,solution:solution.reverse(),states:states.length};}
  for(const move of allowed){const next=m.move(states[cursor],move);if(!next)continue;const key=m.key(next);if(seen.has(key))continue;seen.add(key);states.push(next);parents.push(cursor);moves.push(move);depths.push(depths[cursor]+1);}
 }
 return{found:false,states:states.length,capped:states.length>=cap};
}
const all:Move[]=[[0,-1],[0,1],[2,-1],[2,1],[3,-1],[3,1]], probes:any[]=[];
for(const omit of [0,2,3]) probes.push({kind:'omit-control',omit,...search(all.filter(x=>x[0]!==omit))});
for(const a of [-1,1]) for(const d of [-1,1]) probes.push({kind:'both-pairs-one-way',a,d,...search(all.filter(x=>x[0]===2||x[0]===0&&x[1]===a||x[0]===3&&x[1]===d))});
for(const pair of [0,3]) for(const direction of [-1,1]) probes.push({kind:'one-pair-one-way',pair,direction,...search(all.filter(x=>x[0]!==pair||x[1]===direction))});
const first=search(all,'first'), shortest=search(all);
const realSelected=replay(layout,selected,1/60,6,1.2,120);
const chosenWrong=selected.filter((_,i)=>i!==2);const realWrong=replay(layout,chosenWrong,1/60,6,1.2,120);
const alternatives=[];
for(const probe of probes.filter(x=>x.found)) alternatives.push({kind:probe.kind,pair:probe.pair,direction:probe.direction,a:probe.a,d:probe.d,length:probe.solution.length,real:replay(layout,probe.solution,1/60,6)});
const geo=JSON.parse(readFileSync(new URL('../../seal-handoff-level/revision-04/design-a/candidate.json',import.meta.url),'utf8'));
const geometrySame=JSON.stringify(layout.bounds)===JSON.stringify(geo.bounds)&&JSON.stringify(layout.wheels.map((w:any)=>[w.center,w.radius,w.ports,w.outlets]))===JSON.stringify(geo.wheels.map((w:any)=>[w.center,w.radius,w.ports,w.outlets]))&&JSON.stringify(layout.rooms.map((r:any)=>[r.floor,r.corners,r.spawn,r.wheel,r.port]))===JSON.stringify(geo.rooms.map((r:any)=>[r.floor,r.corners,r.spawn,r.wheel,r.port]));
writeFileSync(new URL('./results.json',import.meta.url),JSON.stringify({geometrySame,first,shortest,probes,realSelected,realWrong,alternatives},null,2)+'\n');
console.log(JSON.stringify({geometrySame,shortest,first,probes:probes.map(p=>({...p,solution:p.solution?.length})),selected:[realSelected.rescued,realSelected.lost],wrong:[realWrong.rescued,realWrong.lost,realWrong.steps.findIndex(s=>s.lost)],alternatives:alternatives.map(x=>({...x,real:[x.real.rescued,x.real.lost]}))},null,2));
