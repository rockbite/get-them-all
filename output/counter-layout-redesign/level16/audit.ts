import{readFileSync,writeFileSync}from'node:fs';
import{solve,type Move}from'./model';import{replay,timed}from'./replay';
import{RescuePuzzle}from'../../../src/game/minigame/RescuePuzzle';
import{playTimedRescueSolution}from'../../../src/debug/RescueTimedPlayback';
const l=JSON.parse(readFileSync(new URL('./candidate.json',import.meta.url),'utf8'));
const p=JSON.parse(readFileSync(new URL('./proof.json',import.meta.url),'utf8'));
const plan=p.proof.solution as Move[];
const matrix=[];for(const fps of[30,60,120])for(const speed of[.7,1.2,2.25]){const result=replay(l,plan,1/fps,6,speed);matrix.push({fps,speed,...result});if(!result.passed)throw Error('Cadence failed');}
const waits=[3,4,8,60].map(wait=>({wait,...replay(l,plan,1/60,wait,1.2,120)}));console.log('WAIT CHECKS',JSON.stringify(waits.map(({wait,passed,rescued,lost})=>({wait,passed,rescued,lost}))));if(waits.filter(x=>x.wait>=6).some(x=>!x.passed))throw Error('Planning pause failed');
const mirrored=plan.map(([w,d])=>{const pair=l.counterRotationPairs.find((pair:number[])=>pair.includes(w));return pair?[pair.find((i:number)=>i!==w),-d]:[w,d];}) as Move[];
const mirroredResult=replay(l,mirrored);if(!mirroredResult.passed)throw Error('Mirrored handle failed');
const omittedControls=[0,1,4].map(omit=>({omit,...solve(l,250000,60,[0,1,4].filter(w=>w!==omit))}));
const first=solve(l,250000,60,undefined,true),shortest=solve(l,250000,60);
const failures:any[]=[];
for(let i=0;i<plan.length;i++)for(const kind of['reverse','omit']){const moves=plan.map(m=>[...m]);if(kind==='reverse')moves[i][1]*=-1;else moves.splice(i,1);const result=replay(l,moves);const firstLoss=result.steps.findIndex(s=>s.lost);if(firstLoss>=i+3)failures.push({name:`${kind}-transfer-${i+1}`,kind,changedTurn:i+1,safePrefixTurns:firstLoss,firstLossTurn:firstLoss+1,delay:firstLoss-i,plan:moves,result});}
failures.sort((a,b)=>b.delay-a.delay||b.safePrefixTurns-a.safePrefixTurns);
const selected=failures.filter((x,i,a)=>a.findIndex(y=>y.changedTurn===x.changedTurn)===i).slice(0,3);
if(selected.length<2)throw Error('Need delayed mistakes');
for(const failure of selected){const puzzle=new RescuePuzzle(l);playTimedRescueSolution(puzzle,timed(failure.plan.slice(0,failure.safePrefixTurns)));failure.safePrefixLost=puzzle.lost;failure.safePrefixBitten=puzzle.survivors.filter(a=>a.motion==='bitten').length;if(failure.safePrefixLost||failure.safePrefixBitten)throw Error('Prefix not visibly safe');}
const probes=[];const perms=[[0,1,4],[0,4,1],[1,0,4],[1,4,0],[4,0,1],[4,1,0]];
for(const order of perms)for(const a of[-1,1])for(const b of[-1,1])for(const e of[-1,1]){const moves=Array.from({length:60},(_,i)=>[order[i%3],order[i%3]===0?a:order[i%3]===1?b:e] as Move);const result=replay(l,moves);probes.push({order,a,b,e,passed:result.passed,rescued:result.rescued,lost:result.lost});}
const timedProof={id:16,speed:1.2,solution:timed(plan),mirrored:timed(mirrored),failures:Object.fromEntries(selected.map(f=>[f.name,timed(f.plan)]))};
writeFileSync(new URL('./timed-proof.json',import.meta.url),JSON.stringify(timedProof,null,2)+'\n');
writeFileSync(new URL('./plan.json',import.meta.url),JSON.stringify({moves:plan,quarterTurns:plan.length},null,2)+'\n');
writeFileSync(new URL('./audit.json',import.meta.url),JSON.stringify({matrix,waits,mirroredResult,omittedControls,first,shortest,failures:selected,sweeps:probes},null,2)+'\n');
const compact={id:16,people:16,zombies:12,pairs:l.counterRotationPairs,shortestSettledQuarterTurns:'solution'in shortest!?shortest.solution.length:shortest,earliestSettledRescue:'solution'in first!?first.solution.length:first,matrix:matrix.map(({fps,speed,passed,rescued,lost})=>({fps,speed,passed,rescued,lost})),waits:waits.map(({wait,passed,rescued,lost})=>({wait,passed,rescued,lost})),mirrored:{passed:mirroredResult.passed,rescued:mirroredResult.rescued,lost:mirroredResult.lost},omittedControls,failures:selected.map(({name,changedTurn,safePrefixTurns,firstLossTurn,delay,safePrefixLost,safePrefixBitten})=>({name,changedTurn,safePrefixTurns,firstLossTurn,delay,safePrefixLost,safePrefixBitten})),fixedCyclingWins:probes.filter(p=>p.passed).length,fixedCyclingProbes:probes.length,modelCaveat:'Settled quarter-turn model; not arbitrary continuous input or measured human difficulty.'};
writeFileSync(new URL('./robustness.json',import.meta.url),JSON.stringify(compact,null,2)+'\n');console.log(JSON.stringify(compact,null,2));
