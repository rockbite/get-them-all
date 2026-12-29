import {readFileSync,writeFileSync} from 'node:fs';
import {replay} from './replay';
import {solve} from './model';
const l=JSON.parse(readFileSync(new URL('./candidate.json',import.meta.url),'utf8'));
const proof=JSON.parse(readFileSync(new URL('./proof.json',import.meta.url),'utf8')),s=proof.proof.solution;
const matrix=[]; for(const hz of [30,60,120])for(const speed of [.7,1.2,2.25]){const r=replay(l,s,1/hz,6,speed);matrix.push({hz,speed,...r});console.log('matrix',hz,speed,r.passed,r.rescued,r.lost);}
const waits=[];for(const wait of [3,4,8,60]){const r=replay(l,s,1/60,wait,1.2,120);waits.push({wait,...r});console.log('wait',wait,r.passed,r.rescued,r.lost);}
const mirrored=s.map(([w,d]:number[])=>w===0?[1,-d]:[w,d]),mirroredResult=replay(l,mirrored);
const failures=[];for(let at=0;at<s.length;at++)for(const type of ['reverse','omit']){const wrong=s.map((m:number[])=>[...m]);if(type==='reverse')wrong[at][1]*=-1;else wrong.splice(at,1);const r=replay(l,wrong);if(r.lost){const lossAt=r.steps.findIndex(x=>x.lost>0);failures.push({at,type,delay:lossAt-at,lossAt,solution:wrong,...r});}}
failures.sort((a,b)=>b.delay-a.delay);console.log('delayed failures',failures.slice(0,8).map(({at,type,delay,lossAt,lost})=>({at,type,delay,lossAt,lost})));
const omittedControls=[0,2,3,4].map(w=>({omitted:w,proof:solve(l,200000,40,[0,2,3,4].filter(x=>x!==w))}));
writeFileSync(new URL('./audit.json',import.meta.url),JSON.stringify({matrix,waits,mirrored,mirroredResult,omittedControls,failures},null,2)+'\n');
const timed=(moves:number[][])=>[{wait:6},...moves.flatMap(([wheel,d])=>[{wheel,degrees:d*90},{wait:6}])];
const failureRecords=Object.fromEntries(failures.filter(x=>x.delay>=2).slice(0,2).map((x,i)=>['delayed-'+(i+1),{...x,timed:timed(x.solution)}]));
writeFileSync(new URL('./plan.json',import.meta.url),JSON.stringify({id:14,speed:1.2,quarterTurns:s,solution:timed(s),mirrored:timed(mirrored),failures:failureRecords},null,2)+'\n');
console.log('omitted controls',omittedControls);
