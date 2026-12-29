import{readFileSync,writeFileSync}from'node:fs';import{replay}from'./replay';
const l=JSON.parse(readFileSync(new URL('./candidate.json',import.meta.url),'utf8')),p=JSON.parse(readFileSync(new URL('./proof.json',import.meta.url),'utf8'));const s=p.proof.solution;
const matrix=[];for(const hz of[30,60,120])for(const speed of[.7,1.2,2.25]){const r=replay(l,s,1/hz,6,speed);matrix.push({hz,speed,...r});console.log('matrix',hz,speed,r.passed,r.rescued,r.lost);}
const waits=[];for(const wait of[3,4,5,8,60]){const r=replay(l,s,1/60,wait,1.2,120);waits.push({wait,...r});console.log('wait',wait,r.passed,r.rescued,r.lost);}
const failures=[];for(let at=0;at<s.length;at++){for(const type of['reverse','omit']){const wrong=s.map((m:number[])=>[...m]);if(type==='reverse')wrong[at][1]*=-1;else wrong.splice(at,1);const r=replay(l,wrong,1/60,6);if(r.lost){const lossAt=r.steps.findIndex(x=>x.lost>0);failures.push({at,type,delay:lossAt-at,lossAt,solution:wrong,...r});}}}
failures.sort((a,b)=>b.delay-a.delay);console.log('failures',failures.slice(0,8).map(({at,type,delay,lossAt,lost})=>({at,type,delay,lossAt,lost})));
writeFileSync(new URL('./audit.json',import.meta.url),JSON.stringify({matrix,waits,failures},null,2)+'\n');
