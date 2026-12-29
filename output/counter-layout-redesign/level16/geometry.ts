import { readFileSync, writeFileSync } from 'node:fs';
import { rescueFlowPaths } from '../../../src/game/minigame/RescueFlowPaths';
import { validateRescueLayout, type RescueLayout } from '../../../src/game/minigame/RescueLayout';
const file=process.argv[2]??'base.json';
const l=JSON.parse(readFileSync(new URL('./'+file,import.meta.url),'utf8')) as RescueLayout;
validateRescueLayout(l);
const paths=rescueFlowPaths(l), faults:string[]=[];
const overlap=(a:readonly number[],b:readonly number[])=>Math.min(a[2],b[2])-Math.max(a[0],b[0])>1e-6&&Math.min(a[3],b[3])-Math.max(a[1],b[1])>1e-6;
const discRect=(x:number,z:number,r:number,q:readonly number[])=>Math.hypot(x-Math.max(q[0],Math.min(q[2],x)),z-Math.max(q[1],Math.min(q[3],z)))<r-1e-6;
for(let i=0;i<l.rooms.length;i++)for(let j=i+1;j<l.rooms.length;j++)if(l.rooms[i].floor.some(a=>l.rooms[j].floor.some(b=>overlap(a,b))))faults.push(`rooms ${i}/${j} overlap`);
for(const p of paths){
 for(let j=1;j<p.points.length;j++)if(Math.abs(p.points[j][0]-p.points[j-1][0])>1e-6&&Math.abs(p.points[j][1]-p.points[j-1][1])>1e-6)faults.push(`path ${p.room} diagonal`);
 if(p.room<0)continue;
 for(const point of p.points)if(!l.rooms[p.room].floor.some(r=>point[0]>=r[0]-1e-6&&point[0]<=r[2]+1e-6&&point[1]>=r[1]-1e-6&&point[1]<=r[3]+1e-6))faults.push(`path ${p.room} outside floor`);
 l.wheels.forEach((w,i)=>{if(i!==p.fromWheel&&i!==p.toWheel&&l.rooms[p.room].floor.some(r=>discRect(w.center[0],w.center[1],w.radius,r)))faults.push(`path ${p.room} crosses wheel ${i}`);});
}
for(const room of l.rooms)for(const r of room.floor)if(r[0]<l.bounds[0]||r[1]<l.bounds[1]||r[2]>l.bounds[2]||r[3]>l.bounds[3])faults.push('floor outside bounds');
const extraReturn=l.rooms[5];if(extraReturn.floor.some(r=>discRect(l.exit[0],l.exit[1],l.safeRadius,r)))faults.push('lower return crosses safe circle');
const graph=paths.filter(p=>p.room>=0).map(p=>[p.fromWheel,p.toWheel]);
const old=JSON.parse(readFileSync(new URL('../../../src/game/data/minigames.json',import.meta.url),'utf8')).rescue.find((x:any)=>x.id===13);
const oldEdges=rescueFlowPaths(old).filter(p=>p.room>=0).map(p=>[p.fromWheel,p.toWheel]);
const data={file,width:l.bounds[2]-l.bounds[0],height:l.bounds[3]-l.bounds[1],wheelColumns:[...new Set(l.wheels.map(w=>w.center[0]))],graph,old13Graph:oldEdges,nonIsomorphicTo13:graph.length!==oldEdges.length,orthogonal:true,unintendedOverlaps:faults,paths};
if(faults.length)throw Error(faults.join('\n'));
writeFileSync(new URL('./geometry-audit.json',import.meta.url),JSON.stringify(data,null,2)+'\n');
const scale=24, tx=104,ty=550;
const pt=(p:readonly number[])=>`${p[0]*scale+tx},${p[1]*scale+ty}`;
let svg='<svg xmlns="http://www.w3.org/2000/svg" width="550" height="760" viewBox="0 0 550 760"><defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#71847d"/></marker></defs><rect width="550" height="760" fill="#f4e7d8"/>';
for(const r of l.rooms)for(const f of r.floor)svg+=`<rect x="${f[0]*scale+tx}" y="${f[1]*scale+ty}" width="${(f[2]-f[0])*scale}" height="${(f[3]-f[1])*scale}" fill="#fffaf1" stroke="#ddcbb5"/>`;
for(const p of paths)svg+=`<polyline points="${p.points.map(pt).join(' ')}" fill="none" stroke="#71847d" stroke-width="3" marker-end="url(#arrow)"/>`;
for(let i=0;i<l.wheels.length;i++){const w=l.wheels[i],x=w.center[0]*scale+tx,y=w.center[1]*scale+ty,pair=l.counterRotationPairs?.findIndex(p=>p.includes(i))??-1,color=pair===0?'#39789a':pair===1?'#995477':'#8a775e';svg+=`<circle cx="${x}" cy="${y}" r="${w.radius*scale}" fill="#fffaf1" stroke="#d7c3a8" stroke-width="3"/><path d="M ${x-36} ${y-36} L ${x+36} ${y+36} M ${x-36} ${y+36} L ${x+36} ${y-36}" stroke="#efa60a" stroke-width="11"/><circle cx="${x}" cy="${y}" r="20" fill="${color}"/><text x="${x}" y="${y+7}" font-size="22" font-family="sans-serif" text-anchor="middle" fill="white">${String.fromCharCode(65+i)}</text>`;}
svg+=`<circle cx="${l.exit[0]*scale+tx}" cy="${l.exit[1]*scale+ty}" r="${l.safeRadius*scale}" fill="none" stroke="#6ca7c9"/><text x="275" y="30" font-family="sans-serif" font-size="20" text-anchor="middle">Puzzle 16 · U-loop relay</text></svg>`;
writeFileSync(new URL('./schematic.svg',import.meta.url),svg);
console.log({width:data.width,columns:data.wheelColumns.length,faults,graph});
