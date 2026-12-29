import {readFileSync,writeFileSync} from 'node:fs';
import {RescuePuzzle} from '../../src/game/minigame/RescuePuzzle';
import {playTimedRescueSolution,type RescueTimedStep} from '../../src/debug/RescueTimedPlayback';
const l=JSON.parse(readFileSync(new URL('./selected.json',import.meta.url),'utf8'));
const source=JSON.parse(readFileSync(new URL('./selected-proof.json',import.meta.url),'utf8')).proof.solution as number[][];
const sync={...l,counterRotationPairs:[[0,2]],delayedDrives:undefined};
const steps=(plan:number[][],waits:number[]):RescueTimedStep[]=>[{wait:6},...plan.flatMap(([wheel,d],i)=>[{wheel,degrees:d*90},{wait:waits[i]}])];
function play(plan:number[][],waits:number[],layout=l){const p=new RescuePuzzle(layout);playTimedRescueSolution(p,steps(plan,waits));return{passed:p.rescued===12&&!p.lost,rescued:p.rescued,lost:p.lost};}
const found=[];let checked=0;
for(let i=0;i<source.length;i++)if(source[i][0]===0)for(let j=Math.max(0,i-2);j<=Math.min(source.length-1,i+2);j++)if(j!==i&&source[j][0]!==0)for(const pause of[0,.3,1]){
 const plan=source.map(x=>[...x]);const moved=plan.splice(i,1)[0];plan.splice(j,0,moved);const waits=plan.map(()=>6);waits[Math.min(i,j)]=pause;for(let k=Math.min(i,j);k<Math.max(i,j);k++)waits[k]=pause;
 const delayed=play(plan,waits);checked++;if(!delayed.passed)continue;const immediate=play(plan,waits,sync);if(!immediate.passed){const result={i,j,pause,plan,waits,delayed,immediate};found.push(result);console.log(result);writeFileSync(new URL('./temporal-options.json',import.meta.url),JSON.stringify(found,null,2)+'\n');}
}
console.log({checked,found:found.length});
