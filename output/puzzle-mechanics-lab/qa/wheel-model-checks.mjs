import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Simulator, models, runReplay } from '../src/wheel-engine.mjs';
import { Q } from '../src/wheel-scenarios.mjs';
import { mouthOpen, pocketAt } from '../src/wheel-traffic.mjs';

const outcomes=[];
function check(name,run){try{run();outcomes.push({name,pass:true});console.log('PASS '+name);}catch(error){outcomes.push({name,pass:false,error:error.message});console.error('FAIL '+name+'\n  '+error.message);}}
const near=(a,b,tolerance=1e-7)=>assert.ok(Math.abs(a-b)<=tolerance,`${a} ≠ ${b}`);
const wheel=(id,x=0,extra={})=>({id,x,y:0,radius:1.5,ports:[],angle:0,...extra});
const human=(id,wheel='A',pocket=0,slot=0)=>({id,wheel,pocket,slot,kind:'human'});
const zombie=(id,wheel='A',pocket=0,slot=0)=>({...human(id,wheel,pocket,slot),kind:'zombie'});
function fixture(config,run){
 const key='__wheel_contract_fixture__';
 assert.equal(models[key],undefined);
 models[key]={wheels:[wheel('A')],actors:[human('H')],routes:[],...config};
 try{return run(new Simulator(key));}finally{delete models[key];}
}
function advance(sim,seconds,dt=1/120){for(let left=seconds;left>1e-8;left-=dt)sim.update(Math.min(dt,left));}
function settleTurn(sim){let n=0;while(sim.busy&&n++<10000)sim.update(1/120);assert.ok(n<10000,'turn never completed');}
function queueActor(a,id='A',port=0){Object.assign(a,{area:'queue',wheel:null,pocket:-1,queueWheel:id,queuePort:port,x:0,y:-1.68});}
const failedWrong=new Set(['handoff','noise','rendezvous','patrol']);

for(const id of Object.keys(models)){
 check(`${id}: correct wheel replay rescues every human`,()=>{const s=runReplay(id,'correct');assert.equal(s.state.status,'won');assert.equal(s.rescued,s.total);assert.equal(s.lost,0);});
 check(`${id}: wrong wheel replay has an honest unsuccessful consequence`,()=>{const s=runReplay(id,'wrong');assert.ok(s.rescued<s.total);assert.equal(s.state.status,failedWrong.has(id)?'failed':'running');});
 check(`${id}: replays are deterministic across frame cadences`,()=>{
  const a=runReplay(id,'correct',1/60),b=runReplay(id,'correct',1/30);
  assert.equal(a.state.status,b.state.status);assert.equal(a.rescued,b.rescued);
  a.state.wheels.forEach((w,i)=>near(w.angle,b.state.wheels[i].angle,.00001));
 });
 check(`${id}: undo restores a complete wheel action and reset clears it`,()=>{
  const s=new Simulator(id),initial=structuredClone(s.state),selected=s.selected;
  assert.ok(s.turn(selected,30));advance(s,.1);assert.ok(s.undo());assert.deepEqual(s.state,initial);assert.equal(s.selected,selected);
  s.turn(selected,30);advance(s,.1);s.reset();assert.deepEqual(s.state,initial);assert.equal(s.history.length,0);
 });
 check(`${id}: invalid wheel and non-finite turns cannot mutate the board`,()=>{
  const s=new Simulator(id),initial=structuredClone(s.state);assert.equal(s.turn('missing',90),false);assert.equal(s.turn(s.selected,NaN),false);assert.equal(s.turn(s.selected,0),false);assert.equal(s.select('missing'),false);assert.deepEqual(s.state,initial);assert.equal(s.history.length,0);
 });
}

check('A wheel retains four pocket identities while every rider follows its angular arc',()=>fixture({actors:[0,1,2,3].map(p=>human('H'+p,'A',p))},s=>{
 const initial=s.state.actors.map(a=>({p:a.pocket,r:a.radial,slot:a.slot}));s.turn('A',90);advance(s,.5);near(s.state.wheels[0].angle,Q/2);
 s.state.actors.forEach((a,i)=>{assert.equal(a.pocket,initial[i].p);near(a.radial,initial[i].r);const angle=Q/2+a.pocket*Q+(a.slot%2?1:-1)*.13;near(a.x,Math.sin(angle)*a.radial);near(a.y,-Math.cos(angle)*a.radial);});
 assert.deepEqual(s.scene().wheels[0].pocketLoads,[1,1,1,1]);
}));
check('Mouth exposure is geometric at partial angles and blades close all cardinal mouths at45°',()=>{
 assert.equal(mouthOpen(0,0,0),true);assert.equal(mouthOpen(.2,0,0),true);assert.equal(mouthOpen(.4,0,0),false);
 for(let p=0;p<4;p++)for(let port=0;port<4;port++)assert.equal(mouthOpen(Q/2,p,port),false);
 assert.equal(pocketAt(Q,0),3);assert.equal(mouthOpen(Q,3,0),true);assert.equal(mouthOpen(2*Math.PI+.2,0,0),true);
});
check('A person can depart at a partial angle during a slow continuous hand-drag',()=>fixture({wheels:[wheel('A',0,{ports:[1]})],routes:[{id:'east',from:'A',port:1,path:[[1.68,0],[6,0]]}]},s=>{
 let departure;
 for(let i=0;i<360&&s.state.actors[0].area==='wheel';i++){s.drag('A',Q/180);s.update(1/120);if(s.state.actors[0].area==='route')departure={angle:s.state.wheels[0].angle,velocity:s.state.wheels[0].velocity};}
 assert.ok(departure,'passenger did not leave during the slow angular sweep');assert.ok(departure.velocity>0);assert.ok(departure.angle>Q&&departure.angle<Q*2);assert.ok(Math.abs(departure.angle-Q)>.05,'departure should not be tied to quarter-turn completion');
}));
check('An exposed partial-angle mouth admits a queued person while the wheel is turning',()=>fixture({wheels:[wheel('A',0,{ports:[0],angle:-.2})]},s=>{
 queueActor(s.state.actors[0]);s.turn('A',90);s.update(1/120);assert.equal(s.state.actors[0].area,'entering');assert.ok(s.busy);assert.notEqual(s.state.wheels[0].angle,0);
}));
check('A closing blade returns an incomplete outside entry to its queue',()=>fixture({wheels:[wheel('A',0,{ports:[0],angle:.33})]},s=>{
 const a=s.state.actors[0];queueActor(a);s.update(1/120);assert.equal(a.area,'entering');assert.ok(a.radial>1.5);s.turn('A',90);s.update(1/120);assert.equal(a.area,'queue');assert.equal(a.wheel,null);assert.ok(Math.hypot(a.x,a.y)>1.5);
}));
check('Stopping manual rotation stops angular motion without coast',()=>fixture({},s=>{
 s.turn('A',180);advance(s,.3);s.stop();const angle=s.state.wheels[0].angle;advance(s,2);near(s.state.wheels[0].angle,angle);assert.equal(s.state.wheels[0].velocity,0);assert.equal(s.busy,false);
}));
check('Only one independent wheel receives a direct turn command at a time',()=>fixture({wheels:[wheel('A'),wheel('B',5)],actors:[human('A','A'),human('B','B')]},s=>{
 s.turn('A',180);advance(s,.2);const a=s.state.wheels[0].angle;s.turn('B',90);advance(s,.4);near(s.state.wheels[0].angle,a);assert.ok(s.state.wheels[1].angle>0);
}));
check('Blades isolate humans and zombies in different pockets',()=>fixture({actors:[human('H','A',0),zombie('Z','A',1)]},s=>{
 s.turn('A',180);settleTurn(s);assert.equal(s.lost,0);assert.notEqual(s.state.status,'failed');
}));
check('A human and zombie sharing one pocket cause the declared concept-model loss',()=>fixture({actors:[human('H','A',0),zombie('Z','A',0)]},s=>{
 s.update(1/120);assert.equal(s.lost,1);assert.equal(s.state.status,'failed');
}));
check('Each species has four reserved compartment slots; later people stay queued',()=>fixture({wheels:[wheel('A',0,{ports:[0]})],actors:Array.from({length:6},(_,i)=>human('H'+i,'A',0,i))},s=>{
 for(const a of s.state.actors)queueActor(a);
 for(let i=0;i<120;i++){s.update(1/120);const inside=s.state.actors.filter(a=>['wheel','entering'].includes(a.area));assert.ok(inside.length<=4);assert.equal(new Set(inside.map(a=>a.slot)).size,inside.length);}
 assert.equal(s.state.actors.filter(a=>a.area==='wheel').length,4);assert.equal(s.state.actors.filter(a=>a.area==='queue').length,2);
}));
check('Four humans in an exposed pocket do not magically reject an entering zombie',()=>fixture({wheels:[wheel('A',0,{ports:[0]})],actors:[...Array.from({length:4},(_,i)=>human('H'+i,'A',0,i)),zombie('Z')]},s=>{
 queueActor(s.state.actors.at(-1));s.update(1/120);assert.equal(s.state.actors.at(-1).area,'entering');assert.equal(s.state.status,'failed');assert.ok(s.lost>0);
}));
check('Geared angular sums remain invariant when either handle is turned in either direction',()=>fixture({wheels:[wheel('A'),wheel('B',5)],actors:[human('A','A'),human('B','B')],gear:{a:'A',b:'B',ratio:-1}},s=>{
 for(const [id,degrees] of [['A',60],['B',90],['A',-30],['B',-120]]){s.turn(id,degrees);settleTurn(s);near(s.state.wheels[0].angle+s.state.wheels[1].angle,0);}
 near(s.state.wheels[0].angle,Math.PI/3);near(s.state.wheels[1].angle,-Math.PI/3);
}));
check('A delayed wheel begins only after its delay and receives a continuous angular echo',()=>fixture({wheels:[wheel('A'),wheel('B',5,{follower:true})],actors:[human('H','B')],echo:{a:'A',b:'B',ratio:-1,delay:2}},s=>{
 assert.equal(s.turn('B',90),false);s.turn('A',90);settleTurn(s);advance(s,.8);near(s.state.wheels[1].angle,0);s.remember();const before=structuredClone(s.state);advance(s,.6);assert.ok(s.state.wheels[1].angle<0&&s.state.wheels[1].angle>-Q);assert.ok(s.undo());assert.deepEqual(s.state,before);advance(s,1.4);near(s.state.wheels[1].angle,-Q);
}));
check('Stopping the source cancels manual travel but does not erase an explicitly pending echo',()=>fixture({wheels:[wheel('A'),wheel('B',5,{follower:true})],actors:[human('H','B')],echo:{a:'A',b:'B',ratio:-1,delay:2}},s=>{
 s.turn('A',180);advance(s,.2);s.stop();const angle=s.state.wheels[0].angle;assert.ok(s.state.echoes.length>0);advance(s,3);near(s.state.wheels[0].angle,angle);near(s.state.wheels[1].angle,-angle);assert.equal(s.state.echoes.length,0);
}));
check('The occupied station engages a clutch and can re-engage after the holder returns',()=>fixture({wheels:[wheel('A'),wheel('B',5)],actors:[human('A','A'),human('B','B')],clutch:{holder:'A',driven:['B'],port:0}},s=>{
 assert.equal(s.clutchEngaged(),true);assert.equal(s.state.wheels[1].locked,false);s.turn('A',90);settleTurn(s);assert.equal(s.clutchEngaged(),false);assert.equal(s.state.wheels[1].locked,true);assert.equal(s.turn('B',90),false);near(s.state.wheels[1].angle,0);s.turn('A',-90);settleTurn(s);assert.equal(s.clutchEngaged(),true);assert.ok(s.turn('B',90));
}));
check('The spring spends total absolute angle, including reversal, and undo restores its resource',()=>fixture({budget:Q},s=>{
 s.turn('A',45);settleTurn(s);near(s.state.spent,Q/2);s.turn('A',-45);settleTurn(s);near(s.state.spent,Q);near(s.state.wheels[0].angle,0);assert.equal(s.turn('A',90),false);advance(s,4);near(s.state.spent,Q);assert.ok(s.undo());near(s.state.spent,Q/2);near(s.state.wheels[0].angle,Q/2);s.turn('A',45);settleTurn(s);near(s.state.spent,Q);near(s.state.wheels[0].angle,Q);
}));
check('An oversized turn stops exactly when the shared angular budget is exhausted',()=>fixture({budget:Q},s=>{
 s.turn('A',360);settleTurn(s);near(s.state.spent,Q);near(s.state.wheels[0].angle,Q);assert.equal(s.busy,false);
}));
check('Ratchet commitment rejects reversal but preserves forward motion; undo removes the commitment',()=>fixture({ratchet:{wheel:'A',tooth:Q/2}},s=>{
 s.turn('A',30);settleTurn(s);assert.equal(s.state.ratcheted,false);assert.ok(s.turn('A',-30));settleTurn(s);s.turn('A',45);settleTurn(s);assert.equal(s.state.ratcheted,true);assert.equal(s.turn('A',-45),false);assert.ok(s.undo());assert.equal(s.state.ratcheted,false);near(s.state.wheels[0].angle,0);s.turn('A',90);settleTurn(s);assert.ok(s.turn('A',45));settleTurn(s);near(s.state.wheels[0].angle,Q*1.5);
}));
check('One-place buffer applies back-pressure without dropping the second passenger',()=>{
 const s=new Simulator('buffer');s.turn('A',90);settleTurn(s);advance(s,4);
 assert.equal(s.total,6);assert.equal(s.state.actors.filter(a=>a.route==='bay'&&['route','queue'].includes(a.area)).length,1);assert.equal(s.state.actors.filter(a=>a.kind==='human'&&a.area==='wheel'&&a.wheel==='A').length,1);assert.equal(s.state.actors.filter(a=>a.kind==='human'&&a.area==='wheel'&&a.wheel==='B').length,4);
 s.turn('B',-90);for(let i=0;i<600;i++){s.update(1/120);assert.ok(s.state.actors.filter(a=>a.route==='bay'&&['route','queue'].includes(a.area)).length<=1);}assert.equal(s.total,6);assert.ok(s.state.actors.some(a=>a.id==='H2'&&a.wheel==='B'));
});
check('Noise is caused by turning a wheel, and a committed target does not flicker on the next handle',()=>{
 const s=new Simulator('noise');s.turn('B',45);settleTurn(s);assert.equal(s.state.noiseTarget,'B');s.turn('A',45);settleTurn(s);assert.equal(s.state.noiseTarget,'B');advance(s,3);s.turn('A',-45);assert.equal(s.state.noiseTarget,'A');
});
check('A finished rescue refuses further turns without consuming undo history',()=>{
 const s=runReplay('gears','correct'),before=structuredClone(s.state),history=s.history.length;assert.equal(s.turn('A',90),false);s.update(5);assert.deepEqual(s.state,before);assert.equal(s.history.length,history);
});

for(const filename of ['wheel-engine.mjs','wheel-traffic.mjs','wheel-scenarios.mjs']){
 const text=await readFile(new URL('../src/'+filename,import.meta.url),'utf8');
 check(`${filename}: imports remain inside the standalone presentation`,()=>{const imports=[...text.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(m=>m[1]);assert.ok(imports.every(i=>i.startsWith('./')&&!i.includes('../')));});
}
const failed=outcomes.filter(r=>!r.pass);
console.log(`\n${outcomes.length-failed.length}/${outcomes.length} revised wheel checks passed.`);
if(failed.length)process.exitCode=1;
