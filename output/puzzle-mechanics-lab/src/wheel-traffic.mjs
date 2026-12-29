import { Q } from './wheel-scenarios.mjs';
export const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
export const pocketAt=(angle,port)=>((Math.round((port*Q-angle)/Q)%4)+4)%4;
export const mouthOpen=(angle,pocket,port)=>Math.abs(wrap(angle+pocket*Q-port*Q))<.34;
const point=(w,a,r)=>[w.x+Math.sin(a)*r,w.y-Math.cos(a)*r];
export function placeRider(a,w){[a.x,a.y]=point(w,w.angle+a.pocket*Q+(a.slot%2?1:-1)*.13,a.radial);}
export function createTraffic(c,s){
 s.actors=c.actors.map(a=>{const w=s.wheels.find(w=>w.id===a.wheel),actor={...a,status:'alive',area:'wheel',radial:w.radius*(a.slot<2?.69:.49)};placeRider(actor,w);return actor;});s.spawned=[];
 for(const z of c.roamers||[])s.actors.push({...z,kind:'zombie',status:'alive',area:'roamer',slot:0});
 if(c.patrol)s.actors.push({id:'Z-patrol',kind:'zombie',status:'alive',area:'patrol',x:c.patrol.x1,y:c.patrol.y,slot:0});
}
function startRoute(a,r){a.area='route';a.route=r.id;a.segment=0;a.wheel=null;a.pocket=-1;[a.x,a.y]=r.path[0];}
function move(a,x,y,stride){const d=Math.hypot(x-a.x,y-a.y),share=d?Math.min(1,stride/d):1;a.x+=(x-a.x)*share;a.y+=(y-a.y)*share;return d<=stride+.00001;}
function vacancy(s,w,p,kind){const taken=new Set(s.actors.filter(a=>a.status==='alive'&&['wheel','entering'].includes(a.area)&&a.wheel===w&&a.pocket===p&&a.kind===kind).map(a=>a.slot));return[0,1,2,3].find(i=>!taken.has(i));}
export function trafficStep(c,s,dt){
 for(const event of c.arrivals||[])if(s.time>=event.at&&!s.spawned.includes(event.id)){s.spawned.push(event.id);const a={...event,status:'alive',slot:0};startRoute(a,c.routes.find(r=>r.id===event.route));s.actors.push(a);}
 for(const a of s.actors){
  if(a.status!=='alive')continue;
  if(a.area==='wheel'){
   const w=s.wheels.find(w=>w.id===a.wheel),out=c.routes.find(r=>r.from===w.id&&mouthOpen(w.angle,a.pocket,r.port));
   const count=out?s.actors.filter(b=>b.status==='alive'&&['route','queue'].includes(b.area)&&b.route===out.id).length:0;
   const available=out&&(!out.capacity||count<out.capacity),seat=w.radius*(a.slot<2?.69:.49),goal=available?w.radius+.18:seat;
   a.radial+=Math.max(-dt*1.5,Math.min(dt*1.5,goal-a.radial));placeRider(a,w);
   if(available&&a.radial>=w.radius+.179)startRoute(a,out);
  }else if(a.area==='route'){
   const r=c.routes.find(r=>r.id===a.route),next=r.path[a.segment+1];
   if(next&&move(a,next[0],next[1],dt*(a.speed||1.25)))a.segment++;
   if(a.segment>=r.path.length-1){if(r.to){a.area='queue';a.queueWheel=r.to;a.queuePort=r.entry;}else if(a.kind==='human'){if(c.window){a.area='dock';if(s.arrivalStarted===null)s.arrivalStarted=s.time;}else{a.area='rescued';a.status='rescued';}}else{a.area='threat';a.y-=.55;}}
  }else if(a.area==='queue'){
   const w=s.wheels.find(w=>w.id===a.queueWheel),p=pocketAt(w.angle,a.queuePort),slot=vacancy(s,w.id,p,a.kind);
   if(slot===undefined||!mouthOpen(w.angle,p,a.queuePort))continue;
   // Capacity is per species: four humans cannot magically repel an entering zombie.
   a.area='entering';a.wheel=w.id;a.pocket=p;a.slot=slot;a.radial=w.radius+.18;
  }else if(a.area==='entering'){
   const w=s.wheels.find(w=>w.id===a.wheel);
   if(!mouthOpen(w.angle,a.pocket,a.queuePort)&&a.radial>w.radius){a.area='queue';a.wheel=null;a.pocket=-1;continue;}
   a.radial=Math.max(w.radius*(a.slot<2?.69:.49),a.radial-dt*1.5);
   const angle=a.radial>w.radius?a.queuePort*Q:w.angle+a.pocket*Q;[a.x,a.y]=point(w,angle+(a.slot%2?1:-1)*.13,a.radial);
   if(a.radial<=w.radius*(a.slot<2?.69:.49)+.001){a.area='wheel';placeRider(a,w);}
  }else if(a.area==='roamer'){
   let target=s.noiseTarget&&c.noise.positions[s.noiseTarget];
   if(s.time>=s.noiseUntil){
    const people=s.actors.filter(h=>h.kind==='human'&&h.status==='alive');
    people.sort((h,b)=>Math.hypot(h.x-a.x,h.y-a.y)-Math.hypot(b.x-a.x,b.y-a.y));
    const h=people[0];if(h)target=['wheel','entering'].includes(h.area)?[s.wheels.find(w=>w.id===h.wheel).x,4.9]:[h.x,h.y];
   }
   if(target){if(Math.abs(a.x-target[0])>.03)move(a,target[0],a.y,dt*a.speed);else move(a,target[0],target[1],dt*a.speed);}
  }else if(a.area==='patrol'){
   const p=c.patrol,phase=((s.time+p.offset)%p.period)/p.period;a.x=p.x1+(p.x2-p.x1)*(phase<.5?phase*2:2-phase*2);a.y=p.y;
  }
 }
 for(const z of s.actors)if(z.kind==='zombie'&&z.status==='alive')for(const h of s.actors)if(h.kind==='human'&&h.status==='alive'){
  const zi=['wheel','entering'].includes(z.area),hi=['wheel','entering'].includes(h.area),same=zi&&hi&&z.wheel===h.wheel&&z.pocket===h.pocket;
  const room=!zi&&!hi&&(z.route===h.route||['roamer','patrol'].includes(z.area));
  if(same||room&&Math.hypot(z.x-h.x,z.y-h.y)<.43){h.status='lost';s.status='failed';s.message=same?'A zombie entered the same compartment. Blades protect separate pockets, not occupants sharing one.':'The human and zombie met outside the wheel. The route was exposed at the wrong time.';}
 }
 const people=s.actors.filter(a=>a.kind==='human');
 if(c.window&&s.arrivalStarted!==null){if(people.every(a=>a.area==='dock'))for(const a of people){a.status='rescued';a.area='rescued';}else if(s.time>s.arrivalStarted+c.window){s.status='failed';s.message='The departure window closed before the other route arrived. Begin the second wheel while the first group is still walking.';}}
 if(people.every(a=>a.status==='rescued')){s.status='won';s.message='Everyone rescued using the rotating wheel doors.';}
}
export function makeScene(c,s,selected){
 const tiles=new Map(),tile=(x,y,kind='floor')=>tiles.set(x+','+y,{x,y,kind});
 for(const r of c.routes)for(let j=0;j<r.path.length-1;j++){const a=r.path[j],b=r.path[j+1],steps=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.4);for(let k=0;k<=steps;k++)tile(Math.round(a[0]+(b[0]-a[0])*k/steps),Math.round(a[1]+(b[1]-a[1])*k/steps));}
 for(const p of c.floor||[])tile(p[0],p[1]);
 for(const r of c.routes)if(!r.to){const p=r.path.at(-1);tile(Math.round(p[0]),Math.round(p[1]),'exit');}
 const wheels=s.wheels.map(w=>({...w,selected:w.id===selected,noisy:s.noiseTarget===w.id&&s.time<s.noiseUntil,label:w.id,capacity:4,pocketLoads:[0,1,2,3].map(p=>s.actors.filter(a=>a.status==='alive'&&['wheel','entering'].includes(a.area)&&a.wheel===w.id&&a.pocket===p).length)}));
 const marks=(c.labels||[]).map(m=>({...m}));
 if(c.noise&&s.noiseTarget){const p=c.noise.positions[s.noiseTarget];marks.push({x:p[0],y:p[1]+.8,text:`SOUND → ${s.noiseTarget} · ${Math.max(0,s.noiseUntil-s.time).toFixed(1)}s`});}
 if(c.patrol){const p=c.patrol,phase=(((s.time+2+p.offset)%p.period)/p.period);marks.push({x:p.x1+(p.x2-p.x1)*(phase<.5?phase*2:2-phase*2),y:p.y+.5,text:'IN 2 s'});}
 const actors=s.actors.map(a=>{
  const shown={...a,group:a.kind==='human'?(a.id==='H1'?'A':'B'):undefined};
  if(a.status==='rescued'){
   const group=s.actors.filter(h=>h.kind==='human'&&h.route===a.route),i=group.indexOf(a),rows=Math.ceil(group.length/2);
   shown.x+=(i%2-.5)*.3;shown.y+=(Math.floor(i/2)-(rows-1)/2)*.3;
  }
  return shown;
 });
 const links=[];if(c.gear)links.push({from:c.gear.a,to:c.gear.b,kind:'gear',active:true});if(c.echo)links.push({from:c.echo.a,to:c.echo.b,kind:'echo',active:s.echoes.length>0});if(c.clutch)links.push({from:c.clutch.holder,to:c.clutch.driven[0],kind:'clutch',active:!s.wheels.find(w=>w.id===c.clutch.driven[0]).locked});
 return{continuous:true,wheels,tiles:[...tiles.values()],actors,objects:[],marks,links};
}
