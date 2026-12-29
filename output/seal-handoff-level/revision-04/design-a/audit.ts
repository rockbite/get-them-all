import fs from 'node:fs';
import {rescueLayout,type RescueLayout} from '../../../../src/game/minigame/RescueLayout';
import {rescueRoomMouths} from '../../../../src/game/minigame/RescueRoutes';
const d:RescueLayout=JSON.parse(fs.readFileSync(new URL('./candidate.json',import.meta.url),'utf8'));
const original=rescueLayout(12),overlaps:unknown[]=[],unintended:unknown[]=[],clearance:unknown[]=[];
for(let i=0;i<d.rooms.length;i++)for(let j=i+1;j<d.rooms.length;j++)for(const a of d.rooms[i].floor)for(const b of d.rooms[j].floor){const dx=Math.min(a[2],b[2])-Math.max(a[0],b[0]),dz=Math.min(a[3],b[3])-Math.max(a[1],b[1]);if(dx>1e-8&&dz>1e-8)overlaps.push({rooms:[i,j],dx,dz});}
for(let r=0;r<d.rooms.length;r++)for(let w=0;w<d.wheels.length;w++){
 const mouth=rescueRoomMouths(d,r).find(m=>m.wheel===w),wheel=d.wheels[w];let min=Infinity;
 for(const rect of d.rooms[r].floor){const x=Math.max(rect[0],Math.min(wheel.center[0],rect[2])),z=Math.max(rect[1],Math.min(wheel.center[1],rect[3]));min=Math.min(min,Math.hypot(x-wheel.center[0],z-wheel.center[1])-wheel.radius);
  if(!mouth&&min<-.00001)unintended.push({room:r,wheel:w,penetration:-min});
  if(mouth)for(let px=rect[0];px<=rect[2]+1e-8;px+=.025)for(let pz=rect[1];pz<=rect[3]+1e-8;pz+=.025){const dx=px-wheel.center[0],dz=pz-wheel.center[1];if(Math.hypot(dx,dz)>=wheel.radius-.00001)continue;const delta=Math.atan2(Math.sin(Math.atan2(dx,-dz)-mouth.port*Math.PI/2),Math.cos(Math.atan2(dx,-dz)-mouth.port*Math.PI/2));if(Math.abs(delta)>.40001){unintended.push({room:r,wheel:w,point:[px,pz],mouth:mouth.port});break;}}
 }
 if(!mouth)clearance.push({room:r,wheel:w,gap:min});
}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const mapped={portsUnchanged:d.wheels.every((w,i)=>same(w.ports,original.wheels[i].ports)),outletsUnchanged:d.wheels.every((w,i)=>same(w.outlets,original.wheels[i].outlets)),passengersUnchanged:same(d.wheelPassengers,original.wheelPassengers),roomDestinationsUnchanged:d.rooms.every((r,i)=>r.wheel===original.rooms[i].wheel&&r.port===original.rooms[i].port),rewardUnchanged:d.rewardPerSurvivor===original.rewardPerSurvivor,walkingSpeedUnchanged:d.walkSpeed===original.walkSpeed};
const report={mapped,crossRoomOverlaps:overlaps,unintendedWheelIntersections:unintended,minimumNonincidentRoomCircleGap:Math.min(...clearance.map((x:any)=>x.gap)),parallelFloorGap:2.4-2*.9735458557716263,cSideRailFloorToCircleGap:3.8-.9735458557716263-2.5,clearance};
fs.writeFileSync(new URL('./geometry-audit.json',import.meta.url),JSON.stringify(report,null,2));console.log(JSON.stringify({...report,clearance:undefined},null,2));
