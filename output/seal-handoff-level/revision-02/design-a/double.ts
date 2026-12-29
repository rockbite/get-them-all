import fs from 'node:fs';
import {rescueLayout,validateRescueLayout} from '../../../../src/game/minigame/RescueLayout';
import {RescuePuzzle} from '../../../../src/game/minigame/RescuePuzzle';
import {playTimedRescueSolution,type RescueTimedStep} from '../../../../src/debug/RescueTimedPlayback';
const d=structuredClone(rescueLayout(11));
d.wheelPassengers=[{wheel:0,pocket:0,kind:'people',count:2},{wheel:0,pocket:2,kind:'people',count:2},{wheel:0,pocket:1,kind:'zombies',count:1},{wheel:0,pocket:3,kind:'zombies',count:1}];
(d.wheels[0] as any).initialAngle=Math.PI/4;d.roomThreats=[];
validateRescueLayout(d);
const T=(wheel:number,degrees:number)=>({wheel,degrees}),W=(wait:number)=>({wait});
const first=[T(1,-45),T(0,-45),W(4),T(1,180),W(3),T(0,90),W(4)];
const plans:{[k:string]:RescueTimedStep[]}={
 correct:[...first,T(1,90),T(0,90),W(4),T(1,-180),W(8)],
 greedy:[...first,T(0,90),W(3),T(1,180),W(8)],
 wrongDirection:[...first,T(1,90),T(0,90),W(4),T(1,180),W(8)],
};
function brief(p:RescuePuzzle){return {rescue:p.rescued,lost:p.lost,angles:p.wheels.map(w=>w.angle*180/Math.PI),actors:p.actors.map(a=>({z:a.zombie,s:a.state,m:a.motion,a:a.area,w:a.wheel,p:a.pocket,x:+a.x.toFixed(2),y:+a.z.toFixed(2)}))};}
for(const [name,steps] of Object.entries(plans)){const p=new RescuePuzzle(d);for(const step of steps){playTimedRescueSolution(p,[step]); console.log(name,step,JSON.stringify(brief(p)));if(p.lost)break;}}
fs.writeFileSync(new URL('./double-candidate.json',import.meta.url),JSON.stringify(d,null,2));
fs.writeFileSync(new URL('./double-plans.json',import.meta.url),JSON.stringify(plans,null,2));
