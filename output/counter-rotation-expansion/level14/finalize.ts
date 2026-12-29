import {readFileSync,writeFileSync} from 'node:fs';
import {solve} from './model';
import {replay} from './replay';
const root=new URL('./',import.meta.url),read=(name:string)=>JSON.parse(readFileSync(new URL(name,root),'utf8'));
const layout=read('candidate.json'),audit=read('audit.json'),proof=read('proof.json');
const timed=(moves:number[][])=>[{wait:6},...moves.flatMap(([wheel,d])=>[{wheel,degrees:d*90},{wait:6}])];
const selected=[['skip-upper-reset',1,'omit'],['reverse-buffer-quarantine',4,'reverse'],['reverse-exit-clearance',12,'reverse']] as const;
const failures:any={},failureEvidence:any={};
for(const[name,at,type]of selected){const f=audit.failures.find((f:any)=>f.at===at&&f.type===type);if(!f)throw Error(name);failures[name]=timed(f.solution);failureEvidence[name]={alteredQuarterTurn:at+1,type,safePrefixTurns:f.lossAt,lossQuarterTurn:f.lossAt+1,delayAfterAlteredTurn:f.delay};}
const record={id:14,speed:1.2,solution:timed(proof.proof.solution),mirrored:timed(audit.mirrored),failures};
writeFileSync(new URL('timed-proof.json',root),JSON.stringify(record,null,2)+'\n');
const omittedControls=[0,2,3,4].map(w=>({omitted:w,proof:solve(layout,200000,100,[0,2,3,4].filter(x=>x!==w))}));
const sweeps=[];for(const order of [[0,2,3,4],[4,3,2,0],[2,0,4,3],[3,4,0,2]])for(let mask=0;mask<16;mask++){
 const plan=Array.from({length:40},(_,i)=>{const wheel=order[i%4];return[wheel,(mask>>[0,2,3,4].indexOf(wheel))&1?1:-1];});
 const r=replay(layout,plan,1/30,3);sweeps.push({order,mask,rescued:r.rescued,lost:r.lost,passed:r.passed});
}
const summary={id:14,layoutValidated:true,wheels:5,pairs:layout.counterRotationPairs,people:12,zombies:12,shortestSettledQuarterTurns:proof.proof.solution.length,firstSettledRescue:proof.first.solution.length,modelCaveat:'Shortest only in settled quarter-turn occupancy model; not a bound on arbitrary continuous inputs or a human difficulty measurement.',matrix:audit.matrix.map(({hz,speed,passed,rescued,lost}:any)=>({hz,speed,passed,rescued,lost})),waits:audit.waits.map(({wait,passed,rescued,lost}:any)=>({wait,passed,rescued,lost})),mirrored:{passed:audit.mirroredResult.passed,rescued:audit.mirroredResult.rescued,lost:audit.mirroredResult.lost},omittedControls,failureEvidence,sweeps};
if(audit.matrix.some((x:any)=>!x.passed)||audit.waits.some((x:any)=>!x.passed)||!audit.mirroredResult.passed||omittedControls.some(x=>x.proof&&('solution'in x.proof||x.proof.capped||x.proof.depthCapped)))throw Error('Acceptance failed');
writeFileSync(new URL('robustness.json',root),JSON.stringify(summary,null,2)+'\n');console.log({failureEvidence,omittedControls,sweepWins:sweeps.filter(x=>x.passed).length});
