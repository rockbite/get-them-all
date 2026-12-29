import {readFileSync,writeFileSync} from 'node:fs';
import {RescuePuzzle} from '../../src/game/minigame/RescuePuzzle';
import {playTimedRescueSolution,type RescueTimedStep} from '../../src/debug/RescueTimedPlayback';
const l=JSON.parse(readFileSync(new URL('./selected.json',import.meta.url),'utf8'));
const source=JSON.parse(readFileSync(new URL('./selected-proof.json',import.meta.url),'utf8')).proof.solution as number[][];
const steps=(waits:number[]):RescueTimedStep[]=>[{wait:6},...source.flatMap(([wheel,d],i)=>[{wheel,degrees:d*90},{wait:waits[i]}])];
function play(waits:number[],layout=l){const p=new RescuePuzzle(layout);playTimedRescueSolution(p,steps(waits));return{passed:p.rescued===12&&!p.lost,rescued:p.rescued,lost:p.lost};}
const overlaps=[];
for(let i=0;i<source.length-1;i++)if(source[i][0]===0){for(const wait of[0,.2,.4,.6,1,1.5,2,3,6]){const waits=source.map(()=>6);waits[i]=wait;overlaps.push({after:i+1,next:source[i+1],wait,...play(waits)});}}
console.log(overlaps);writeFileSync(new URL('./overlap-experiments.json',import.meta.url),JSON.stringify(overlaps,null,2)+'\n');
