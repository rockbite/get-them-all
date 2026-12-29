import {readFileSync,writeFileSync} from 'node:fs';
import {replay,timed,type Move} from './replay';
import {RescuePuzzle} from '../../../src/game/minigame/RescuePuzzle';
import {playTimedRescueSolution} from '../../../src/debug/RescueTimedPlayback';
const root=new URL('./',import.meta.url),read=(name:string)=>JSON.parse(readFileSync(new URL(name,root),'utf8'));
const layout=read('candidate.json'),audit=read('audit.json'),proof=read('proof.json'),solution=proof.proof.solution;
const choices=[['reverse-exit-wheel-clearance',2,'reverse'],['reverse-linked-handoff',4,'reverse'],['skip-receiver-preparation',1,'omit']] as const;
const failures:any={},failureEvidence:any={};
for(const[name,at,type]of choices){const failure=audit.failures.find((f:any)=>f.at===at&&f.type===type);if(!failure)throw Error(name);failures[name]=timed(failure.solution);failureEvidence[name]={changedTurn:at+1,type,safePrefixTurns:failure.lossAt,firstLossTurn:failure.lossAt+1,laterTurnsBeforeLoss:failure.lossAt-at};const p=new RescuePuzzle(layout),prefix=timed(failure.solution.slice(0,failure.lossAt));playTimedRescueSolution(p,prefix);if(p.lost||p.survivors.some(a=>a.motion==='bitten'))throw Error('Unsafe prefix '+name);playTimedRescueSolution(p,timed(failure.solution.slice(failure.lossAt)));if(!p.lost)throw Error('Missing loss '+name);}
const record={id:14,speed:1.2,solution:timed(solution),mirrored:timed(audit.mirrored),failures};
writeFileSync(new URL('timed-proof.json',root),JSON.stringify(record,null,2)+'\n');
writeFileSync(new URL('plan.json',root),JSON.stringify({id:14,speed:1.2,quarterTurns:solution,solution:record.solution},null,2)+'\n');
writeFileSync(new URL('failure-prefixes.json',root),JSON.stringify(failureEvidence,null,2)+'\n');
const controls=[0,2,3],sweeps=[];
for(const order of [[0,2,3],[0,3,2],[2,0,3],[2,3,0],[3,0,2],[3,2,0]])for(let mask=0;mask<8;mask++){
 const plan=Array.from({length:36},(_,i)=>{const w=order[i%3];return[w,(mask>>controls.indexOf(w))&1?1:-1] as Move;});
 const r=replay(layout,plan,1/30,6);sweeps.push({order,mask,rescued:r.rescued,lost:r.lost,passed:r.passed});
}
const summary={id:14,wheels:4,pairs:layout.counterRotationPairs,people:12,zombies:12,shortestSettledQuarterTurns:proof.proof.solution.length,firstSettledRescue:audit.first.solution.length,modelCaveat:'Bounds only in the settled quarter-turn occupancy model, not arbitrary continuous controls or measured human difficulty.',matrix:audit.matrix.map(({hz,speed,passed,rescued,lost}:any)=>({hz,speed,passed,rescued,lost})),waits:audit.waits.map(({wait,passed,rescued,lost}:any)=>({wait,passed,rescued,lost})),mirrored:{passed:audit.mirroredResult.passed,rescued:audit.mirroredResult.rescued,lost:audit.mirroredResult.lost},omittedControls:audit.omittedControls,failureEvidence,sweeps};
if(summary.matrix.some((x:any)=>!x.passed)||summary.waits.some((x:any)=>!x.passed)||!summary.mirrored.passed||summary.omittedControls.some((x:any)=>'solution'in x.proof||x.proof.capped||x.proof.depthCapped))throw Error('Acceptance failed');
writeFileSync(new URL('robustness.json',root),JSON.stringify(summary,null,2)+'\n');console.log({failureEvidence,sweepWins:sweeps.filter(x=>x.passed).length});
