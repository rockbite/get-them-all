import {readFileSync,writeFileSync} from 'node:fs';
import {RescuePuzzle} from '../../src/game/minigame/RescuePuzzle';
import {playTimedRescueSolution} from '../../src/debug/RescueTimedPlayback';
const layout=JSON.parse(readFileSync(new URL('./candidate.json',import.meta.url),'utf8')),proof=JSON.parse(readFileSync(new URL('./timed-proof.json',import.meta.url),'utf8'));
const rows=[];
for(const [driverSpeed,receiverSpeed] of[[.35,1.2],[.5,1.2],[.6,1.2],[1.2,.35],[1.2,.5],[1.2,.6]]){
 const puzzle=new RescuePuzzle(layout);let turn=0;
 for(const step of proof.overlap){if('wheel'in step)turn++;playTimedRescueSolution(puzzle,[step],1/60,turn===5?driverSpeed:turn===6?receiverSpeed:1.2);if(puzzle.lost||puzzle.finished)break;}
 rows.push({driverSpeed,receiverSpeed,rescued:puzzle.rescued,lost:puzzle.lost,passed:puzzle.rescued===12&&!puzzle.lost});
}
writeFileSync(new URL('./mixed-gesture-audit.json',import.meta.url),JSON.stringify(rows,null,2)+'\n');console.log(rows);
