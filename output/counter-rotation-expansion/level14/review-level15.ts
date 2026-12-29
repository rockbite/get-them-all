import { readFileSync, writeFileSync } from 'node:fs';
import { RescuePuzzle } from '../../../src/game/minigame/RescuePuzzle';
import { validateRescueLayout } from '../../../src/game/minigame/RescueLayout';
import { playTimedRescueSolution } from '../../../src/debug/RescueTimedPlayback';
import { replay } from './replay';
import { solve } from './model';
const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
const l=read('output/counter-rotation-expansion/level15/candidate.json'),p=read('output/counter-rotation-expansion/level15/timed-proof.json');
const original=read('output/counter-rotation-level/design-a/candidate.json');
validateRescueLayout(l);const fresh=new RescuePuzzle(l);playTimedRescueSolution(fresh,p.solution,1/60,p.speed);
const geometryKeys=['bounds','wheels','rooms','exit','safeRadius','capacity','walkSpeed','maxAngularSpeed'];
const geometry=Object.fromEntries(geometryKeys.map(k=>[k,JSON.stringify(l[k])===JSON.stringify(original[k])]));
const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]],cycling=[];
for(const order of orders)for(let mask=0;mask<8;mask++){const s=Array.from({length:36},(_,i)=>{const w=order[i%3];return[w,mask>>w&1?1:-1];});const r=replay(l,s,1/30,3);cycling.push({order,mask,rescued:r.rescued,lost:r.lost,passed:r.passed});}
const model=solve(l,200000,35),first=solve(l,200000,35,undefined,true);
const omitted=[0,1,2].map(w=>({omitted:w,proof:solve(l,200000,100,[0,1,2].filter(x=>x!==w))}));
const results={candidate:15,validation:'pass',productionTimedReplay:{rescued:fresh.rescued,lost:fresh.lost,total:fresh.survivors.length,finished:fresh.finished},geometryMatchesApproved:geometry,model,first,omitted,cycling,limitations:['Model bounds apply only to settled quarter turns.','Geometry is intentionally shared with the approved compact board; diagonal pairings and occupants create the variation.','Fixed cycling probes are limited heuristic checks, not a proof against arbitrary continuous strategies.']};
writeFileSync(new URL('./review-level15.json',import.meta.url),JSON.stringify(results,null,2)+'\n');console.log({production:results.productionTimedReplay,geometry,modelMoves:model&&'solution'in model?model.solution.length:null,firstMoves:first&&'solution'in first?first.solution.length:null,cyclingWins:cycling.filter(x=>x.passed).length,omitted});
