import { scenarios, Q } from './wheel-scenarios.mjs';
import { createTraffic, trafficStep, makeScene, wrap } from './wheel-traffic.mjs';
export const models=scenarios;
export class Simulator{
 constructor(id){this.id=id;this.config=scenarios[id];if(!this.config)throw Error('Unknown wheel concept '+id);this.reset();}
 reset(){this.state={time:0,status:'ready',message:'Select a wheel. Drag its blades or use an angular turn button.',wheels:this.config.wheels.map(w=>({...w,target:null,velocity:0,locked:false})),actors:[],echoes:[],spent:0,ratcheted:false,noiseTarget:null,noiseUntil:0,arrivalStarted:null};this.selected=this.config.wheels.find(w=>!w.follower)?.id;this.history=[];createTraffic(this.config,this.state);this.syncLocks();}
 remember(){this.history.push({state:structuredClone(this.state),selected:this.selected});if(this.history.length>200)this.history.shift();}
 undo(){const p=this.history.pop();if(!p)return false;this.state=p.state;this.selected=p.selected;return true;}
 select(id){if(!this.state.wheels.some(w=>w.id===id))return false;this.selected=id;return true;}
 clutchEngaged(){const c=this.config.clutch;if(!c)return true;const w=this.state.wheels.find(w=>w.id===c.holder);return this.state.actors.some(a=>a.kind==='human'&&a.status==='alive'&&a.area==='wheel'&&a.wheel===c.holder&&Math.abs(wrap(w.angle+a.pocket*Q-c.port*Q))<.38);}
 syncLocks(){for(const w of this.state.wheels)w.locked=!!w.follower||!!(this.config.clutch?.driven.includes(w.id)&&!this.clutchEngaged());}
 canTurn(id,delta){
  const w=this.state.wheels.find(w=>w.id===id);if(!w||['won','failed'].includes(this.state.status)||w.follower)return false;
  if(this.config.clutch?.driven.includes(id)&&!this.clutchEngaged()){this.state.message='The occupancy clutch is disengaged. Keep a human at A’s north station to drive this shaft.';return false;}
  if(this.state.ratcheted&&this.config.ratchet?.wheel===id&&delta<0){this.state.message='The pawl is engaged. Reverse motion is mechanically locked; Undo restores the earlier commitment.';return false;}
  if(this.config.budget&&this.state.spent>=this.config.budget-.00001){this.state.message='The spring is exhausted. Waiting cannot restore angular travel.';return false;}return true;
 }
 turn(id,degrees,{remember=true}={}){const delta=degrees*Math.PI/180;if(!Number.isFinite(delta)||!delta||!this.canTurn(id,delta))return false;if(remember)this.remember();this.stop();this.select(id);const w=this.state.wheels.find(w=>w.id===id);w.target=w.angle+delta;this.state.status='running';this.state.message=`Turning wheel ${id} ${degrees>0?'clockwise':'counterclockwise'} carries every occupied pocket.`;this.callNoise(id);return true;}
 drag(id,radians){return this.turn(id,radians*180/Math.PI,{remember:false});}
 stop(){for(const w of this.state.wheels){w.target=null;w.velocity=0;}}
 callNoise(id){if(this.config.noise&&this.state.time>=this.state.noiseUntil){this.state.noiseTarget=id;this.state.noiseUntil=this.state.time+this.config.noise.commit;}}
 rotate(w,amount,manual){
  const s=this.state,c=this.config;if(manual&&c.budget){amount=Math.sign(amount)*Math.min(Math.abs(amount),Math.max(0,c.budget-s.spent));s.spent+=Math.abs(amount);}
  w.angle+=amount;w.velocity=amount*120;
  if(c.ratchet?.wheel===w.id&&w.angle>=c.ratchet.tooth-1e-9)s.ratcheted=true;
  if(manual&&c.gear){const g=c.gear,id=w.id===g.a?g.b:w.id===g.b?g.a:null;if(id){const other=s.wheels.find(w=>w.id===id);other.angle+=amount*(w.id===g.a?g.ratio:1/g.ratio);other.velocity=-w.velocity;}}
  if(manual&&c.echo?.a===w.id&&amount)s.echoes.push({at:s.time+c.echo.delay,amount:amount*c.echo.ratio});return amount;
 }
 update(seconds){
  if(!Number.isFinite(seconds)||seconds<=0||['won','failed'].includes(this.state.status))return;let remaining=seconds;
  while(remaining>1e-8&&!['won','failed'].includes(this.state.status)){
   const dt=Math.min(1/120,remaining);remaining-=dt;const s=this.state;s.time+=dt;for(const w of s.wheels)w.velocity=0;
   for(const w of s.wheels)if(w.target!==null){const diff=w.target-w.angle;if(!this.canTurn(w.id,diff)){w.target=null;continue;}const delta=Math.sign(diff)*Math.min(Math.abs(diff),Q*dt);this.rotate(w,delta,true);if(Math.abs(w.target-w.angle)<1e-6)w.target=null;}
   if(this.config.echo){const w=s.wheels.find(w=>w.id===this.config.echo.b);while(s.echoes.length&&s.echoes[0].at<=s.time+1e-6)this.rotate(w,s.echoes.shift().amount,false);}
   trafficStep(this.config,s,dt);this.syncLocks();if(['won','failed'].includes(s.status))this.stop();if(s.status==='ready')s.status='running';
  }
 }
 wait(seconds=1){this.remember();this.update(seconds);}
 get busy(){return this.state.wheels.some(w=>w.target!==null);}
 get rescued(){return this.state.actors.filter(a=>a.kind==='human'&&a.status==='rescued').length;}
 get total(){return this.state.actors.filter(a=>a.kind==='human').length;}
 get lost(){return this.state.actors.filter(a=>a.kind==='human'&&a.status==='lost').length;}
 scene(){return makeScene(this.config,this.state,this.selected);}
 metrics(){const s=this.state,c=this.config,out=[];
  if(c.gear)out.push('GEARED 1 : −1');if(c.clutch)out.push(this.clutchEngaged()?'CLUTCH ENGAGED':'CLUTCH DISENGAGED');
  if(c.echo)out.push(s.echoes.length?`ECHO IN ${Math.max(0,s.echoes[0].at-s.time).toFixed(1)}s`:'NO MOTION PENDING');
  if(c.budget)out.push(`SPRING ${Math.max(0,(c.budget-s.spent)*180/Math.PI).toFixed(0)}° LEFT`);
  if(c.ratchet)out.push(s.ratcheted?'PAWL ENGAGED · ↻ ONLY':'REVERSAL AVAILABLE');
  if(c.window)out.push(s.arrivalStarted===null?'DEPARTURE NOT STARTED':`${Math.max(0,c.window-(s.time-s.arrivalStarted)).toFixed(1)}s TO DEPARTURE`);
  if(c.rule==='buffer')out.push(`BAY ${s.actors.filter(a=>a.route==='bay'&&['route','queue'].includes(a.area)).length} / 1`);
  if(c.rule==='handoff')out.push(s.time<c.arrivals[0].at?`PURSUER IN ${(c.arrivals[0].at-s.time).toFixed(1)}s`:'PURSUER IN CORRIDOR');
  if(c.patrol)out.push(`PATROL ${(s.time%10).toFixed(1)} / 10s`);return out;
 }
}
export function runReplay(id,kind,dt=1/60){const sim=new Simulator(id);for(const p of models[id][kind]){if(p.wheel)sim.turn(p.wheel,p.degrees);let guard=0;while(sim.busy&&guard++<10000)sim.update(dt);for(let t=0;t<(p.wait||0)-1e-7;t+=dt)sim.update(Math.min(dt,p.wait-t));}return sim;}
