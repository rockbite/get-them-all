import {readFileSync,writeFileSync} from 'node:fs';
import {replay,timed,type Move} from './replay';
import {solve} from './model';
import {validateRescueLayout} from '../../../src/game/minigame/RescueLayout';
const root=new URL('./',import.meta.url),read=(name:string)=>JSON.parse(readFileSync(new URL(name,root),'utf8'));
const l=read('candidate.json'),proof=read('proof.json'),s=proof.proof.solution as Move[];
validateRescueLayout(l);
const matrix=[];for(const hz of [30,60,120])for(const speed of [.7,1.2,2.25]){const r=replay(l,s,1/hz,6,speed,6);matrix.push({hz,speed,...r});console.log('matrix',hz,speed,r.passed,r.rescued,r.lost);}
const waits=[];for(const wait of [4,6,10,60]){const r=replay(l,s,1/60,wait,1.2,120);waits.push({wait,...r});console.log('wait',wait,r.passed,r.rescued,r.lost);}
const mirrored=s.map(([w,d])=>w===0?[1,-d]:[w,d]) as Move[],mirroredResult=replay(l,mirrored,1/60,6,1.2,6);
const failures=[];for(let at=0;at<s.length;at++)for(const type of ['reverse','omit']){const wrong=s.map(m=>[...m]);if(type==='reverse')wrong[at][1]*=-1;else wrong.splice(at,1);const r=replay(l,wrong as Move[],1/60,6,1.2,6);if(r.lost){const lossAt=r.steps.findIndex(x=>x.lost>0);failures.push({at,type,delay:lossAt-at,lossAt,solution:wrong,...r});}}
failures.sort((a,b)=>b.delay-a.delay);console.log('failures',failures.slice(0,8).map(({at,type,delay,lossAt,lost})=>({at,type,delay,lossAt,lost})));
const controls=[0,2,3];const omittedControls=controls.map(omitted=>({omitted,proof:solve(l,250000,100,controls.filter(w=>w!==omitted))}));
const first=solve(l,250000,100,controls,true),shortest=solve(l,250000,100);
const real=replay(l,s,1/60,6,1.2,6);
writeFileSync(new URL('audit.json',root),JSON.stringify({matrix,waits,mirrored,mirroredResult,failures,omittedControls,first,shortest},null,2)+'\n');
writeFileSync(new URL('proof.json',root),JSON.stringify({...proof,proof:shortest,first,real},null,2)+'\n');
console.log({first:first&&'solution'in first?first.solution.length:first,shortest:shortest&&'solution'in shortest?shortest.solution.length:shortest,omittedControls});
