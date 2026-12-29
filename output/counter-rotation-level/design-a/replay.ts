import { CoupledPuzzle } from '../src/CoupledPuzzle';
import type { RescueLayout } from '../../../src/game/minigame/RescueLayout';
import {PAIRS} from './model';
export function replay(layout:RescueLayout,solution:readonly (readonly number[])[], dt=1/60, settleSeconds=6,speed=1.2,initial=6){
 const p=new CoupledPuzzle(layout,PAIRS),steps:any[]=[];let time=0;
 const tick=()=>{p.update(dt);time+=dt;};
 const wait=(s=settleSeconds)=>{for(let i=0;i<s/dt&&!p.lost;i++)tick();};wait(initial);
 for(const [wheel,direction] of solution){
  if(p.finished||p.lost)break;
  const target=p.wheels[wheel].angle+direction*Math.PI/2;p.beginDrag(wheel);
  for(let step=0;step<Math.ceil(10/dt)&&Math.abs(target-p.wheels[wheel].angle)>1e-8&&!p.lost;step++){
   const delta=Math.sign(target-p.wheels[wheel].angle)*Math.min(speed*dt,Math.abs(target-p.wheels[wheel].angle));
   p.drag(delta*p.crank.gearRatio,dt);tick();
  }
  p.endDrag();wait();
  steps.push({wheel,direction,time,rescued:p.rescued,lost:p.lost,pockets:p.wheels.map((w,i)=>[0,1,2,3].map(q=>p.actors.filter(a=>a.state==='walking'&&a.area==='wheel'&&a.wheel===i&&((a.pocket+Math.round(w.angle/(Math.PI/2)))%4+4)%4===q).map(a=>a.zombie?'Z':'H').join('')))});
 }
 wait();return{rescued:p.rescued,lost:p.lost,total:p.survivors.length,passed:p.rescued===p.survivors.length&&!p.lost,time,steps};
}
