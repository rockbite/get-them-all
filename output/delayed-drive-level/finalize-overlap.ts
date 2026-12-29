import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {RescuePuzzle} from '../../src/game/minigame/RescuePuzzle';
import {playTimedRescueSolution,type RescueTimedStep} from '../../src/debug/RescueTimedPlayback';
const read=(n:string)=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const write=(n:string,v:unknown)=>writeFileSync(new URL(n,import.meta.url),JSON.stringify(v,null,2)+'\n');
const l=read('./candidate.json'),proof=read('./timed-proof.json'),audit=read('./audit.json'),summary=read('./robustness.json');
const sync={...l,delayedDrives:undefined,counterRotationPairs:[[0,2]]};
proof.overlap[10]={wait:.6};
const late=structuredClone(proof.overlap);late[10]={wait:3};proof.failures['missed-delayed-handoff']=late;
function run(steps:RescueTimedStep[],hz:number,speed:number,layout=l){const p=new RescuePuzzle(layout);playTimedRescueSolution(p,steps,1/hz,speed);return{rescued:p.rescued,lost:p.lost,passed:p.rescued===12&&!p.lost};}
for(const row of audit.matrix){row.overlap=run(proof.overlap,row.hz,row.speed);row.immediate=run(proof.overlap,row.hz,row.speed,sync);assert.ok(row.overlap.passed);assert.ok(!row.immediate.passed);}
summary.matrix=audit.matrix;summary.overlapDelayEffect={waitAfterCommittedTurn:.6,baselinePlanAllowsLongPlanningPauses:true,allNineDelayedRunsPass:true,allNineImmediateRunsLose:true,testedSharedSafePauseWindow:[0,1],note:'0, .3, .6 and 1s pauses after the advance command all pass at .7/1.2/2.25rad/s. The .6s proof fails for the immediate counterpart across all nine speed/cadence cases.'};
const missed=run(late,60,1.2);assert.ok(missed.lost>0);summary.missedDelayedHandoff=missed;
write('./timed-proof.json',proof);write('./audit.json',audit);write('./robustness.json',summary);
console.log(JSON.stringify({matrix:summary.matrix,overlapDelayEffect:summary.overlapDelayEffect,missedDelayedHandoff:missed},null,2));
