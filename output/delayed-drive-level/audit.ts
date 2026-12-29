import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {RescuePuzzle} from '../../src/game/minigame/RescuePuzzle';
import {playTimedRescueSolution,type RescueTimedStep} from '../../src/debug/RescueTimedPlayback';
import {solve,Model,type Move} from './model';
import {timed,replay} from './replay';
const read=(name:string)=>JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8'));
const l=read('./candidate.json'),source=read('./proof.json').proof.solution as Move[];
const temporal=read('./temporal-options.json')[0];
const sync={...l,delayedDrives:undefined,counterRotationPairs:[[0,2]]};
const timedOverlap=(pause=.6):RescueTimedStep[]=>[{wait:6},...temporal.plan.flatMap(([wheel,d]:number[],i:number)=>[{wheel,degrees:d*90},{wait:i===4?pause:6}])];
function run(steps:RescueTimedStep[],dt=1/60,speed=1.2,layout=l){const p=new RescuePuzzle(layout);playTimedRescueSolution(p,steps,dt,speed);return{rescued:p.rescued,lost:p.lost,passed:p.rescued===12&&p.lost===0};}
const matrix=[];
for(const hz of[30,60,120])for(const speed of[.7,1.2,2.25]){const baseline=run(timed(source),1/hz,speed),overlap=run(timedOverlap(),1/hz,speed),immediate=run(timedOverlap(),1/hz,speed,sync);matrix.push({hz,speed,baseline,overlap,immediate});assert.ok(baseline.passed);}
const windows=[];for(const speed of[.7,1.2,2.25])for(const pause of[0,.3,.6,1,1.5,2,3,6])windows.push({speed,pause,delayed:run(timedOverlap(pause),1/60,speed),immediate:run(timedOverlap(pause),1/60,speed,sync)});
const waits=[1,2,4,8,60].map(wait=>({wait,...run(timed(source,wait,120))}));assert.ok(waits.filter(w=>w.wait>=4).every(w=>w.passed));
const controls=[0,1,3,4];const omittedControls=controls.map(omit=>({omit,...solve(l,250000,50,controls.filter(w=>w!==omit))}));
const first=solve(l,250000,50,undefined,true);
const failureCandidates:any[]=[];
for(let i=0;i<source.length;i++)for(const kind of['reverse','omit']){const plan=source.map(m=>[...m]) as number[][];if(kind==='reverse')plan[i][1]*=-1;else plan.splice(i,1);const result=replay(l,plan as Move[]);const firstLoss=result.steps.findIndex(s=>s.lost);if(firstLoss>=i+2)failureCandidates.push({name:`${kind}-setup-${i+1}`,kind,changedTurn:i+1,safePrefixTurns:firstLoss,firstLossTurn:firstLoss+1,delay:firstLoss-i,plan,result});}
failureCandidates.sort((a,b)=>b.delay-a.delay||b.safePrefixTurns-a.safePrefixTurns);
const failures=failureCandidates.filter((x,i,a)=>a.findIndex(y=>y.changedTurn===x.changedTurn)===i).slice(0,3);
assert.ok(failures.length>=2);
for(const f of failures){const p=new RescuePuzzle(l);playTimedRescueSolution(p,timed(f.plan.slice(0,f.safePrefixTurns)));assert.equal(p.lost,0);assert.ok(p.survivors.every(a=>a.motion!=='bitten'));}
const permutations=(a:number[]):number[][]=>a.length?a.flatMap((v,i)=>permutations(a.filter((_,j)=>i!==j)).map(t=>[v,...t])):[[]];const sweeps=[];
for(const order of permutations(controls))for(let bits=0;bits<16;bits++){const m=new Model(l);let state=m.initial()!,turn=0;for(;turn<60&&state&&!m.won(state);turn++){const w=order[turn%4],d=bits&(1<<controls.indexOf(w))?1:-1;state=m.move(state,[w,d])!;}sweeps.push({order,bits,turn,won:!!state&&m.won(state)});}
const proof={id:17,speed:1.2,solution:timed(source),overlap:timedOverlap(),failures:Object.fromEntries(failures.map(f=>[f.name,timed(f.plan)]))};
writeFileSync(new URL('./timed-proof.json',import.meta.url),JSON.stringify(proof,null,2)+'\n');
writeFileSync(new URL('./audit.json',import.meta.url),JSON.stringify({matrix,windows,waits,omittedControls,first,failures,sweeps},null,2)+'\n');
const summary={id:17,people:12,zombies:20,shortestSettledQuarterTurns:source.length,firstSettledRescue:'solution'in first!?first.solution.length:first,matrix,windows,waits,omittedControls,failures:failures.map(({name,changedTurn,safePrefixTurns,firstLossTurn})=>({name,changedTurn,safePrefixTurns,firstLossTurn})),fixedSweepProbes:sweeps.length,fixedSweepWins:sweeps.filter(s=>s.won).length,modelCaveat:'Shortest and control results apply to the synchronized settled quarter-turn surrogate; not a minimum for delayed/continuous inputs or human difficulty.'};
writeFileSync(new URL('./robustness.json',import.meta.url),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary,null,2));
