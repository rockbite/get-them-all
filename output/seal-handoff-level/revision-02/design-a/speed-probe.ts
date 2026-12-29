import fs from 'node:fs';
import {RescuePuzzle} from '../../../../src/game/minigame/RescuePuzzle';
import {playTimedRescueSolution,type RescueTimedStep} from '../../../../src/debug/RescueTimedPlayback';
const d=JSON.parse(fs.readFileSync(new URL('./double-candidate.json',import.meta.url),'utf8'));
const T=(wheel:number,degrees:number)=>({wheel,degrees}),W=(wait:number)=>({wait});
for(const speed of [.5,.7,1.2,2.25])for(const turn of [-180,180]){
 const p=new RescuePuzzle(d);
 const s:RescueTimedStep[]=[T(1,-45),T(0,-45),W(4),T(0,turn),W(4),T(1,180),W(12)];
 playTimedRescueSolution(p,s,1/60,speed);
 console.log({speed,turn,rescued:p.rescued,lost:p.lost,z:p.zombies.map(a=>({a:a.area,p:a.pocket,x:a.x,z:a.z}))});
}
