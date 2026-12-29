import {readFileSync,writeFileSync} from 'node:fs';
import {replay} from './replay';
const list=JSON.parse(readFileSync(new URL('./return-candidates.json',import.meta.url),'utf8'));
const checks=list.map((c:any)=>{const real=replay(c.layout,c.proof.solution);return{trial:c.trial,pair:c.layout.delayedDrives[0],moves:c.proof.solution.length,passed:real.passed,rescued:real.rescued,lost:real.lost,real};});
console.log(checks.map(({real,...x}:any)=>x));writeFileSync(new URL('./candidate-replays.json',import.meta.url),JSON.stringify(checks,null,2)+'\n');
for(const c of list)if(checks.find((x:any)=>x.trial===c.trial).passed){writeFileSync(new URL('./candidate.json',import.meta.url),JSON.stringify(c.layout,null,2)+'\n');writeFileSync(new URL('./proof.json',import.meta.url),JSON.stringify(c,null,2)+'\n');break;}
