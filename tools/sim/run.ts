/**
 * Plays every level in src/game/economy/Balance.ts with the scripted players of config.ts, far
 * faster than real time, and reports how each level went. Run `npm run sim`.
 *
 * It writes docs/eatventure-plan/sim/report.html and one level-N.csv per level, and prints the
 * summary tables. The door is not simulated: what it can pass is read from the measured table
 * through doorCapacity.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { levels } from '../../src/game/economy/Balance';
import { players } from './config';
import { levelCsv, reportHtml } from './report';
import { playLevel } from './simulate';
import { measure, summaryText } from './summary';

const results = levels.map((def, i) => players.map(player => measure(playLevel(def, i + 1, player))));

const folder = fileURLToPath(new URL('../../docs/eatventure-plan/sim/', import.meta.url));
mkdirSync(folder, { recursive: true });
writeFileSync(folder + 'report.html', reportHtml(results, new Date().toISOString().slice(0, 10)));
results.forEach((level, i) => writeFileSync(`${folder}level-${i + 1}.csv`, levelCsv(level)));

console.log(summaryText(results, players));
console.log(`Report: ${folder}report.html`);
