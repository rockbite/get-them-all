import {readFileSync,writeFileSync} from 'node:fs';
import {RescuePuzzle}from'../../../../src/game/minigame/RescuePuzzle';
import {playTimedRescueSolution,type RescueTimedStep}from'../../../../src/debug/RescueTimedPlayback';
const source=JSON.parse(readFileSync(new URL('./seed-53.json',import.meta.url),'utf8'));
const layout=source.layout;layout.id=12;layout.rooms.splice(6,1);layout.wheels[0].ports=[1,2,3];layout.wheels[3].outlets.find((o:any)=>o.port===3).room=6;layout.bounds[1]=-17.1;
const moves=source.proof.solution as [number,number][];
const steps=(actions:[number,number][]):RescueTimedStep[]=>actions.flatMap(([wheel,direction],i)=>[{wheel,degrees:direction*90},{wait:i===actions.length-1?8:3}]);
const solution=steps(moves);const failures:Record<string,RescueTimedStep[]>={};
for(const[index,name]of [[2,'wrong-first-source-turn'],[3,'wrong-second-source-turn'],[9,'wrong-return-direction']]as const){const altered=moves.map(m=>[...m]as[number,number]);altered[index][1]*=-1;failures[name]=steps(altered);}
const results=[];for(const dt of[1/30,1/60,1/120])for(const speed of[.7,1.2,2.25]){const p=new RescuePuzzle(layout);const time=playTimedRescueSolution(p,solution,dt,speed);results.push({name:'correct',dt,speed,time,rescued:p.rescued,lost:p.lost});}
for(const[name,plan]of Object.entries(failures))for(const speed of[.7,1.2,2.25]){const p=new RescuePuzzle(layout);const time=playTimedRescueSolution(p,plan,1/60,speed);results.push({name,speed,time,rescued:p.rescued,lost:p.lost});}
const proof={id:12,name:'Three-loop handoff fallback',speed:1.2,solution,failures,discrete:{shortestQuarterTurns:source.proof.solution.length,explored:source.proof.explored,scope:'Settled count model only; continuous game can use other turn angles and timings.'},limitation:'Independent completion of C group first then either A group is possible in22/24quarterturns; interleaving is not mandatory.'};
writeFileSync(new URL('./final-candidate.json',import.meta.url),JSON.stringify(layout,null,2)+'\n');writeFileSync(new URL('./final-plan.json',import.meta.url),JSON.stringify(proof,null,2)+'\n');writeFileSync(new URL('./final-verification.json',import.meta.url),JSON.stringify(results,null,2)+'\n');console.log(JSON.stringify(results,null,2));
