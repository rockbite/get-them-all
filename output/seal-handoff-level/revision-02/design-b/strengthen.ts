import {writeFileSync} from 'node:fs';
import {layout as old,run} from './explore';
type Step={wheel:number,degrees:number}|{wait:number};
export const layout=structuredClone(old);
layout.bounds=[-10.2,-17,13.1,17.8];
layout.wheels[0].ports=[0,2];
layout.rooms[1]={kind:'holding',floor:[[-8.97355,-.97355,-2.30265,.97355],[-8.97355,-15.97355,-7.02645,.97355],[-8.97355,-15.97355,.97355,-14.02645],[-.97355,-15.97355,.97355,-12.30265]],wheel:0,port:0,spawn:[0,-13.8],count:0,columns:2,wheelCount:0,corners:[[-8,0],[-8,-15],[0,-15]]};
const prep:Step[]=[{wheel:0,degrees:90},{wheel:2,degrees:-45},{wheel:1,degrees:-45},{wait:2},{wheel:1,degrees:-180},{wait:12}];
const end:Step[]=[{wheel:0,degrees:90},{wait:3},{wheel:1,degrees:180},{wait:3},{wheel:2,degrees:180},{wait:10}];
export const good=[...prep,...end];
const plans:Record<string,Step[]>={good,forgetStage:[...prep.slice(1),{wheel:0,degrees:180},...end.slice(1)],releaseBeforeQuarantine:[{wheel:0,degrees:180},...prep.slice(1),...end.slice(1)],fastQuarantine:[...prep.slice(0,3),{wheel:1,degrees:-180},{wait:12},...end],wrongClearDirection:[...prep.slice(0,4),{wheel:1,degrees:180},...prep.slice(5),...end],reverseAfterQuarantine:[...prep,{wheel:0,degrees:-270},...end.slice(1)],idle:[{wait:120}]};
const results=[];for(const[name,plan]of Object.entries(plans)){const r=run(plan,1.2,1/60,true,layout);results.push({name,rescued:r.p.rescued,lost:r.p.lost,time:r.time,snapshots:r.snapshots});}
writeFileSync(new URL('./candidate-v2.json',import.meta.url),JSON.stringify(layout,null,2)+'\n');writeFileSync(new URL('./verification-v2.json',import.meta.url),JSON.stringify(results,null,2)+'\n');console.log(JSON.stringify(results.map(({snapshots,...r})=>r),null,2));
