import fs from 'node:fs';
import {solve} from '../design-b/loop-model';
import {RescuePuzzle} from '../../../../src/game/minigame/RescuePuzzle';
import {playTimedRescueSolution} from '../../../../src/debug/RescueTimedPlayback';
const d=JSON.parse(fs.readFileSync(new URL('./candidate-v2.json',import.meta.url),'utf8'));
const result=solve(d,1000000,40);
console.log(result);
if(result&&'solution'in result){const p=new RescuePuzzle(d); const steps=result.solution.flatMap(([wheel,direction])=>[{wheel,degrees:direction*90},{wait:12}]);playTimedRescueSolution(p,steps);console.log({rescued:p.rescued,lost:p.lost});fs.writeFileSync(new URL('./model-proof-v2.json',import.meta.url),JSON.stringify({result,steps,rescued:p.rescued,lost:p.lost},null,2));}
