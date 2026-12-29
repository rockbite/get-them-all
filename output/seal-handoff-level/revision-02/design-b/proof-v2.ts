import {writeFileSync} from 'node:fs';
import {run} from './explore';
import {layout,good} from './strengthen';
type Step={wheel:number,degrees:number}|{wait:number};
const results:any[]=[];
for(const speed of [.7,1.2,2.25])for(const dt of [1/30,1/60,1/120]){const r=run(good,speed,dt,false,layout);results.push({name:'correct',speed,dt,rescued:r.p.rescued,lost:r.p.lost,time:r.time});}
for(const wait of [0,2,4,6,8,10,12,30,120]){const plan=[...good];plan[5]={wait};const r=run(plan,1.2,1/60,false,layout);results.push({name:'waitAfterClear',wait,rescued:r.p.rescued,lost:r.p.lost,time:r.time});}
const windows=[];
for(const speed of [.7,1.2,2.25]){const delays=[];for(let delay=0;delay<=7;delay+=.25){const plan=[...good];plan[9]={wait:delay};const r=run(plan,speed,1/60,false,layout);if(r.p.rescued===4&&r.p.lost===0)delays.push(delay);}windows.push({speed,from:delays[0],to:delays.at(-1)});}
const earlyRelease=[...good];earlyRelease[5]={wait:0};for(const speed of [.7,1.2,2.25]){const r=run(earlyRelease,speed,1/60,false,layout);results.push({name:'earlyReleaseSpeed',speed,rescued:r.p.rescued,lost:r.p.lost,time:r.time});}
const output={results,windows};writeFileSync(new URL('./proof-v2.json',import.meta.url),JSON.stringify(output,null,2)+'\n');console.log(JSON.stringify(output,null,2));
