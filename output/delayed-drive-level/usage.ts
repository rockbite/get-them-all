import {readFileSync,writeFileSync} from 'node:fs';
import {RescuePuzzle} from '../../src/game/minigame/RescuePuzzle';
import {playTimedRescueSolution} from '../../src/debug/RescueTimedPlayback';
const l=JSON.parse(readFileSync(new URL('./candidate.json',import.meta.url),'utf8')),proof=JSON.parse(readFileSync(new URL('./timed-proof.json',import.meta.url),'utf8'));
const puzzle=new RescuePuzzle(l),rooms=l.rooms.map(()=>new Set<number>()),original=puzzle.update.bind(puzzle);
puzzle.update=(dt:number)=>{original(dt);puzzle.actors.forEach((a,i)=>{if(a.area==='holding'&&a.room>=0)rooms[a.room].add(i);});};
playTimedRescueSolution(puzzle,proof.solution);
const result={rescued:puzzle.rescued,lost:puzzle.lost,roomTraffic:rooms.map((s:Set<number>,room:number)=>({room,people:[...s].filter(i=>!puzzle.actors[i].zombie).length,zombies:[...s].filter(i=>puzzle.actors[i].zombie).length}))};
writeFileSync(new URL('./route-usage.json',import.meta.url),JSON.stringify(result,null,2)+'\n');console.log(result);
