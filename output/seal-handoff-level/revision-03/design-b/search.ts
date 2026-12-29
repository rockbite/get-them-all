import {writeFileSync} from 'node:fs';
import {buildTopology} from '../../../../tools/puzzles/topology';
import {solveTopology,scoreDifficulty} from '../../../../tools/puzzles/solver';
import {buildVisualLayout} from '../../../../tools/puzzles/layout';
import {replaySolution} from '../../../../tools/puzzles/replay';
const results:any[]=[];const start=Date.now();
for(let seed=7;seed<1000;seed++){if(seed%10<7)continue;const topology=buildTopology(seed);const proof=solveTopology(topology,40000,28);if(!proof||proof.solution.length<14)continue;scoreDifficulty(topology,proof);const layout=buildVisualLayout(topology,11);const real=replaySolution(layout,proof.solution,1/30,12);const record={seed,topology,proof,real};results.push(record);console.log(JSON.stringify({seed,moves:proof.solution.length,explored:proof.explored,score:proof.score,real}));if(real.passed){const current=results.filter(r=>r.real.passed).sort((a,b)=>b.proof.score-a.proof.score)[0];writeFileSync(new URL('./best.json',import.meta.url),JSON.stringify(current,null,2)+'\n');writeFileSync(new URL('./candidate.json',import.meta.url),JSON.stringify(buildVisualLayout(current.topology,11),null,2)+'\n');}if(Date.now()-start>45000)break;}
writeFileSync(new URL('./search-results.json',import.meta.url),JSON.stringify(results,null,2)+'\n');
