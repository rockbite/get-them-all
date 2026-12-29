import { RescuePuzzle } from '../../../src/game/minigame/RescuePuzzle';
import type { RescueLayout } from '../../../src/game/minigame/RescueLayout';
import { playTimedRescueSolution, type RescueTimedStep } from '../../../src/debug/RescueTimedPlayback';
export type Move = readonly [number, number];
export function timed(solution:readonly Move[],settle=6,initial=6):RescueTimedStep[]{return [{wait:initial},...solution.flatMap(([wheel,d])=>[{wheel,degrees:d*90},{wait:settle}])];}
export function replay(layout:RescueLayout,solution:readonly Move[],dt=1/60,settle=6,speed=1.2,initial=6){
 const p=new RescuePuzzle(layout);const steps=[];let time=playTimedRescueSolution(p,[{wait:initial}],dt,speed);
 for(const [wheel,direction] of solution){
  if(p.lost||p.finished)break;
  time+=playTimedRescueSolution(p,[{wheel,degrees:direction*90},{wait:settle}],dt,speed);
  steps.push({wheel,direction,time,rescued:p.rescued,lost:p.lost,pockets:p.wheels.map((w,i)=>[0,1,2,3].map(q=>p.actors.filter(a=>a.state==='walking'&&a.area==='wheel'&&a.wheel===i&&((a.pocket+Math.round(w.angle/(Math.PI/2)))%4+4)%4===q).map(a=>a.zombie?'Z':'H').join('')))});
 }
 return{rescued:p.rescued,lost:p.lost,total:p.survivors.length,passed:p.rescued===p.survivors.length&&!p.lost,time,steps};
}
