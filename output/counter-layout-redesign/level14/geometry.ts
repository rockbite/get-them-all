import {readFileSync,writeFileSync} from 'node:fs';
import {rescueLayout,validateRescueLayout,type RescueLayout} from '../../../src/game/minigame/RescueLayout';
import {rescueRoomMouths} from '../../../src/game/minigame/RescueRoutes';
import {rescueFlowPaths} from '../../../src/game/minigame/RescueFlowPaths';
const root=new URL('./',import.meta.url),d:RescueLayout=JSON.parse(readFileSync(new URL('candidate.json',root),'utf8'));
validateRescueLayout(d);
const overlaps:unknown[]=[],unintended:unknown[]=[],clearance:unknown[]=[];
for(let i=0;i<d.rooms.length;i++)for(let j=i+1;j<d.rooms.length;j++)for(const a of d.rooms[i].floor)for(const b of d.rooms[j].floor){const dx=Math.min(a[2],b[2])-Math.max(a[0],b[0]),dz=Math.min(a[3],b[3])-Math.max(a[1],b[1]);if(dx>1e-8&&dz>1e-8)overlaps.push({rooms:[i,j],dx,dz});}
for(let r=0;r<d.rooms.length;r++)for(let w=0;w<d.wheels.length;w++){
 const mouth=rescueRoomMouths(d,r).find(m=>m.wheel===w),wheel=d.wheels[w];let min=Infinity,bad=false;
 for(const rect of d.rooms[r].floor){const x=Math.max(rect[0],Math.min(wheel.center[0],rect[2])),z=Math.max(rect[1],Math.min(wheel.center[1],rect[3]));min=Math.min(min,Math.hypot(x-wheel.center[0],z-wheel.center[1])-wheel.radius);
  if(!mouth&&min<-.00001)bad=true;
  if(mouth)for(let px=rect[0];px<=rect[2]+1e-8;px+=.025)for(let pz=rect[1];pz<=rect[3]+1e-8;pz+=.025){const dx=px-wheel.center[0],dz=pz-wheel.center[1];if(Math.hypot(dx,dz)>=wheel.radius-.00001)continue;const delta=Math.atan2(Math.sin(Math.atan2(dx,-dz)-mouth.port*Math.PI/2),Math.cos(Math.atan2(dx,-dz)-mouth.port*Math.PI/2));if(Math.abs(delta)>.40001)bad=true;}
 }
 if(bad)unintended.push({room:r,wheel:w,mouth:mouth?.port});
 if(!mouth)clearance.push({room:r,wheel:w,gap:min});
}
const paths=rescueFlowPaths(d),segments=paths.flatMap(p=>p.points.slice(1).map((q,i)=>({room:p.room,from:p.points[i],to:q})));
const outside=paths.filter(p=>p.room>=0&&p.points.some(q=>!d.rooms[p.room].floor.some(r=>q[0]>=r[0]-1e-9&&q[0]<=r[2]+1e-9&&q[1]>=r[1]-1e-9&&q[1]<=r[3]+1e-9)));
const diagonal=segments.filter(s=>Math.abs(s.from[0]-s.to[0])>1e-8&&Math.abs(s.from[1]-s.to[1])>1e-8);
const edges=d.wheels.flatMap((w,i)=>w.outlets!.map(o=>[i,o.room===-1?-1:d.rooms[o.room].wheel]));
const report={validated:true,width:d.bounds[2]-d.bounds[0],height:d.bounds[3]-d.bounds[1],wheelColumns:[-3.5,3.5],returnLaneX:-10,totalColumns:3,edges,notIsomorphicTo13:d.wheels.length!==rescueLayout(13).wheels.length,crossRoomOverlaps:overlaps,unintendedWheelIntersections:unintended,diagonalSegments:diagonal,arrowsOutsideFloor:outside,minimumNonincidentRoomCircleGap:Math.min(...clearance.map((x:any)=>x.gap)),clearance};
if(overlaps.length||unintended.length||diagonal.length||outside.length)throw Error(JSON.stringify(report));
writeFileSync(new URL('geometry-audit.json',root),JSON.stringify(report,null,2)+'\n');
const scale=20,pad=32,[minX,minY,maxX,maxY]=d.bounds,X=(x:number)=>pad+(x-minX)*scale,Y=(y:number)=>pad+(y-minY)*scale;
const rects=d.rooms.flatMap(r=>r.floor.map(f=>`<rect x="${X(f[0])}" y="${Y(f[1])}" width="${(f[2]-f[0])*scale}" height="${(f[3]-f[1])*scale}" fill="#e4d4be"/>`));
const lanes=paths.map(p=>`<polyline points="${p.points.map(q=>`${X(q[0])},${Y(q[1])}`).join(' ')}" fill="none" stroke="#8d7c68" stroke-width="2" marker-end="url(#arrow)"/>`);
const circles=d.wheels.map((w,i)=>{const x=X(w.center[0]),y=Y(w.center[1]),r=w.radius*scale;return `<circle cx="${x}" cy="${y}" r="${r}" fill="#faf0df" stroke="#b9a88d"/><path d="M${x-r*.7},${y-r*.7}L${x+r*.7},${y+r*.7}M${x+r*.7},${y-r*.7}L${x-r*.7},${y+r*.7}" stroke="#f9ac18" stroke-width="10"/><circle cx="${x}" cy="${y}" r="17" fill="${i<2?'#39789a':'#8a775e'}"/><text x="${x}" y="${y+6}" text-anchor="middle" font-size="18" fill="white">${String.fromCharCode(65+i)}</text>`;});
const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${(maxX-minX)*scale+2*pad}" height="${(maxY-minY)*scale+2*pad}" viewBox="0 0 ${(maxX-minX)*scale+2*pad} ${(maxY-minY)*scale+2*pad}"><defs><marker id="arrow" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><path d="M0,0 L8,3 L0,6 Z" fill="#8d7c68"/></marker></defs><rect width="100%" height="100%" fill="#f4e7d5"/>${rects.join('')}${circles.join('')}${lanes.join('')}<circle cx="${X(d.exit[0])}" cy="${Y(d.exit[1])}" r="${d.safeRadius*scale}" fill="#dce4e8" stroke="#6b9dbd"/><text x="${X(d.exit[0])}" y="${Y(d.exit[1])+5}" text-anchor="middle" font-size="13">EXIT</text><text x="16" y="20" font-family="sans-serif" font-size="14">Puzzle 14 — A/B linked, C/D independent</text></svg>`;
writeFileSync(new URL('layout.svg',root),svg+'\n');console.log(report);
