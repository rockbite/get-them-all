import { writeFileSync } from 'node:fs';
import type { RescueLayout, RescueRoomLayout } from '../../../src/game/minigame/RescueLayout';
import { validateRescueLayout } from '../../../src/game/minigame/RescueLayout';
const holding=(wheel:number,port:number,floor:number[][],spawn:number[],corners?:number[][]):RescueRoomLayout=>({kind:'holding',wheel,port,floor,spawn,count:0,columns:2,...(corners?{corners}: {})});
const h=2.5*Math.sin(.4),m=2.5*Math.cos(.4);
export const base:RescueLayout={
 id:14,bounds:[-11.8,-16.8,6.6,8.8],
 wheels:[
  {center:[-3.5,-10],radius:2.5,ports:[0,1,2],nextRoom:-1,outlets:[{port:0,room:4},{port:1,room:0}]},
  {center:[3.5,-10],radius:2.5,ports:[2,3],nextRoom:1,outlets:[{port:2,room:1}]},
  {center:[-3.5,0],radius:2.5,ports:[0,1,3],nextRoom:-1,outlets:[{port:0,room:3}]},
  {center:[3.5,0],radius:2.5,ports:[0,2,3],nextRoom:-1,outlets:[{port:2,room:-1},{port:3,room:2}]},
 ],
 counterRotationPairs:[[0,1]],
 rooms:[
  holding(1,3,[[-3.5+m,-10-h,3.5-m,-10+h]],[0,-10]),
  holding(3,0,[[3.5-h,-10+m,3.5+h,-m]],[3.5,-5]),
  holding(2,1,[[-3.5+m,-h,3.5-m,h]],[0,0]),
  holding(0,2,[[-3.5-h,-10+m,-3.5+h,-m]],[-3.5,-5]),
  holding(2,3,[[-3.5-h,-15-h,-3.5+h,-10-m],[-10-h,-15-h,-3.5+h,-15+h],[-10-h,-15-h,-10+h,h],[-10-h,-h,-3.5-m,h]],[-10,-7],[[-3.5,-15],[-10,-15],[-10,0]]),
 ],
 wheelPassengers:[],exit:[3.5,6.5],safeRadius:1.7,capacity:4,walkSpeed:3.6,maxAngularSpeed:2.25,rewardPerSurvivor:'1',
};
validateRescueLayout({...base,wheelPassengers:[{wheel:0,pocket:3,kind:'people',count:4}]});
writeFileSync(new URL('./base.json',import.meta.url),JSON.stringify(base,null,2)+'\n');
