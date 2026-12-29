import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {RescuePuzzle} from '../../src/game/minigame/RescuePuzzle';
import {playTimedRescueSolution,type RescueTimedStep} from '../../src/debug/RescueTimedPlayback';
const read=(p:string)=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const layout=read('./candidate.json'),proof=read('./timed-proof.json');
function run(steps:RescueTimedStep[],speed:number){const p=new RescuePuzzle(layout);let turn=0;const checkpoints=[];for(const step of steps){playTimedRescueSolution(p,[step],1/60,speed);if('wheel'in step)checkpoints.push({turn:++turn,wheel:step.wheel,rescued:p.rescued,lost:p.lost,pending:p.delayedDrives.map(s=>({travel:s.pendingTravel,next:s.nextSeconds}))});if(p.lost||p.finished)break;}return{passed:p.rescued===12&&!p.lost,rescued:p.rescued,lost:p.lost,checkpoints};}
const results=[];
for(const speed of[.25,.35,.5,.6,.7,1.2]){
 const baseline=run(proof.solution,speed);const alternatives=[];
 for(const pause of[0,.2,.6,1]){const steps=structuredClone(proof.overlap);steps[10]={wait:pause};alternatives.push({pause,...run(steps,speed)});}
 results.push({speed,baseline,alternatives});console.log({speed,baseline:baseline.passed,overlaps:alternatives.map(a=>({pause:a.pause,passed:a.passed,lossTurn:a.checkpoints.find(s=>s.lost)?.turn,pendingAtTurn5:a.checkpoints[4]?.pending}))});
}
writeFileSync(new URL('./slow-gesture-audit.json',import.meta.url),JSON.stringify(results,null,2)+'\n');
