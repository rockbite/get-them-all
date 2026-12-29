import{readFileSync,writeFileSync}from'node:fs';import{solve}from'./model';
import{RescuePuzzle}from'../../../src/game/minigame/RescuePuzzle';import{playTimedRescueSolution}from'../../../src/debug/RescueTimedPlayback';
const l=JSON.parse(readFileSync(new URL('../level14/candidate.json',import.meta.url),'utf8')),p=JSON.parse(readFileSync(new URL('../level14/timed-proof.json',import.meta.url),'utf8'));
const model=solve(l,300000,60),first=solve(l,300000,60,undefined,true),controls=[0,2,3],omitted=controls.map(w=>({omitted:w,search:solve(l,250000,60,controls.filter(c=>c!==w))}));
const runs=['solution','mirrored'].map(key=>{const puzzle=new RescuePuzzle(l);playTimedRescueSolution(puzzle,p[key]);return{key,rescued:puzzle.rescued,lost:puzzle.lost,total:puzzle.survivors.length};});
const result={pairs:l.counterRotationPairs,wheels:l.wheels.map((w:any)=>w.center),model,first,omitted,runs};writeFileSync(new URL('./review-level14.json',import.meta.url),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
