import fs from 'node:fs';
import {RescuePuzzle} from '../../../../src/game/minigame/RescuePuzzle';
import {validateRescueLayout,type RescueLayout} from '../../../../src/game/minigame/RescueLayout';
import {playTimedRescueSolution,type RescueTimedStep} from '../../../../src/debug/RescueTimedPlayback';
const d:RescueLayout=JSON.parse(fs.readFileSync(new URL('./double-candidate.json',import.meta.url),'utf8'));
(d.rooms[0] as any).floor=[d.rooms[0].floor[0]];(d.rooms[0] as any).corners=[];(d as any).bounds=[-3.1,-13.1,3.1,7.8];
validateRescueLayout(d);
const T=(wheel:number,degrees:number)=>({wheel,degrees}),W=(wait:number)=>({wait});
const first=[T(1,-45),T(0,-45),W(4),T(1,180),W(3)];
const plans:Record<string,RescueTimedStep[]>={
 correct:[...first,T(0,90),W(4),T(1,90),T(0,90),W(4),T(1,-180),W(8)],
 mirrored:[...first,T(0,-90),W(4),T(1,-90),T(0,-90),W(4),T(1,180),W(8)],
 repeatFirstHandoff:[...first,T(0,180),W(4),T(1,180),W(8)],
 leaveHazardRouteOpen:[T(1,-45),T(0,-45),W(4),T(0,180),W(4),T(1,180),W(8)],
 wrongFinalDirection:[...first,T(0,90),W(4),T(1,90),T(0,90),W(4),T(1,180),W(8)],
 rescueHazardFirst:[...first,T(0,90),W(4),T(1,180),W(4),T(0,90),W(4),T(1,180),W(8)],
};
function run(steps:RescueTimedStep[],speed=1.2,dt=1/60){const p=new RescuePuzzle(d);const elapsed=playTimedRescueSolution(p,steps,dt,speed);return{rescued:p.rescued,lost:p.lost,elapsed:+elapsed.toFixed(3),zombies:p.zombies.map(a=>({area:a.area,pocket:a.pocket,motion:a.motion}))};}
const matrix=[];
for(const speed of [.5,.7,1.2,2.25])for(const dt of [1/30,1/60,1/120])for(const wait of [4,8,60]){
 const steps=plans.correct.map(s=>'wait'in s?W(Math.max(s.wait,wait)):s);
 matrix.push({speed,dt,wait,...run(steps,speed,dt)});
}
const p=new RescuePuzzle(d);playTimedRescueSolution(p,[W(120)]);
const report={idle120:{rescued:p.rescued,lost:p.lost,allRiding:p.actors.every(a=>a.area==='wheel'&&a.motion==='riding')},plans:Object.fromEntries(Object.entries(plans).map(([k,v])=>[k,run(v)])),matrix};
fs.writeFileSync(new URL('./final-candidate.json',import.meta.url),JSON.stringify(d,null,2));
fs.writeFileSync(new URL('./final-plans.json',import.meta.url),JSON.stringify(plans,null,2));
fs.writeFileSync(new URL('./proof.json',import.meta.url),JSON.stringify(report,null,2));
console.log(JSON.stringify({idle120:report.idle120,plans:report.plans,matrixCases:matrix.length,matrixPasses:matrix.filter(x=>x.rescued===4&&!x.lost).length,failures:matrix.filter(x=>x.rescued!==4||x.lost)},null,2));
