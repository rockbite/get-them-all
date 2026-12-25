import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const mode = process.argv[2] ?? 'smoke';
const root = fileURLToPath(new URL('../../', import.meta.url));
const plans = {
  smoke: [
    ['lte-mixed', '25', '8', '400'], ['joins', '10', '5', '200'], ['scores', '10', '5', '200'],
    ['standings', '10', '5', '200'], ['cold-standings', '10', '5', '200'], ['hot-bucket', '10', '5', '200'],
    ['milestones-claims', '5', '5', '200'], ['finalization', '10', '20', '400'],
    ['saves', '10', '5', '200'], ['campaign', '10', '5', '200'], ['downloads', '5', '5', '200'], ['account-calendar', '10', '5', '200'],
  ],
  ramp: [
    ['lte-mixed', '25,50,100,250,500,1000', '120', '20000'],
    ['scores', '25,50,100,250,500,1000', '120', '20000'],
    ['standings', '100,250,500,1000,2000', '120', '20000'],
    ['joins', '10,25,50,100', '120', '22400'],
    ['hot-bucket', '10,25,50,100', '120', '200'],
    ['milestones-claims', '5,10,25,50', '120', '11000'],
    ['finalization', '100', '180', '20000'],
  ],
  soak: [['lte-mixed', '100', '1800', '20000']],
};
if (!plans[mode]) throw Error('Choose smoke, ramp or soak. Rates are synthetic operations/sec, not production multiples.');
for (const [scenario, rates, seconds, players] of plans[mode]) {
  console.log(JSON.stringify({ suite: mode, scenario, rates, seconds, players }));
  const code = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['tools/perf/railway.mjs', 'run', '--scenario', scenario, '--rates', rates,
      '--seconds', seconds, '--players', players], { cwd: root, stdio: 'inherit' });
    child.on('error', reject); child.on('exit', resolve);
  });
  if (code !== 0) { console.error('Suite stopped at', scenario, '— inspect its archived report before increasing load.'); process.exit(code ?? 1); }
}
