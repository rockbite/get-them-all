import {writeFileSync} from 'node:fs';
import {run} from './explore';
type Step={wheel:number,degrees:number}|{wait:number};
const prep:Step[]=[{wheel:2,degrees:-45},{wheel:1,degrees:-45},{wait:2},{wheel:1,degrees:-180},{wait:10}];
const end:Step[]=[{wheel:0,degrees:180},{wait:3},{wheel:1,degrees:180},{wait:3},{wheel:2,degrees:180},{wait:10}];
const plans:Record<string,Step[]>={correct:[...prep,...end],idle:[{wait:120}],reverseSource:[...prep,{wheel:0,degrees:-180},...end.slice(1)],reverseReceiver:[...prep,...end.slice(0,2),{wheel:1,degrees:-180},...end.slice(3)],reverseClear:[...prep.slice(0,3),{wheel:1,degrees:180},...prep.slice(4),...end],shortPrep:[...prep.slice(0,4),{wait:2},...end],longPauseBeforeSource:[...prep,{wait:120},...end],lateFinalHandoff:[...prep,...end.slice(0,3),{wait:8},...end.slice(4)],onlyOneEnemyCleared:[...prep.slice(0,3),...end]};
const results:any[]=[];for(const[name,plan]of Object.entries(plans)){const r=run(plan);results.push({name,time:r.time,rescued:r.p.rescued,lost:r.p.lost,actors:r.p.actors.map(a=>({kind:a.zombie?'Z':'H',state:a.state,motion:a.motion,wheel:a.wheel,pocket:a.pocket,room:a.room}))});}
const matrix:any[]=[];for(const speed of [.7,1.2,2.25])for(const dt of [1/30,1/60,1/120]){const r=run(plans.correct,speed,dt);matrix.push({speed,dt,rescued:r.p.rescued,lost:r.p.lost});}
const output={results,matrix};writeFileSync(new URL('./verification.json',import.meta.url),JSON.stringify(output,null,2)+'\n');console.log(JSON.stringify({results:results.map(({actors,...r})=>r),matrix},null,2));
