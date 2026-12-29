import{readFileSync,writeFileSync}from'node:fs';import{Model,type Move}from'./model';import{replay}from'./replay';
const layout=JSON.parse(readFileSync(new URL('./candidate.json',import.meta.url),'utf8'));
function search(allowed:Move[],goal:'full'|'first'='full',cap=220000){const m=new Model(layout),start=m.initial()!;const states=[start],parents=[-1],moves:Move[]=[[-1,0]],depths=[0],seen=new Set([m.key(start)]);for(let cursor=0;cursor<states.length&&states.length<cap;cursor++){if(goal==='full'?m.won(states[cursor]):states[cursor][m.exit]>0){const solution:Move[]=[];for(let i=cursor;parents[i]!==-1;i=parents[i])solution.push(moves[i]);return{found:true,solution:solution.reverse(),states:states.length};}for(const move of allowed){const next=m.move(states[cursor],move);if(!next)continue;const key=m.key(next);if(seen.has(key))continue;seen.add(key);states.push(next);parents.push(cursor);moves.push(move);depths.push(depths[cursor]+1);}}return{found:false,states:states.length,capped:states.length>=cap};}
const all:Move[]=[[0,-1],[0,1],[1,-1],[1,1],[2,-1],[2,1]];
const first=search(all,'first'),shortest=search(all),probes=[];
for(const omit of[0,1,2])probes.push({kind:'omit-control',omit,...search(all.filter(x=>x[0]!==omit))});
for(const a of[-1,1])for(const b of[-1,1])probes.push({kind:'both-pairs-one-way',a,b,...search(all.filter(x=>x[0]===2||x[0]===0&&x[1]===a||x[0]===1&&x[1]===b))});
const firstReal=first.found?replay(layout,first.solution!,1/60,6):null;
const shortestReal=shortest.found?replay(layout,shortest.solution!,1/60,6):null;
writeFileSync(new URL('./audit.json',import.meta.url),JSON.stringify({modelLimit:'Settled whole-pocket occupancy search, not arbitrary continuous controls.',first,shortest,probes,firstReal,shortestReal},null,2)+'\n');
console.log(JSON.stringify({first:{...first,solution:first.solution?.length},shortest:{...shortest,solution:shortest.solution?.length},probes:probes.map(p=>({...p,solution:p.solution?.length})),firstReal:[firstReal?.rescued,firstReal?.lost],shortestReal:[shortestReal?.rescued,shortestReal?.lost]},null,2));
