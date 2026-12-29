import{readFileSync,writeFileSync}from'node:fs';import{replay}from'./replay';
const l=JSON.parse(readFileSync(new URL('./candidate.json',import.meta.url),'utf8')),p=JSON.parse(readFileSync(new URL('./proof.json',import.meta.url),'utf8'));const s=p.proof.solution;
const matrix=[];for(const hz of[30,60,120])for(const speed of[.7,1.2,2.25]){const r=replay(l,s,1/hz,3,speed);matrix.push({hz,speed,...r});console.log('matrix3s',hz,speed,r.passed,r.rescued,r.lost);}
const orders=[[0,2,3],[0,3,2],[2,0,3],[2,3,0],[3,0,2],[3,2,0]];const sweeps=[];
for(const order of orders)for(let mask=0;mask<8;mask++){
 const signs=[0,2,3].map((w,i)=>(mask>>i)&1?1:-1);const moves=Array.from({length:36},(_,i)=>{const w=order[i%3];return[w,signs[[0,2,3].indexOf(w)]];});const r=replay(l,moves,1/30,3);sweeps.push({order,signs,rescued:r.rescued,lost:r.lost,passed:r.passed});
}
console.log('fixed directional sweeps',sweeps.filter(s=>s.passed).length,'/48');writeFileSync(new URL('./robustness.json',import.meta.url),JSON.stringify({matrix,sweeps},null,2)+'\n');
