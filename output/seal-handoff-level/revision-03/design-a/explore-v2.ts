import fs from 'node:fs';
import {RescuePuzzle} from '../../../../src/game/minigame/RescuePuzzle';
import {validateRescueLayout,type RescueLayout} from '../../../../src/game/minigame/RescueLayout';
import {playTimedRescueSolution,type RescueTimedStep} from '../../../../src/debug/RescueTimedPlayback';
const d:RescueLayout={id:11,bounds:[-13.1,-13.1,13.1,17.8],
 wheels:[
  {center:[0,-10],radius:2.5,ports:[2,3],nextRoom:0,outlets:[{port:2,room:0}]},
  {center:[10,0],radius:2.5,ports:[2,3],nextRoom:1,outlets:[{port:3,room:1}]},
  {center:[0,0],radius:2.5,ports:[0,1,2,3],nextRoom:2,outlets:[{port:2,room:2},{port:3,room:3}]},
  {center:[0,10],radius:2.5,ports:[0,1,2],nextRoom:-1,outlets:[{port:1,room:4},{port:2,room:-1}]},
  {center:[-10,0],radius:2.5,ports:[0,1],nextRoom:5,outlets:[{port:0,room:5}]},
 ],
 rooms:[
  {kind:'holding',wheel:2,port:0,floor:[[-.97355,-7.69735,.97355,-2.30265]],spawn:[0,-3.8],count:0,columns:2},
  {kind:'holding',wheel:2,port:1,floor:[[2.30265,-.97355,7.69735,.97355]],spawn:[3.8,0],count:0,columns:2},
  {kind:'holding',wheel:3,port:0,floor:[[-.97355,2.30265,.97355,7.69735]],spawn:[0,6.2],count:0,columns:2},
  {kind:'holding',wheel:4,port:1,floor:[[-7.69735,-.97355,-2.30265,.97355]],spawn:[-6.2,0],count:0,columns:2},
  {kind:'holding',wheel:1,port:2,floor:[[2.30265,9.02645,10.97355,10.97355],[9.02645,2.30265,10.97355,10.97355]],spawn:[10,3.8],count:0,columns:2,corners:[[10,10]]},
  {kind:'holding',wheel:0,port:3,floor:[[-10.97355,-10.97355,-9.02645,-2.30265],[-10.97355,-10.97355,-2.30265,-9.02645]],spawn:[-3.8,-10],count:0,columns:2,corners:[[-10,-10]]},
 ],
 wheelPassengers:[
  {wheel:0,pocket:3,kind:'people',count:4},
  {wheel:1,pocket:2,kind:'people',count:4},
  {wheel:4,pocket:1,kind:'people',count:4},
  {wheel:2,pocket:0,kind:'zombies',count:1},
  {wheel:2,pocket:1,kind:'zombies',count:1},
  {wheel:3,pocket:0,kind:'people',count:4},
  {wheel:3,pocket:3,kind:'zombies',count:4},
 ],exit:[0,15.5],safeRadius:1.7,capacity:4,walkSpeed:2.4,maxAngularSpeed:2.25,rewardPerSurvivor:'1'};
validateRescueLayout(d);
const T=(wheel:number,degrees:number)=>({wheel,degrees}),W=(wait=8)=>({wait});
const plans:Record<string,RescueTimedStep[]>={correct:[
 T(0,90),T(4,-90),W(12),T(2,-90),W(),T(1,90),W(),T(3,90),W(12),T(1,-90),
 T(2,-90),W(),T(1,-180),W(),T(3,90),W(12),T(2,90),W(),T(3,-180),W(),
 T(2,90),W(),T(3,-180),W(),T(0,-90),W(),T(2,180),W(),T(3,-180),W(),
 T(0,-90),W(),T(2,180),W(),T(3,-180),W(12),
 ]};
function brief(p:RescuePuzzle){const groups:Record<string,number>={};for(const a of p.actors){const k=[a.zombie?'Z':'H',a.state,a.area,a.area==='wheel'?`${a.wheel}:${a.pocket}`:a.room].join(':');groups[k]=(groups[k]??0)+1;}return{rescued:p.rescued,lost:p.lost,angles:p.wheels.map(w=>+(w.angle*180/Math.PI).toFixed(1)),groups};}
const result:Record<string,unknown>={};for(const[name,steps]of Object.entries(plans)){const p=new RescuePuzzle(d),trace=[];for(const step of steps){playTimedRescueSolution(p,[step]);trace.push({step,...brief(p)});if(p.lost)break;}result[name]=trace;console.log(name,JSON.stringify(trace,null,2));}
fs.writeFileSync(new URL('./candidate-v2.json',import.meta.url),JSON.stringify(d,null,2));fs.writeFileSync(new URL('./plans-v2.json',import.meta.url),JSON.stringify(plans,null,2));fs.writeFileSync(new URL('./trace-v2.json',import.meta.url),JSON.stringify(result,null,2));
