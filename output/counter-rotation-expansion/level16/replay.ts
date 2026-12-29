import { RescuePuzzle } from '../../../src/game/minigame/RescuePuzzle';
import { playTimedRescueSolution } from '../../../src/debug/RescueTimedPlayback';
import type { RescueLayout } from '../../../src/game/minigame/RescueLayout';
export function replay(layout:RescueLayout,moves:readonly (readonly number[])[],dt=1/60,wait=6,speed=1.2,initial=6){
 const p=new RescuePuzzle(layout),steps:any[]=[];playTimedRescueSolution(p,[{wait:initial}],dt,speed);
 for(const [wheel,d]of moves){if(p.finished||p.lost)break;playTimedRescueSolution(p,[{wheel,degrees:d*90},{wait}],dt,speed);steps.push({wheel,direction:d,rescued:p.rescued,lost:p.lost,pockets:p.wheels.map((w,i)=>[0,1,2,3].map(q=>p.actors.filter(a=>a.state==='walking'&&a.area==='wheel'&&a.wheel===i&&((a.pocket+Math.round(w.angle/(Math.PI/2)))%4+4)%4===q).map(a=>a.zombie?'Z':'H').join('')))});}
 return{rescued:p.rescued,lost:p.lost,total:p.survivors.length,passed:p.rescued===p.survivors.length&&!p.lost,steps};
}
