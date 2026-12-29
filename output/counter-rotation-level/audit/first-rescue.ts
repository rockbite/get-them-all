import { readFileSync, writeFileSync } from 'node:fs';
import { replay } from '../design-a/replay';
const results=JSON.parse(readFileSync(new URL('./results.json',import.meta.url),'utf8'));
const layout=JSON.parse(readFileSync(new URL('../design-a/candidate.json',import.meta.url),'utf8'));
const first=replay(layout,results.first.solution,1/60,6,1.2,120);
writeFileSync(new URL('./first-rescue.json',import.meta.url),JSON.stringify(first,null,2)+'\n');
console.log({rescued:first.rescued,lost:first.lost,turns:first.steps.length});
for(const n of [0,1,2,3,5,6,8,9,11,14,15,16,18]){const s=results.realSelected.steps[n];if(s)console.log(n+1,s.wheel,s.direction,s.rescued,s.pockets);}
