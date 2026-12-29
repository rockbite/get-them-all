import fs from 'node:fs';
import {solve} from '../design-b/loop-model';
import {validateRescueLayout} from '../../../../src/game/minigame/RescueLayout';
import {RescuePuzzle} from '../../../../src/game/minigame/RescuePuzzle';
import {playTimedRescueSolution} from '../../../../src/debug/RescueTimedPlayback';
const d=JSON.parse(fs.readFileSync(new URL('./candidate-v2.json',import.meta.url),'utf8'));
d.wheels[4].ports=[0,1,2];d.wheels[4].outlets.push({port:2,room:6});d.wheels[3].ports=[0,1,2,3];
d.rooms.push({kind:'holding',wheel:3,port:3,floor:[[-10.97355,2.30265,-9.02645,10.97355],[-10.97355,9.02645,-2.30265,10.97355]],spawn:[-3.8,10],count:0,columns:2,corners:[[-10,10]]});
d.wheelPassengers.push({wheel:1,pocket:1,kind:'zombies',count:4});
validateRescueLayout(d);fs.writeFileSync(new URL('./candidate-v3.json',import.meta.url),JSON.stringify(d,null,2));
const result=solve(d,1500000,45);console.log(result);
if(result&&'solution'in result){const p=new RescuePuzzle(d);const steps=result.solution.flatMap(([wheel,direction])=>[{wheel,degrees:direction*90},{wait:12}]);playTimedRescueSolution(p,steps);console.log({rescued:p.rescued,lost:p.lost});fs.writeFileSync(new URL('./model-proof-v3.json',import.meta.url),JSON.stringify({result,steps,rescued:p.rescued,lost:p.lost},null,2));}
